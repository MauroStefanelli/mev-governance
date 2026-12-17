import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import HomePage, { getGreeting } from './HomePage';

const show = (props = {}) => render(<HomePage username="u" fullName="Utente Prova" role="Editor" roles={['Editor']} ambienti={[]} ambienteId={1} onNavigate={() => {}} {...props} />);

describe('«Benvenuto» o «Benvenuta»', () => {
  test('il genere indicato decide, qualunque sia il nome', () => {
    expect(getGreeting('Annamaria Rossi', 'a.rossi', 'F')).toBe('Benvenuta'); expect(getGreeting('Andrea Bianchi', 'a.bianchi', 'F')).toBe('Benvenuta'); expect(getGreeting('Anna Rossi', 'x', 'M')).toBe('Benvenuto'); expect(getGreeting('Luca Verdi', 'x', 'M')).toBe('Benvenuto');
  });
  test('il genere prevale sul nome anche quando lo contraddice (nomi che valgono per entrambi o stranieri)', () => { expect(getGreeting('Andrea Rossi', 'x', 'F')).toBe('Benvenuta'); expect(getGreeting('Maria Bianchi', 'x', 'M')).toBe('Benvenuto'); expect(getGreeting('Nicola Neri', 'x', 'F')).toBe('Benvenuta'); });
  test('il caso segnalato: Annamaria viene salutata al femminile anche senza genere indicato', () => { expect(getGreeting('Annamaria Rossi', 'annamaria', '')).toBe('Benvenuta'); expect(getGreeting('annamaria', 'x', undefined)).toBe('Benvenuta'); expect(getGreeting('ANNAMARIA Rossi', 'x', null)).toBe('Benvenuta'); });
  test('senza genere resta il ripiego di prima sul primo nome', () => {
    expect(getGreeting('Maria Bianchi', 'x')).toBe('Benvenuta'); expect(getGreeting('Giulia Neri', 'x')).toBe('Benvenuta'); expect(getGreeting('Luca Verdi', 'x')).toBe('Benvenuto');      // «Luca» era nell'elenco dei nomi femminili per errore expect(getGreeting('Mauro Stefanelli', 'x')).toBe('Benvenuto');
  });
  test('senza nome completo usa lo username; senza niente non si rompe', () => { expect(getGreeting('', 'silvia')).toBe('Benvenuta'); expect(getGreeting(null, 'mauro')).toBe('Benvenuto'); expect(getGreeting(undefined, undefined)).toBe('Benvenuto'); });
  test('spazi e maiuscole nel nome non contano, nemmeno i doppi spazi', () => { expect(getGreeting('  silvia   Rossi', 'x')).toBe('Benvenuta'); expect(getGreeting('SILVIA', 'x')).toBe('Benvenuta'); });
  test('un genere sconosciuto (non M/F) si ignora e vale il ripiego', () => { expect(getGreeting('Silvia Rossi', 'x', 'X')).toBe('Benvenuta'); expect(getGreeting('Luca Rossi', 'x', 'altro')).toBe('Benvenuto'); });
  test('nella Home si legge il saluto giusto con il nome di battesimo', () => {
    show({ fullName: 'Annamaria Rossi', gender: 'F' }); expect(screen.getByText(/^Benvenuta, Annamaria/)).toBeInTheDocument();
  });
  test('nella Home con genere maschile e un nome che sembra femminile', () => { show({ fullName: 'Andrea Rossi', gender: 'M' }); expect(screen.getByText(/^Benvenuto, Andrea/)).toBeInTheDocument(); });
  test('nella Home il genere contraddice il nome e vince: Andrea indicata come donna è «Benvenuta», Maria indicato come uomo è «Benvenuto»', () => {
    const view = show({ fullName: 'Andrea Rossi', gender: 'F' }); expect(screen.getByText(/^Benvenuta, Andrea/)).toBeInTheDocument(); view.unmount();
    show({ fullName: 'Maria Rossi', gender: 'M' }); expect(screen.getByText(/^Benvenuto, Maria/)).toBeInTheDocument();
  });
  test('nella Home senza genere per Annamaria dice Benvenuta (il problema segnalato)', () => { show({ fullName: 'Annamaria Rossi' }); expect(screen.getByText(/^Benvenuta, Annamaria/)).toBeInTheDocument(); });
});

describe('la card del Team nella Home', () => {
  test.each([['Admin'], ['SuperAdmin']])('un %s vede «Gestione Team» con la descrizione dell\'anagrafica', role => {
    show({ role, roles: [role] }); expect(screen.getByText('Gestione Team')).toBeInTheDocument(); expect(screen.getByText(/Anagrafica delle risorse del team/)).toBeInTheDocument(); expect(screen.queryByText('Gestione Presenze')).toBeNull();
  });
  test.each([['Editor'], ['Developer']])('un %s vede «Gestione Presenze» e non l\'anagrafica', role => {
    show({ role, roles: [role] }); expect(screen.getByText('Gestione Presenze')).toBeInTheDocument(); expect(screen.getByText(/consulta tutti, modifica le tue/)).toBeInTheDocument(); expect(screen.queryByText('Gestione Team')).toBeNull(); expect(screen.queryByText(/Anagrafica delle risorse/)).toBeNull();
  });
  test('un Client con la pagina assegnata la vede come «Gestione Presenze»', () => { show({ role: 'Client', roles: ['Client'], clientPages: ['team'] }); expect(screen.getByText('Gestione Presenze')).toBeInTheDocument(); expect(screen.queryByText('Gestione Team')).toBeNull(); });
  test('un Client senza la pagina assegnata non la vede affatto', () => { show({ role: 'Client', roles: ['Client'], clientPages: [] }); expect(screen.queryByText('Gestione Presenze')).toBeNull(); expect(screen.queryByText('Gestione Team')).toBeNull(); });
  test('un Editor con il ruolo Admin nel contratto vede «Gestione Team» (conta il ruolo del contratto)', () => { show({ role: 'Editor', roles: ['Editor', 'Admin'] }); expect(screen.getByText('Gestione Team')).toBeInTheDocument(); });
  test('un Admin di account ma solo Editor nel contratto attivo vede «Gestione Presenze»', () => { show({ role: 'Admin', roles: ['Editor'] }); expect(screen.getByText('Gestione Presenze')).toBeInTheDocument(); expect(screen.queryByText('Gestione Team')).toBeNull(); });
  test('la card apre sempre la stessa pagina (il Team)', () => {
    const calls = []; show({ role: 'Editor', roles: ['Editor'], onNavigate: id => calls.push(id) }); screen.getByText('Gestione Presenze').closest('button').click(); expect(calls).toEqual(['team']);
  });
  test('l\'amministratore può nascondere la pagina a un ruolo dalla matrice dei permessi: allora non c\'è nessuna delle due', () => { show({ role: 'Editor', roles: ['Editor'], appPerms: { team: { canView: false, canEdit: false } } }); expect(screen.queryByText('Gestione Presenze')).toBeNull(); expect(screen.queryByText('Gestione Team')).toBeNull(); });
});

describe('la guida rapida della Home segue il ruolo', () => {
  beforeEach(() => { HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); }); HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); }); HTMLElement.prototype.scrollTo = jest.fn(); });
  const teamChapter = () => { fireEvent.click(screen.getByRole('button', { name: /Guida rapida/ })); const nav = document.querySelector('nav[aria-label="Indice del manuale"]'); const entry = [...nav.querySelectorAll('button')].find(b => /Gestione Team|Gestione Presenze/.test(b.textContent)); fireEvent.click(entry); return { index: nav.textContent, title: document.querySelector('dialog.tow-manual h3').textContent, content: document.querySelector('dialog.tow-manual article').textContent }; };
  test('chi non è amministratore trova «Gestione Presenze», senza costi né anagrafica; l\'amministratore «Gestione Team» con la sua descrizione', () => {
    const view = show({ role: 'Editor', roles: ['Editor'] }); const member = teamChapter(); expect(member.title).toBe('Gestione Presenze'); expect(member.index).not.toContain('Gestione Team'); expect(member.content).toContain('consulti tutti e modifichi le tue'); expect(member.content).not.toMatch(/anagrafica|costi/i); view.unmount();
    show({ role: 'Admin', roles: ['Admin'] }); const admin = teamChapter(); expect(admin.title).toBe('Gestione Team'); expect(admin.content).toMatch(/anagrafica e costi/);
  });
});
