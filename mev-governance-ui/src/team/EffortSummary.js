import React, { useEffect, useState } from 'react';
import { summarizeYear, monthLabel, monthCost, effortsOf, yearsOf } from './effortModel';
import { euro } from '../utils';

const cell = { padding: '6px 8px', fontSize: 12, borderBottom: '1px solid #f1f5f9', whiteSpace: 'nowrap', textAlign: 'right' };
const head = { ...cell, fontWeight: 700, color: '#64748b', background: '#f8fafc', position: 'sticky', top: 0, textTransform: 'uppercase', fontSize: 11 };
const days = n => (n ? new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(n) : '');

// Riepilogo delle giornate e del costo (giornate x COR) per anno, una riga per risorsa. Si vede solo se il file «Costo Team» e' stato importato.
export function EffortSummary({ members, efforts }) {
  const years = yearsOf(efforts); const [year, setYear] = useState(''); const [mode, setMode] = useState('days');
  useEffect(() => { if (years.length && !years.includes(year)) setYear(years.includes(String(new Date().getFullYear())) ? String(new Date().getFullYear()) : years[0]); }, [years.join(','), year]); // eslint-disable-line
  if (!years.length) return null;
  const data = summarizeYear(members, efforts, year || years[0]);
  const money = n => (n ? euro.format(n) : '');
  return (
    <section aria-label="Giornate e costo per mese" style={{ background: '#fff', borderRadius: 16, border: '1px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.05)', marginBottom: 24 }}>
      <div style={{ padding: '14px 20px', borderBottom: '1px solid #f1f5f9', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        <div><strong style={{ fontSize: 15 }}>Giornate e costo per mese</strong><div style={{ fontSize: 12, color: '#64748b' }}>Dal foglio «Costo Team». Il costo è giornate × COR della risorsa. Le righe seguono i filtri della tabella.</div></div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <label style={{ fontSize: 12, fontWeight: 600 }}>Anno <select aria-label="Anno" value={year} onChange={e => setYear(e.target.value)} style={{ marginLeft: 4, padding: '4px 8px', borderRadius: 8, border: '1px solid #e2e8f0' }}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>
          <div role="group" aria-label="Cosa mostrare" style={{ display: 'inline-flex', border: '1px solid #e2e8f0', borderRadius: 8, overflow: 'hidden' }}>
            {[['days', 'Giornate'], ['cost', 'Costo']].map(([id, label]) => <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)} style={{ padding: '5px 12px', border: 0, fontSize: 12, fontWeight: 600, cursor: 'pointer', background: mode === id ? '#2563eb' : '#fff', color: mode === id ? '#fff' : '#334155' }}>{label}</button>)}
          </div>
        </div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }} aria-label={`Giornate e costo ${data.year}`}>
          <thead><tr><th style={{ ...head, textAlign: 'left' }}>Risorsa</th><th style={{ ...head, textAlign: 'left' }}>Ambito</th>{data.months.map(m => <th key={m} style={head}>{monthLabel(m).split(' ')[0]}</th>)}<th style={head}>Totale {data.year}</th></tr></thead>
          <tbody>
            {data.rows.length === 0 && <tr><td colSpan={data.months.length + 3} style={{ ...cell, textAlign: 'center', color: '#94a3b8', padding: 24 }}>Nessuna giornata nel {data.year} per le risorse in tabella.</td></tr>}
            {data.rows.map(r => (
              <tr key={r.member.id}>
                <td style={{ ...cell, textAlign: 'left', fontWeight: 600 }}>{r.member.risorsa}</td><td style={{ ...cell, textAlign: 'left', color: '#64748b' }}>{r.member.ambito || ''}</td>
                {data.months.map(m => <td key={m} style={cell}>{mode === 'days' ? days(r.days[m]) : money(r.cost[m])}</td>)}
                <td style={{ ...cell, fontWeight: 700 }}>{mode === 'days' ? days(r.sumDays) : money(r.sumCost)}</td>
              </tr>
            ))}
          </tbody>
          {data.rows.length > 0 && <tfoot><tr><td style={{ ...cell, textAlign: 'left', fontWeight: 800 }} colSpan={2}>Totale</td>{data.months.map(m => <td key={m} style={{ ...cell, fontWeight: 800 }}>{mode === 'days' ? days(data.totals.days[m]) : money(data.totals.cost[m])}</td>)}<td style={{ ...cell, fontWeight: 800 }}>{mode === 'days' ? days(data.totals.allDays) : money(data.totals.allCost)}</td></tr></tfoot>}
        </table>
      </div>
      {data.withoutCor > 0 && <p role="note" style={{ margin: 0, padding: '8px 20px 14px', fontSize: 12, color: '#b45309' }}>{data.withoutCor} {data.withoutCor === 1 ? 'mese ha' : 'mesi hanno'} giornate ma la risorsa non ha il COR: il costo di {data.withoutCor === 1 ? 'quel mese non è calcolato' : 'quei mesi non è calcolato'}.</p>}
    </section>
  );
}

// Nella scheda della risorsa: le giornate di ogni mese e il costo, per anno.
export function MemberEfforts({ member, efforts }) {
  const mine = effortsOf(efforts, member?.id); const keys = Object.keys(mine).sort(); if (!keys.length) return null;
  const years = [...new Set(keys.map(k => k.slice(0, 4)))];
  const totalDays = keys.reduce((n, k) => n + mine[k], 0); const costs = keys.map(k => monthCost(mine[k], member.cor));
  const totalCost = costs.reduce((n, c) => n + (c || 0), 0);
  return (
    <section aria-labelledby="effort-title" style={{ marginTop: 18, border: '1px solid #e5e7eb', borderRadius: 10, padding: '12px 14px', background: '#fafafa' }}>
      <h4 id="effort-title" style={{ margin: '0 0 8px', fontSize: 12, fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Giornate per mese ({days(totalDays)} gg{totalCost > 0 ? ` · ${euro.format(totalCost)}` : ''})</h4>
      {years.map(y => (
        <div key={y} style={{ overflowX: 'auto', marginBottom: 6 }}>
          <table aria-label={`Giornate ${y}`} style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr><th style={{ ...head, textAlign: 'left' }}>{y}</th>{Array.from({ length: 12 }, (_, i) => <th key={i} style={head}>{monthLabel(`${y}-${String(i + 1).padStart(2, '0')}`).split(' ')[0]}</th>)}</tr></thead>
            <tbody>
              <tr><td style={{ ...cell, textAlign: 'left', fontWeight: 600 }}>Giornate</td>{Array.from({ length: 12 }, (_, i) => <td key={i} style={cell}>{days(mine[`${y}-${String(i + 1).padStart(2, '0')}`])}</td>)}</tr>
              <tr><td style={{ ...cell, textAlign: 'left', fontWeight: 600 }}>Costo</td>{Array.from({ length: 12 }, (_, i) => { const c = monthCost(mine[`${y}-${String(i + 1).padStart(2, '0')}`], member.cor); return <td key={i} style={cell}>{c ? euro.format(c) : ''}</td>; })}</tr>
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}
