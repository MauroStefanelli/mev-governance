import React, { useEffect, useMemo, useRef } from 'react';
import { voiceDetail } from '../../configuratore/offeredTable';
import { euro } from '../../utils';
import './offeredCatalogVoice.css';

const percent = value => value == null ? '—' : `${value.toLocaleString('it-IT', { maximumFractionDigits: 2 })}%`;
const money = value => value == null ? '—' : euro.format(value);

// La scheda di una voce del catalogo offerto, da leggere: ID, ambito e nome in testa; le descrizioni per intero (non in una casella da due righe);
// i sei prezzi a confronto con la base d'asta e lo sconto. Tutto viene dai valori correnti della tabella, anche se non ancora salvati.
export default function OfferedCatalogVoice({ rows, original, id, lotLabel, onClose, onMove }) {
  const index = rows.findIndex(row => row.id === id);
  const row = rows[index];
  const detail = useMemo(() => row ? voiceDetail(row, original.find(entry => entry.id === row.id)) : null, [row, original]);
  const back = useRef(null); const title = useRef(null);
  useEffect(() => { const previous = document.activeElement; title.current?.focus(); return () => { previous?.focus?.(); }; }, []);
  useEffect(() => { title.current?.focus(); window.scrollTo?.({ top: 0 }); }, [id]);
  useEffect(() => {
    const onKey = event => {
      if (event.target?.closest?.('input, textarea, select')) return;
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
      else if (event.key === 'ArrowLeft' && index > 0) { event.preventDefault(); onMove(rows[index - 1].id); }
      else if (event.key === 'ArrowRight' && index >= 0 && index < rows.length - 1) { event.preventDefault(); onMove(rows[index + 1].id); }
    };
    document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey);
  }, [index, rows, onClose, onMove]);

  if (!row) return <section className="ocv" aria-label="Dettaglio voce"><button type="button" className="ocv-back" onClick={onClose} ref={back}>← Torna all’elenco</button>
    <p role="alert" className="ocv-missing">La voce {id} non c’è più nel catalogo caricato.</p></section>;
  const previous = rows[index - 1]; const next = rows[index + 1];
  const hasAny = detail.descriptions.some(d => d.text) || detail.driver;

  return <section className="ocv" aria-label={`Dettaglio della voce ${detail.id}`}>
    <div className="ocv-bar">
      <button type="button" className="ocv-back" onClick={onClose} ref={back}>← Torna all’elenco</button>
      <nav className="ocv-nav" aria-label="Altre voci">
        <button type="button" className="ocv-step" disabled={!previous} onClick={() => previous && onMove(previous.id)} aria-label={previous ? `Voce precedente, ${previous.id}` : 'Nessuna voce precedente'}>‹ {previous ? previous.id : ''}</button>
        <span className="ocv-pos" aria-live="polite">Voce {index + 1} di {rows.length}</span>
        <button type="button" className="ocv-step" disabled={!next} onClick={() => next && onMove(next.id)} aria-label={next ? `Voce successiva, ${next.id}` : 'Nessuna voce successiva'}>{next ? next.id : ''} ›</button>
      </nav>
    </div>

    <header className="ocv-head">
      <p className="ocv-eyebrow">{lotLabel ? `${lotLabel} · ` : ''}ID di catalogo <strong>{detail.id}</strong>{detail.ambito ? ` · ${detail.ambito}` : ''}</p>
      <h2 tabIndex={-1} ref={title}>{detail.nome || `Voce ${detail.id}`}</h2>
      {detail.unsaved && <p className="ocv-unsaved" role="status">Hai modifiche non salvate su questa voce: qui vedi i valori che hai scritto nella tabella. Per salvarli torna all’elenco.</p>}
    </header>

    <div className="ocv-grid">
      <section className="ocv-card" aria-label="Descrizione del driver">
        <h3>Descrizione del driver{detail.driverChanged && <span className="ocv-tag">modificata</span>}</h3>
        {detail.driver ? <p className="ocv-text">{detail.driver}</p> : detail.usesTenderDescription
          ? <><p className="ocv-text">{detail.tenderDescription}</p><p className="ocv-note">Descrizione di gara: nel catalogo offerto non ne è stata caricata una propria.</p></>
          : <p className="ocv-empty">Nessuna descrizione.</p>}
      </section>

      <section className="ocv-card ocv-bands" aria-label="Descrizioni per complessità">
        <h3>Cosa cambia tra semplice, medio e complesso</h3>
        {!hasAny && <p className="ocv-empty">Il catalogo offerto non ha descrizioni per questa voce.</p>}
        <dl>{detail.descriptions.map(d => <div key={d.band} className="ocv-band"><dt>{d.band}{d.changed && <span className="ocv-tag">modificata</span>}</dt>
          <dd>{d.text ? <span className="ocv-text">{d.text}</span> : <span className="ocv-empty">Nessuna descrizione.</span>}</dd></div>)}</dl>
      </section>
    </div>

    <section className="ocv-card" aria-label="Prezzi offerti e base d’asta">
      <h3>Prezzi offerti e base d’asta</h3>
      <div className="ocv-prices">{detail.prices.map(group => <table key={group.type} className="ocv-table" aria-label={`Prezzi ${group.label}`}>
        <caption>{group.label}</caption>
        <thead><tr><th scope="col">Complessità</th><th scope="col" className="is-num">Base d’asta</th><th scope="col" className="is-num">Offerto</th><th scope="col" className="is-num">Sconto</th></tr></thead>
        <tbody>{group.cells.map(cell => <tr key={cell.band} className={cell.changed ? 'is-changed' : ''}>
          <th scope="row">{cell.band}{cell.changed && <span className="ocv-tag">modificato</span>}</th>
          <td className="is-num">{money(cell.base)}</td>
          <td className="is-num is-offered">{cell.offered == null ? <span className="ocv-bad">{cell.raw === '' ? 'manca' : cell.raw}</span> : money(cell.offered)}</td>
          <td className={`is-num ${cell.discount != null && cell.discount < 0 ? 'ocv-bad' : ''}`}>{percent(cell.discount)}{cell.discount != null && cell.discount < 0 ? ' (sopra la base)' : ''}</td></tr>)}</tbody>
      </table>)}</div>
      <p className="ocv-note">Lo sconto è calcolato sulla base d’asta del catalogo di gara: 100 − (offerto ÷ base) × 100.</p>
    </section>
  </section>;
}
