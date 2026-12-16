import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import SuperAdminPage from './SuperAdminPage';
import ContractArchivePage, { suggestMevCode } from './ContractArchivePage';
import * as service from '../services/mevService';

jest.mock('../services/mevService', () => ({
  getAllAmbienti: jest.fn(), createAmbiente: jest.fn(), getUsers: jest.fn(), getConfiguratoreContracts: jest.fn(), updateConfiguratoreLot: jest.fn(), getContractOrphans: jest.fn(), getAmbientiUtenti: jest.fn(),
  importConfiguratoreContract: jest.fn(), uploadConfiguratoreContractLot: jest.fn(), getGare: jest.fn(), importaGaraComContratto: jest.fn(), deleteConfiguratoreContract: jest.fn(), mergeConfiguratoreContracts: jest.fn(), repairContractLinks: jest.fn(),
}));
const noMevYet = [{ contractId: 'contract-1', name: 'AQ Servizi integrati', builtin: false, lots: [{ lotId: '2', name: 'Lotto 2', active: true, codiceContratto: '' }] }];
let mevList;
beforeEach(() => {
  localStorage.clear(); jest.clearAllMocks(); mevList = [];
  service.getAllAmbienti.mockImplementation(async () => mevList.slice()); service.getUsers.mockResolvedValue([]); service.getContractOrphans.mockResolvedValue([]); service.getAmbientiUtenti.mockResolvedValue([]);
  service.getConfiguratoreContracts.mockResolvedValue(noMevYet); service.updateConfiguratoreLot.mockResolvedValue({});
  service.createAmbiente.mockImplementation(async (code, description) => { const a = { id: 40 + mevList.length, codiceContratto: code, descrizione: description, isActive: true }; mevList.push(a); return a; });
  service.importConfiguratoreContract.mockResolvedValue({ message: 'Contratto importato con successo', warnings: [] });
});
const showArchive = async () => { render(<SuperAdminPage />); await screen.findByRole('heading', { name: 'AQ Servizi integrati' }); };
const openLinks = () => fireEvent.click(screen.getByRole('button', { name: 'Collegamenti MEV' }));
const menu = () => screen.getByLabelText('Contratto MEV lotto 2');
const optionsOf = sel => [...sel.querySelectorAll('option')].map(o => o.textContent);
const importNew = async (name = 'AQ Servizi integrati di notifica') => {
  fireEvent.click(screen.getByRole('button', { name: '+ Nuovo contratto' })); fireEvent.change(screen.getByLabelText('Nome del contratto'), { target: { value: name } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Lotto 1' })); fireEvent.change(screen.getByLabelText('Capitolato tecnico PDF'), { target: { files: [new File(['%PDF'], 'c.pdf', { type: 'application/pdf' })] } });
  fireEvent.click(screen.getByRole('button', { name: 'Importa e salva contratto' })); await waitFor(() => expect(service.importConfiguratoreContract).toHaveBeenCalled());
};

describe('1. menu vuoto: dice cosa fare e porta alla schermata giusta', () => {
  test('senza contratti MEV il menu ha solo «scegli» e la pagina lo spiega, con un pulsante', async () => {
    await showArchive(); openLinks(); expect(optionsOf(menu())).toEqual(['-- scegli contratto MEV --']); expect(screen.getByRole('status')).toHaveTextContent('Nessun contratto MEV disponibile'); expect(screen.getByRole('button', { name: 'Crea un contratto MEV' })).toBeInTheDocument();
  });
  test('il pulsante porta a «Contratti MEV e accessi» con il modulo di creazione già aperto', async () => {
    await showArchive(); openLinks(); fireEvent.click(screen.getByRole('button', { name: 'Crea un contratto MEV' }));
    expect(await screen.findByRole('heading', { name: 'Contratti MEV e accessi' })).toBeInTheDocument(); expect(screen.getByLabelText('Codice contratto')).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Crea contratto MEV' })).toBeInTheDocument();
  });
  test('creato il contratto MEV, tornando all\'archivio il menu lo offre', async () => {
    await showArchive(); openLinks(); fireEvent.click(screen.getByRole('button', { name: 'Crea un contratto MEV' })); await screen.findByLabelText('Codice contratto');
    fireEvent.change(screen.getByLabelText('Codice contratto'), { target: { value: 'PTE-AQ-L2' } }); fireEvent.click(screen.getByRole('button', { name: 'Crea contratto MEV' })); await waitFor(() => expect(service.createAmbiente).toHaveBeenCalledWith('PTE-AQ-L2', ''));
    fireEvent.click(await screen.findByRole('button', { name: 'Archivio e configurazioni' })); await screen.findByRole('heading', { name: 'AQ Servizi integrati' }); openLinks(); expect(optionsOf(menu())).toEqual(['-- scegli contratto MEV --', 'PTE-AQ-L2 · ']); expect(screen.queryByRole('status')).toBeNull();
  });
  test('con almeno un contratto MEV l\'avviso non compare', async () => {
    mevList = [{ id: 7, codiceContratto: 'MEV-X', descrizione: 'X' }]; await showArchive(); openLinks(); expect(screen.queryByText(/Nessun contratto MEV disponibile/)).toBeNull(); expect(optionsOf(menu())).toContain('MEV-X · X');
  });
  test('la pagina dell\'archivio da sola (senza le funzioni di passaggio) non mostra il pulsante e non si rompe', async () => {
    render(<ContractArchivePage ambienti={[]} />); await screen.findByRole('heading', { name: 'AQ Servizi integrati' }); openLinks(); expect(screen.getByText(/Nessun contratto MEV disponibile/)).toBeInTheDocument(); expect(screen.queryByRole('button', { name: 'Crea un contratto MEV' })).toBeNull();
  });
});

describe('2. spiega la differenza tra contratto dell\'archivio e contratto MEV', () => {
  test('sotto il titolo c\'è la spiegazione, con il nome del contratto aperto', async () => {
    await showArchive(); openLinks(); const text = screen.getByText(/Qui non scegli un contratto dell'archivio/).textContent; expect(text).toContain('contratto MEV'); expect(text).toContain('«AQ Servizi integrati»'); expect(text).toContain('Contratti MEV e accessi');
  });
});

describe('3. dopo l\'importazione si propone il contratto MEV (mai creato da solo)', () => {
  test('la proposta compare con un codice suggerito dal nome, modificabile, e non crea niente finché non confermi', async () => {
    await showArchive(); await importNew(); const offer = await screen.findByRole('region', { name: /Creare il contratto MEV/ });
    expect(within(offer).getByLabelText('Codice contratto MEV')).toHaveValue('AQ-SERVIZI-INTEGRATI-DI-NOTIFICA'); expect(within(offer).getByLabelText('Descrizione')).toHaveValue('AQ Servizi integrati di notifica'); expect(offer).toHaveTextContent(/il lotto 2/); expect(service.createAmbiente).not.toHaveBeenCalled(); expect(service.updateConfiguratoreLot).not.toHaveBeenCalled();
  });
  test('«Crea e collega i lotti»: crea il contratto MEV con il codice scelto e lo collega a ogni lotto importato', async () => {
    await showArchive(); await importNew(); const offer = await screen.findByRole('region', { name: /Creare il contratto MEV/ });
    fireEvent.change(within(offer).getByLabelText('Codice contratto MEV'), { target: { value: ' PTE-AQ-L2 ' } }); fireEvent.click(within(offer).getByRole('button', { name: 'Crea e collega i lotti' }));
    await waitFor(() => expect(service.createAmbiente).toHaveBeenCalledWith('PTE-AQ-L2', 'AQ Servizi integrati di notifica')); const contractId = service.importConfiguratoreContract.mock.calls[0][0].contractId;
    await waitFor(() => expect(service.updateConfiguratoreLot).toHaveBeenCalledWith(contractId, '2', { codiceContratto: 'PTE-AQ-L2' })); expect(service.updateConfiguratoreLot).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Contratto MEV «PTE-AQ-L2» creato e collegato ai lotti: Lotto 2/)).toBeInTheDocument(); expect(screen.queryByRole('region', { name: /Creare il contratto MEV/ })).toBeNull();
  });
  test('con più lotti li collega tutti, nell\'ordine', async () => {
    await showArchive(); fireEvent.click(screen.getByRole('button', { name: '+ Nuovo contratto' })); fireEvent.change(screen.getByLabelText('Nome del contratto'), { target: { value: 'Due Lotti' } }); fireEvent.change(screen.getByLabelText('Capitolato tecnico PDF'), { target: { files: [new File(['%PDF'], 'c.pdf')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Importa e salva contratto' })); const offer = await screen.findByRole('region', { name: /Creare il contratto MEV/ }); fireEvent.click(within(offer).getByRole('button', { name: 'Crea e collega i lotti' }));
    await waitFor(() => expect(service.updateConfiguratoreLot).toHaveBeenCalledTimes(2)); expect(service.updateConfiguratoreLot.mock.calls.map(c => c[1])).toEqual(['1', '2']);
  });
  test('«Non ora» chiude la proposta e non crea niente', async () => {
    await showArchive(); await importNew(); const offer = await screen.findByRole('region', { name: /Creare il contratto MEV/ }); fireEvent.click(within(offer).getByRole('button', { name: 'Non ora' })); expect(screen.queryByRole('region', { name: /Creare il contratto MEV/ })).toBeNull(); expect(service.createAmbiente).not.toHaveBeenCalled();
  });
  test('senza codice il pulsante è spento', async () => {
    await showArchive(); await importNew(); const offer = await screen.findByRole('region', { name: /Creare il contratto MEV/ }); fireEvent.change(within(offer).getByLabelText('Codice contratto MEV'), { target: { value: '   ' } }); expect(within(offer).getByRole('button', { name: 'Crea e collega i lotti' })).toBeDisabled();
  });
  test('un codice già esistente: lo dice, non collega niente e la proposta resta per correggerlo', async () => {
    service.createAmbiente.mockRejectedValue(new Error('"Esiste già un ambiente con questo CodiceContratto."')); await showArchive(); await importNew(); const offer = await screen.findByRole('region', { name: /Creare il contratto MEV/ }); fireEvent.click(within(offer).getByRole('button', { name: 'Crea e collega i lotti' }));
    expect(await within(offer).findByRole('alert')).toHaveTextContent('Esiste già un ambiente con questo CodiceContratto.'); expect(service.updateConfiguratoreLot).not.toHaveBeenCalled(); expect(within(offer).getByLabelText('Codice contratto MEV')).toBeEnabled(); expect(within(offer).getByRole('button', { name: 'Crea e collega i lotti' })).toBeEnabled();
  });
  test('se il contratto MEV si crea ma il collegamento fallisce, lo dice chiaramente e indica dove riprovare', async () => {
    service.updateConfiguratoreLot.mockRejectedValue(new Error('Errore di rete')); await showArchive(); await importNew(); const offer = await screen.findByRole('region', { name: /Creare il contratto MEV/ }); fireEvent.click(within(offer).getByRole('button', { name: 'Crea e collega i lotti' }));
    const alert = await within(offer).findByRole('alert'); expect(alert).toHaveTextContent('è stato creato, ma il collegamento ai lotti non è riuscito'); expect(alert).toHaveTextContent('Errore di rete'); expect(alert).toHaveTextContent('Collegamenti MEV');
  });
  test('mentre crea, i campi e il pulsante sono spenti (niente doppio invio)', async () => {
    let release; service.createAmbiente.mockImplementation(() => new Promise(resolve => { release = () => resolve({ id: 1 }); })); await showArchive(); await importNew(); const offer = await screen.findByRole('region', { name: /Creare il contratto MEV/ }); fireEvent.click(within(offer).getByRole('button', { name: 'Crea e collega i lotti' }));
    expect(within(offer).getByRole('button', { name: 'Creazione…' })).toBeDisabled(); expect(within(offer).getByLabelText('Codice contratto MEV')).toBeDisabled(); fireEvent.click(within(offer).getByRole('button', { name: 'Creazione…' })); expect(service.createAmbiente).toHaveBeenCalledTimes(1); release(); await waitFor(() => expect(screen.queryByRole('region', { name: /Creare il contratto MEV/ })).toBeNull());
  });
  test('dopo la creazione il menu «Collegamenti MEV» mostra il codice già scelto per il lotto', async () => {
    await showArchive(); await importNew(); service.getConfiguratoreContracts.mockResolvedValue([{ ...noMevYet[0], lots: [{ ...noMevYet[0].lots[0], codiceContratto: 'PTE-AQ-L2' }] }]);
    const offer = await screen.findByRole('region', { name: /Creare il contratto MEV/ }); fireEvent.change(within(offer).getByLabelText('Codice contratto MEV'), { target: { value: 'PTE-AQ-L2' } }); fireEvent.click(within(offer).getByRole('button', { name: 'Crea e collega i lotti' }));
    await waitFor(() => expect(service.updateConfiguratoreLot).toHaveBeenCalled()); await screen.findByText(/creato e collegato/); openLinks(); await waitFor(() => expect(menu()).toHaveValue(String(mevList[0].id))); expect(screen.getByLabelText('Codice MEV lotto 2')).toHaveValue('PTE-AQ-L2');
  });
  test('l\'importazione da gara non propone niente (non c\'è un nome scelto dall\'utente)', async () => {
    await showArchive(); expect(screen.queryByRole('region', { name: /Creare il contratto MEV/ })).toBeNull();
  });
  test('un\'importazione che fallisce non propone niente', async () => {
    service.importConfiguratoreContract.mockRejectedValue(new Error('boom')); await showArchive(); fireEvent.click(screen.getByRole('button', { name: '+ Nuovo contratto' })); fireEvent.change(screen.getByLabelText('Nome del contratto'), { target: { value: 'X' } }); fireEvent.change(screen.getByLabelText('Capitolato tecnico PDF'), { target: { files: [new File(['%PDF'], 'c.pdf')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Importa e salva contratto' })); expect(await screen.findByText(/Errore importazione: boom/)).toBeInTheDocument(); expect(screen.queryByRole('region', { name: /Creare il contratto MEV/ })).toBeNull();
  });
  test('senza le funzioni di creazione (pagina usata da sola) non propone niente', async () => {
    render(<ContractArchivePage ambienti={[]} />); await screen.findByRole('heading', { name: 'AQ Servizi integrati' }); await importNew('Solo Archivio'); expect(screen.queryByRole('region', { name: /Creare il contratto MEV/ })).toBeNull();
  });
});

describe('il codice suggerito', () => {
  test.each([['AQ Servizi integrati di notifica', 'AQ-SERVIZI-INTEGRATI-DI-NOTIFICA'], ['  Poste — Tracciatura & Logistica  ', 'POSTE-TRACCIATURA-LOGISTICA'], ['Società è più', 'SOCIETA-E-PIU'], ['', ''], [null, ''], ['***', '']])('«%s» → «%s»', (name, code) => { expect(suggestMevCode(name)).toBe(code); });
  test('è al massimo di 40 caratteri', () => { expect(suggestMevCode('A'.repeat(100))).toHaveLength(40); });
});
