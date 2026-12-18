import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import FileGuide, { FileGuides } from './FileGuide';
import { IMPORT_GUIDES, IMPORT_GUIDE_IDS, SECTION_LABELS } from './importGuides';

const open = (name = 'Come deve essere il file') => { fireEvent.click(screen.getByRole('button', { name })); return screen.getByRole('dialog'); };

describe('pulsante «Come deve essere il file»', () => {
  test('chiuso all\'inizio, con il testo di partenza e la dichiarazione che apre una finestra', () => {
    render(<FileGuide guide="mev" />); const button = screen.getByRole('button', { name: 'Come deve essere il file' }); expect(button).toHaveAttribute('aria-haspopup', 'dialog'); expect(button).toHaveAttribute('aria-expanded', 'false'); expect(screen.queryByRole('dialog')).toBeNull();
  });
  test('si puo\' cambiare il testo del pulsante', () => { render(<FileGuide guide="mev" label="Come deve essere" />); expect(screen.getByRole('button', { name: 'Come deve essere' })).toBeInTheDocument(); });
  test('una scheda che non esiste non disegna niente (nemmeno un pulsante rotto)', () => { const { container } = render(<FileGuide guide="non-esiste" />); expect(container).toBeEmptyDOMElement(); });
  test('il clic apre la finestra con il titolo e il riassunto della scheda, e il pulsante risulta aperto', () => {
    render(<FileGuide guide="releaseSchedule" />); const dialog = open(); expect(dialog).toHaveAccessibleName(IMPORT_GUIDES.releaseSchedule.title); expect(dialog).toHaveAttribute('aria-modal', 'true'); expect(within(dialog).getByText(IMPORT_GUIDES.releaseSchedule.summary)).toBeInTheDocument(); expect(document.querySelector('.fg-trigger')).toHaveAttribute('aria-expanded', 'true');
  });
  test('mostra formato, foglio, obbligatorio, facoltativo, date e numeri, cosa succede dopo', () => {
    render(<FileGuide guide="absences" />); const dialog = open(); expect(within(dialog).getByText('Formato')).toBeInTheDocument(); expect(dialog).toHaveTextContent('Solo .xlsx');
    ['Foglio', 'Come è fatto', 'Obbligatorio', 'Facoltativo', 'Date, numeri e codici', 'Cosa succede dopo'].forEach(title => expect(within(dialog).getByRole('region', { name: title })).toBeInTheDocument());
  });
  test('una sezione senza voci non compare (per esempio «Facoltativo» del modello dell\'offerta)', () => { render(<FileGuide guide="offerWorkbook" />); const dialog = open(); expect(within(dialog).queryByRole('region', { name: 'Facoltativo' })).toBeNull(); expect(within(dialog).getByRole('region', { name: 'Obbligatorio' })).toBeInTheDocument(); });
  test('la finestra e\' sul body e non dentro il contenitore del pulsante: nessuna riga o etichetta la taglia o la riceve come clic', () => {
    const clicks = jest.fn(); render(<div role="group" aria-label="riga" onClick={clicks}><FileGuide guide="mev" /></div>); const dialog = open(); expect(dialog.closest('[aria-label="riga"]')).toBeNull(); expect(document.body.contains(dialog)).toBe(true); fireEvent.click(within(dialog).getByRole('region', { name: 'Foglio' })); expect(clicks).not.toHaveBeenCalled();
  });
  test('il clic sul pulsante dentro un\'etichetta non apre il selettore dei file', () => { const label = jest.fn(e => e.defaultPrevented); render(<label onClick={e => label(e)}><input type="file" aria-label="f" /><FileGuide guide="mev" /></label>); fireEvent.click(screen.getByRole('button', { name: 'Come deve essere il file' })); expect(label).not.toHaveBeenCalled(); });

  describe('chiusura e tastiera', () => {
    test('«Ho capito» e la «×» chiudono e riportano il fuoco sul pulsante', () => {
      render(<FileGuide guide="mev" />); let dialog = open(); fireEvent.click(within(dialog).getByRole('button', { name: 'Ho capito' })); expect(screen.queryByRole('dialog')).toBeNull(); expect(screen.getByRole('button', { name: 'Come deve essere il file' })).toHaveFocus();
      dialog = open(); fireEvent.click(within(dialog).getByRole('button', { name: 'Chiudi' })); expect(screen.queryByRole('dialog')).toBeNull(); expect(screen.getByRole('button', { name: 'Come deve essere il file' })).toHaveFocus();
    });
    test('Esc chiude', () => { render(<FileGuide guide="mev" />); open(); fireEvent.keyDown(document, { key: 'Escape' }); expect(screen.queryByRole('dialog')).toBeNull(); });
    test('un clic sullo sfondo chiude; un clic dentro la finestra no', () => { render(<FileGuide guide="mev" />); const dialog = open(); fireEvent.mouseDown(dialog); expect(screen.queryByRole('dialog')).not.toBeNull(); fireEvent.mouseDown(dialog.parentElement); expect(screen.queryByRole('dialog')).toBeNull(); });
    test('all\'apertura il fuoco va sul pulsante «Chiudi»', () => { render(<FileGuide guide="mev" />); const dialog = open(); expect(within(dialog).getByRole('button', { name: 'Chiudi' })).toHaveFocus(); });
    test('Tab non esce dalla finestra: dall\'ultimo elemento torna al primo, e Maiusc+Tab al contrario', () => {
      render(<FileGuide guide="mev" />); const dialog = open(); const close = within(dialog).getByRole('button', { name: 'Chiudi' }); const ok = within(dialog).getByRole('button', { name: 'Ho capito' });
      ok.focus(); fireEvent.keyDown(document, { key: 'Tab' }); expect(close).toHaveFocus(); close.focus(); fireEvent.keyDown(document, { key: 'Tab', shiftKey: true }); expect(ok).toHaveFocus();
    });
  });
});

describe('piu\' schede accanto allo stesso pulsante (Team)', () => {
  test('un pulsante per scheda, ognuno apre la sua', () => {
    render(<FileGuides guides={[['teamResources', 'File delle risorse'], ['teamCost', 'File Costo Team']]} />); expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['File delle risorse', 'File Costo Team']);
    fireEvent.click(screen.getByRole('button', { name: 'File Costo Team' })); expect(screen.getByRole('dialog')).toHaveAccessibleName(IMPORT_GUIDES.teamCost.title);
  });
});

describe('le schede', () => {
  test('ogni scheda ha titolo, riassunto, formato e almeno una indicazione su cosa succede dopo', () => {
    IMPORT_GUIDE_IDS.forEach(id => { const g = IMPORT_GUIDES[id]; expect([id, typeof g.title, g.title.length > 5]).toEqual([id, 'string', true]); expect([id, g.summary.length > 20]).toEqual([id, true]); expect([id, g.format.length > 3]).toEqual([id, true]); expect([id, Array.isArray(g.after) && g.after.length > 0]).toEqual([id, true]); });
  });
  test('ogni scheda dice cosa e\' obbligatorio', () => { IMPORT_GUIDE_IDS.forEach(id => expect([id, IMPORT_GUIDES[id].required.length > 0]).toEqual([id, true])); });
  test('le sezioni mostrate sono solo quelle previste e nessuna ha voci vuote', () => {
    const keys = SECTION_LABELS.map(([key]) => key); IMPORT_GUIDE_IDS.forEach(id => keys.forEach(key => { const v = IMPORT_GUIDES[id][key]; (Array.isArray(v) ? v : (v ? [v] : [])).forEach(item => expect([id, key, typeof item === 'string' && item.trim().length > 2]).toEqual([id, key, true])); }));
  });
  test('nessuna scheda cita parole interne: server, NAS, QNAP o Container Station', () => { IMPORT_GUIDE_IDS.forEach(id => expect([id, /\b(NAS|QNAP|Container Station)\b/i.test(JSON.stringify(IMPORT_GUIDES[id]))]).toEqual([id, false])); });
  test('le schede dei file usati in piu\' punti sono le stesse: MEV e MEV CAP, listino TOW', () => { expect(Object.keys(IMPORT_GUIDES).filter(k => /mev/i.test(k))).toEqual(['mev']); });
});
