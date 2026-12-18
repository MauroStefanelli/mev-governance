import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IMPORT_GUIDES, SECTION_LABELS } from './importGuides';
import './fileGuide.css';

// «Come deve essere il file»: un pulsante accanto a ogni importazione di un file Excel. Apre una finestra con la scheda di quel file:
// formato, foglio, intestazioni obbligatorie e facoltative, come si scrivono date e numeri, e cosa succede dopo averlo scelto.
// Le schede stanno in importGuides.js (un'unica fonte per tutte le pagine).
//  * guide: la chiave della scheda (vedi IMPORT_GUIDES)
//  * label: il testo del pulsante (di partenza «Come deve essere il file»)
//  * variant: «link» (testo sottolineato, per le pagine con pulsanti piccoli) oppure «button»
export default function FileGuide({ guide, label = 'Come deve essere il file', variant = 'link', className = '' }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null); const closeButton = useRef(null); const panel = useRef(null);
  const titleId = useId();
  const data = IMPORT_GUIDES[guide];

  const close = () => { setOpen(false); trigger.current?.focus(); };
  useEffect(() => {
    if (!open) return undefined;
    closeButton.current?.focus({ preventScroll: true });
    const onKey = event => {
      if (event.key === 'Escape') { event.stopPropagation(); close(); return; }
      if (event.key !== 'Tab' || !panel.current) return;
      // il fuoco resta dentro la finestra
      const items = [...panel.current.querySelectorAll('button, a[href], summary, [tabindex]:not([tabindex="-1"])')].filter(node => !node.disabled);
      if (items.length === 0) return;
      const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;

  const stop = event => event.stopPropagation();       // dentro un'etichetta o una riga cliccabile il clic non deve arrivare al contenitore
  return <>
    <button type="button" ref={trigger} className={`fg-trigger fg-${variant} ${className}`} aria-haspopup="dialog" aria-expanded={open} onClick={event => { stop(event); event.preventDefault(); setOpen(true); }}>{label}</button>
    {open && createPortal(<div className="fg-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close(); }} onClick={stop}>
      <div className="fg-dialog" ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="fg-head"><div><h2 id={titleId}>{data.title}</h2><p className="fg-summary">{data.summary}</p></div><button type="button" ref={closeButton} className="fg-close" aria-label="Chiudi" onClick={close}>×</button></header>
        <div className="fg-body">
          <dl className="fg-format"><dt>Formato</dt><dd>{data.format}</dd></dl>
          {SECTION_LABELS.map(([key, title]) => {
            const value = data[key]; const list = Array.isArray(value) ? value : (value ? [value] : []);
            if (list.length === 0) return null;
            return <section key={key} className={`fg-section fg-${key}`} aria-label={title}><h3>{title}</h3>{key === 'sheet' ? <p>{list[0]}</p> : <ul>{list.map((item, i) => <li key={i}>{item}</li>)}</ul>}</section>;
          })}
        </div>
        <footer className="fg-foot"><button type="button" className="fg-ok" onClick={close}>Ho capito</button></footer>
      </div>
    </div>, document.body)}
  </>;
}

// Per le pagine che hanno piu' file diversi sotto lo stesso pulsante (Team: anagrafica e costo): un elenco di pulsanti.
export function FileGuides({ guides, className = '' }) {
  return <span className={`fg-group ${className}`}>{guides.map(([guide, label]) => <FileGuide key={guide} guide={guide} label={label} />)}</span>;
}
