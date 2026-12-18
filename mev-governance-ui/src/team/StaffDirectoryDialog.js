import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import { readStaffWorkbook, READ_OPTIONS } from './staffImport';
import { getStaffStatus, importStaff, setStaffFactor, compareStaff, applyStaffChanges } from '../services/mevService';
import FileGuide from '../components/FileGuide';
import { euro } from '../utils';
import './staffDirectory.css';

const italianDate = iso => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const when = value => { const d = new Date(value); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }); };
const fmtNumber = value => new Intl.NumberFormat('it-IT', { maximumFractionDigits: 4 }).format(Number(value) || 0);
const shown = (change, which) => { const v = change[which]; if (v == null || v === '') return '(vuoto)'; return change.field === 'adrc' || change.field === 'cor' ? euro.format(Number(v)) : v; };
const parseFactor = text => { const n = Number(String(text).trim().replace(',', '.')); return Number.isFinite(n) ? n : NaN; };

// L'anagrafica aziendale (file BCS): si carica il file, si vede cosa cambia per i colleghi gia' nel Team e si sceglie cosa aggiornare. Niente cambia senza una conferma.
// onChanged: avvisa la pagina che le risorse del Team sono state aggiornate (ricarica la tabella).
export default function StaffDirectoryDialog({ onClose, onChanged, onUnauthorized }) {
  const [status, setStatus] = useState(null); const [error, setError] = useState(''); const [busy, setBusy] = useState('');
  const [parsed, setParsed] = useState(null);                 // { file, rows, warnings, fileDate }
  const [preview, setPreview] = useState(null);               // la risposta dell'anteprima del server
  const [saved, setSaved] = useState(null);                   // la risposta del caricamento
  const [changes, setChanges] = useState(null);               // le differenze con il Team ({ changes, same, notFound, ambiguous })
  const [picked, setPicked] = useState({});                   // { "memberId|campo": true }
  const [result, setResult] = useState(''); const [factorText, setFactorText] = useState('');
  const closeRef = useRef(null); const panel = useRef(null); const input = useRef(null); const titleId = useId();

  const fail = useCallback(e => { if (e?.message === '401') onUnauthorized?.(); else setError(e?.message || 'Operazione non riuscita.'); }, [onUnauthorized]);
  const loadChanges = useCallback(async () => {
    try { const data = await compareStaff(); setChanges(data); const next = {}; (data.changes || []).forEach(d => d.changes.forEach(c => { next[`${d.memberId}|${c.field}`] = true; })); setPicked(next); } catch (e) { fail(e); }
  }, [fail]);
  useEffect(() => { let live = true; getStaffStatus().then(s => { if (!live) return; setStatus(s); setFactorText(String(s.corFactor).replace('.', ',')); if (s.loaded) loadChanges(); }).catch(fail); return () => { live = false; }; }, []); // eslint-disable-line
  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const onKey = event => {
      if (event.key === 'Escape' && !busy) { event.stopPropagation(); onClose(); return; }
      if (event.key !== 'Tab' || !panel.current) return;
      const items = [...panel.current.querySelectorAll('button, input, a[href], summary, [tabindex]:not([tabindex="-1"])')].filter(n => !n.disabled && !n.closest('[hidden]'));
      if (!items.length) return; const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey, true); return () => document.removeEventListener('keydown', onKey, true);
  }, [busy, onClose]);

  const pick = async file => {
    setError(''); setParsed(null); setPreview(null); setSaved(null); setResult(''); if (!file) return;
    setBusy('read');
    try {
      const buffer = await file.arrayBuffer(); const wb = XLSX.read(new Uint8Array(buffer), READ_OPTIONS); const out = readStaffWorkbook(wb);
      if (out.error) { setError(out.error); return; }
      setParsed({ file: file.name, rows: out.rows, warnings: out.warnings, fileDate: out.fileDate });
      const data = await importStaff(out.rows, file.name, out.fileDate, false); setPreview(data);
    } catch (e) { if (e?.message === '401') onUnauthorized?.(); else setError(e?.message?.startsWith?.('Unsupported') || /zip|corrupt|password/i.test(e?.message || '') ? 'Non riesco a leggere il file: controlla che sia l\'Excel del BCS (.xlsm o .xlsx) non protetto da password.' : (e?.message || 'Non riesco a leggere il file.')); }
    finally { setBusy(''); if (input.current) input.current.value = ''; }
  };
  const load = async () => {
    setBusy('save'); setError('');
    try { const data = await importStaff(parsed.rows, parsed.file, parsed.fileDate, true); setSaved(data); setPreview(null); setParsed(null); const s = await getStaffStatus(); setStatus(s); await loadChanges(); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const saveFactor = async () => {
    const value = parseFactor(factorText); if (!(value >= 0.01 && value <= 10)) { setError('Il coefficiente deve essere un numero tra 0,01 e 10.'); return; }
    setBusy('factor'); setError('');
    try { const s = await setStaffFactor(value); setStatus(s); setFactorText(String(s.corFactor).replace('.', ',')); await loadChanges(); setResult(`Coefficiente del COR: ${fmtNumber(s.corFactor)}.`); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const list = changes?.changes || [];
  const chosen = list.map(d => ({ memberId: d.memberId, fields: d.changes.filter(c => picked[`${d.memberId}|${c.field}`]).map(c => c.field) })).filter(c => c.fields.length > 0);
  const count = chosen.reduce((n, c) => n + c.fields.length, 0);
  const toggle = key => setPicked(p => ({ ...p, [key]: !p[key] }));
  const toggleMember = d => { const all = d.changes.every(c => picked[`${d.memberId}|${c.field}`]); setPicked(p => { const next = { ...p }; d.changes.forEach(c => { next[`${d.memberId}|${c.field}`] = !all; }); return next; }); };
  const setAll = on => setPicked(() => { const next = {}; list.forEach(d => d.changes.forEach(c => { next[`${d.memberId}|${c.field}`] = on; })); return next; });
  const apply = async () => {
    setBusy('apply'); setError(''); setResult('');
    try { const r = await applyStaffChanges(chosen); setResult(`Aggiornate ${r.people} ${r.people === 1 ? 'risorsa' : 'risorse'} (${r.fields} ${r.fields === 1 ? 'campo' : 'campi'}).${r.skipped?.length ? ` ${r.skipped.join(' ')}` : ''}`); onChanged?.(); await loadChanges(); } catch (e) { fail(e); } finally { setBusy(''); }
  };

  const fileInfo = status?.loaded ? `Anagrafica caricata da «${status.fileName || 'file'}»${status.fileDate ? `, aggiornata al ${italianDate(status.fileDate)}` : ''}: ${new Intl.NumberFormat('it-IT').format(status.people)} persone (caricata il ${when(status.importedAt)}${status.importedBy ? ` da ${status.importedBy}` : ''}).` : 'Nessuna anagrafica caricata.';
  return createPortal(<div className="sd-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div className="sd-dialog" ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header className="sd-head"><div><h2 id={titleId}>Anagrafica aziendale</h2><p className="sd-sub">Il file BCS con le persone: da qui scegli una risorsa e GRADE, CDC, Practice, ADRC e COR si compilano da soli.</p></div><button type="button" ref={closeRef} className="sd-x" aria-label="Chiudi" onClick={onClose} disabled={!!busy}>×</button></header>
      <div className="sd-body">
        <p className={`sd-state${status?.loaded ? ' is-on' : ''}`} role="status">{status ? fileInfo : 'Controllo lo stato…'}</p>
        <section className="sd-block" aria-label="Carica il file">
          <h3>Carica una nuova versione del file</h3>
          <p className="sd-muted">Quando esce una release nuova del file BCS, caricala qui: l&apos;elenco delle persone si sostituisce, le risorse del Team non cambiano da sole. Dopo il caricamento vedi cosa cambierebbe e scegli tu. <FileGuide guide="bcs" label="Come deve essere il file" /></p>
          <label className="sd-file"><span>{busy === 'read' ? 'Leggo il file…' : 'Scegli il file BCS (.xlsm o .xlsx)'}</span><input ref={input} type="file" accept=".xlsm,.xlsx,.xls" aria-label="File BCS" disabled={!!busy} onChange={e => pick(e.target.files?.[0] || null)} /></label>
        </section>
        {error && <p role="alert" className="sd-error">{error}</p>}
        {parsed && preview && !saved && <section className="sd-block sd-preview" aria-label="Anteprima del file" aria-live="polite">
          <h3>Ho letto «{parsed.file}»</h3>
          <ul className="sd-facts"><li><b>{new Intl.NumberFormat('it-IT').format(preview.people)}</b> persone{preview.fileDate ? `, aggiornate al ${italianDate(preview.fileDate)}` : ''}</li>
            <li><b>{preview.added}</b> nuove rispetto all&apos;elenco di adesso{status?.loaded ? `, <b>${preview.removed}</b> non più presenti` : ''}</li>
            <li>Tra le risorse del Team: <b>{preview.teamChanges.length}</b> da aggiornare, <b>{preview.teamSame}</b> già uguali{preview.teamNotFound.length ? `, ${preview.teamNotFound.length} non trovate nell'anagrafica` : ''}{preview.teamAmbiguous.length ? `, ${preview.teamAmbiguous.length} con un nome che ha più persone` : ''}</li></ul>
          {[...(parsed.warnings || []), ...(preview.warnings || [])].filter((w, i, a) => a.indexOf(w) === i).map(w => <p key={w} className="sd-warn">{w}</p>)}
          <div className="sd-actions"><button type="button" className="sd-btn" onClick={() => { setParsed(null); setPreview(null); }} disabled={!!busy}>Annulla</button><button type="button" className="sd-btn sd-primary" onClick={load} disabled={!!busy}>{busy === 'save' ? 'Carico…' : `Carica ${new Intl.NumberFormat('it-IT').format(preview.people)} persone`}</button></div>
        </section>}
        {saved && <p role="status" className="sd-ok">Anagrafica caricata: {new Intl.NumberFormat('it-IT').format(saved.people)} persone ({saved.added} nuove{saved.removed ? `, ${saved.removed} non più presenti` : ''}).</p>}
        {status?.loaded && <section className="sd-block" aria-label="COR">
          <h3>COR</h3><p className="sd-muted">Nel file il COR è sempre 0: l&apos;app lo calcola come <b>ADRC × coefficiente</b>. Nel vostro Team risulta 1,5625.</p>
          <div className="sd-factor"><label>Coefficiente<input type="text" inputMode="decimal" value={factorText} onChange={e => setFactorText(e.target.value)} aria-label="Coefficiente del COR" /></label><button type="button" className="sd-btn" onClick={saveFactor} disabled={!!busy || parseFactor(factorText) === status.corFactor}>{busy === 'factor' ? 'Salvo…' : 'Salva coefficiente'}</button></div>
        </section>}
        {changes?.loaded && <section className="sd-block" aria-label="Differenze con il Team">
          <h3>Risorse del Team da aggiornare</h3>
          {list.length === 0 ? <p className="sd-ok" role="status">Le risorse del Team sono tutte allineate all&apos;anagrafica{changes.notFound?.length ? ` (${changes.notFound.length} non sono nell'anagrafica)` : ''}.</p> : <>
            <p className="sd-muted">Spunta cosa aggiornare. Un COR scritto a mano non viene proposto. Niente cambia finché non premi «Aggiorna».</p>
            <div className="sd-bulk"><button type="button" className="sd-link" onClick={() => setAll(true)}>Seleziona tutto</button><button type="button" className="sd-link" onClick={() => setAll(false)}>Deseleziona tutto</button></div>
            <div className="sd-scroll"><table className="sd-table" aria-label="Differenze"><thead><tr><th scope="col">Risorsa</th><th scope="col">Campo</th><th scope="col">Ora</th><th scope="col">Nuovo</th></tr></thead><tbody>
              {list.map(d => d.changes.map((c, i) => <tr key={`${d.memberId}-${c.field}`}>{i === 0 && <th scope="rowgroup" rowSpan={d.changes.length} className="sd-who"><label className="sd-check"><input type="checkbox" checked={d.changes.every(x => picked[`${d.memberId}|${x.field}`])} onChange={() => toggleMember(d)} aria-label={`Scegli tutto per ${d.name}`} /><span>{d.name}</span></label><small>abbinata per {d.reason}</small></th>}
                <td><label className="sd-check"><input type="checkbox" checked={!!picked[`${d.memberId}|${c.field}`]} onChange={() => toggle(`${d.memberId}|${c.field}`)} aria-label={`${d.name}: ${c.label}`} /><span>{c.label}</span></label></td><td className="sd-old">{shown(c, 'old')}</td><td className="sd-new">{shown(c, 'new')}</td></tr>))}
            </tbody></table></div>
            <div className="sd-actions"><span className="sd-muted" aria-live="polite">{count} {count === 1 ? 'modifica scelta' : 'modifiche scelte'}</span><button type="button" className="sd-btn sd-primary" onClick={apply} disabled={!!busy || count === 0}>{busy === 'apply' ? 'Aggiorno…' : `Aggiorna ${chosen.length} ${chosen.length === 1 ? 'risorsa' : 'risorse'}`}</button></div></>}
          {(changes.ambiguous?.length > 0) && <p className="sd-warn">Hanno un nome che corrisponde a più persone e non le tocco: {changes.ambiguous.slice(0, 8).join(', ')}{changes.ambiguous.length > 8 ? '…' : ''}. Scegli la persona giusta dalla scheda della risorsa: la sua matricola si salva in «Dati dettaglio Risorsa».</p>}
          {(changes.notFound?.length > 0 && list.length > 0) && <p className="sd-muted">{changes.notFound.length} risorse non sono nell&apos;anagrafica e restano come sono.</p>}
        </section>}
        {result && <p role="status" className="sd-ok">{result}</p>}
      </div>
      <footer className="sd-foot"><button type="button" className="sd-btn" onClick={onClose} disabled={!!busy}>Chiudi</button></footer>
    </div>
  </div>, document.body);
}
