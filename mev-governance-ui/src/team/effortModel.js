// Giornate impegnate e costo del team, mese per mese. Il costo non si salva: e' sempre giornate x COR della risorsa (cosi' non dipende da formule rotte del file).
// Le funzioni non conoscono lo schermo, cosi' si provano da sole.

const round2 = n => Math.round(n * 100) / 100;
export const monthLabel = key => { const [y, m] = String(key).split('-'); const names = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']; return `${names[(+m || 1) - 1]} ${y}`; };

// Il costo di una risorsa in un mese: giornate x COR. Senza COR il costo non c'e' (non si inventa 0).
export const monthCost = (days, cor) => { const d = Number(days); const c = Number(cor); return Number.isFinite(d) && Number.isFinite(c) && c > 0 ? round2(d * c) : null; };

// Le giornate di una risorsa: { 'YYYY-MM': giorni }
export const effortsOf = (efforts, memberId) => { const out = {}; (efforts || []).forEach(e => { if (e.memberId === memberId) out[e.month] = Number(e.days) || 0; }); return out; };

// Il riepilogo di un anno: una riga per risorsa (giornate e costo per mese e totale), piu' i totali dell'anno. «members»: le risorse da considerare (gia' filtrate).
export function summarizeYear(members, efforts, year) {
  const byMember = new Map(); (efforts || []).forEach(e => { if (String(e.month).startsWith(`${year}-`)) { if (!byMember.has(e.memberId)) byMember.set(e.memberId, {}); byMember.get(e.memberId)[e.month] = Number(e.days) || 0; } });
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const rows = []; const totals = { days: Object.fromEntries(months.map(m => [m, 0])), cost: Object.fromEntries(months.map(m => [m, 0])), allDays: 0, allCost: 0 };
  let withoutCor = 0;
  (members || []).forEach(member => {
    const days = byMember.get(member.id); if (!days) return;
    const cost = {}; let sumDays = 0; let sumCost = 0;
    months.forEach(m => { if (days[m] === undefined) return; sumDays += days[m]; totals.days[m] += days[m]; const c = monthCost(days[m], member.cor); if (c == null) { withoutCor += 1; return; } cost[m] = c; sumCost += c; totals.cost[m] += c; });
    totals.allDays += sumDays; totals.allCost += sumCost;
    rows.push({ member, days, cost, sumDays: round2(sumDays), sumCost: round2(sumCost) });
  });
  months.forEach(m => { totals.days[m] = round2(totals.days[m]); totals.cost[m] = round2(totals.cost[m]); });
  totals.allDays = round2(totals.allDays); totals.allCost = round2(totals.allCost);
  return { year, months, rows, totals, withoutCor };
}

// Gli anni per cui ci sono giornate, in ordine
export const yearsOf = efforts => [...new Set((efforts || []).map(e => String(e.month).slice(0, 4)))].filter(y => /^\d{4}$/.test(y)).sort();
