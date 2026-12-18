import React, { useEffect, useId, useRef, useState } from 'react';
import { searchStaff } from '../services/mevService';
import { euro } from '../utils';
import './staffDirectory.css';

// «Cerca nell'anagrafica»: scrivi cognome e nome (anche una parte) e scegli la persona. La scheda riceve GRADE, CDC, Practice, ADRC e COR.
// Dove c'e' piu' di una persona con lo stesso nome (omonimi) compaiono tutte, con matricola e GRADE per distinguerle: la scelta e' tua.
//  * onPick(fill): i valori della persona scelta ({ pern, name, email, grade, cdc, practice, adrc, cor })
//  * available: false se non c'e' nessuna anagrafica caricata (il campo spiega come caricarla)
export default function StaffPicker({ onPick, onUnauthorized, loaded = true, onOpenDirectory }) {
  const [text, setText] = useState(''); const [state, setState] = useState({ results: [], total: 0, loaded: true, busy: false, error: '', tooShort: false });
  const [open, setOpen] = useState(false); const [active, setActive] = useState(-1);
  const box = useRef(null); const seq = useRef(0); const listId = useId(); const helpId = useId();

  useEffect(() => {
    if (!loaded) return undefined;
    const query = text.trim(); const mine = ++seq.current;
    if (query.length < 2) { setState(s => ({ ...s, results: [], total: 0, busy: false, error: '', tooShort: query.length > 0 })); setActive(-1); return undefined; }
    setState(s => ({ ...s, busy: true, error: '', tooShort: false }));
    const timer = setTimeout(async () => {                         // un breve ritardo: non si interroga il server a ogni lettera
      try { const data = await searchStaff(query); if (mine !== seq.current) return; setState({ results: data.results || [], total: data.total || 0, loaded: data.loaded !== false, busy: false, error: '', tooShort: false }); setActive(data.results?.length ? 0 : -1); }
      catch (e) { if (mine !== seq.current) return; if (e?.message === '401') onUnauthorized?.(); else setState(s => ({ ...s, busy: false, error: e?.message || 'Ricerca non riuscita.' })); }
    }, 250);
    return () => clearTimeout(timer);
  }, [text, loaded]); // eslint-disable-line
  useEffect(() => {
    if (!open) return undefined;
    const outside = event => { if (box.current && !box.current.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', outside); return () => document.removeEventListener('mousedown', outside);
  }, [open]);

  const choose = fill => { onPick(fill); setOpen(false); setText(''); setState(s => ({ ...s, results: [], total: 0 })); };
  const onKey = event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive(i => Math.min(state.results.length - 1, i + 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(i => Math.max(0, i - 1)); }
    else if (event.key === 'Enter' && open && active >= 0 && state.results[active]) { event.preventDefault(); choose(state.results[active]); }
    else if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
  };
  if (!loaded) return <div className="sp-box sp-empty" role="note"><b>Cerca nell&apos;anagrafica aziendale</b><span>Non c&apos;è ancora nessuna anagrafica caricata.{onOpenDirectory ? <> <button type="button" className="sp-link" onClick={onOpenDirectory}>Carica il file BCS</button></> : ' Un amministratore può caricare il file BCS da «Anagrafica aziendale».'}</span></div>;
  const showList = open && text.trim().length >= 2;
  return <div className="sp-box" ref={box}>
    <label className="sp-label" htmlFor={`${listId}-in`}>Cerca nell&apos;anagrafica aziendale</label>
    <input id={`${listId}-in`} type="search" role="combobox" aria-expanded={showList} aria-controls={listId} aria-autocomplete="list" aria-describedby={helpId} aria-activedescendant={active >= 0 && showList ? `${listId}-${active}` : undefined}
      value={text} placeholder="Cognome e nome, anche una parte (es. «fagotti marco»)" autoComplete="off" onChange={e => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey} />
    <span id={helpId} className="sp-help">Scegliendo una persona si compilano GRADE, CDC, Practice, ADRC e COR (puoi correggerli prima di salvare).</span>
    {showList && <ul id={listId} role="listbox" aria-label="Persone trovate" className="sp-list">
      {state.busy && <li className="sp-info" role="presentation">Cerco…</li>}
      {!state.busy && state.error && <li className="sp-info is-error" role="alert">{state.error}</li>}
      {!state.busy && !state.error && state.results.length === 0 && <li className="sp-info" role="presentation">Nessuna persona trovata.</li>}
      {state.results.map((p, i) => <li key={p.pern} id={`${listId}-${i}`} role="option" aria-selected={i === active} className={`sp-item${i === active ? ' is-active' : ''}`} onMouseDown={e => e.preventDefault()} onClick={() => choose(p)} onMouseEnter={() => setActive(i)}>
        <span className="sp-name">{p.name}</span><span className="sp-meta">{[p.grade, p.cdc, p.practice].filter(Boolean).join(' · ')}</span><span className="sp-meta">matricola {p.pern}{p.email ? ` · ${p.email.toLowerCase()}` : ''}{p.adrc != null ? ` · ADRC ${euro.format(p.adrc)}` : ''}</span></li>)}
      {!state.busy && state.total > state.results.length && <li className="sp-info" role="presentation">Altre {state.total - state.results.length} persone: scrivi più lettere per restringere.</li>}
    </ul>}
  </div>;
}
