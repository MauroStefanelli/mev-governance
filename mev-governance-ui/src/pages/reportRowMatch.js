// A quale MEV dell'app corrisponde una riga del file Excel dell'avanzamento. Lo stesso GoTo puo' stare su PIU' sistemi (143247 su SP1, ILP, SORTING CONTROLLER, IPER_IPERSUITE):
// in quel caso il GoTo da solo NON basta e si guarda il Sistema, poi il titolo. Se non si riesce a decidere NON si sceglie a caso: la riga e' «ambigua» e viene segnalata.
//
// Ordine: 1) ID_MEV  2) GoTo (se un solo MEV ce l'ha; altrimenti Sistema, poi titolo)  3) titolo  4) Sistema da solo (se un solo MEV su quel sistema).
// Restituisce { id, method } oppure { ambiguous: [id...], reason } oppure null.

export const normText = s => String(s || '').trim().toLowerCase().replace(/[^A-Za-z0-9\u00C0-\u017F\s]/g, ' ').replace(/\s+/g, ' ').trim();
// Un sistema scritto «IPER/IPERSUITE», «iper ipersuite» o «IPER_IPERSUITE» e' lo stesso: si confrontano le parole, senza punteggiatura e maiuscole.
export const systemKey = s => normText(String(s || '').replace(/_/g, ' '));

export function buildIndex(mevRows) {
  const rows = (mevRows || []).map(r => ({ id: String(r.id), excelId: r.excelId != null ? String(r.excelId).trim() : '', goTo: String(r.goTo || '').trim().toUpperCase(), system: systemKey(r.applicativo), title: normText(r.descrizione || r.goTo || '') }));
  const byId = new Map(); rows.forEach(r => { byId.set(r.id, r.id); if (r.excelId) byId.set(r.excelId, r.id); });
  const byGoTo = new Map(); rows.forEach(r => { if (r.goTo) { if (!byGoTo.has(r.goTo)) byGoTo.set(r.goTo, []); byGoTo.get(r.goTo).push(r); } });
  const bySystem = new Map(); rows.forEach(r => { if (r.system) { if (!bySystem.has(r.system)) bySystem.set(r.system, []); bySystem.get(r.system).push(r); } });
  return { rows, byId, byGoTo, bySystem };
}

const ids = list => [...new Set(list.map(r => r.id))];
const sameTitle = (a, b) => a === b || (a.length >= 10 && b.length >= 10 && (a.includes(b) || b.includes(a)));
// Tra piu' candidati ne resta uno solo? Restituisce quel candidato, oppure null (nessuno o ancora piu' d'uno).
const only = list => { const unique = ids(list); return unique.length === 1 ? list.find(r => r.id === unique[0]) : null; };

export function resolveRow(index, { idMev, goTo, title, system }, used = new Set()) {
  const free = list => list.filter(r => !used.has(r.id));
  // 1) ID_MEV: e' l'identita' della riga, vince su tutto
  if (idMev) {
    const raw = String(idMev).trim(); const asNum = parseFloat(raw);
    const keys = [raw, !isNaN(asNum) ? String(Math.round(asNum)) : null].filter(Boolean);
    for (const key of keys) if (index.byId.has(key)) return { id: index.byId.get(key), method: 'id_mev' };
  }
  const goToKey = String(goTo || '').trim().toUpperCase(); const titleKey = normText(title); const systemKeyed = systemKey(system);
  const sameGoTo = goToKey ? (index.byGoTo.get(goToKey) || []) : [];

  // 2) GoTo
  if (sameGoTo.length === 1) return { id: sameGoTo[0].id, method: 'goto' };
  if (sameGoTo.length > 1) {
    // lo stesso GoTo su piu' MEV: serve un secondo dato. Prima il SISTEMA della riga, poi il titolo.
    let candidates = free(sameGoTo);
    if (systemKeyed) {
      const bySys = candidates.filter(r => r.system === systemKeyed);
      if (bySys.length === 1) return { id: bySys[0].id, method: 'goto+sistema' };
      if (bySys.length > 1) candidates = bySys;           // piu' MEV con lo stesso GoTo E lo stesso sistema: si decide col titolo; senza titolo si procede in ordine (vedi sotto)
    }
    if (titleKey) {
      const byTitle = candidates.filter(r => sameTitle(r.title, titleKey));
      if (byTitle.length === 1) return { id: byTitle[0].id, method: 'goto+titolo' };
      if (byTitle.length > 1 && systemKeyed) { const both = byTitle.filter(r => r.system === systemKeyed); if (both.length === 1) return { id: both[0].id, method: 'goto+sistema+titolo' }; }
      if (byTitle.length > 1) candidates = byTitle;
    }
    // ancora piu' candidati (o nessuno): non si indovina. Se i candidati liberi sono ESATTAMENTE uno, e' quello (gli altri sono gia' stati usati da altre righe del file).
    const left = free(sameGoTo);
    // senza nessun dato (ne' sistema ne' titolo) resta una sola MEV libera: e' quella. Con un sistema che non combacia NON si indovina.
    if (left.length === 1 && !systemKeyed && !titleKey) return { id: left[0].id, method: 'goto-ultimo-libero' };
    // stesso GoTo E stesso sistema su piu' MEV, e il file non le distingue col titolo: le righe del file si assegnano in ORDINE alle MEV ancora libere (una MEV per riga, mai la stessa due volte)
    if (systemKeyed) { const sameSystemFree = left.filter(r => r.system === systemKeyed); if (sameSystemFree.length >= 1) return { id: sameSystemFree[0].id, method: 'goto+sistema-in-ordine' }; }
    return { ambiguous: ids(sameGoTo), reason: systemKeyed ? 'sistema-non-trovato' : 'manca-sistema' };
  }

  // 3) Titolo (come prima: esatto, poi contenuto, minimo 10 caratteri)
  if (titleKey) {
    const exact = index.rows.filter(r => r.title === titleKey); const one = only(exact); if (one) return { id: one.id, method: 'titolo-esatto' };
    if (exact.length > 1) {
      const bySys = systemKeyed ? exact.filter(r => r.system === systemKeyed) : []; if (bySys.length === 1) return { id: bySys[0].id, method: 'titolo+sistema' };
      return { ambiguous: ids(exact), reason: 'titolo-ripetuto' };
    }
    const partial = index.rows.filter(r => r.title.length >= 10 && (titleKey.includes(r.title) || r.title.includes(titleKey)));
    const part = only(partial); if (part) return { id: part.id, method: 'titolo-parziale' };
    if (partial.length > 1) { const bySys = systemKeyed ? partial.filter(r => r.system === systemKeyed) : []; if (bySys.length === 1) return { id: bySys[0].id, method: 'titolo+sistema' }; return { ambiguous: ids(partial), reason: 'titolo-ripetuto' }; }
  }

  // 4) Sistema da solo: solo se quel sistema ha una sola MEV (come prima)
  if (systemKeyed) {
    const list = index.bySystem.get(systemKeyed) || [];
    if (list.length === 1) return { id: list[0].id, method: 'sistemi-unico' };
    if (list.length > 1 && goToKey) {
      const g = normText(goToKey); const hit = list.filter(r => normText(r.goTo).includes(g) || g.includes(normText(r.goTo))); const one = only(hit); if (one) return { id: one.id, method: 'sistemi+goto' };
    }
  }
  return null;
}
