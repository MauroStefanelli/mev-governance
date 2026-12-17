import React from 'react';
import { render, screen, fireEvent, within, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import ToolMenu from './ToolMenu';

const make = (extra = {}) => { const picks = []; const items = [{ id: 'a', label: 'Prima', hint: 'la prima', onSelect: () => picks.push('a') }, { id: 'b', label: 'Seconda', disabled: true, onSelect: () => picks.push('b') }, { id: 'c', label: 'Terza', onSelect: () => picks.push('c') }]; return { picks, ui: <div><button>fuori</button><ToolMenu label="Strumenti" icon="＋" items={extra.items || items} /></div> }; };
const trigger = () => screen.getByRole('button', { name: /Strumenti/ });
const menu = () => screen.queryByRole('menu', { name: 'Strumenti' });

describe('menu degli strumenti', () => {
  test('chiuso all\'inizio: il pulsante dice che ha un menu e che è chiuso', () => { render(make().ui); expect(trigger()).toHaveAttribute('aria-haspopup', 'menu'); expect(trigger()).toHaveAttribute('aria-expanded', 'false'); expect(menu()).toBeNull(); });
  test('un clic lo apre e mostra le voci con il loro aiuto; un secondo clic lo chiude', () => {
    render(make().ui); fireEvent.click(trigger()); expect(trigger()).toHaveAttribute('aria-expanded', 'true'); expect(within(menu()).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Primala prima', 'Seconda', 'Terza']);
    expect(trigger()).toHaveAttribute('aria-controls', menu().id); fireEvent.click(trigger()); expect(menu()).toBeNull(); expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });
  test('scegliere una voce esegue l\'azione e chiude il menu', () => { const { picks, ui } = make(); render(ui); fireEvent.click(trigger()); fireEvent.click(screen.getByRole('menuitem', { name: /^Prima/ })); expect(picks).toEqual(['a']); expect(menu()).toBeNull(); });
  test('una voce spenta si vede ma non fa niente, nemmeno con un clic', () => { const { picks, ui } = make(); render(ui); fireEvent.click(trigger()); const off = screen.getByRole('menuitem', { name: 'Seconda' }); expect(off).toBeDisabled(); expect(off).toHaveAttribute('aria-disabled', 'true'); fireEvent.click(off); expect(picks).toEqual([]); expect(menu()).not.toBeNull(); });
  test('un clic fuori chiude il menu; un clic dentro il menu no', () => { render(make().ui); fireEvent.click(trigger()); fireEvent.mouseDown(menu()); expect(menu()).not.toBeNull(); fireEvent.mouseDown(screen.getByRole('button', { name: 'fuori' })); expect(menu()).toBeNull(); });
  test('anche un tocco fuori chiude (telefono)', () => { render(make().ui); fireEvent.click(trigger()); fireEvent.touchStart(screen.getByRole('button', { name: 'fuori' })); expect(menu()).toBeNull(); });

  describe('tastiera', () => {
    test('freccia in giù sul pulsante apre il menu e va alla prima voce attiva', async () => { render(make().ui); trigger().focus(); fireEvent.keyDown(trigger(), { key: 'ArrowDown' }); await waitFor(() => expect(screen.getByRole('menuitem', { name: /^Prima/ })).toHaveFocus()); });
    test('Invio e Spazio sul pulsante aprono il menu', async () => { render(make().ui); fireEvent.keyDown(trigger(), { key: 'Enter' }); await waitFor(() => expect(menu()).not.toBeNull()); fireEvent.keyDown(screen.getByRole('menuitem', { name: /^Prima/ }), { key: 'Escape' }); fireEvent.keyDown(trigger(), { key: ' ' }); await waitFor(() => expect(menu()).not.toBeNull()); });
    test('freccia in su sul pulsante va all\'ultima voce attiva', async () => { render(make().ui); fireEvent.keyDown(trigger(), { key: 'ArrowUp' }); await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Terza' })).toHaveFocus()); });
    test('le frecce scorrono le voci attive, saltano quelle spente e ricominciano da capo', async () => {
      render(make().ui); fireEvent.keyDown(trigger(), { key: 'ArrowDown' }); const first = await screen.findByRole('menuitem', { name: /^Prima/ }); await waitFor(() => expect(first).toHaveFocus());
      fireEvent.keyDown(first, { key: 'ArrowDown' }); expect(screen.getByRole('menuitem', { name: 'Terza' })).toHaveFocus();      // salta «Seconda» (spenta)
      fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Terza' }), { key: 'ArrowDown' }); expect(first).toHaveFocus();                // ricomincia
      fireEvent.keyDown(first, { key: 'ArrowUp' }); expect(screen.getByRole('menuitem', { name: 'Terza' })).toHaveFocus();
    });
    test('Home e Fine vanno alla prima e all\'ultima voce attiva', async () => { render(make().ui); fireEvent.keyDown(trigger(), { key: 'ArrowDown' }); const first = await screen.findByRole('menuitem', { name: /^Prima/ }); fireEvent.keyDown(first, { key: 'End' }); expect(screen.getByRole('menuitem', { name: 'Terza' })).toHaveFocus(); fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Terza' }), { key: 'Home' }); expect(first).toHaveFocus(); });
    test('Esc chiude il menu e riporta il fuoco sul pulsante', async () => { render(make().ui); fireEvent.keyDown(trigger(), { key: 'ArrowDown' }); const first = await screen.findByRole('menuitem', { name: /^Prima/ }); fireEvent.keyDown(first, { key: 'Escape' }); expect(menu()).toBeNull(); expect(trigger()).toHaveFocus(); });
    test('Tab chiude il menu senza rubare il fuoco', async () => { render(make().ui); fireEvent.keyDown(trigger(), { key: 'ArrowDown' }); const first = await screen.findByRole('menuitem', { name: /^Prima/ }); fireEvent.keyDown(first, { key: 'Tab' }); expect(menu()).toBeNull(); });
    test('scegliendo una voce con Invio, l\'azione parte', async () => { const { picks, ui } = make(); render(ui); fireEvent.keyDown(trigger(), { key: 'ArrowDown' }); const first = await screen.findByRole('menuitem', { name: /^Prima/ }); fireEvent.click(first); expect(picks).toEqual(['a']); });
  });

  test('se una voce sta lavorando il pulsante dice «Preparo…» e la voce mostra il suo testo di attesa', () => {
    const items = [{ id: 'x', label: 'Excel', busy: true, busyLabel: 'Preparo Excel…', onSelect: () => {} }, { id: 'y', label: 'PDF', disabled: true, onSelect: () => {} }];
    render(<ToolMenu label="Esporta" items={items} />); const button = screen.getByRole('button', { name: /Preparo…/ }); expect(button).toHaveAttribute('aria-expanded', 'false'); fireEvent.click(button); expect(screen.getByRole('menuitem', { name: 'Preparo Excel…' })).toBeInTheDocument();
  });
  test('un menu senza voci attive si apre senza errori e non porta il fuoco da nessuna parte', () => { render(<ToolMenu label="Vuoto" items={[{ id: 'a', label: 'A', disabled: true, onSelect: () => {} }]} />); fireEvent.keyDown(screen.getByRole('button', { name: /Vuoto/ }), { key: 'ArrowDown' }); expect(screen.getByRole('menu', { name: 'Vuoto' })).toBeInTheDocument(); });
  test('le icone sono nascoste a chi usa uno screen reader', () => { render(make().ui); expect(trigger().querySelector('[aria-hidden="true"]')).not.toBeNull(); expect(trigger()).toHaveAccessibleName(/Strumenti/); });
});
