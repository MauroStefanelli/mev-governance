using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MevGovernanceBackend.Controllers;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;

// L'anagrafica aziendale (file BCS): si sceglie una persona da un elenco e la scheda della risorsa si compila. Si riconosce dalla MATRICOLA (ci sono omonimi);
// il COR non e' nel file e si ricava dall'ADRC; un nuovo file mostra le differenze e le applica solo se confermate; solo Admin e SuperAdmin.
public static class StaffDirectoryRegression
{
    static JsonElement J(object? value) => JsonDocument.Parse(JsonSerializer.Serialize(value is ObjectResult o ? o.Value : value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement;
    static StaffDirectory.Row R(string? pern, string? name, string? email = null, string? grade = "D03R1", string? cdc = "IT01C00039", string? practice = "ABL_C&CA", decimal? adrc = 418.0865877827154m) => new(pern, name, email, grade, cdc, practice, adrc);
    static StaffEntry E(string pern, string name, string? email = null, string? grade = "D03R1", decimal? adrc = 400m) => new() { Pern = pern, Name = name, NameKey = AbsenceCalendar.NameKey(name), Squashed = StaffDirectory.Squash(name), Email = email, Grade = grade, Cdc = "IT01C00001", Practice = "P1", Adrc = adrc };

    public static async Task Run(AppDbContext db, Action<bool, string> check)
    {
        // ---- la costruzione dell'elenco (senza database) ----
        check(StaffDirectory.NormalizePern(" 195330 ") == "195330" && StaffDirectory.NormalizePern("195330.0") == "195330" && StaffDirectory.NormalizePern("30126987") == "30126987" && StaffDirectory.NormalizePern("") == null && StaffDirectory.NormalizePern(null) == null && StaffDirectory.NormalizePern(new string('9', 41)) == null, "la matricola e' scritta sempre uguale (spazi e «.0» tolti); vuota o assurda: nessuna");
        var plan = StaffDirectory.Build(new[] { R("1", "FAGOTTI MARCO", "marco.fagotti@x.com"), R("2", "CATAPANO ANGELO"), R("3", "CATAPANO ANGELO"), R(null, "SENZA MATRICOLA"), R("4", ""), R("5", "  ", null), R("1", "FAGOTTI MARCO", "nuova@x.com") }, 7);
        check(plan.Entries.Count == 3 && plan.Skipped == 3 && plan.Duplicates == 1, "tre persone (due omonimi con matricole diverse restano due); senza matricola o senza nome scartate; matricola ripetuta: una sola");
        check(plan.Entries.Single(e => e.Pern == "1").Email == "nuova@x.com" && plan.Entries.All(e => e.AmbienteId == 7), "su una matricola ripetuta vale l'ultima riga; ogni persona e' del contratto giusto");
        check(plan.Warnings.Any(w => w.Contains("3 righe senza matricola")) && plan.Warnings.Any(w => w.Contains("1 matricole")), "gli avvisi dicono quante righe sono state scartate e quante matricole ripetute");
        check(StaffDirectory.Build(new[] { R("1", "A B", adrc: -5m), R("2", "C D", adrc: 0m), R("3", "E F", adrc: 999999m), R("4", "G H", adrc: null), R("5", "I L", adrc: 418.0865877827154m) }, 1).Entries.Select(e => e.Adrc).SequenceEqual(new decimal?[] { null, null, null, null, 418.0866m }), "un ADRC negativo, zero o assurdo non si salva; gli altri a 4 decimali");
        check(StaffDirectory.Build(new[] { R("1", "Mario Rossi", "ROSSI@X.COM  ") }, 1).Entries[0] is { Email: "rossi@x.com", NameKey: "mario rossi" }, "l'e-mail e' in minuscolo senza spazi; la chiave del nome non dipende dall'ordine");
        var longRow = StaffDirectory.Build(new[] { new StaffDirectory.Row("1", new string('x', 300), null, new string('g', 90), new string('c', 90), new string('p', 300), 1m) }, 1).Entries[0];
        check(longRow.Name.Length == 200 && longRow.Grade!.Length == 40 && longRow.Cdc!.Length == 60 && longRow.Practice!.Length == 120, "testi troppo lunghi tagliati ai limiti della tabella");
        check(StaffDirectory.Build(Enumerable.Range(1, StaffDirectory.MaxPeople + 5).Select(i => R(i.ToString(), $"P{i} X")), 1) is { } big && big.Entries.Count == StaffDirectory.MaxPeople && big.Warnings.Any(w => w.Contains("più di")), "oltre il limite si leggono le prime e si dice");
        check(StaffDirectory.Build(null, 1).Entries.Count == 0, "un elenco assente non rompe niente");

        // ---- il COR dal'ADRC ----
        check(StaffDirectory.CorFrom(418.09m, 1.5625m) == 653.27m && StaffDirectory.CorFrom(401m, 1.5625m) == 626.56m && StaffDirectory.CorFrom(295.5454227768328m, 1.5625m) == 461.79m, "COR = ADRC x 1,5625, a due decimali (i valori del Team: 653,27 / 626,56 / 461,79)");
        check(StaffDirectory.CorFrom(null, 1.5625m) == null && StaffDirectory.CorFrom(0m, 1.5625m) == null && StaffDirectory.CorFrom(-1m, 1.5625m) == null, "senza ADRC non c'e' COR (non si inventa zero)");
        check(StaffDirectory.CorFrom(0.01m, 0.5m) == 0.01m && StaffDirectory.CorFrom(0.03m, 0.5m) == 0.02m, "mezzo centesimo verso l'alto");
        check(StaffDirectory.ValidFactor(1.5625m) && StaffDirectory.ValidFactor(0.01m) && StaffDirectory.ValidFactor(10m) && !StaffDirectory.ValidFactor(0m) && !StaffDirectory.ValidFactor(-1m) && !StaffDirectory.ValidFactor(10.01m), "coefficiente valido tra 0,01 e 10");
        var fill = StaffDirectory.FillFor(E("9", "ROSSI MARIO", "r@x.com", "A1", 401.123m), 1.5625m);
        check(fill.Adrc == 401.12m && fill.Cor == 626.75m && fill.Grade == "A1" && fill.Pern == "9", "scegliendo una persona la scheda riceve ADRC a due decimali e il COR calcolato");

        // ---- la ricerca ----
        var all = new List<StaffEntry> { E("1", "ROSSI MARIO"), E("2", "ROSSI MARIA"), E("3", "ROSSINI LUCA"), E("4", "VERDI MARIO ROSSI"), E("5", "D'ANGELO SERENA"), E("6", "BUSA' MARIO"), E("7", "CATAPANO ANGELO", grade: "C03O2"), E("8", "CATAPANO ANGELO", grade: "B64N2") };
        check(StaffDirectory.Search(all, "rossi mario").Select(e => e.Pern).SequenceEqual(new[] { "1", "4" }), "«rossi mario» trova MARIO ROSSI e VERDI MARIO ROSSI, prima il nome uguale; non trova ROSSI MARIA");
        check(StaffDirectory.Search(all, "MARIO ROSSI").Select(e => e.Pern).First() == "1", "l'ordine delle parole non conta");
        check(StaffDirectory.Search(all, "ross").Select(e => e.Pern).ToArray() is { Length: 4 } r4 && r4[^1] == "4", "poche lettere bastano; chi inizia con la parola viene prima di chi la contiene dentro");
        var rank = new List<StaffEntry> { E("a", "ZZ MARIO ROSSI"), E("b", "MARIO ROSSI"), E("c", "ROSSINI MARIO"), E("d", "AA ROSSI MARIOTTI") };
        check(StaffDirectory.Search(rank, "mario rossi").First().Pern == "b" && StaffDirectory.Search(new List<StaffEntry> { E("x", "AAA MARIO ROSSI"), E("y", "MARIO ROSSI") }, "rossi mario").First().Pern == "y", "il nome identico a quello cercato (a meno dell'ordine) viene sempre per primo");
        check(StaffDirectory.Search(new List<StaffEntry> { E("1", "AAA BERROSSI"), E("2", "ZZZ ROSSI"), E("3", "BBB ROSSINI") }, "rossi").Select(e => e.Pern).SequenceEqual(new[] { "2", "3", "1" }), "chi ha una parola che INIZIA con quella cercata viene prima di chi la contiene soltanto (anche se questo e' alfabeticamente prima)");
        check(StaffDirectory.Search(all, "dangelo").Count == 1 && StaffDirectory.Search(all, "busa").Count == 1 && StaffDirectory.Search(all, "busà mario").Count == 1, "apostrofi e accenti non impediscono di trovare");
        check(StaffDirectory.Search(all, "catapano angelo").Count == 2, "due omonimi: si trovano tutti e due, sta all'utente scegliere (diversi per matricola e grade)");
        check(StaffDirectory.Search(all, "r").Count == 0 && StaffDirectory.Search(all, " ").Count == 0 && StaffDirectory.Search(all, null).Count == 0 && StaffDirectory.Search(all, "zzzzz").Count == 0, "con meno di 2 caratteri o senza corrispondenze: elenco vuoto");
        check(StaffDirectory.Search(Enumerable.Range(1, 200).Select(i => E(i.ToString(), $"ROSSI {i:000}")).ToList(), "rossi", 5).Count == 5 && StaffDirectory.Search(all, "rossi", 0).Count == 1 && StaffDirectory.Search(Enumerable.Range(1, 150).Select(i => E(i.ToString(), $"ROSSI {i:000}")).ToList(), "rossi", 5000).Count == 100, "il numero di risultati e' limitato (tra 1 e 100)");

        // ---- il confronto con le risorse del Team ----
        var directory = new List<StaffEntry> { E("1", "STEFANELLI MAURO", "mauro@x.com", "D03R1", 418.09m), E("2", "FABBRI MAURIZIO", "fm@x.com", "D04C1", 401m), E("3", "CATAPANO ANGELO", "a1@x.com", "C03O2", 300m), E("4", "CATAPANO ANGELO", "a2@x.com", "B64N2", 250m), E("5", "NUOVO COLLEGA", null, "A01T4", 200m) };
        TeamMember M(int id, string name, string? email = null, string? corp = null, string? grade = null, decimal? adrc = null, decimal? cor = null) => new() { Id = id, AmbienteId = 1, Risorsa = name, Email = email, CorpId = corp, Grade = grade, Adrc = adrc, Cor = cor };
        var members = new List<TeamMember> { new TeamMember { Id = 10, AmbienteId = 1, Risorsa = "Stefanelli Mauro", Email = "MAURO@x.com", Grade = "D03R1", Cdc = "IT01C00001", Practice = "P1", Adrc = 418.09m, Cor = 653.27m }, M(11, "Maurizio Fabbri", grade: "C04C2", adrc: 337m, cor: 526.56m), M(12, "Catapano Angelo"), new TeamMember { Id = 13, AmbienteId = 1, Risorsa = "Catapano Angelo", Extra = new Dictionary<string, string> { [TeamMember.PernKey] = "4" } }, M(17, "Catapano Angelo", corp: "4"), M(14, "Mai Visto"), M(15, "Collega Nuovo", "nuovo@x.com"), M(16, "Altro Sconosciuto") };
        var cmp = StaffDirectory.CompareWithTeam(members, directory, 1.5625m);
        check(cmp.Same == 1 && cmp.Diffs.Count == 3 && cmp.NotFound.SequenceEqual(new[] { "Mai Visto", "Altro Sconosciuto" }) && cmp.Ambiguous.SequenceEqual(new[] { "Catapano Angelo", "Catapano Angelo" }), "uno uguale, tre da aggiornare (Fabbri, Catapano per matricola, Collega Nuovo per nome); chi non e' nell'elenco e' a parte; gli omonimi senza matricola (anche se hanno un Corp ID uguale a una matricola) sono ambigui e non si toccano");
        var fabbri = cmp.Diffs.Single(d => d.MemberId == 11); check(fabbri.Reason == "nome" && fabbri.Changes.Select(c => c.Field).SequenceEqual(new[] { "grade", "cdc", "practice", "adrc", "cor" }) && fabbri.Changes.Single(c => c.Field == "cor") is { Old: "526.56", New: "626.56" }, "Fabbri: abbinato per nome (l'ordine delle parole non conta); cambiano GRADE, CDC, Practice, ADRC e COR (derivato da ADRC x coefficiente)");
        var stef = cmp.Diffs.SingleOrDefault(d => d.MemberId == 10); check(stef == null, "Stefanelli, con la stessa e-mail e gli stessi valori, non risulta tra le differenze");
        var cat = cmp.Diffs.Single(d => d.MemberId == 13); check(cat.Pern == "4" && cat.Reason == "matricola", "tra due omonimi decide la matricola (PERN) scritta nei dati di dettaglio della risorsa");
        check(!cmp.Diffs.Any(d => d.MemberId == 17), "il Corp ID NON e' la matricola: una risorsa con il Corp ID «4» e nessuna matricola nei dati di dettaglio resta ambigua");
        check(new TeamMember { Extra = new Dictionary<string, string> { [TeamMember.PernKey] = "  77 " } }.Pern == "77" && new TeamMember { Extra = new Dictionary<string, string> { [TeamMember.PernKey] = " " } }.Pern == null && new TeamMember().Pern == null && new TeamMember { CorpId = "MSTEFANE" }.Pern == null, "la matricola si legge dai dati di dettaglio (senza spazi); vuota o assente: nessuna; il Corp ID non la sostituisce");
        var mailMatch = StaffDirectory.CompareWithTeam(new List<TeamMember> { M(20, "Nome Diverso Del Tutto", "mauro@x.com") }, directory, 1.5625m); check(mailMatch.Diffs.Single().Pern == "1" && mailMatch.Diffs.Single().Reason == "e-mail", "l'e-mail abbina anche con un nome scritto in modo diverso");
        var manualCor = StaffDirectory.CompareWithTeam(new List<TeamMember> { new TeamMember { Id = 21, AmbienteId = 1, Risorsa = "Fabbri Maurizio", Grade = "D04C1", Cdc = "IT01C00001", Practice = "P1", Adrc = 401m, Cor = 700m } }, directory, 1.5625m);
        check(manualCor.Same == 1 && manualCor.Diffs.Count == 0, "un COR scritto a mano (diverso da ADRC x coefficiente) e' una scelta: non si tocca, e se il resto e' uguale la risorsa e' a posto");
        var noCor = StaffDirectory.CompareWithTeam(new List<TeamMember> { M(22, "Fabbri Maurizio", grade: "D04C1", adrc: 401m) }, directory, 1.5625m); check(noCor.Diffs.Single().Changes.Select(c => c.Field).SequenceEqual(new[] { "cdc", "practice", "cor" }), "senza COR nella scheda, il COR si propone");
        var otherFactor = StaffDirectory.CompareWithTeam(new List<TeamMember> { M(23, "Fabbri Maurizio", grade: "D04C1", adrc: 401m, cor: 626.56m) }, directory, 2m); check(otherFactor.Diffs.Single().Changes.All(c => c.Field != "cor"), "con un coefficiente diverso, un COR che non e' ADRC x coefficiente e' trattato come scritto a mano");
        // il COR calcolato dall'ADRC di prima resta proponibile; un COR scritto a mano no
        var kept = new TeamMember { Id = 30, AmbienteId = 1, Risorsa = "Fabbri Maurizio", Grade = "D04C1", Cdc = "IT01C00001", Practice = "P1", Adrc = 401m, Cor = 526.56m, CorBasis = 337m };
        check(StaffDirectory.IsDerivedCor(kept, 1.5625m) && StaffDirectory.CompareWithTeam(new List<TeamMember> { kept }, directory, 1.5625m).Diffs.Single().Changes.Single().Field == "cor", "ADRC gia' aggiornato (401) e COR ancora calcolato da 337: il COR si propone");
        kept.CorBasis = null; check(!StaffDirectory.IsDerivedCor(kept, 1.5625m) && StaffDirectory.CompareWithTeam(new List<TeamMember> { kept }, directory, 1.5625m).Diffs.Count == 0, "senza l'ADRC di partenza ricordato, lo stesso COR e' considerato scritto a mano e non si propone");
        kept.Cor = 700m; kept.CorBasis = 337m; check(!StaffDirectory.IsDerivedCor(kept, 1.5625m), "un COR che non corrisponde a nessun ADRC noto e' scritto a mano, anche se c'e' un ADRC di partenza");
        check(!StaffDirectory.IsDerivedCor(new TeamMember { Adrc = 401m }, 1.5625m) && !StaffDirectory.IsDerivedCor(new TeamMember { Cor = 626.56m }, 1.5625m), "senza COR, o senza ADRC ne' ADRC di partenza, non e' un COR calcolato");
        var emptyFile = StaffDirectory.CompareWithTeam(members, new List<StaffEntry>(), 1.5625m); check(emptyFile.Diffs.Count == 0 && emptyFile.NotFound.Count == members.Count, "un elenco vuoto non propone modifiche");
        var noAdrc = StaffDirectory.CompareWithTeam(new List<TeamMember> { M(24, "Nuovo Collega", grade: "X", adrc: 50m, cor: 78.13m) }, new List<StaffEntry> { E("5", "NUOVO COLLEGA", null, "A01T4", null) }, 1.5625m); check(noAdrc.Diffs.Single().Changes.All(c => c.Field is "grade" or "cdc" or "practice"), "se il file non ha l'ADRC, ADRC e COR della scheda non si cancellano");

        // ---- il controller: ruoli, sostituzione, contratti separati, applicazione ----
        var env = new Ambiente { CodiceContratto = "STAFF-1", IsActive = true }; var other = new Ambiente { CodiceContratto = "STAFF-2", IsActive = true }; db.Ambienti.AddRange(env, other); await db.SaveChangesAsync();
        ControllerContext Ctx(string role, int ambiente) => new() { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, role), new Claim("ambienteId", ambiente.ToString()), new Claim(ClaimTypes.NameIdentifier, "1"), new Claim(ClaimTypes.Name, "tester") }, "test")) } };
        StaffDirectoryController Ctl(string role, int ambiente) => new(db) { ControllerContext = Ctx(role, ambiente) };
        var admin = Ctl("Admin", env.Id);
        check(J(admin.Status()).GetProperty("loaded").GetBoolean() == false && J(admin.Status()).GetProperty("corFactor").GetDecimal() == 1.5625m, "senza nessun file: «non caricato» e coefficiente di partenza 1,5625");
        check(J(admin.SearchPeople("rossi", 30)).GetProperty("loaded").GetBoolean() == false, "la ricerca senza elenco lo dice");
        check(admin.Import(new StaffDirectoryController.ImportRequest(new List<StaffDirectory.Row>(), "a.xlsm", null, true)) is BadRequestObjectResult && admin.Import(new StaffDirectoryController.ImportRequest(null, "a.xlsm", null, true)) is BadRequestObjectResult && admin.Import(new StaffDirectoryController.ImportRequest(new List<StaffDirectory.Row> { R(null, "X Y") }, "a.xlsm", null, true)) is BadRequestObjectResult, "un file senza persone valide e' rifiutato (400) e non cancella nulla");
        // risorse del Team del contratto 1
        db.TeamMembers.AddRange(new TeamMember { AmbienteId = env.Id, Risorsa = "Fabbri Maurizio", Email = "fm@x.com", Grade = "C04C2", Adrc = 337m, Cor = 526.56m, Cdc = "OLD", Practice = "OLD" }, new TeamMember { AmbienteId = env.Id, Risorsa = "Stefanelli Mauro", Grade = "D03R1", Adrc = 418.09m, Cor = 653.27m, Cdc = "IT01C00039", Practice = "ABL_C&CA" }, new TeamMember { AmbienteId = other.Id, Risorsa = "Fabbri Maurizio", Grade = "ZZZ" });
        await db.SaveChangesAsync();
        var rows1 = new List<StaffDirectory.Row> { R("100", "FABBRI MAURIZIO", "fm@x.com", "D04C1", "IT01C00074", "ABL_DCX", 401m), R("101", "STEFANELLI MAURO", null, "D03R1", "IT01C00039", "ABL_C&CA", 418.09m), R("102", "FAGOTTI MARCO", "marco@x.com", "E4LO1", "IT01C00260", "ABL_MALS", 831.44m), R("103", "CATAPANO ANGELO", null, "C03O2", "IT01C00001", "P", 300m), R("104", "CATAPANO ANGELO", null, "B64N2", "IT01C00089", "P", 250m) };
        var preview = J(admin.Import(new StaffDirectoryController.ImportRequest(rows1, "BCS_26.11.xlsm", "2026-11-30", false)));
        check(!preview.GetProperty("applied").GetBoolean() && preview.GetProperty("people").GetInt32() == 5 && db.StaffEntries.Count(e => e.AmbienteId == env.Id) == 0 && !db.StaffDirectories.Any(d => d.AmbienteId == env.Id), "l'anteprima non salva niente");
        check(preview.GetProperty("teamChanges").GetArrayLength() == 1 && preview.GetProperty("teamSame").GetInt32() == 1 && preview.GetProperty("added").GetInt32() == 5 && preview.GetProperty("removed").GetInt32() == 0, "l'anteprima dice quante risorse cambierebbero, quante sono a posto, quante persone sono nuove");
        var done = J(admin.Import(new StaffDirectoryController.ImportRequest(rows1, "BCS_26.11.xlsm", "2026-11-30", true)));
        check(done.GetProperty("applied").GetBoolean() && db.StaffEntries.Count(e => e.AmbienteId == env.Id) == 5, "caricato: cinque persone");
        var st = J(admin.Status()); check(st.GetProperty("loaded").GetBoolean() && st.GetProperty("people").GetInt32() == 5 && st.GetProperty("fileName").GetString() == "BCS_26.11.xlsm" && st.GetProperty("fileDate").GetString() == "2026-11-30" && st.GetProperty("importedBy").GetString() == "tester", "lo stato dice file, data del file, persone e chi l'ha caricato");
        check(db.TeamMembers.Single(t => t.AmbienteId == env.Id && t.Risorsa == "Fabbri Maurizio").Grade == "C04C2", "caricare l'elenco NON cambia da solo le risorse del Team");
        var found = J(admin.SearchPeople("fagotti marco", 30)); check(found.GetProperty("total").GetInt32() == 1 && found.GetProperty("results")[0].GetProperty("grade").GetString() == "E4LO1" && found.GetProperty("results")[0].GetProperty("adrc").GetDecimal() == 831.44m && found.GetProperty("results")[0].GetProperty("cor").GetDecimal() == 1299.13m && found.GetProperty("results")[0].GetProperty("pern").GetString() == "102", "la ricerca restituisce GRADE, CDC, Practice, ADRC e il COR calcolato (831,44 x 1,5625 = 1.299,13)");
        check(J(admin.SearchPeople("catapano", 30)).GetProperty("results").GetArrayLength() == 2 && J(admin.SearchPeople("c", 30)).GetProperty("tooShort").GetBoolean(), "gli omonimi compaiono tutti e due; con un solo carattere non si cerca");
        check(J(Ctl("Admin", other.Id).SearchPeople("fagotti", 30)).GetProperty("loaded").GetBoolean() == false && J(Ctl("Admin", other.Id).Status()).GetProperty("people").GetInt32() == 0, "un altro contratto non vede l'elenco di questo");
        var otherAdmin = Ctl("Admin", other.Id); otherAdmin.Import(new StaffDirectoryController.ImportRequest(new List<StaffDirectory.Row> { R("900", "FAGOTTI ALTRO", null, "Z9", "IT01C00999", "PX", 100m), R("901", "SOLO ALTRO CONTRATTO", null, "Z8", "IT01C00998", "PY", 90m) }, "altro.xlsm", null, true));
        check(J(admin.SearchPeople("fagotti", 30)).GetProperty("total").GetInt32() == 1 && J(admin.SearchPeople("fagotti", 30)).GetProperty("results")[0].GetProperty("pern").GetString() == "102", "la ricerca vede solo le persone del proprio contratto (FAGOTTI c'e' in due contratti, ne compare una)");
        check(J(otherAdmin.SearchPeople("fagotti", 30)).GetProperty("results")[0].GetProperty("pern").GetString() == "900" && J(admin.SearchPeople("solo altro", 30)).GetProperty("total").GetInt32() == 0, "e l'altro contratto vede le sue");
        // un nuovo file sostituisce per intero
        var rows2 = new List<StaffDirectory.Row> { R("100", "FABBRI MAURIZIO", "fm@x.com", "D04C1", "IT01C00074", "ABL_DCX", 410m), R("105", "NUOVO ARRIVATO", null, "A01T4", "IT01C00295", "INVENT", 200m) };
        var second = J(admin.Import(new StaffDirectoryController.ImportRequest(rows2, "BCS_27.01.xlsm", null, true))); check(second.GetProperty("added").GetInt32() == 1 && second.GetProperty("removed").GetInt32() == 4 && db.StaffEntries.Count(e => e.AmbienteId == env.Id) == 2 && J(admin.SearchPeople("fagotti", 30)).GetProperty("total").GetInt32() == 0, "il nuovo file sostituisce l'elenco: una nuova persona, quattro non piu' presenti");
        check(db.StaffEntries.Count(e => e.AmbienteId == other.Id) == 2 && J(otherAdmin.Status()).GetProperty("fileName").GetString() == "altro.xlsm", "il nuovo file di un contratto non cancella ne' cambia l'elenco dell'altro");
        check(db.StaffDirectories.Count(d => d.AmbienteId == env.Id) == 1 && J(admin.Status()).GetProperty("fileName").GetString() == "BCS_27.01.xlsm", "resta una sola scheda di stato per contratto, aggiornata");
        check(db.TeamMembers.Count(t => t.AmbienteId == env.Id) == 2, "le risorse del Team non spariscono se la persona non e' piu' nell'elenco");
        // il coefficiente
        check(admin.SetFactor(new StaffDirectoryController.FactorRequest(0m)) is BadRequestObjectResult && admin.SetFactor(new StaffDirectoryController.FactorRequest(11m)) is BadRequestObjectResult && J(admin.SetFactor(new StaffDirectoryController.FactorRequest(1.6m))).GetProperty("corFactor").GetDecimal() == 1.6m && J(admin.Status()).GetProperty("corFactor").GetDecimal() == 1.6m, "il coefficiente fuori range e' rifiutato; quello valido si salva");
        check(J(Ctl("Admin", other.Id).Status()).GetProperty("corFactor").GetDecimal() == 1.5625m, "il coefficiente e' per contratto");
        admin.SetFactor(new StaffDirectoryController.FactorRequest(1.5625m)); admin.Import(new StaffDirectoryController.ImportRequest(rows1, "BCS_26.11.xlsm", "2026-11-30", true));
        check(J(admin.Import(new StaffDirectoryController.ImportRequest(rows2, "x.xlsm", null, true))).GetProperty("corFactor").GetDecimal() == 1.5625m, "un nuovo caricamento non cambia il coefficiente scelto");
        admin.Import(new StaffDirectoryController.ImportRequest(rows1, "BCS_26.11.xlsm", "2026-11-30", true));
        // applicazione delle differenze
        var comp = J(admin.CompareNow()); check(comp.GetProperty("changes").GetArrayLength() == 1 && comp.GetProperty("changes")[0].GetProperty("name").GetString() == "Fabbri Maurizio", "il confronto dice che solo Fabbri cambia");
        var fabbriId = db.TeamMembers.Single(t => t.AmbienteId == env.Id && t.Risorsa == "Fabbri Maurizio").Id; var otherFab = db.TeamMembers.Single(t => t.AmbienteId == other.Id).Id;
        check(admin.ApplyChanges(new StaffDirectoryController.ApplyRequest(new List<StaffDirectoryController.ApplyChange> { new(otherFab, null) })) is BadRequestObjectResult, "non si possono applicare modifiche a una risorsa di un altro contratto");
        check(admin.ApplyChanges(new StaffDirectoryController.ApplyRequest(new List<StaffDirectoryController.ApplyChange>())) is BadRequestObjectResult && admin.ApplyChanges(new StaffDirectoryController.ApplyRequest(null)) is BadRequestObjectResult, "senza nessuna scelta: 400, niente cambia");
        var partial = J(admin.ApplyChanges(new StaffDirectoryController.ApplyRequest(new List<StaffDirectoryController.ApplyChange> { new(fabbriId, new List<string> { "grade", "adrc" }) })));
        var fab = db.TeamMembers.AsNoTracking().Single(t => t.Id == fabbriId); check(partial.GetProperty("people").GetInt32() == 1 && partial.GetProperty("fields").GetInt32() == 2 && fab.Grade == "D04C1" && fab.Adrc == 401m && fab.Cdc == "OLD" && fab.Practice == "OLD" && fab.Cor == 526.56m, "si applicano solo i campi scelti (GRADE e ADRC): CDC, Practice e COR restano");
        var restComp = J(admin.CompareNow()).GetProperty("changes")[0]; check(restComp.GetProperty("changes").EnumerateArray().Select(c => c.GetProperty("field").GetString()).OrderBy(x => x).SequenceEqual(new[] { "cdc", "cor", "practice" }), "dopo, restano da decidere CDC, COR e Practice: il COR era calcolato dall'ADRC di prima e si continua a proporre");
        check(db.TeamMembers.AsNoTracking().Single(t => t.Id == fabbriId).CorBasis == 337m, "la scheda ricorda da quale ADRC (337) era stato calcolato il COR rimasto");
        var rest = J(admin.ApplyChanges(new StaffDirectoryController.ApplyRequest(new List<StaffDirectoryController.ApplyChange> { new(fabbriId, null) }))); fab = db.TeamMembers.AsNoTracking().Single(t => t.Id == fabbriId);
        check(rest.GetProperty("fields").GetInt32() == 3 && fab.Cdc == "IT01C00074" && fab.Practice == "ABL_DCX" && fab.Cor == 626.56m && fab.CorBasis == null, "senza indicare i campi si applicano tutti quelli rimasti; il COR e' ADRC x coefficiente (401 x 1,5625 = 626,56) e non serve piu' ricordare l'ADRC di prima");
        var again = J(admin.ApplyChanges(new StaffDirectoryController.ApplyRequest(new List<StaffDirectoryController.ApplyChange> { new(fabbriId, null) }))); check(again.GetProperty("people").GetInt32() == 0 && again.GetProperty("skipped").GetArrayLength() == 1 && J(admin.CompareNow()).GetProperty("changes").GetArrayLength() == 0, "rifarlo non cambia niente e lo dice");
        check(db.TeamMembers.AsNoTracking().Single(t => t.Id == otherFab).Grade == "ZZZ", "la risorsa omonima di un altro contratto non e' stata toccata");
        check(db.TeamMembers.AsNoTracking().Single(t => t.Id == fabbriId).Email == "fm@x.com", "l'e-mail della risorsa non si tocca");

        // ---- permessi ----
        check(typeof(StaffDirectoryController).GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Cast<Microsoft.AspNetCore.Authorization.AuthorizeAttribute>().Any(a => a.Policy == "AdminOrSuper"), "tutto il controller e' riservato ad Admin e SuperAdmin (policy sulla classe)");
        foreach (var name in new[] { "Status", "SearchPeople", "Import", "SetFactor", "CompareNow", "ApplyChanges" }) check(typeof(StaffDirectoryController).GetMethod(name)!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AllowAnonymousAttribute), true).Length == 0, $"{name} non e' aperto a tutti");
        check(typeof(StaffDirectoryController).GetMethod("Import")!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Mvc.RequestSizeLimitAttribute), true).Length > 0, "il caricamento ha un limite di dimensione");
    }
}
