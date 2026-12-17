import React, { useState } from 'react';
import { days, MONTHS_IT } from './absenceModel';

const WEEKDAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const longDate = date => `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS_IT[date.getMonth()].toLowerCase()} ${date.getFullYear()}`;
const plain = n => new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(Number(n) || 0);

// I quattro numeri del periodo, sulle sole risorse che si vedono (ambiti e ricerca compresi).
export function KpiCards({ kpis }) {
  if (!kpis) return null;
  const cards = [
    { id: 'people', label: 'Risorse', value: plain(kpis.people), note: 'nel periodo e nei filtri scelti', tone: 'blue' },
    { id: 'absence', label: 'Giorni di assenza', value: days(kpis.assenze, { dash: false }), note: 'ferie, permessi, recuperi e patrono', tone: 'amber' },
    { id: 'available', label: 'Giorni disponibili', value: days(kpis.available, { dash: false }), note: `su ${plain(kpis.workingDays)} giorni lavorativi`, tone: 'green' },
    { id: 'worked', label: 'Giorni di lavoro', value: days(kpis.worked, { dash: false }), note: 'L, LM e LP segnati nel calendario', tone: 'sky' },
  ];
  return <section className="abs-kpis" aria-label="Numeri del periodo">
    {cards.map(card => <div key={card.id} className={`abs-kpi is-${card.tone}`} data-kpi={card.id}><span className="abs-kpi-label">{card.label}</span><b className="abs-kpi-value">{card.value}</b><small>{card.note}</small></div>)}
  </section>;
}

const LIMIT = 10;
function Chips({ people, withCode, empty }) {
  const [all, setAll] = useState(false);
  if (people.length === 0) return <p className="abs-today-none">{empty}</p>;
  const shown = all ? people : people.slice(0, LIMIT);
  return <>
    <ul className="abs-today-list">{shown.map(p => <li key={p.memberId} className="abs-today-chip" title={p.label ? `${p.name}: ${p.label}` : p.name}>{withCode && p.code && <i style={{ background: `#${p.color}` }} aria-hidden="true">{p.code}</i>}<span>{p.name}</span>{withCode && p.label && <span className="abs-sr">: {p.label}</span>}</li>)}</ul>
    {people.length > LIMIT && <button type="button" className="abs-link abs-today-more" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? 'Mostra meno' : `Mostra tutti (${people.length})`}</button>}
  </>;
}

// «Oggi»: chi e' assente, chi lavora e chi non ha niente scritto. Segue ambiti e ricerca. Se oggi non e' nel periodo si puo' tornare al mese corrente con un tocco.
export function TodayCard({ status, onGoToday }) {
  if (!status) return null;
  const date = longDate(status.date);
  if (status.state === 'out') return <section className="abs-today is-out" aria-label="Oggi"><h3>Oggi</h3><p className="abs-today-date">{date}</p><p className="abs-muted">Oggi non è nel periodo che stai guardando.</p><button type="button" className="abs-btn" onClick={onGoToday}>Vai al mese corrente</button></section>;
  if (status.state === 'off') return <section className="abs-today is-off" aria-label="Oggi"><h3>Oggi</h3><p className="abs-today-date">{date}</p><p className="abs-muted">{status.holiday ? `Festività: ${status.holiday}.` : 'È un giorno non lavorativo (fine settimana).'} Nessuno è atteso al lavoro.</p></section>;
  return <section className="abs-today" aria-label="Oggi">
    <h3>Oggi</h3><p className="abs-today-date">{date}</p>
    <div className="abs-today-cols">
      <div className="abs-today-col is-absent"><h4>Assenti <span className="abs-today-count">{status.absent.length}</span></h4><Chips people={status.absent} withCode empty="Nessuno è assente." /></div>
      <div className="abs-today-col is-working"><h4>Al lavoro <span className="abs-today-count">{status.working.length}</span></h4><Chips people={status.working} withCode empty="Nessun giorno di lavoro segnato." /></div>
      <div className="abs-today-col is-free"><h4>Senza indicazione <span className="abs-today-count">{status.free.length}</span></h4><Chips people={status.free} empty="Tutti hanno un'indicazione." /></div>
    </div>
  </section>;
}
