import React, { useEffect, useId, useState } from 'react';
import { getTeamMemberAccess, grantTeamMemberAccess } from '../services/mevService';

export const CONTRACT_ROLES = ['Editor', 'Developer', 'Client', 'Bid Manager', 'Admin'];
export const ACCOUNT_ROLES = ['Editor', 'Developer', 'Client', 'Admin'];
const GUIDE = {
  Editor: 'vede e modifica i dati', Developer: 'lavora in Configuratore e Sviluppo', Client: 'consulta (cliente)', 'Bid Manager': 'gare e offerte', Admin: 'amministra il contratto (lo assegna solo un SuperAdmin)',
};

// «Accesso all'app» nella scheda di un membro del Team: crea l'account (come in Gestione Utenti) e lo associa al contratto attivo, in un passo.
// La sezione compare solo a chi puo' farlo (il server risponde 403 agli altri: in quel caso non si vede nulla).
// Il membro deve gia' esistere: per un membro nuovo si salva prima la scheda, poi la sezione si apre.
export default function TeamAccessSection({ member, canGrant = true, onUnauthorized, onGranted }) {
  const uid = useId();
  const [info, setInfo] = useState(null); const [hidden, setHidden] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false); const [result, setResult] = useState(null);
  const [username, setUsername] = useState(''); const [password, setPassword] = useState(''); const [show, setShow] = useState(false);
  const [accountRole, setAccountRole] = useState('Editor'); const [roles, setRoles] = useState(['Editor']);
  const id = member?.id;

  useEffect(() => {
    let live = true; setInfo(null); setError(''); setResult(null); setOpen(false); if (!id || !canGrant) return undefined;
    getTeamMemberAccess(id).then(data => { if (live) { setInfo(data); setUsername(data.suggestedUsername || ''); } })
      .catch(e => { if (!live) return; if (e.message === '401') onUnauthorized?.(); else if (e.status === 403) setHidden(true); else setError(e.message); });
    return () => { live = false; };
  }, [id, canGrant, member?.email, onUnauthorized]);

  if (!id) return <section className="tas" aria-label="Accesso all'app"><h4>Accesso all’app</h4><p className="tas-muted">Salva prima il membro: poi potrai creargli l’account e associarlo al contratto.</p></section>;
  if (hidden || !canGrant) return null;
  if (!info && !error) return <section className="tas" aria-label="Accesso all'app"><h4>Accesso all’app</h4><p className="tas-muted" role="status">Controllo l’accesso…</p></section>;
  if (!info) return <section className="tas" aria-label="Accesso all'app"><h4>Accesso all’app</h4><p role="alert" className="tas-error">{error}</p></section>;

  const toggle = role => setRoles(list => list.includes(role) ? list.filter(r => r !== role) : [...list, role]);
  const linkedAccounts = info.accounts.filter(a => a.linked); const existing = info.accounts[0];
  const needsAccount = info.accounts.length === 0;
  const invalid = !roles.length || (needsAccount && (username.trim().length < 3 || /\s/.test(username.trim()) || password.length < 8));
  const grant = async () => {
    setBusy(true); setError('');
    try {
      const outcome = await grantTeamMemberAccess(id, { username: username.trim(), password, accountRole, contractRoles: roles });
      setResult(outcome); setPassword(''); setOpen(false); setInfo(await getTeamMemberAccess(id)); onGranted?.(outcome);
    } catch (e) { if (e.message === '401') onUnauthorized?.(); else setError(e.message); } finally { setBusy(false); }
  };

  return <section className="tas" aria-label="Accesso all'app">
    <h4>Accesso all’app</h4>
    {!info.hasEmail && <p className="tas-warn" role="note">Per creare l’accesso serve l’e-mail della risorsa (campo «E-mail» della scheda, poi salva): è quella che collega l’account alle sue ferie.</p>}
    {result && <p className="tas-ok" role="status">{result.createdAccount ? `Account «${result.username}» creato` : `Account «${result.username}» già esistente`} e associato al contratto con {result.contractRoles.length === 1 ? 'il ruolo' : 'i ruoli'} {result.contractRoles.join(', ')}. {result.createdAccount ? 'Comunica al collega nome utente e password iniziale: non vengono mostrati di nuovo.' : ''}</p>}
    {error && <p role="alert" className="tas-error">{error}</p>}
    {linkedAccounts.length > 0 && <ul className="tas-list" aria-label="Account collegati">{linkedAccounts.map(a => <li key={a.id}><b>{a.username}</b> · ruolo account {a.role} · nel contratto: {a.roles.join(', ') || '—'}</li>)}</ul>}
    {info.accounts.length > 0 && linkedAccounts.length === 0 && <p className="tas-muted">Esiste già un account con questa e-mail (<b>{existing.username}</b>) ma non è associato a questo contratto.</p>}
    {info.accounts.length === 0 && info.hasEmail && !open && <p className="tas-muted">Questa risorsa non ha ancora un account.</p>}
    {info.hasEmail && !open && <button type="button" className="tas-btn" onClick={() => { setOpen(true); setResult(null); setError(''); }}>{linkedAccounts.length ? 'Cambia i ruoli nel contratto' : needsAccount ? 'Crea account e associa al contratto' : 'Associa l’account al contratto'}</button>}
    {open && <div className="tas-form" role="group" aria-label="Crea l’accesso">
      {needsAccount ? <>
        <label>Nome utente<input value={username} onChange={e => setUsername(e.target.value)} autoComplete="off" aria-describedby={`${uid}-u`} /></label>
        <small id={`${uid}-u`}>Da 3 caratteri, senza spazi. Proposto dall’e-mail.</small>
        <label>Password iniziale<span className="tas-pw"><input type={show ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" aria-describedby={`${uid}-p`} /><button type="button" onClick={() => setShow(v => !v)} aria-label={show ? 'Nascondi la password' : 'Mostra la password'}>{show ? '🙈' : '👁'}</button></span></label>
        <small id={`${uid}-p`}>Almeno 8 caratteri. La comunichi tu al collega: potrà cambiarla.</small>
        <label>Ruolo dell’account<select value={accountRole} onChange={e => setAccountRole(e.target.value)}>{ACCOUNT_ROLES.map(r => <option key={r} value={r}>{r}</option>)}</select></label>
      </> : <p className="tas-muted">L’account <b>{existing.username}</b> esiste già: non viene toccato (password e ruolo restano come sono), si imposta solo l’accesso a questo contratto.</p>}
      <fieldset><legend>Ruoli nel contratto</legend>{CONTRACT_ROLES.map(role => <label key={role} className="tas-check"><input type="checkbox" checked={roles.includes(role)} onChange={() => toggle(role)} /> <span><b>{role}</b> · {GUIDE[role]}</span></label>)}</fieldset>
      <div className="tas-actions"><button type="button" className="tas-btn" onClick={() => { setOpen(false); setError(''); }} disabled={busy}>Annulla</button><button type="button" className="tas-btn tas-primary" onClick={grant} disabled={busy || invalid}>{busy ? 'Creo…' : needsAccount ? 'Crea account e associa' : 'Associa al contratto'}</button></div>
    </div>}
  </section>;
}
