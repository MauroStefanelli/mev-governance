import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAbsences, setAbsenceDay, setAbsenceRange, addTeamHoliday, deleteTeamHoliday, downloadAbsencesExcel, convertImportedDays, fillWorkDays } from '../services/mevService';
import { hasCosts, costOf, areasOf, monthsForAreas, validAreas, costOverview, monthsForName, periodKpis, todayStatus, groupTotals, PRESETS, MAX_MONTHS, MONTHS_IT, summarize, canEditRow, hasEditableRows, MY_LINK_NOTE, mineMemberId, groupRows, addMonths, monthsBetween, normalizePeriod, periodDates, currentMonth, days, kindOf, textColorFor, todayIn, isoDay, monthKey } from './absenceModel';
import AbsenceImportDialog from './AbsenceImportDialog';
import ColumnFilter from './ColumnFilter';
import ToolMenu from './ToolMenu';
import { KpiCards, TodayCard } from './PresenceCards';
import { euro } from '../utils';
import './absences.css';

const ERASER = '__eraser__';
const longDay = (month, day) => `${day} ${MONTHS_IT[month.month - 1].toLowerCase()} ${month.year}`;

function PeriodPicker({ from, to, onChange }) {
  const set = (side, part, value) => { const next = { from: { ...from }, to: { ...to } }; next[side][part] = Number(value); const fixed = normalizePeriod(next.from, next.to); onChange(fixed.from, fixed.to, fixed.note); };
  const years = [...new Set([from.year - 2, from.year - 1, from.year, from.year + 1, from.year + 2, to.year, currentMonth().year - 1, currentMonth().year, currentMonth().year + 1])].sort();
  const select = (side, value, label) => <span className="abs-pair"><select aria-label={`${label}: mese`} value={value.month} onChange={e => set(side, 'month', e.target.value)}>{MONTHS_IT.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}</select>
    <select aria-label={`${label}: anno`} value={value.year} onChange={e => set(side, 'year', e.target.value)}>{years.map(year => <option key={year} value={year}>{year}</option>)}</select></span>;
  return <div className="abs-period"><span>Dal</span>{select('from', from, 'Inizio')}<span>al</span>{select('to', to, 'Fine')}</div>;
}

function RangeDialog({ data, members, onClose, onApply, busy }) {
  const [memberId, setMemberId] = useState(members[0]?.memberId || '');
  const first = `${data.from}`; const [from, setFrom] = useState(first); const [to, setTo] = useState(first);
  const [kind, setKind] = useState('X'); const [overwrite, setOverwrite] = useState(false); const [result, setResult] = useState('');
  const invalid = !memberId || !from || !to || to < from;
  // «Sostituisci» non c'entra con il togliere: con la gomma non si manda
  const submit = async () => { const outcome = await onApply({ memberId: Number(memberId), from, to, kind: kind === ERASER ? null : kind, overwrite: kind === ERASER ? false : overwrite }); if (outcome) setResult(outcome); };
  return <div className="abs-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="abs-modal" role="dialog" aria-modal="true" aria-labelledby="abs-range-title">
      <h3 id="abs-range-title">Inserisci un periodo</h3>
      <p className="abs-muted">Per le ferie lunghe: scegli la risorsa, le date e il tipo. Sabato, domenica e festività vengono saltati da soli.</p>
      <label>Risorsa<select value={memberId} onChange={e => setMemberId(e.target.value)}>{members.map(m => <option key={m.memberId} value={m.memberId}>{m.name}</option>)}</select></label>
      <div className="abs-two"><label>Dal<input type="date" value={from} onChange={e => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} /></label><label>Al<input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></label></div>
      <label>Tipo<select value={kind} onChange={e => setKind(e.target.value)}>{data.kinds.map(k => <option key={k.code} value={k.code}>{k.label} ({k.code})</option>)}<option value={ERASER}>Togli le assenze del periodo</option></select></label>
      {kind !== ERASER && <label className="abs-check"><input type="checkbox" checked={overwrite} onChange={e => setOverwrite(e.target.checked)} /> Sostituisci le assenze già presenti in questi giorni</label>}
      {to < from && <p role="alert" className="abs-error">La data di fine è prima di quella di inizio.</p>}
      {result && <p role="status" className="abs-ok">{result}</p>}
      <div className="abs-actions"><button type="button" className="abs-btn" onClick={onClose}>Chiudi</button><button type="button" className="abs-btn abs-primary" disabled={invalid || busy} onClick={submit}>{busy ? 'Salvo…' : kind === ERASER ? 'Togli' : 'Inserisci'}</button></div>
    </div>
  </div>;
}

function HolidaysDialog({ data, onClose, onAdd, onDelete }) {
  const [day, setDay] = useState(''); const [name, setName] = useState(''); const [error, setError] = useState('');
  const national = useMemo(() => { const custom = new Set(data.customHolidays.map(h => h.day)); const list = []; data.months.forEach(m => m.days.forEach(d => { const iso = isoDay(m.year, m.month, d.day); if (d.holiday && !custom.has(iso)) list.push({ day: iso, name: d.holiday }); })); return list; }, [data]);
  const add = async () => { setError(''); try { await onAdd(day, name); setDay(''); setName(''); } catch (e) { setError(e.message); } };
  const italian = iso => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
  return <div className="abs-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="abs-modal" role="dialog" aria-modal="true" aria-labelledby="abs-hol-title">
      <h3 id="abs-hol-title">Festività</h3>
      <p className="abs-muted">Le festività nazionali sono già contate. Qui aggiungi quelle in più (il patrono della sede, un ponte, una chiusura): in quei giorni non si lavora e non si inseriscono assenze.</p>
      <ul className="abs-holidays" aria-label="Festività aggiunte">{data.customHolidays.length === 0 && <li className="abs-muted">Nessuna festività aggiunta nel periodo.</li>}
        {data.customHolidays.map(h => <li key={h.id}><span><b>{italian(h.day)}</b> · {h.name}</span>{data.canEdit && <button type="button" className="abs-link" aria-label={`Togli la festività ${h.name} del ${italian(h.day)}`} onClick={() => onDelete(h.id)}>Togli</button>}</li>)}</ul>
      <details><summary>Festività nazionali del periodo ({national.length})</summary><ul className="abs-holidays abs-national">{national.map(h => <li key={h.day}><span><b>{italian(h.day)}</b> · {h.name}</span></li>)}</ul></details>
      {data.canEdit && <div className="abs-two abs-add"><label>Data<input type="date" value={day} onChange={e => setDay(e.target.value)} /></label><label>Nome<input type="text" maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Es. Santi Pietro e Paolo" /></label></div>}
      {error && <p role="alert" className="abs-error">{error}</p>}
      <div className="abs-actions"><button type="button" className="abs-btn" onClick={onClose}>Chiudi</button>{data.canEdit && <button type="button" className="abs-btn abs-primary" disabled={!day || !name.trim()} onClick={add}>Aggiungi</button>}</div>
    </div>
  </div>;
}

const monthId = month => `abs-month-${month.year}-${month.month}`;
const goToMonth = month => { const target = document.getElementById(monthId(month)); target?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); target?.focus?.({ preventScroll: true }); };

// Con piu' di un mese la pagina e' lunga: in cima c'e' il quadro dell'intero periodo (persone x mesi) e ogni mese porta alla sua griglia.
// Si puo' guardare le assenze (ferie, permessi, recuperi, patrono), i giorni lavorati (dall'import «Costo Team») o tutte e due: una persona, un mese, due numeri.
export const SUMMARY_VIEWS = [['absence', 'Assenze'], ['worked', 'Lavorati'], ['both', 'Entrambe']];
function PeriodSummary({ months }) {
  const people = useMemo(() => summarize(months), [months]);
  const [view, setView] = useState('absence');
  const short = month => `${MONTHS_IT[month.month - 1].slice(0, 3)} ${String(month.year).slice(2)}`;
  const both = view === 'both'; const keyOf = m => `${m.year}-${m.month}`;
  const total = (pick) => months.map(m => Math.round(people.reduce((n, p) => n + (pick(p, keyOf(m)) || 0), 0) * 100) / 100);
  const absenceOf = (p, k) => p.perMonth[k]; const workedOf = (p, k) => p.workedPerMonth[k];
  const sumAbsence = total(absenceOf); const sumWorked = total(workedOf);
  const sumOf = list => Math.round(list.reduce((n, v) => n + v, 0) * 100) / 100;
  const cell = (value, kind) => <>{value == null ? '' : kind === 'worked' ? days(value) : days(value)}</>;
  return <section className="abs-month abs-summary" aria-label="Riepilogo del periodo">
    <h3>Riepilogo del periodo <span className="abs-muted">· {months.length} mesi: {view === 'absence' ? 'giorni di assenza' : view === 'worked' ? 'giorni lavorati' : 'giorni di assenza e giorni lavorati'} per persona. Tocca un mese per andare alla sua griglia.</span></h3>
    <div role="group" aria-label="Cosa mostrare nel riepilogo" className="abs-sumviews">
      {SUMMARY_VIEWS.map(([id, label]) => <button key={id} type="button" className={`abs-chip${view === id ? ' is-on' : ''}`} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}
    </div>
    <div className="abs-scroll"><table className="abs-grid abs-sumtable" aria-label={`Riepilogo del periodo: ${SUMMARY_VIEWS.find(v => v[0] === view)[1]}`}>
      <thead>
        <tr><th scope="col" className="abs-name" rowSpan={both ? 2 : 1}>Risorsa</th>
          {months.map(m => <th key={keyOf(m)} scope="col" className="abs-sumhead" colSpan={both ? 2 : 1}><button type="button" className="abs-monthlink" aria-label={`Vai a ${m.label}`} onClick={() => goToMonth(m)}>{short(m)}</button></th>)}
          {both ? <th scope="colgroup" colSpan={2} className="abs-tot is-strong">Periodo</th> : <th scope="col" className="abs-tot is-strong">Totale</th>}</tr>
        {both && <tr>{months.map(m => <React.Fragment key={keyOf(m)}><th scope="col" className="abs-sub" title="Giorni di assenza">Ass.</th><th scope="col" className="abs-sub abs-worked" title="Giorni lavorati">Lav.</th></React.Fragment>)}<th scope="col" className="abs-sub" title="Giorni di assenza nel periodo">Ass.</th><th scope="col" className="abs-sub abs-worked" title="Giorni lavorati nel periodo">Lav.</th></tr>}
      </thead>
      <tbody>
        {people.length === 0 && <tr><td className="abs-empty" colSpan={months.length * (both ? 2 : 1) + (both ? 3 : 2)}>Nessuna risorsa nel periodo.</td></tr>}
        {people.map(person => <tr key={person.memberId}>
          <th scope="row" className="abs-name" title={person.name}>{person.name}</th>
          {months.map(m => { const k = keyOf(m); const a = person.perMonth[k]; const w = person.workedPerMonth[k]; return both
            ? <React.Fragment key={k}><td className={`abs-t${a ? ' has-days' : ''}`}>{cell(a, 'absence')}</td><td className={`abs-t abs-worked${w ? ' has-days' : ''}`}>{cell(w, 'worked')}</td></React.Fragment>
            : view === 'worked' ? <td key={k} className={`abs-t abs-worked${w ? ' has-days' : ''}`}>{cell(w, 'worked')}</td> : <td key={k} className={`abs-t${a ? ' has-days' : ''}`}>{cell(a, 'absence')}</td>; })}
          {both ? <><td className="abs-t is-strong">{days(person.assenze)}</td><td className="abs-t abs-worked is-strong">{days(person.worked)}</td></> : <td className={`abs-t is-strong${view === 'worked' ? ' abs-worked' : ''}`}>{days(view === 'worked' ? person.worked : person.assenze)}</td>}</tr>)}
      </tbody>
      {people.length > 0 && <tfoot><tr className="abs-sum-total"><th scope="row" className="abs-name">Totale</th>
        {months.map((m, i) => both
          ? <React.Fragment key={keyOf(m)}><td className="abs-t is-strong">{days(sumAbsence[i])}</td><td className="abs-t abs-worked is-strong">{days(sumWorked[i])}</td></React.Fragment>
          : <td key={keyOf(m)} className={`abs-t is-strong${view === 'worked' ? ' abs-worked' : ''}`}>{days(view === 'worked' ? sumWorked[i] : sumAbsence[i])}</td>)}
        {both ? <><td className="abs-t is-strong">{days(sumOf(sumAbsence))}</td><td className="abs-t abs-worked is-strong">{days(sumOf(sumWorked))}</td></> : <td className={`abs-t is-strong${view === 'worked' ? ' abs-worked' : ''}`}>{days(sumOf(view === 'worked' ? sumWorked : sumAbsence))}</td>}</tr></tfoot>}
    </table></div>
  </section>;
}

// La cella del costo del mese: giornate lavorate x COR. Vuota se il file «Costo Team» non ha giornate per quella risorsa e mese; «n.d.» se manca il COR.
function CostCell({ value }) {
  if (!value) return <td className="abs-t abs-cost" />;
  if (value.cost == null) return <td className="abs-t abs-cost" title={`${days(value.days)} giornate, ma la risorsa non ha il COR: costo non calcolato`}>n.d.</td>;
  return <td className="abs-t abs-cost is-strong" title={`${days(value.days)} giornate lavorate × COR`}>{euro.format(value.cost)}</td>;
}

// Un numero di giornate sempre scritto in cifre (anche zero): nel quadro dei totali un trattino non si legge come «nessuna giornata»
const plain = n => new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(Number(n) || 0);

// Dalle X dell'import ai giorni di LAVORO: si vede prima cosa cambierebbe (per chi e quanti giorni), poi si conferma. Vale per il contratto attivo e per le sole X, M e P create dall'import.
function ConvertDialog({ onClose, onDone, onUnauthorized }) {
  const [info, setInfo] = useState(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(null);
  useEffect(() => { let live = true; convertImportedDays(false).then(r => { if (live) setInfo(r); }).catch(e => { if (!live) return; if (e.message === '401') onUnauthorized?.(); else setError(e.message || 'Non riesco a controllare i giorni.'); }); return () => { live = false; }; }, []); // eslint-disable-line
  const apply = async () => { setBusy(true); setError(''); try { const r = await convertImportedDays(true); setDone(r); await onDone?.(r); } catch (e) { if (e.message === '401') onUnauthorized?.(); else setError(e.message || 'Conversione non riuscita.'); } finally { setBusy(false); } };
  const num = n => new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(Number(n) || 0);
  return <div className="abs-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <div className="abs-modal" role="dialog" aria-modal="true" aria-labelledby="abs-conv-title">
      <h3 id="abs-conv-title">Da X a giorni di lavoro</h3>
      <p>Nel contratto che stai guardando, le <b>X</b>, <b>M</b> e <b>P</b> messe dall&apos;import del foglio «Costo Team» diventano <b>L</b> (lavoro), <b>LM</b> (lavoro mattina) e <b>LP</b> (lavoro pomeriggio). Le X, M e P che hai inserito tu restano ferie e permessi.</p>
      {!info && !error && <p role="status" className="abs-muted">Controllo i giorni…</p>}
      {error && <p role="alert" className="abs-error">{error}</p>}
      {info && !done && (info.rows === 0
        ? <p role="status" className="abs-ok">Non c&apos;è niente da convertire: nessuna X, M o P creata dall&apos;import.{info.keptAsHoliday ? ` (${info.keptAsHoliday} giorni inseriti a mano restano ferie.)` : ''}</p>
        : <>
          <p role="status"><b>{info.rows}</b> giorni diventano giorni di lavoro, per <b>{num(info.days)}</b> giornate di lavoro in totale. {info.keptAsHoliday ? `${info.keptAsHoliday} giorni inseriti a mano restano ferie.` : ''}</p>
          <div className="abs-scroll"><table className="abs-grid abs-sumtable" aria-label="Giorni che cambiano"><thead><tr><th scope="col" className="abs-name">Risorsa</th><th scope="col">X → L</th><th scope="col">M → LM</th><th scope="col">P → LP</th><th scope="col">Giornate</th></tr></thead>
            <tbody>{info.people.map(p => <tr key={p.memberId}><th scope="row" className="abs-name" title={p.name}>{p.name}</th><td className="abs-t">{p.x || ''}</td><td className="abs-t">{p.m || ''}</td><td className="abs-t">{p.p || ''}</td><td className="abs-t is-strong">{num(p.days)}</td></tr>)}</tbody></table></div>
          <p className="abs-muted">Da quel momento questi giorni contano come lavoro: escono da «Ferie e perm.» e da «Disponibili», entrano in «Lavorati» e nel costo. Si può rifare quando vuoi: i giorni già convertiti non si toccano.</p></>)}
      {done && <p role="status" className="abs-ok">Fatto: {done.rows} giorni convertiti in giorni di lavoro ({num(done.days)} giornate).</p>}
      <div className="abs-actions"><button type="button" className="abs-btn" onClick={onClose} disabled={busy}>{done ? 'Chiudi' : 'Annulla'}</button>{info && info.rows > 0 && !done && <button type="button" className="abs-btn abs-primary" onClick={apply} disabled={busy}>{busy ? 'Converto…' : `Converti ${info.rows} giorni`}</button>}</div>
    </div>
  </div>;
}

// Tutti i giorni VUOTI del periodo che si sta guardando diventano L (lavoro): solo giorni lavorativi, solo per chi e' in organico quel giorno, mai sopra un giorno che ha gia' un tipo.
// Prima l'anteprima (giorni e costo, senza scrivere), poi la conferma.
const it = iso => iso.split('-').reverse().join('/');
function FillDialog({ from, to, label, onClose, onDone, onUnauthorized }) {
  const [info, setInfo] = useState(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(null);
  useEffect(() => { let live = true; fillWorkDays(from, to, false).then(r => { if (live) setInfo(r); }).catch(e => { if (!live) return; if (e.message === '401') onUnauthorized?.(); else setError(e.message || 'Non riesco a controllare i giorni.'); }); return () => { live = false; }; }, []); // eslint-disable-line
  const apply = async () => { setBusy(true); setError(''); try { const r = await fillWorkDays(from, to, true); setDone(r); await onDone?.(r); } catch (e) { if (e.message === '401') onUnauthorized?.(); else setError(e.message || 'Inserimento non riuscito.'); } finally { setBusy(false); } };
  const num = n => new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(Number(n) || 0);
  const result = done || info;
  return <div className="abs-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <div className="abs-modal" role="dialog" aria-modal="true" aria-labelledby="abs-fill-title">
      <h3 id="abs-fill-title">Riempi i giorni vuoti con L</h3>
      <p>Periodo: <b>{label}</b>. Ogni giorno lavorativo senza nessun tipo diventa <b>L</b> (lavoro), per ogni risorsa in organico quel giorno (tra Data Ingresso e Data Uscita). I giorni che hanno già un tipo (ferie, recuperi, lavoro) non cambiano; sabati, domeniche e festività restano vuoti.</p>
      {!info && !error && <p role="status" className="abs-muted">Controllo i giorni…</p>}
      {error && <p role="alert" className="abs-error">{error}</p>}
      {result && result.rows === 0 && <p role="status" className="abs-ok">Non c&apos;è niente da riempire: in questo periodo non ci sono giorni vuoti.</p>}
      {result && result.rows > 0 && !done && <p role="status"><b>{num(result.rows)}</b> giorni diventano L, per <b>{result.people.length}</b> risorse. Costo: <b>{euro.format(result.cost)}</b>.</p>}
      {result && result.rows > 0 && result.withoutCor.length > 0 && <p className="abs-muted">Senza COR (nessun costo calcolato): {result.withoutCor.join(', ')}.</p>}
      {result && result.rows > 0 && result.outsideOrganico > 0 && <p className="abs-muted">{num(result.outsideOrganico)} giorni restano vuoti perché la risorsa non era ancora in organico o era già uscita.</p>}
      {result && result.rows > 0 && !done && <div className="abs-scroll"><table className="abs-grid abs-sumtable" aria-label="Giorni che diventano L"><thead><tr><th scope="col" className="abs-name">Risorsa</th><th scope="col">Giorni L</th><th scope="col">Costo</th></tr></thead>
        <tbody>{result.people.map(p => <tr key={p.memberId}><th scope="row" className="abs-name" title={p.name}>{p.name}</th><td className="abs-t">{num(p.days)}</td><td className="abs-t is-strong">{p.cost == null ? 'n.d.' : euro.format(p.cost)}</td></tr>)}</tbody></table></div>}
      {done && done.rows > 0 && <p role="status" className="abs-ok">Fatto: {num(done.rows)} giorni segnati come L. Il costo si è aggiornato.</p>}
      <div className="abs-actions"><button type="button" className="abs-btn" onClick={onClose} disabled={busy}>{done ? 'Chiudi' : 'Annulla'}</button>{info && info.rows > 0 && !done && <button type="button" className="abs-btn abs-primary" onClick={apply} disabled={busy}>{busy ? 'Inserisco…' : `Inserisci ${num(info.rows)} giorni L`}</button>}</div>
    </div>
  </div>;
}

// Il quadro dei totali, subito sotto la barra del periodo: per ogni mese le giornate lavorate e il costo (giornate x COR) delle risorse che si vedono, e il totale del periodo.
// Lo vedono solo Admin e SuperAdmin (gli altri non ricevono i costi dal server).
function CostOverview({ overview, areas }) {
  if (!overview) return null;
  // Nessuna giornata di lavoro nel periodo (nel calendario non c'e' nessuna L, LM o LP per le risorse che si vedono): non un «0,00 €» che sembra un guasto, ma la spiegazione
  if (overview.days === 0 && overview.cost === 0) return <section className="abs-ov abs-ov-empty" aria-label="Totale del mese: giornate lavorate e costo"><strong>{overview.perMonth.length > 1 ? 'Totale del periodo' : `Totale ${overview.perMonth[0]?.month.label || ''}`}</strong> <span className="abs-ov-days">Nessuna giornata di lavoro nel calendario{areas.length ? ` per ${areas.join(', ')}` : ''}: il costo si calcola dai giorni di lavoro, L (giorno intero), LM e LP (mezza giornata), inseriti per ogni risorsa, per il suo COR.</span></section>;
  const many = overview.perMonth.length > 1;
  const short = m => `${MONTHS_IT[m.month - 1].slice(0, 3)} ${String(m.year).slice(2)}`;
  return <section className="abs-ov" aria-label="Totale del mese: giornate lavorate e costo">
    <div className="abs-ov-head">
      <strong>{many ? 'Totale del periodo' : `Totale ${overview.perMonth[0]?.month.label || ''}`}</strong>
      <span className="abs-ov-big" aria-label={`Costo totale ${euro.format(overview.cost)}`}>{euro.format(overview.cost)}</span>
      <span className="abs-ov-days">{plain(overview.days)} giornate lavorate</span>
      <span className="abs-muted abs-ov-scope">{overview.people} {overview.people === 1 ? 'risorsa' : 'risorse'}{areas.length ? ` · ${areas.join(', ')}` : ' · tutti gli ambiti'}{overview.withoutCor ? ` · ${overview.withoutCor} ${overview.withoutCor === 1 ? 'mese senza COR (costo non calcolato)' : 'mesi senza COR (costo non calcolato)'}` : ''}</span>
    </div>
    {many && <ul className="abs-ov-months" aria-label="Mese per mese">
      {overview.perMonth.map(m => <li key={m.key}><span className="abs-ov-m">{short(m.month)}</span><b>{euro.format(m.cost)}</b><small>{plain(m.days)} gg</small></li>)}
    </ul>}
  </section>;
}

function MonthGrid({ month, data, onCell, pending, closed, onToggle, collapsedGroups, onToggleGroup, forceOpen }) {
  const today = todayIn(month);
  const showCost = hasCosts(data);          // la colonna del costo la vede solo chi riceve i costi dal server (Admin e SuperAdmin)
  const extra = 1 + (showCost ? 1 : 0);     // «Lavorati» c'e' per tutti; il costo solo per chi lo riceve
  const myId = mineMemberId(data);
  const { mine, groups } = useMemo(() => groupRows(month.rows, myId), [month, myId]);
  // Una riga del calendario. La mia riga (se posso modificare solo quella) e' evidenziata; per il resto e' uguale alle altre.
  const renderRow = (row, isMine) => <tr key={row.memberId} className={isMine ? 'abs-row-mine' : undefined} aria-label={isMine ? `${row.name}: la tua riga` : undefined}>
            <th scope="row" className="abs-name" title={row.name}>{row.name}{isMine && <span className="abs-me-tag">tu</span>}</th>
            {month.days.map(d => {
              const code = row.cells[d.day]; const kind = code ? kindOf(data.kinds, code) : null; const off = d.weekend || d.holiday; const key = `${row.memberId}|${month.year}-${month.month}-${d.day}`;
              const style = kind ? { background: `#${kind.color}`, color: textColorFor(kind.color) } : undefined;
              const label = `${row.name}, ${longDay(month, d.day)}${kind ? `: ${kind.label}` : d.holiday ? `: ${d.holiday}` : off ? ': non lavorativo' : ''}`;
              const classes = `abs-c${off ? (d.holiday ? ' is-holiday' : ' is-weekend') : ''}${kind ? ' has-kind' : ''}${today === d.day ? ' is-todaycol' : ''}${pending === key ? ' is-pending' : ''}`;
              if (!canEditRow(data, row.memberId) || off) return <td key={d.day} className={classes} style={style} title={label}>{kind ? kind.code : d.holiday ? 'F' : ''}{kind || d.holiday ? <span className="abs-sr">{label}</span> : null}</td>;
              return <td key={d.day} className={classes} style={style}><button type="button" aria-label={label} title={label} disabled={!!pending} onClick={() => onCell(row, month, d.day, code)}>{kind ? kind.code : ''}</button></td>;
            })}
            <td className="abs-t">{days(row.totals.ferie)}</td><td className="abs-t">{days(row.totals.recuperi)}</td><td className="abs-t">{days(row.totals.patrono)}</td><td className="abs-t is-strong">{days(row.totals.available, { dash: false })}</td><td className="abs-t abs-worked" title="Giorni lavorati (dal foglio «Costo Team»): non sono ferie e non tolgono giorni disponibili">{days(row.totals.worked)}</td>{showCost && <CostCell value={costOf(data, row.memberId, month)} />}
          </tr>;
  return <section className="abs-month" id={monthId(month)} tabIndex={-1} aria-label={month.label}>
    <h3 className="abs-month-head"><button type="button" className="abs-month-toggle" aria-expanded={!closed} aria-controls={`${monthId(month)}-body`} onClick={() => onToggle(month)}><span aria-hidden="true" className="abs-chevron">{closed ? '▸' : '▾'}</span>{month.label}</button> <span className="abs-muted">· {month.workingDays} giorni lavorativi{month.rows.length ? ` · ${month.rows.length} ${month.rows.length === 1 ? 'risorsa' : 'risorse'}` : ''}</span></h3>
    {!closed && <div className="abs-scroll" id={`${monthId(month)}-body`}><table className="abs-grid">
      <thead>
        <tr><th rowSpan={2} className="abs-name">Risorsa</th>
          {month.days.map(d => <th key={d.day} scope="col" className={`abs-d${d.holiday ? ' is-holiday' : d.weekend ? ' is-weekend' : ''}${today === d.day ? ' is-today' : ''}`} title={d.holiday || undefined}>{d.day}</th>)}
          <th rowSpan={2} className="abs-tot" title="Giorni di ferie e permessi (mezze giornate = 0,5)">Ferie e perm.</th><th rowSpan={2} className="abs-tot" title="Recupero PIP e recupero ferie">Recuperi</th><th rowSpan={2} className="abs-tot" title="Santo Patrono">Patrono</th><th rowSpan={2} className="abs-tot is-strong" title="Giorni lavorativi meno le assenze">Disponibili</th><th rowSpan={2} className="abs-tot abs-worked" title="Giorni lavorati (dal foglio «Costo Team»): non sono ferie e non tolgono giorni disponibili">Lavorati</th>{showCost && <th rowSpan={2} className="abs-tot abs-cost" title="Costo del mese: giornate lavorate × COR della risorsa (dal foglio «Costo Team»). Lo vedono solo Admin e SuperAdmin.">Costo (gg × COR)</th>}</tr>
        <tr>{month.days.map(d => <th key={d.day} scope="col" className={`abs-w${d.holiday ? ' is-holiday' : d.weekend ? ' is-weekend' : ''}`} aria-hidden="true">{d.weekday}</th>)}</tr>
      </thead>
      <tbody>
        {month.rows.length === 0 && <tr><td className="abs-empty" colSpan={month.days.length + 5 + extra}>Nessuna risorsa attiva in questo mese.</td></tr>}
        {mine && <React.Fragment key="mine">
          <tr className="abs-group abs-group-mine"><th colSpan={month.days.length + 5 + extra} scope="colgroup">La mia riga</th></tr>
          {renderRow(mine, true)}
        </React.Fragment>}
        {groups.map(group => { const key = `${monthKey(month)}|${group.label}`; const shut = !forceOpen && collapsedGroups.has(key); const totals = groupTotals(group.rows); const full = month.days.length + 5 + extra;
          return <React.Fragment key={group.label}>
            <tr className="abs-group"><th colSpan={full} scope="colgroup"><button type="button" className="abs-group-toggle" aria-expanded={!shut} aria-label={`${group.label}: ${shut ? 'mostra' : 'nascondi'} le ${group.rows.length} ${group.rows.length === 1 ? 'risorsa' : 'risorse'}`} onClick={() => onToggleGroup(key)}><span aria-hidden="true" className="abs-chevron">{shut ? '▸' : '▾'}</span>{group.label}</button><span className="abs-group-count">{group.rows.length} {group.rows.length === 1 ? 'risorsa' : 'risorse'}</span></th></tr>
            {!shut && group.rows.map(row => renderRow(row, false))}
            {!shut && group.rows.length > 1 && <tr className="abs-group-total"><th scope="row" className="abs-name">Totale {group.label}</th><td colSpan={month.days.length} className="abs-gt-fill" /><td className="abs-t">{days(totals.ferie)}</td><td className="abs-t">{days(totals.recuperi)}</td><td className="abs-t">{days(totals.patrono)}</td><td className="abs-t is-strong">{days(totals.available, { dash: false })}</td><td className="abs-t abs-worked">{days(totals.worked)}</td>{showCost && <td className="abs-t abs-cost" />}</tr>}
          </React.Fragment>; })}
      </tbody>
    </table></div>}
  </section>;
}

export default function AbsencesPanel({ ambienteId, members, onUnauthorized, onMembersChanged }) {
  const preset = () => PRESETS[0].build(new Date());
  const [period, setPeriod] = useState(preset); const [periodNote, setPeriodNote] = useState('');
  const [data, setData] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const [brush, setBrush] = useState('X'); const [pending, setPending] = useState(''); const [busy, setBusy] = useState('');
  const [dialog, setDialog] = useState(null); const requestId = useRef(0);
  const dates = useMemo(() => periodDates(period.from, period.to), [period]);
  const [areas, setAreas] = useState([]);       // gli ambiti scelti: nessuno = tutti
  const [search, setSearch] = useState('');      // la ricerca per nome: vuota = tutti
  const [closedMonths, setClosedMonths] = useState(() => new Set());           // i mesi chiusi con un clic sul titolo
  const [closedGroups, setClosedGroups] = useState(() => new Set());           // i gruppi (ambiti) chiusi: «aaaa-mm|ambito»

  const load = useCallback(async (quiet = false) => {
    const id = ++requestId.current; if (!quiet) setLoading(true);
    try { const result = await getAbsences(dates.from, dates.to); if (id === requestId.current) { setData(result); setError(''); } }
    catch (e) { if (e.message === '401') onUnauthorized?.(); else if (id === requestId.current) setError(e.message); }
    finally { if (id === requestId.current) setLoading(false); }
  }, [dates.from, dates.to, onUnauthorized]);
  useEffect(() => { load(); }, [load, ambienteId]);

  const change = (from, to, note = '') => { setPeriod({ from, to }); setPeriodNote(note); };
  const shift = delta => { const span = monthsBetween(period.from, period.to); setPeriod({ from: addMonths(period.from, delta * span), to: addMonths(period.to, delta * span) }); setPeriodNote(''); };
  const presetActive = id => { const built = PRESETS.find(p => p.id === id).build(new Date()); return built.from.year === period.from.year && built.from.month === period.from.month && built.to.year === period.to.year && built.to.month === period.to.month; };

  const guard = async action => { setError(''); setMessage(''); try { return await action(); } catch (e) { if (e.message === '401') onUnauthorized?.(); else setError(e.message); return null; } };
  // Il server ha scritto la Data Ingresso di qualcuno (primo giorno di lavoro): la tabella Risorse si aggiorna da sola.
  const entryDatesChanged = result => { if (result && result.entryDatesSet > 0) onMembersChanged?.(); };
  const onCell = async (row, month, day, current) => {
    const iso = isoDay(month.year, month.month, day); const target = brush === ERASER || current === brush ? null : brush;
    setPending(`${row.memberId}|${month.year}-${month.month}-${day}`);
    await guard(async () => { const saved = await setAbsenceDay(row.memberId, iso, target); await load(true); entryDatesChanged(saved); });
    setPending('');
  };
  const applyRange = async ({ memberId, from, to, kind, overwrite }) => {
    setBusy('range');
    const result = await guard(() => setAbsenceRange(memberId, from, to, kind, overwrite));
    setBusy('');
    if (!result) return '';
    await load(true); entryDatesChanged(result);
    const parts = kind ? [`${result.set} ${result.set === 1 ? 'giorno inserito' : 'giorni inseriti'}`] : [`${result.removed} ${result.removed === 1 ? 'giorno tolto' : 'giorni tolti'}`];
    if (result.keptExisting) parts.push(`${result.keptExisting} già presenti lasciati come erano`);
    if (result.skippedNonWorking) parts.push(`${result.skippedNonWorking} saltati (fine settimana o festività)`);
    return `${parts.join(' · ')}.`;
  };
  const exportExcel = async () => { setBusy('excel'); await guard(async () => { await downloadAbsencesExcel(dates.from, dates.to); setMessage('Excel scaricato.'); }); setBusy(''); };
  const exportPdf = async () => {
    setBusy('pdf');
    await guard(async () => { const { downloadAbsencesPdf } = await import('./absencePdf'); await downloadAbsencesPdf(data); setMessage('PDF scaricato.'); });
    setBusy('');
  };

  // Gli ambiti del periodo e le righe da mostrare. Una scelta che non esiste piu' (si e' cambiato mese) si lascia cadere; con nessuna scelta si vede tutto.
  const allAreas = useMemo(() => areasOf(data?.months), [data]);
  const chosenAreas = useMemo(() => validAreas(areas, data?.months), [areas, data]);
  const shownMonths = useMemo(() => monthsForName(monthsForAreas(data?.months, chosenAreas), search), [data, chosenAreas, search]);
  const searching = search.trim() !== '';
  const overview = useMemo(() => costOverview(data, shownMonths), [data, shownMonths]);
  // Chi puo' modificare solo la propria riga trova nel periodo soltanto se stesso; Admin e SuperAdmin tutte le risorse.
  const peopleForRange = useMemo(() => (members || []).filter(m => canEditRow(data, m.id) && (chosenAreas.length === 0 || chosenAreas.includes((m.ambito || '').trim() || 'Senza ambito'))).map(m => ({ memberId: m.id, name: m.risorsa })).sort((a, b) => a.name.localeCompare(b.name, 'it')), [members, data, chosenAreas]);
  const canEdit = !!data?.canEdit;                       // Admin e SuperAdmin: tutte le righe e tutti gli strumenti
  const canPaint = hasEditableRows(data);                // anche chi puo' modificare solo la propria riga ha bisogno della legenda con il tipo da inserire
  const myNote = !canEdit && data?.me && data.me.status !== 'ok' ? MY_LINK_NOTE[data.me.status] : '';
  const brushKind = brush === ERASER ? null : kindOf(data?.kinds, brush);
  const kpis = useMemo(() => (data ? periodKpis(shownMonths) : null), [data, shownMonths]);
  const today = useMemo(() => (data ? todayStatus(shownMonths, data.kinds) : null), [data, shownMonths]);
  const toggleMonth = month => setClosedMonths(prev => { const next = new Set(prev); const key = monthKey(month); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const toggleGroup = key => setClosedGroups(prev => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const allClosed = shownMonths.length > 0 && shownMonths.every(m => closedMonths.has(monthKey(m)));
  const setAllMonths = close => setClosedMonths(close ? new Set(shownMonths.map(monthKey)) : new Set());
  const goToday = () => { const c = currentMonth(); change(c, c); };

  return <div className="abs">
    <div className="abs-bar">
      <div className="abs-presets" role="group" aria-label="Periodo">
        {PRESETS.map(p => <button key={p.id} type="button" className={`abs-chip${presetActive(p.id) ? ' is-on' : ''}`} aria-pressed={presetActive(p.id)} onClick={() => change(...Object.values(p.build(new Date())))}>{p.label}</button>)}
      </div>
      <div className="abs-nav"><button type="button" className="abs-btn" aria-label="Periodo precedente" onClick={() => shift(-1)}>‹</button><PeriodPicker from={period.from} to={period.to} onChange={change} /><button type="button" className="abs-btn" aria-label="Periodo successivo" onClick={() => shift(1)}>›</button></div>
      {data && allAreas.length > 0 && <div className="abs-areas" role="group" aria-label="Ambiti">
        <span className="abs-areas-label">Ambiti</span>
        <ColumnFilter ariaLabel="ambiti" placeholder="Tutti gli ambiti" options={allAreas} selected={chosenAreas} onChange={setAreas} />
        {chosenAreas.length > 0 && <button type="button" className="abs-link" onClick={() => setAreas([])}>Tutti</button>}
      </div>}
      <div className="abs-tools">
        <label className="abs-search"><span className="abs-sr">Cerca una risorsa</span><input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cerca una risorsa…" aria-label="Cerca una risorsa" autoComplete="off" />{searching && <button type="button" className="abs-search-clear" aria-label="Cancella la ricerca" onClick={() => setSearch('')}>×</button>}</label>
        {canPaint && <ToolMenu label="Inserisci" icon="＋" items={[
          { id: 'range', label: 'Inserisci un periodo', hint: 'Ferie lunghe di una risorsa', disabled: !peopleForRange.length, onSelect: () => setDialog('range') },
          ...(canEdit ? [{ id: 'fill', label: 'Riempi con L', hint: 'Tutti i giorni vuoti del periodo diventano lavoro', onSelect: () => setDialog('fill') }] : []),
        ]} />}
        {canEdit && <ToolMenu label="Importa e converti" icon="⬆" items={[
          { id: 'import', label: 'Importa dal file Ferie', hint: 'File Excel delle ferie', onSelect: () => setDialog('import') },
          { id: 'convert', label: 'X → L', hint: 'Trasforma le X dell\'import «Costo Team» in lavoro', onSelect: () => setDialog('convert') },
        ]} />}
        <button type="button" className="abs-btn" onClick={() => setDialog('holidays')}>Festività</button>
        <ToolMenu label="Esporta" icon="⬇" items={[
          { id: 'excel', label: 'Excel', hint: 'Il periodo, da condividere', disabled: !!busy || !data, busy: busy === 'excel', onSelect: exportExcel },
          { id: 'pdf', label: 'PDF', hint: 'Il periodo, da stampare', disabled: !!busy || !data, busy: busy === 'pdf', onSelect: exportPdf },
        ]} />
      </div>
    </div>
    {data && <div className="abs-top"><KpiCards kpis={kpis} /><TodayCard status={today} onGoToday={goToday} /></div>}
    <CostOverview overview={overview} areas={chosenAreas} />
    {periodNote && <p role="status" className="abs-note">{periodNote}</p>}
    {error && <p role="alert" className="abs-error">{error}</p>}
    {message && <p role="status" className="abs-ok">{message}</p>}

    {data && <div className="abs-legend" aria-label="Legenda e pennello">
      <span className="abs-legend-title">{canPaint ? 'Cosa inserisco con un clic' : 'Legenda'}</span>
      {data.kinds.map(k => canPaint
        ? <button key={k.code} type="button" className={`abs-kind${brush === k.code ? ' is-on' : ''}`} aria-pressed={brush === k.code} onClick={() => setBrush(k.code)}><i style={{ background: `#${k.color}`, color: textColorFor(k.color) }}>{k.code}</i>{k.label}</button>
        : <span key={k.code} className="abs-kind is-static"><i style={{ background: `#${k.color}`, color: textColorFor(k.color) }}>{k.code}</i>{k.label}</span>)}
      {canPaint && <button type="button" className={`abs-kind${brush === ERASER ? ' is-on' : ''}`} aria-pressed={brush === ERASER} onClick={() => setBrush(ERASER)}><i className="abs-eraser">⌫</i>Gomma</button>}
      <span className="abs-kind is-static"><i className="abs-holi">F</i>Festività</span><span className="abs-kind is-static"><i className="abs-wk" />Fine settimana</span>
      {canPaint && <span className="abs-hint" role="note">{brushKind ? `Un clic su un giorno inserisce «${brushKind.label}»; un secondo clic sullo stesso tipo lo toglie.` : 'Un clic su un giorno toglie l’assenza.'} Mattina e pomeriggio contano mezza giornata.</span>}
    </div>}

    {data && !canEdit && data.me?.status === 'ok' && <p role="status" className="abs-ok abs-mine">Sei <b>{data.me.name}</b>: puoi inserire e togliere le tue ferie e i tuoi permessi nella tua riga. Le altre righe sono in sola lettura.</p>}
    {myNote && <p role="note" className="abs-note abs-mine">{myNote}</p>}
    {loading && !data && <p className="abs-muted" role="status">Caricamento delle presenze…</p>}
    {data && shownMonths.length > 1 && <PeriodSummary months={shownMonths} />}
    {data && shownMonths.length > 1 && <div className="abs-monthbar"><button type="button" className="abs-link abs-link-blue" onClick={() => setAllMonths(!allClosed)}>{allClosed ? 'Apri tutti i mesi' : 'Chiudi tutti i mesi'}</button></div>}
    {data && searching && <p role="status" className="abs-note abs-search-note">{kpis.people === 0 ? `Nessuna risorsa corrisponde a «${search.trim()}».` : `Ricerca «${search.trim()}»: ${kpis.people} ${kpis.people === 1 ? 'risorsa' : 'risorse'}.`}<button type="button" className="abs-link abs-link-blue" onClick={() => setSearch('')}>Mostra tutte</button></p>}
    {data && shownMonths.map(month => <MonthGrid key={`${month.year}-${month.month}`} month={month} data={data} onCell={onCell} pending={pending} closed={closedMonths.has(monthKey(month))} onToggle={toggleMonth} collapsedGroups={closedGroups} onToggleGroup={toggleGroup} forceOpen={searching} />)}
    {data && <p className="abs-muted abs-foot">I totali contano solo i giorni lavorativi: un’assenza scritta su un sabato, una domenica o una festività non toglie nulla. Periodo massimo {MAX_MONTHS} mesi.</p>}

    {dialog === 'range' && data && <RangeDialog data={data} members={peopleForRange} busy={busy === 'range'} onClose={() => setDialog(null)} onApply={applyRange} />}
    {dialog === 'holidays' && data && <HolidaysDialog data={data} onClose={() => setDialog(null)} onAdd={async (day, name) => { await addTeamHoliday(day, name); await load(true); }} onDelete={async id => { await guard(async () => { await deleteTeamHoliday(id); await load(true); }); }} />}
    {dialog === 'fill' && data && <FillDialog from={dates.from} to={dates.to} label={`${it(dates.from)} → ${it(dates.to)}`} onClose={() => setDialog(null)} onDone={async () => { await load(true); }} onUnauthorized={onUnauthorized} />}
    {dialog === 'convert' && data && <ConvertDialog onClose={() => setDialog(null)} onDone={async result => { await load(true); entryDatesChanged(result); }} onUnauthorized={onUnauthorized} />}
    {dialog === 'import' && data && <AbsenceImportDialog members={members || []} onClose={() => setDialog(null)} onDone={async () => { await load(true); }} onUnauthorized={onUnauthorized} />}
  </div>;
}
