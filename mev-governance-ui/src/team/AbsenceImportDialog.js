import React, { useEffect, useMemo, useRef, useState } from 'react';
import { previewAbsenceImport, applyAbsenceImport } from '../services/mevService';
import FileGuide from '../components/FileGuide';

const KIND_LABEL = { X: 'giorni interi', M: 'mattine', P: 'pomeriggi', RP: 'recuperi PIP', RF: 'recuperi ferie', SP: 'Santo Patrono' };
const italian = iso => { const [y, m, d] = String(iso).split('-'); return `${d}/${m}/${y}`; };
const kindsText = byKind => Object.entries(byKind || {}).map(([code, count]) => `${count} ${KIND_LABEL[code] || code}`).join(' · ');

// Importa il file Excel delle ferie che usate oggi. Prima la ANTEPRIMA (non scrive niente), poi si conferma: ogni nome del file va abbinato a una risorsa del Team.
export default function AbsenceImportDialog({ members, onClose, onDone, onUnauthorized }) {
  const [file, setFile] = useState(null); const [preview, setPreview] = useState(null); const [choice, setChoice] = useState({});
  const [replace, setReplace] = useState(false); const [addClosures, setAddClosures] = useState(true);
  const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [result, setResult] = useState(null); const input = useRef(null);
  useEffect(() => { const onKey = e => { if (e.key === 'Escape' && !busy) onClose(); }; document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey); }, [onClose, busy]);

  const pick = async chosen => {
    setFile(chosen); setPreview(null); setResult(null); setError(''); if (!chosen) return; setBusy('preview');
    try {
      const data = await previewAbsenceImport(chosen); setPreview(data);
      setChoice(Object.fromEntries(data.people.map(person => [person.name, person.memberId ? String(person.memberId) : ''])));
    } catch (e) { if (e.message === '401') onUnauthorized?.(); else setError(e.message); }
    finally { setBusy(''); }
  };

  const used = useMemo(() => { const count = {}; Object.values(choice).filter(Boolean).forEach(id => { count[id] = (count[id] || 0) + 1; }); return count; }, [choice]);
  const duplicates = Object.entries(used).filter(([, n]) => n > 1).map(([id]) => members.find(m => String(m.id) === id)?.risorsa).filter(Boolean);
  const matched = preview ? preview.people.filter(p => choice[p.name]) : [];
  const toWrite = matched.reduce((sum, p) => sum + p.entries, 0);

  const confirm = async () => {
    setBusy('apply'); setError('');
    try {
      const matches = matched.map(p => ({ name: p.name, memberId: Number(choice[p.name]) }));
      setResult(await applyAbsenceImport(file, matches, { replace, addClosures })); await onDone?.();
    } catch (e) { if (e.message === '401') onUnauthorized?.(); else setError(e.message); }
    finally { setBusy(''); }
  };

  return <div className="abs-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <div className="abs-modal abs-wide" role="dialog" aria-modal="true" aria-labelledby="abs-imp-title">
      <h3 id="abs-imp-title">Importa dal file Ferie</h3>
      {!result && <>
        <p className="abs-muted">Scegli il file Excel che usate oggi (foglio «FERIE», un mese dopo l’altro). Prima ti mostro cosa trovo e come abbino i nomi alle risorse del Team: <b>non scrivo niente finché non confermi</b>. <FileGuide guide="absences" /></p>
        <input ref={input} type="file" accept=".xlsx" aria-label="File Excel delle ferie" onChange={e => pick(e.target.files?.[0] || null)} disabled={!!busy} />
      </>}
      {busy === 'preview' && <p role="status" className="abs-muted">Leggo il file…</p>}
      {error && <p role="alert" className="abs-error">{error}</p>}

      {preview && !result && <>
        <p className="abs-found" role="status">Trovato il foglio «{preview.sheet}»: <b>{preview.months.length} mesi</b> ({preview.months[0]} – {preview.months[preview.months.length - 1]}) e <b>{preview.people.length} persone</b>.</p>
        <div className="abs-scroll abs-import-table"><table className="abs-list">
          <thead><tr><th>Nome nel file</th><th>Risorsa del Team</th><th>Cosa importo</th></tr></thead>
          <tbody>{preview.people.map(person => <tr key={person.name} className={choice[person.name] ? '' : 'is-skipped'}>
            <td>{person.name}{person.ambito && <small>{person.ambito}</small>}</td>
            <td><select aria-label={`Risorsa per ${person.name}`} value={choice[person.name] || ''} onChange={e => setChoice(c => ({ ...c, [person.name]: e.target.value }))}>
              <option value="">— non importare —</option>{members.map(m => <option key={m.id} value={m.id}>{m.risorsa}</option>)}</select>
              {person.approximate && choice[person.name] === String(person.memberId) && <small className="abs-warn">abbinamento da controllare</small>}
              {!person.memberId && !choice[person.name] && <small className="abs-warn">nessuna risorsa con questo nome</small>}</td>
            <td>{person.entries ? kindsText(person.byKind) : <span className="abs-muted">nessuna assenza</span>}
              {person.onNonWorkingDays > 0 && <small>{person.onNonWorkingDays} su giorni non lavorativi: saltati</small>}
              {person.ignoredCount > 0 && <small className="abs-warn">{person.ignoredCount} {person.ignoredCount === 1 ? 'voce non capita' : 'voci non capite'}: {person.ignored.map(i => `«${i.value}» il ${italian(i.day)}`).join(', ')}{person.ignoredCount > person.ignored.length ? '…' : ''} — non importate</small>}</td>
          </tr>)}</tbody>
        </table></div>
        {duplicates.length > 0 && <p role="alert" className="abs-error">Due nomi del file sono abbinati alla stessa risorsa ({duplicates.join(', ')}): correggi prima di importare.</p>}
        {preview.closureDays.length > 0 && <label className="abs-check"><input type="checkbox" checked={addClosures} onChange={e => setAddClosures(e.target.checked)} /> Aggiungi come festività le chiusure segnate «F» da quasi tutti nel file, che non sono festività nazionali: {preview.closureDays.map(c => `${italian(c.day)} (${c.peopleWithF} persone su ${c.peopleTotal})`).join(', ')}</label>}
        <label className="abs-check"><input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} /> Sostituisci: togli le assenze già presenti che il file non contiene (solo per le persone importate, nei mesi del file)</label>
        <div className="abs-actions"><button type="button" className="abs-btn" onClick={onClose} disabled={!!busy}>Annulla</button>
          <button type="button" className="abs-btn abs-primary" onClick={confirm} disabled={!!busy || matched.length === 0 || duplicates.length > 0}>{busy === 'apply' ? 'Importo…' : `Importa ${matched.length} ${matched.length === 1 ? 'persona' : 'persone'} (${toWrite} giorni)`}</button></div>
      </>}

      {result && <>
        <p role="status" className="abs-ok">Importazione fatta: {result.people} {result.people === 1 ? 'persona' : 'persone'}, <b>{result.written} giorni nuovi</b>{result.replaced ? `, ${result.replaced} corretti` : ''}{result.cleared ? `, ${result.cleared} tolti` : ''}{result.skippedNonWorking ? `, ${result.skippedNonWorking} saltati (non lavorativi)` : ''}{result.addedClosures ? `, ${result.addedClosures} chiusure aggiunte come festività` : ''}.</p>
        <div className="abs-actions"><button type="button" className="abs-btn abs-primary" onClick={onClose}>Chiudi</button></div>
      </>}
      {!preview && !result && !busy && <div className="abs-actions"><button type="button" className="abs-btn" onClick={onClose}>Chiudi</button></div>}
    </div>
  </div>;
}
