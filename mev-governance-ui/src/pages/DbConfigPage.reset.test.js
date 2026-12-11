import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import DbConfigPage from './DbConfigPage';
import AdminPage from './AdminPage';
import * as service from '../services/mevService';

jest.mock('../services/mevService');
beforeEach(() => {
  jest.resetAllMocks();
  service.getDbConfig.mockResolvedValue({}); service.getAppSettings.mockResolvedValue({ logoutMinutes: 60 }); service.getUsers.mockResolvedValue([]); service.getAppRolePermissions.mockResolvedValue([]);
  service.resetAll.mockResolvedValue({ message: 'Reset completato: 12 righe MEV e 5 ConsumoTow eliminati.' }); service.resetData.mockResolvedValue({ message: 'Dati operativi eliminati.' });
});
const openSettings = async () => { render(<DbConfigPage />); fireEvent.click(await screen.findByRole('button', { name: 'Impostazioni Applicazione' })); return screen.findByRole('group', { name: 'Reset MEV e ConsumoTow' }); };

describe('«Reset MEV + ConsumoTow» è in Configurazione App › Impostazioni Applicazione', () => {
  test('compare nella scheda Impostazioni Applicazione, accanto a «Azzera dati DB»', async () => {
    const group = await openSettings(); expect(within(group).getByRole('button', { name: /Reset MEV \+ ConsumoTow/ })).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Azzera dati DB' })).toBeInTheDocument();
  });
  test('non c\'è più in Gestione Utenti e Funzioni', async () => {
    render(<AdminPage currentRole="Admin" currentUserId={1} onThemeChange={() => {}} />); await screen.findByText('Elenco utenti'); expect(screen.queryByText(/Reset MEV/)).toBeNull(); expect(screen.queryByText('Reset dati')).toBeNull(); expect(service.resetAll).not.toHaveBeenCalled();
  });
  test('descrive con precisione cosa cancella e cosa no, e la differenza con «Azzera dati DB»', async () => {
    const group = await openSettings(); expect(group).toHaveTextContent('Elimina solo tutte le righe MEV e tutti i dati ConsumoTow'); expect(group).toHaveTextContent('RTI & SUBCO, Ordini e Verbali non vengono toccati'); expect(group).toHaveTextContent('«Azzera dati DB»'); expect(group).toHaveTextContent('irreversibile');
  });
  test('un clic non cancella nulla: servono tre clic (doppia conferma), e a ogni passo c\'è un avviso', async () => {
    const group = await openSettings(); const button = () => within(screen.getByRole('group', { name: 'Reset MEV e ConsumoTow' })).getByRole('button', { name: /MEV|Sei sicuro|Conferma/ });
    fireEvent.click(button()); expect(service.resetAll).not.toHaveBeenCalled(); expect(within(group).getByRole('alert')).toHaveTextContent('Clicca di nuovo per confermare'); expect(button()).toHaveTextContent('Sei sicuro');
    fireEvent.click(button()); expect(service.resetAll).not.toHaveBeenCalled(); expect(within(group).getByRole('alert')).toHaveTextContent('Ultima conferma'); expect(button()).toHaveTextContent('Conferma eliminazione definitiva');
    fireEvent.click(button()); await waitFor(() => expect(service.resetAll).toHaveBeenCalledTimes(1)); expect(service.resetData).not.toHaveBeenCalled();
  });
  test('«Annulla» riporta al primo passo senza cancellare', async () => {
    const group = await openSettings(); fireEvent.click(within(group).getByRole('button', { name: /Reset MEV/ })); fireEvent.click(within(group).getByRole('button', { name: 'Annulla' })); expect(within(group).getByRole('button', { name: /Reset MEV \+ ConsumoTow/ })).toBeInTheDocument(); expect(within(group).queryByRole('alert')).toBeNull();
    fireEvent.click(within(group).getByRole('button', { name: /Reset MEV/ })); expect(service.resetAll).not.toHaveBeenCalled(); expect(within(group).getByRole('alert')).toHaveTextContent('Clicca di nuovo per confermare');
  });
  test('dopo il reset dice l\'esito del server e torna al primo passo (non resta armato)', async () => {
    const group = await openSettings(); for (let i = 0; i < 3; i++) fireEvent.click(within(group).getByRole('button', { name: /Reset MEV|Sei sicuro|Conferma/ }));
    expect(await screen.findByText('Reset completato: 12 righe MEV e 5 ConsumoTow eliminati.')).toBeInTheDocument(); expect(within(screen.getByRole('group', { name: 'Reset MEV e ConsumoTow' })).getByRole('button', { name: /Reset MEV \+ ConsumoTow/ })).toBeEnabled();
  });
  test('se il server rifiuta mostra l\'errore e non resta armato', async () => {
    service.resetAll.mockRejectedValue(new Error('Non hai il permesso')); const group = await openSettings(); for (let i = 0; i < 3; i++) fireEvent.click(within(group).getByRole('button', { name: /Reset MEV|Sei sicuro|Conferma/ }));
    expect(await screen.findByText('Non hai il permesso')).toBeInTheDocument(); expect(within(screen.getByRole('group', { name: 'Reset MEV e ConsumoTow' })).getByRole('button', { name: /Reset MEV \+ ConsumoTow/ })).toBeInTheDocument();
  });
  test('«Azzera dati DB» e «Reset MEV + ConsumoTow» sono due operazioni separate: ognuna chiama la sua', async () => {
    await openSettings(); for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: /Azzera dati DB|Sei sicuro\? Questa operazione|Conferma eliminazione definitiva/, hidden: false }));
    await waitFor(() => expect(service.resetData).toHaveBeenCalledTimes(1)); expect(service.resetAll).not.toHaveBeenCalled();
  });
  test('mentre elimina il tasto è spento (non si invia due volte)', async () => {
    let release; service.resetAll.mockImplementation(() => new Promise(resolve => { release = () => resolve({ message: 'ok' }); })); const group = await openSettings(); for (let i = 0; i < 3; i++) fireEvent.click(within(group).getByRole('button', { name: /Reset MEV|Sei sicuro|Conferma/ }));
    await waitFor(() => expect(within(group).getByRole('button', { name: 'Eliminazione in corso...' })).toBeDisabled()); release(); await screen.findByText('ok'); expect(service.resetAll).toHaveBeenCalledTimes(1);
  });
});
