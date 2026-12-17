// Il nome della sezione e' «Gestione Presenze». Il vecchio nome «Ferie e permessi» non deve riapparire nelle schermate, nei manuali, negli aiuti, nel PDF e nei nomi dei file:
// resta solo dove descrive un TIPO di assenza (la colonna «Ferie e perm.», le X/M/P). Il test legge i sorgenti, cosi' un nome dimenticato si vede subito.
import fs from 'fs';
import path from 'path';

const SRC = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(SRC, file), 'utf8');
// i testi che l'utente vede: il vecchio nome qui non deve esserci
const SCREENS = ['pages/TeamPage.js', 'pages/HomePage.js', 'configuratore/helpTopics.js', 'team/absencePdf.js', 'team/absenceModel.js'];
const OLD = /ferie e permessi/i;
const lines = text => text.split('\n').map((line, i) => ({ line, n: i + 1 })).filter(({ line }) => !line.trim().startsWith('//') && !line.trim().startsWith('/*'));

test.each(SCREENS)('%s: il vecchio nome «Ferie e permessi» non compare nei testi visibili', file => {
  const found = lines(read(file)).filter(({ line }) => OLD.test(line.replace(/\/\/.*$/, ''))).map(({ n, line }) => `${file}:${n} ${line.trim().slice(0, 120)}`);
  expect(found).toEqual([]);
});

test('i nomi dei file esportati (Excel e PDF) cominciano con «Gestione Presenze»', () => {
  expect(read('team/absenceModel.js')).toContain('`Gestione Presenze ${from.slice(0, 7)');
  expect(read('services/mevService.js')).toContain('`Gestione Presenze ${from.slice(0, 7)');
});

test('nel manuale il capitolo si chiama «Gestione Presenze» e «Ferie e permessi» resta solo come tipo di assenza', () => {
  const manual = read('components/help/pageManuals.js');
  expect(manual).toContain("chapter('Gestione Presenze'");
  expect(manual).toContain("memberTitle: 'Gestione Presenze'");
  expect(manual).not.toMatch(/«Ferie e permessi»/i);
  expect(manual).not.toMatch(/chapter\('Ferie e permessi'/i);
});

test('la colonna dei totali si chiama ancora «Ferie e perm.»: sono le assenze, non la sezione', () => {
  expect(read('team/AbsencesPanel.js')).toContain('>Ferie e perm.</th>');
});
