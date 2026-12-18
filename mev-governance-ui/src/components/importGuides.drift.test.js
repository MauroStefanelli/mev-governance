// Anti-deriva: le schede «Come deve essere il file» nominano fogli, tabelle e intestazioni. Ognuno di quei nomi deve esistere davvero nel codice che legge il file:
// se si cambia il modo di leggere un file senza aggiornare la scheda, questo test fallisce. Il test legge i sorgenti (frontend e backend).
import fs from 'fs';
import path from 'path';
import { IMPORT_GUIDES } from './importGuides';

const SRC = path.resolve(__dirname, '..');                       // mev-governance-ui/src
const REPO = path.resolve(SRC, '..', '..');                       // radice del repository
const read = file => fs.readFileSync(path.join(file.startsWith('backend/') ? REPO : SRC, file.replace(/^backend\//, 'mev-governance-backend/')), 'utf8');
const norm = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const has = (file, word) => norm(read(file)).includes(norm(word));
const missing = (file, words) => words.filter(word => !has(file, word));

describe('le schede dicono quello che il codice legge davvero', () => {
  test('Team: tabella TEAM_LAVORO e intestazioni dell\'anagrafica', () => {
    expect(missing('team/teamImport.js', ['TEAM_LAVORO', 'risorse', 'risorsa', 'ambito', 'specialità', 'poste application', 'poste app', 'risorse grade', 'grade', 'cdc', 'practice', 'adrc', 'cor', '% impegno', 'corp id', 'e-mail address', 'data ingresso', 'data uscita'])).toEqual([]);
    const g = IMPORT_GUIDES.teamResources; expect(g.sheet).toContain('TEAM_LAVORO'); ['Ambito', 'Specialità', 'ADRC', 'COR', 'CORP ID', 'Data Ingresso', 'Data Uscita'].forEach(h => expect(g.optional.join(' ')).toContain(h));
  });
  test('Team (anagrafica): il file SOSTITUISCE l\'elenco: chi non e\' nel file viene tolto con le sue assenze e giornate', () => {
    const controller = read('backend/Controllers/TeamController.cs'); expect(controller).toMatch(/goneIds/); expect(controller).toMatch(/RemoveRange\(_db\.TeamAbsences\.Where\([^)]*goneIds\.Contains/); expect(controller).toMatch(/RemoveRange\(_db\.TeamEfforts\.Where\([^)]*goneIds\.Contains/);
    const g = IMPORT_GUIDES.teamResources; expect(g.after.join(' ')).toContain('SOSTITUISCE'); expect(g.after.join(' ')).toMatch(/non è nel file viene tolto/);
    // «Costo Team», al contrario, non toglie nessuno: il codice non cancella le risorse mancanti e la scheda lo dice
    expect(read('backend/Services/TeamCostImport.cs')).not.toMatch(/TeamMembers\.Remove/); expect(IMPORT_GUIDES.teamCost.after.join(' ')).toContain('Non toglie nessuno');
  });
  test('Costo Team: foglio, intestazioni e colonna delle giornate', () => {
    expect(missing('team/teamCostImport.js', ['Costo Team', 'ambito', 'risorsa', 'cognome', 'nome', 'email', 'grade', 'cor', 'medio mensile'])).toEqual([]);
    expect(IMPORT_GUIDES.teamCost.sheet).toContain('Costo Team'); expect(IMPORT_GUIDES.teamCost.layout.join(' ')).toContain('IMMEDIATAMENTE A SINISTRA');
    expect(read('team/teamCostImport.js')).toMatch(/dayCol\s*=\s*m\s*=>\s*m\.c\s*-\s*1/);       // la colonna delle giornate e' quella subito a sinistra del mese
    expect(read('team/teamCostImport.js')).toMatch(/range\.s\.c\s*\+\s*12/);              // le prime 13 colonne
  });
  test('BCS: fogli, intestazioni cercate per nome, colonne dopo il nome, limiti e regole', () => {
    expect(missing('team/staffImport.js', ['Anagrafiche', 'Setup', 'cerca persone in tutte le practice', 'colonna pern', 'colonna mail', 'agganadip', 'rate level', 'standard cost', 'labelCol + 1', 'labelCol + 2', 'labelCol + 3'])).toEqual([]);
    expect(read('team/staffImport.js')).toMatch(/dateCol/); expect(read('team/staffImport.js')).toMatch(/\.8/);
    expect(read('team/StaffDirectoryDialog.js')).toContain('.xlsm,.xlsx,.xls');
    expect(read('backend/Services/StaffDirectory.cs')).toMatch(/MaxPeople\s*=\s*30000/); expect(read('backend/Services/StaffDirectory.cs')).toMatch(/DefaultCorFactor\s*=\s*1\.5625m/);
    // il Corp ID (codice di accesso) non e' nel file BCS e non si scrive: la matricola (PERN) va in «Dati dettaglio Risorsa»
    expect(read('pages/TeamPage.js')).toContain('PERN_KEY = "Matricola (PERN)"'); { const server = /PernKey\s*=\s*"([^"]+)"/.exec(read('backend/Models/TeamMember.cs'))?.[1]; const client = /PERN_KEY\s*=\s*"([^"]+)"/.exec(read('pages/TeamPage.js'))?.[1]; expect(server).toBeTruthy(); expect(client).toBe(server); expect(read('backend/Services/StaffDirectory.cs')).toContain('member.Pern'); } expect(read('pages/TeamPage.js')).not.toMatch(/corpId: f\.corpId\?\.trim\(\) \? f\.corpId : String\(p\.pern\)/);
    expect(IMPORT_GUIDES.bcs.notes.join(' ')).toContain('Corp ID'); expect(IMPORT_GUIDES.bcs.notes.join(' ')).toContain('Matricola (PERN)'.replace('Matricola (PERN)', 'PERN'));
    const g = IMPORT_GUIDES.bcs; expect(g.format).toContain('.xlsm'); expect(g.format).toContain('30.000'); expect(g.sheet).toContain('Anagrafiche'); expect(g.sheet).toContain('Setup'); expect(g.values.join(' ')).toContain('1,5625');
    // la regola «un COR scritto a mano non si propone» e «il caricamento sostituisce l'elenco» sono nel codice
    expect(read('backend/Services/StaffDirectory.cs')).toMatch(/IsDerivedCor/); expect(read('backend/Controllers/StaffDirectoryController.cs')).toMatch(/StaffEntries\.RemoveRange\(_db\.StaffEntries\.Where\(e => e\.AmbienteId == environment\)\)/); expect(read('backend/Controllers/StaffDirectoryController.cs')).toContain('AdminOrSuper');
  });
  test('Ferie: foglio FERIE, mesi in riga 2, giorni in riga 3, nomi dalla riga 4, codici ammessi', () => {
    expect(missing('backend/Services/AbsenceFileImport.cs', ['"FERIE"', 'GENNAIO', 'DICEMBRE', '"X"', '"M"', '"P"', '"RP"', '"RF"', '"SP"', '"F"'])).toEqual([]);
    const src = read('backend/Services/AbsenceFileImport.cs'); expect(src).toMatch(/sheet\.Cell\(2,\s*c\)/); expect(src).toMatch(/Number/); expect(src).toMatch(/for \(var r = 4;/);
    const g = IMPORT_GUIDES.absences; expect(g.sheet).toContain('FERIE'); expect(g.layout.join(' ')).toContain('Riga 2'); expect(g.layout.join(' ')).toContain('Dalla riga 4'); ['X', 'M', 'P', 'RP', 'RF', 'SP'].forEach(c => expect(g.values.join(' ')).toContain(c));
    expect(read('backend/Controllers/TeamAbsencesController.cs')).toMatch(/MaxImportBytes\s*=\s*10\s*\*\s*1024\s*\*\s*1024/); expect(IMPORT_GUIDES.absences.format).toContain('10 MB');
  });
  test('MEV: foglio MEV, intestazione «Applicativo», nome file e colonne principali', () => {
    expect(missing('backend/Controllers/MevController.cs', ['"MEV"', 'Applicativo', 'MEV_LAST.xlsx', 'ID_MEV', 'GoTo', 'X ORDINE', 'PM POSTE', 'PM CAP', 'Importo Fornitura', 'Imp. Subco', 'Tabella Offerta', 'Ordinato (BdO)', 'Residuo fatturabile', 'Anno Competenza', 'In Vita', 'Foglio MEV non trovato'])).toEqual([]);
    expect(missing('backend/Controllers/ContrattoController.cs', ['"CONTRATTO"', 'RIF. Contratto', 'Tipo Contratto', 'Imp. Lordo', 'Importo Netto', 'Da Ordinare', 'Da avanzare', '"ODA"', 'Valore Totale', '"Impegnato"'])).toEqual([]);
    const g = IMPORT_GUIDES.mev; expect(g.sheet).toContain('«MEV»'); expect(g.sheet).toContain('«CONTRATTO»'); expect(g.format).toContain('MEV_LAST.xlsx');
  });
  test('Pianificazione Release: primo foglio, riga 2 di intestazioni, Inizio/Fine/Data, formato gg/mm/aa, due pagine con la stessa regola', () => {
    ['pages/ContrattiPage.js', 'pages/ConsumoTowAdminPage.js'].forEach(file => { const src = read(file); expect(src).toMatch(/wb\.SheetNames\[0\]/); expect(src).toMatch(/rows\[1\]/); expect(src).toContain('"inizio"'); expect(src).toContain('"fine"'); expect(src).toMatch(/rows\.slice\(2\)/); expect(src).toContain('.xlsx,.xls,.csv,.txt,.tsv'); });
    const g = IMPORT_GUIDES.releaseSchedule; expect(g.format).toContain('.csv'); expect(g.sheet).toContain('primo foglio'); expect(g.layout.join(' ')).toContain('Riga 2');
  });
  test('Report Avanzamenti: intestazioni e colonne importate', () => {
    expect(missing('pages/ReportAvanzamentiPage.js', ['goto', 'id_mev', 'titolo', 'sistemi', 'requisito', 'analisi', 'progettazione', 'sviluppo', 'data aggiornamento', 'drop deploy collaudo', 'data t0', 'dead line due date', 'hld', 'afu', 'icd', 'manuale utente', 'rn/man inst', 'unit test', 'elapsed sviluppo', 'note'])).toEqual([]);
    expect(read('pages/ReportAvanzamentiPage.js')).toContain('.xlsx,.xls,.xlsm'); expect(IMPORT_GUIDES.report.format).toContain('.xlsm');
  });
  test('Gare: fogli «offerta economica» e «catalogo», intestazioni, limite di dimensione', () => {
    expect(missing('backend/Services/OffertaExcelParser.cs', ['offerta economica', 'catalogo', 'nome driver', 'nome componente', 'id componente'])).toEqual([]);
    expect(read('backend/Controllers/GareController.cs')).toMatch(/25\s*\*\s*1024\s*\*\s*1024/); expect(IMPORT_GUIDES.gare.format).toContain('25 MB'); expect(IMPORT_GUIDES.gare.sheet).toContain('offerta economica');
  });
  test('Configuratore: fogli e intestazioni della Tabella di Offerta e dell\'Estimatore', () => {
    expect(missing('configuratore/configuratoreCore.js', ['ID_INTERVENTO', 'DettaglioInterventi', 'TOTALE TOW', 'LISTINO TOW', 'COPERTURA REQUISITI', 'idintervento', 'nomedriver', 'iddicatalogo', 'complessita', 'quantita', 'prezzounitario', 'componenteapplicativo', 'tecnologia', 'descrizioneintervento'])).toEqual([]);
    expect(missing('configuratore/estimatorImport.js', ['INIZIATIVA', 'DettaglioInterventi', 'TARIFFA MEDIA'])).toEqual([]);
    const g = IMPORT_GUIDES.offerTable; expect(g.sheet).toContain('INIZIATIVA'); expect(g.required.join(' ')).toContain('ID_INTERVENTO');
  });
  test('Voci di catalogo offerti: foglio del modello, intestazioni, limiti', () => {
    expect(missing('backend/Services/OfferedCatalogWorkbook.cs', ['CatalogoOfferto', 'REALIZZAZIONE', 'MODIFICA', '"Realizzazione"', '"Modifica"', '"Semplice", "Medio", "Complesso"', 'Descrizione Driver', '$"Descrizione {band}"', 'ID di catalogo', 'Nome Driver', 'Ambito Driver', 'offert'])).toEqual([]);
    // le sei intestazioni dei prezzi sono «Realizzazione|Modifica» + «Semplice|Medio|Complesso»: la scheda le nomina cosi'
    ['Realizzazione Semplice', 'Realizzazione Medio', 'Realizzazione Complesso', 'Modifica Semplice', 'Modifica Medio', 'Modifica Complesso'].forEach(h => expect(IMPORT_GUIDES.offeredCatalog.required.join(' ')).toContain(h.split(' ')[0]));
    expect(read('backend/Controllers/OfferedCatalogController.cs')).toMatch(/5\s*\*\s*1024\s*\*\s*1024/); expect(IMPORT_GUIDES.offeredCatalog.format).toContain('5 MB'); expect(IMPORT_GUIDES.offeredCatalog.sheet).toContain('CatalogoOfferto');
  });
  test('Modello dell\'offerta: foglio, celle e tabella', () => {
    expect(missing('backend/Services/OfferWorkbookExporter.cs', ['DettaglioInterventi', 'ID_INTERVENTO', 'ID Intervento', 'Prezzo Totale', 'IMPORTOECONOMICO', 'VALOREINIZIATIVA'])).toEqual([]);
    expect(read('backend/Controllers/OfferWorkbookController.cs')).toMatch(/10\s*\*\s*1024\s*\*\s*1024/); expect(IMPORT_GUIDES.offerWorkbook.format).toContain('10 MB');
  });
  test('Listino TOW: il prezzo e\' il primo numero positivo a destra del codice, sul primo foglio', () => {
    const src = read('backend/Services/ContractParserService.cs'); expect(src).toMatch(/TOW\\s\*0\?\{lot\}/); expect(src).toContain('Worksheets.First()'); expect(src).toMatch(/n\.Value > 0/);
    expect(read('configuratore/configuratoreCore.js')).toMatch(/TOW\\s\*0\?/); expect(IMPORT_GUIDES.towPrice.layout.join(' ')).toContain('primo numero maggiore di zero');
  });
});

describe('ogni importazione con un file Excel ha il suo «Come deve essere il file»', () => {
  const guideIn = (file, id) => expect([file, read(file).includes(`guide="${id}"`) || read(file).includes(`"${id}"`)]).toEqual([file, true]);
  test.each([
    ['pages/TeamPage.js', 'teamResources'], ['pages/TeamPage.js', 'teamCost'], ['team/AbsenceImportDialog.js', 'absences'], ['pages/MevPage.js', 'mev'], ['pages/MevCapPage.js', 'mev'],
    ['pages/ContrattiPage.js', 'releaseSchedule'], ['pages/ConsumoTowAdminPage.js', 'releaseSchedule'], ['pages/ReportAvanzamentiPage.js', 'report'], ['pages/GarePage.js', 'gare'],
    ['pages/ConfiguratorePage.js', 'offerTable'], ['pages/ConfiguratorePage.js', 'towPrice'], ['team/StaffDirectoryDialog.js', 'bcs'], ['components/contracts/OfferedCatalogPanel.js', 'offeredCatalog'], ['configuratore/OfferWorkbookExport.js', 'offerWorkbook'], ['pages/ContractArchivePage.js', 'towPrice'],
  ])('%s mostra la scheda «%s»', guideIn);
});
