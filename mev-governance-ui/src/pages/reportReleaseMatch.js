// Il nome di una release puo' essere scritto in modi leggermente diversi: «R.27.01» nell'app, «R.27_01» nel file Excel.
// Due nomi sono la STESSA release se hanno gli stessi pezzi nello stesso ordine, qualunque sia il separatore (punto, trattino basso, trattino, spazio) e la maiuscola.
// Non si tolgono zeri e non si indovina nulla: «R.27.01» e «R.27.1» o «R.27.10» restano release diverse; «R.27.01_EXTRA» non e' «R.27.01».
export const releaseParts = name => String(name ?? '').normalize('NFKC').trim().toLowerCase().split(/[\s._\-–—/\\]+/).filter(Boolean);
export const sameRelease = (a, b) => { const x = releaseParts(a); const y = releaseParts(b); return x.length > 0 && x.length === y.length && x.every((part, i) => part === y[i]); };

// Il nome di foglio che contiene la release come sequenza di pezzi interi («Report R.27_01», «R.27.01_EXTRA» contengono R.27.01; «R.27.10» no).
const containsRelease = (sheet, release) => {
  const parts = releaseParts(release); const all = releaseParts(sheet);
  if (!parts.length) return false;
  for (let i = 0; i + parts.length <= all.length; i++) if (parts.every((part, j) => all[i + j] === part)) return true;
  return false;
};

// Il foglio del file che corrisponde alla release scelta. In ordine: il nome identico (maiuscole a parte); lo stesso nome scritto con altri separatori; un nome che la contiene.
// Restituisce { sheet, how } oppure null. «how» dice come e' stato riconosciuto, cosi' la pagina puo' avvisare quando non e' identico.
export function findReleaseSheet(sheetNames, release) {
  const names = sheetNames || []; const wanted = String(release ?? '').trim().toLowerCase();
  if (!wanted) return null;
  const exact = names.find(name => name.trim().toLowerCase() === wanted); if (exact) return { sheet: exact, how: 'identico' };
  const same = names.find(name => sameRelease(name, release)); if (same) return { sheet: same, how: 'equivalente' };
  const inside = names.find(name => containsRelease(name, release)); if (inside) return { sheet: inside, how: 'contenuto' };
  return null;
}

// «Tutte le release»: il file ha un foglio per release. Per ogni foglio si cerca la release dell'app che e' la STESSA (stessa scrittura a parte i separatori); un foglio che
// non corrisponde a nessuna release dell'app (copertine, riferimenti, «R 26.07 _SAL» se l'app non ha quella release) NON si importa e viene elencato.
// Una release dell'app puo' avere piu' fogli equivalenti (R.26.03 e R.26_03): si importano entrambi, in ordine, e quello piu' avanti prevale solo dove ha un valore.
// Restituisce { sheets: [{ sheet, release, how }], skipped: [nomi] }.
export function planAllReleases(sheetNames, releases) {
  const known = (releases || []).filter(name => releaseParts(name).length > 0);
  const sheets = []; const skipped = [];
  for (const sheet of sheetNames || []) {
    const match = known.find(name => String(name).trim().toLowerCase() === String(sheet).trim().toLowerCase()) || known.find(name => sameRelease(name, sheet));
    if (match) sheets.push({ sheet, release: match, how: String(match).trim().toLowerCase() === String(sheet).trim().toLowerCase() ? 'identico' : 'equivalente' }); else skipped.push(sheet);
  }
  return { sheets, skipped };
}
