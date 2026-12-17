// Aiuti per i test: gli strumenti stanno in tre menu («Inserisci», «Importa e converti», «Esporta»). Per usare uno strumento si apre il suo menu e si sceglie la voce.
import { fireEvent, screen, within } from '@testing-library/react';

export const MENU_OF = { 'Inserisci un periodo': 'Inserisci', 'Riempi con L': 'Inserisci', 'Importa dal file Ferie': 'Importa e converti', 'X → L': 'Importa e converti', Excel: 'Esporta', PDF: 'Esporta' };
const nameOf = item => item.name;
// Il pulsante del menu. Mentre un export e' in corso il menu «Esporta» si chiama «Preparo…»: si riconosce lo stesso, dal suo elenco.
function triggerOf(menu, soft = false) {
  const found = screen.queryAllByRole('button').find(b => b.getAttribute('aria-haspopup') === 'menu' && (new RegExp(`^.?\\s*${menu}`).test(b.textContent) || (menu === 'Esporta' && /Preparo…/.test(b.textContent))));
  if (!found && !soft) throw new Error(`Non trovo il menu «${menu}»`);
  return found || null;
}

// Apre il menu che contiene la voce e restituisce la voce (un pulsante role=menuitem).
export function menuItem(label) {
  const menu = MENU_OF[label]; const trigger = triggerOf(menu);
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  return within(screen.getByRole('menu', { name: menu })).getByRole('menuitem', { name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) });
}
export const useTool = label => { fireEvent.click(menuItem(label)); };
// La voce c'e' (anche spenta)? Senza aprire nulla di nuovo se il menu non esiste.
export function hasTool(label) {
  const menu = MENU_OF[label]; const trigger = triggerOf(menu, true);
  if (!trigger) return false;
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  const found = !!within(screen.getByRole('menu', { name: menu })).queryByRole('menuitem', { name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) });
  fireEvent.click(trigger);
  return found;
}
export { nameOf };
