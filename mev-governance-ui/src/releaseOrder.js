// Le release si ordinano per NOME, crescente: R.27.01, R.27.02, R.28.01 … I numeri si confrontano come numeri (R.9 viene prima di R.10),
// senza badare a maiuscole, accenti e a come e' scritto il separatore (R.27_01, R 27.01 e r27-01 sono la stessa release). Le release senza
// nessun numero vanno in fondo, in ordine alfabetico. A parita' di nome resta l'ordine in cui arrivano (l'ordinamento e' stabile).

// Il nome senza maiuscole, accenti e spazi ai lati
const plain = value => String(value == null ? '' : value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// Il nome diventa una lista di pezzi: testo e numeri. «R.27_01» -> ['r', 27, 1].
export function releaseKey(name) {
  return plain(name).split(/(\d+)/).map(part => (/^\d+$/.test(part) ? Number(part) : part.replace(/[^a-z]+/g, ''))).filter(part => part !== '');
}

const hasNumber = key => key.some(part => typeof part === 'number');

export function compareReleaseNames(a, b) {
  const ka = releaseKey(a); const kb = releaseKey(b);
  // senza numeri in fondo
  if (hasNumber(ka) !== hasNumber(kb)) return hasNumber(ka) ? -1 : 1;
  const length = Math.max(ka.length, kb.length);
  for (let i = 0; i < length; i++) {
    const x = ka[i]; const y = kb[i];
    if (x === undefined) return -1;            // «R.27» prima di «R.27.01»
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    if (typeof x === 'number') return -1;       // a parita' di posizione un numero viene prima del testo
    if (typeof y === 'number') return 1;
    return x.localeCompare(y, 'it');
  }
  return 0;
}

// I record della pianificazione (title = nome della release), in ordine di release. Non cambia l'elenco che riceve.
export const sortReleaseRecords = records => [...(records || [])].map((record, index) => ({ record, index }))
  .sort((a, b) => compareReleaseNames(a.record?.title, b.record?.title) || a.index - b.index).map(item => item.record);
