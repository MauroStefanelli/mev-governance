using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MevGovernanceBackend.Controllers;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;

// Le giornate del foglio «Costo Team» diventano giorni «X Giorno intero» (e una mezza giornata «M») sparsi a caso fra i giorni lavorativi liberi del mese in «Ferie e Permessi».
public static class EffortCalendarRegression
{
    static DateOnly D(int y, int m, int d) => new(y, m, d);
    static JsonElement J(object? value) => JsonDocument.Parse(JsonSerializer.Serialize(value is ObjectResult o ? o.Value : value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement;
    static decimal Weight(IEnumerable<TeamAbsence> list) => list.Sum(a => AbsenceCalendar.Find(a.Kind)!.Weight);

    public static async Task Run(AppDbContext db, Action<bool, string> check)
    {
        var march = D(2026, 3, 1); var holidays = AbsenceCalendar.Holidays(D(2026, 3, 1), D(2026, 3, 31)); var none = new HashSet<DateOnly>();

        // ---- il pianificatore (senza database) ----
        var working = EffortPlanner.WorkingDaysOf(march, holidays);
        check(working.Count == 22 && working.All(d => d.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday)), "marzo 2026: 22 giorni lavorativi, nessun sabato o domenica");
        check(EffortPlanner.WorkingDaysOf(D(2026, 4, 1), AbsenceCalendar.Holidays(D(2026, 4, 1), D(2026, 4, 30))).Count == 21 && !EffortPlanner.WorkingDaysOf(D(2026, 4, 1), AbsenceCalendar.Holidays(D(2026, 4, 1), D(2026, 4, 30))).Contains(D(2026, 4, 6)), "aprile 2026: 21 giorni lavorativi (22 feriali meno Pasquetta), senza Pasquetta (6/4) e Liberazione (25/4 e' sabato)");
        var p7 = EffortPlanner.Plan(7m, march, holidays, none, 1);
        check(p7.Days.Count == 7 && p7.Days.All(d => d.Kind == "X") && p7.Placed == 7m && p7.Missing == 0 && p7.Days.Select(d => d.Day).Distinct().Count() == 7, "7 giornate = 7 giorni X diversi");
        check(p7.Days.All(d => working.Contains(d.Day)), "tutti in giorni lavorativi (mai sabato, domenica o festivi)");
        var p75 = EffortPlanner.Plan(7.5m, march, holidays, none, 1);
        check(p75.Days.Count(d => d.Kind == "X") == 7 && p75.Days.Count(d => d.Kind == "M") == 1 && p75.Placed == 7.5m, "7,5 giornate = 7 giorni X e una mezza giornata M");
        check(p75.Days.Select(d => d.Day).Distinct().Count() == 8, "la mezza giornata non cade su un giorno gia' scelto");
        check(EffortPlanner.Plan(0.5m, march, holidays, none, 1).Days.Single().Kind == "M" && EffortPlanner.Plan(0m, march, holidays, none, 1).Days.Count == 0, "mezza giornata = una M; zero = niente");
        var quarter = EffortPlanner.Plan(7.25m, march, holidays, none, 1); check(quarter.Placed == 7m && quarter.Days.All(d => d.Kind == "X"), "un quarto di giornata non esiste nel calendario: si arrotonda al mezzo giorno inferiore");
        check(EffortPlanner.Plan(7.75m, march, holidays, none, 1).Placed == 7.5m, "7,75 diventa 7,5");
        check(EffortPlanner.Plan(22m, march, holidays, none, 1).Days.Count == 22 && EffortPlanner.Plan(22m, march, holidays, none, 1).Missing == 0, "tutti i giorni lavorativi del mese si possono riempire");
        var over = EffortPlanner.Plan(25m, march, holidays, none, 1); check(over.Days.Count == 22 && over.Missing == 3m && over.FreeDays == 22, "piu' giornate dei giorni lavorativi: si riempie il mese e si dice quanto manca");
        var busy = new HashSet<DateOnly>(working.Take(5)); var withBusy = EffortPlanner.Plan(20m, march, holidays, busy, 1);
        check(withBusy.Days.Count == 17 && withBusy.Days.All(d => !busy.Contains(d.Day)) && withBusy.Missing == 3m && withBusy.FreeDays == 17, "i giorni gia' occupati non si toccano: se i liberi non bastano manca il resto, detto");
        check(EffortPlanner.Plan(7m, march, holidays, none, 5).Days.Select(d => d.Day).SequenceEqual(EffortPlanner.Plan(7m, march, holidays, none, 5).Days.Select(d => d.Day)), "stesso seme, stessi giorni (rifare l'import non li sposta)");
        check(!EffortPlanner.Plan(7m, march, holidays, none, 5).Days.Select(d => d.Day).SequenceEqual(EffortPlanner.Plan(7m, march, holidays, none, 6).Days.Select(d => d.Day)), "semi diversi, giorni diversi (non sono sempre i primi del mese)");
        check(EffortPlanner.Plan(7m, march, holidays, none, 1).Days.Select(d => d.Day).SequenceEqual(EffortPlanner.Plan(7m, march, holidays, none, 1).Days.Select(d => d.Day).OrderBy(d => d)), "i giorni sono restituiti in ordine di data");
        var firsts = Enumerable.Range(1, 40).Select(i => EffortPlanner.Plan(3m, march, holidays, none, i).Days.First().Day).Distinct().Count(); check(firsts > 5, "i giorni sono davvero sparsi (non sempre gli stessi)");
        check(EffortPlanner.Seed(1, march) != EffortPlanner.Seed(2, march) && EffortPlanner.Seed(1, march) != EffortPlanner.Seed(1, D(2026, 4, 1)), "il seme dipende dalla risorsa e dal mese");
        check(EffortPlanner.Plan(3m, march, new Dictionary<DateOnly, string>(holidays) { [D(2026, 3, 10)] = "Chiusura" }, none, 1).Days.All(d => d.Day != D(2026, 3, 10)) && EffortPlanner.WorkingDaysOf(march, new Dictionary<DateOnly, string>(holidays) { [D(2026, 3, 10)] = "x" }).Count == 21, "un festivo aggiunto dal team (chiusura) non e' un giorno lavorativo");

        // ---- l'import scrive nel calendario ----
        var env = new Ambiente { CodiceContratto = "EFC-1", IsActive = true }; var other = new Ambiente { CodiceContratto = "EFC-2", IsActive = true }; db.Ambienti.AddRange(env, other); await db.SaveChangesAsync();
        ControllerContext Ctx(string role, int ambiente, string name = "tester") => new() { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, role), new Claim("ambienteId", ambiente.ToString()), new Claim(ClaimTypes.NameIdentifier, "1"), new Claim(ClaimTypes.Name, name) }, "test")) } };
        TeamController Team(string role, int ambiente) => new(db) { ControllerContext = Ctx(role, ambiente) };
        TeamAbsencesController Abs(string role, int ambiente) => new(db) { ControllerContext = Ctx(role, ambiente) };
        var team = Team("Admin", env.Id);
        CostRow Row(string name, string email, decimal cor, params (string Month, decimal Days)[] days) => new() { Risorsa = name, Email = email, Ambito = "PM", Cor = cor, Giorni = days.ToDictionary(d => d.Month, d => d.Days) };
        List<TeamAbsence> Cal(int memberId, int y, int m) => db.TeamAbsences.AsNoTracking().Where(a => a.TeamMemberId == memberId && a.Day.Year == y && a.Day.Month == m).OrderBy(a => a.Day).ToList();
        int Id(string name) => db.TeamMembers.AsNoTracking().Single(t => t.AmbienteId == env.Id && t.Risorsa == name).Id;

        var r1 = J(team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna@x.it", 600m, ("2026-03-01", 7.5m), ("2026-04-01", 10m)), Row("Verdi Luca", "luca@x.it", 900m, ("2026-03-01", 3m)) })));
        var anna = Id("Rossi Anna"); var luca = Id("Verdi Luca"); var annaMarch = Cal(anna, 2026, 3);
        check(r1.GetProperty("calendarDaysAdded").GetInt32() == 8 + 10 + 3 && r1.GetProperty("calendarMonths").GetInt32() == 3, "l'esito dice quanti giorni sono finiti nel calendario e per quanti mesi");
        check(annaMarch.Count == 8 && annaMarch.Count(a => a.Kind == "X") == 7 && annaMarch.Count(a => a.Kind == "M") == 1 && Weight(annaMarch) == 7.5m, "marzo di Anna: 7 giorni X + 1 mezza giornata M = 7,5");
        check(annaMarch.All(a => AbsenceCalendar.IsWorkingDay(a.Day, holidays)), "e tutti in giorni lavorativi");
        check(Cal(anna, 2026, 4).Count == 10 && Cal(anna, 2026, 4).All(a => a.Kind == "X") && Cal(luca, 2026, 3).Count == 3, "aprile di Anna (10 X) e marzo di Luca (3 X)");
        check(annaMarch.All(a => a.Source == "import" && a.UpdatedBy == "tester"), "le X create dall'import sono marcate «import» e portano chi le ha create");
        check(db.TeamEfforts.AsNoTracking().Single(e => e.TeamMemberId == anna && e.Month == march).AppliedDays == 7.5m, "si ricorda quante giornate sono state messe nel calendario");

        // ---- rifare lo stesso import non cambia niente ----
        var before = Cal(anna, 2026, 3).Select(a => (a.Day, a.Kind)).ToList();
        var r2 = J(team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna@x.it", 600m, ("2026-03-01", 7.5m), ("2026-04-01", 10m)), Row("Verdi Luca", "luca@x.it", 900m, ("2026-03-01", 3m)) })));
        check(r2.GetProperty("calendarDaysAdded").GetInt32() == 0 && r2.GetProperty("calendarDaysRemoved").GetInt32() == 0 && Cal(anna, 2026, 3).Select(a => (a.Day, a.Kind)).SequenceEqual(before), "rifare lo stesso import non sposta ne' aggiunge niente");

        // ---- giornate con decimali che il calendario non puo' rappresentare (22,63 -> 22,5): rifare l'import non deve toccare niente ----
        var odd = new TeamMember { AmbienteId = env.Id, Risorsa = "Decimali Strani", Email = "dec@x.it", Cor = 100m }; db.TeamMembers.Add(odd); db.SaveChanges();
        var oddRows = new List<CostRow> { Row("Decimali Strani", "dec@x.it", 100m, ("2026-03-01", 12.63m), ("2026-04-01", 9.25m)) };
        team.ImportCost(new TeamController.CostImportRequest(oddRows)); var oddBefore = Cal(odd.Id, 2026, 3).Select(a => (a.Day, a.Kind)).ToList();
        check(Weight(Cal(odd.Id, 2026, 3)) == 12.5m && Weight(Cal(odd.Id, 2026, 4)) == 9m, "12,63 giornate = 12,5 nel calendario; 9,25 = 9");
        var oddAgain = J(team.ImportCost(new TeamController.CostImportRequest(oddRows)));
        check(oddAgain.GetProperty("calendarDaysAdded").GetInt32() == 0 && oddAgain.GetProperty("calendarDaysRemoved").GetInt32() == 0 && Cal(odd.Id, 2026, 3).Select(a => (a.Day, a.Kind)).SequenceEqual(oddBefore), "rifare l'import con giornate decimali non rimette mano al calendario");
        check(db.TeamEfforts.AsNoTracking().Single(e => e.TeamMemberId == odd.Id && e.Month == march).AppliedDays == 12.63m, "si ricorda le giornate DEL FILE gia' applicate (12,63), non quelle messe nel calendario (12,5)");

        // ---- i giorni lavorati NON sono ferie: stanno nella colonna «Lavorati» e non entrano in ferie, totale e disponibili ----
        var annaRow = J(Abs("Admin", env.Id).Get("2026-03-01", "2026-03-31")).GetProperty("months")[0].GetProperty("rows").EnumerateArray().First(r => r.GetProperty("memberId").GetInt32() == anna).GetProperty("totals");
        check(annaRow.GetProperty("worked").GetDecimal() == 7.5m, "marzo di Anna (7 X + 1 M create dall'import): «Lavorati» = 7,5");
        check(annaRow.GetProperty("ferie").GetDecimal() == 0m && annaRow.GetProperty("assenze").GetDecimal() == 0m && annaRow.GetProperty("available").GetDecimal() == annaRow.GetProperty("workingDays").GetDecimal(), "e non sono ferie: «Ferie e perm.», «Totale» e «Disponibili» restano a zero assenze / tutti i giorni disponibili");
        check(annaRow.GetProperty("recuperi").GetDecimal() == 0m && annaRow.GetProperty("patrono").GetDecimal() == 0m, "ne' recuperi ne' patrono");
        var totalsOf = AbsenceCalendar.TotalsFor(new[] { new TeamAbsence { Day = D(2026, 3, 2), Kind = "X", Source = "import" }, new TeamAbsence { Day = D(2026, 3, 3), Kind = "M", Source = "import" }, new TeamAbsence { Day = D(2026, 3, 4), Kind = "X" }, new TeamAbsence { Day = D(2026, 3, 5), Kind = "RF" }, new TeamAbsence { Day = D(2026, 3, 6), Kind = "X", Source = "import" } }, D(2026, 3, 1), D(2026, 3, 31), holidays);
        check(totalsOf.Worked == 2.5m && totalsOf.Ferie == 1m && totalsOf.Recuperi == 1m && totalsOf.Assenze == 2m && totalsOf.Available == 20m, "con giorni misti: 2,5 lavorati (X, M, X dell'import), 1 ferie (la X a mano), 1 recupero; assenze 2 e disponibili 22-2 = 20");
        check(AbsenceCalendar.TotalsFor(new[] { new TeamAbsence { Day = D(2026, 3, 7), Kind = "X", Source = "import" } }, D(2026, 3, 1), D(2026, 3, 31), holidays).Worked == 0m, "un sabato non e' un giorno lavorato (come per le assenze)");
        check(AbsenceCalendar.TotalsFor(new[] { new TeamAbsence { Day = D(2026, 3, 2), Kind = "X", Source = "IMPORT" }, new TeamAbsence { Day = D(2026, 3, 3), Kind = "X", Source = "" }, new TeamAbsence { Day = D(2026, 3, 4), Kind = "X", Source = null } }, D(2026, 3, 1), D(2026, 3, 31), holidays) is { Worked: 0m, Ferie: 3m }, "solo il marchio esatto «import» fa un giorno lavorato: vuoto, nullo o scritto diverso e' una assenza");
        // la persona che cambia a mano una X dell'import: da quel momento e' un'assenza (ferie), non piu' un giorno lavorato
        var firstWorked = Cal(anna, 2026, 3).First(a => a.Source == "import" && a.Kind == "X");
        Abs("Admin", env.Id).SetDay(new TeamAbsencesController.SetRequest(anna, firstWorked.Day.ToString("yyyy-MM-dd"), "X"));
        var afterEdit = J(Abs("Admin", env.Id).Get("2026-03-01", "2026-03-31")).GetProperty("months")[0].GetProperty("rows").EnumerateArray().First(r => r.GetProperty("memberId").GetInt32() == anna).GetProperty("totals");
        check(afterEdit.GetProperty("worked").GetDecimal() == 6.5m && afterEdit.GetProperty("ferie").GetDecimal() == 1m && afterEdit.GetProperty("available").GetDecimal() == afterEdit.GetProperty("workingDays").GetDecimal() - 1m, "una X dell'import toccata a mano diventa una ferie: 6,5 lavorati, 1 ferie, un giorno disponibile in meno");
        // il costo non cambia: conta X, M e P comunque, anche quelle importate
        check(WorkedDays.Weight("X") == 1m && J(Team("Admin", env.Id).GetEfforts()).EnumerateArray().First(x => x.GetProperty("memberId").GetInt32() == anna && x.GetProperty("month").GetString() == "2026-03").GetProperty("days").GetDecimal() == 7.5m, "il costo continua a contare tutte le X, M e P (7,5 giornate): cambia solo in che colonna si vedono");
        Abs("Admin", env.Id).SetDay(new TeamAbsencesController.SetRequest(anna, firstWorked.Day.ToString("yyyy-MM-dd"), null));
        team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna@x.it", 600m, ("2026-03-01", 7.5m)) }));

        // l'Excel da condividere con il cliente: i giorni lavorati non sono assenze, quindi non sommano nel totale di ogni persona
        using (var wb = new ClosedXML.Excel.XLWorkbook(new MemoryStream(((FileContentResult)Abs("Editor", env.Id).Export("2026-03-01", "2026-03-31")).FileContents)))
        {
            var ws = wb.Worksheets.First(w => w.Name != "Riepilogo") ; var line = ws.RowsUsed().First(r => r.Cells().Any(c => c.GetString() == "Rossi Anna"));
            var numbers = line.Cells().Select(c => c.GetString()).ToList();
            check(!ws.CellsUsed().Any(c => c.GetString().Contains("7,5") && c.Address.RowNumber == line.RowNumber()), "nell'Excel per il cliente il 7,5 dei giorni lavorati non appare nella riga di Anna come assenza");
        }

        // ---- una modifica manuale non si perde ----
        var kept = Cal(anna, 2026, 3).First(a => a.Kind == "X"); var moved = Cal(anna, 2026, 3).Last(a => a.Kind == "X");
        var absences = Abs("Admin", env.Id);
        absences.SetDay(new TeamAbsencesController.SetRequest(anna, kept.Day.ToString("yyyy-MM-dd"), "RF"));      // la persona lo trasforma in un recupero ferie
        check(db.TeamAbsences.AsNoTracking().Single(a => a.Id == kept.Id).Source == null && db.TeamAbsences.AsNoTracking().Single(a => a.Id == kept.Id).Kind == "RF", "un giorno cambiato a mano non e' piu' dell'import");
        absences.SetDay(new TeamAbsencesController.SetRequest(anna, moved.Day.ToString("yyyy-MM-dd"), "X"));      // ripetere lo stesso tipo: e' comunque una scelta della persona
        check(db.TeamAbsences.AsNoTracking().Single(a => a.Id == moved.Id).Source == null, "anche riscrivere la stessa X a mano lo fa diventare «della persona»");
        var manual = D(2026, 3, 31); if (Cal(anna, 2026, 3).Any(a => a.Day == manual)) manual = D(2026, 3, 30);
        absences.SetDay(new TeamAbsencesController.SetRequest(anna, manual.ToString("yyyy-MM-dd"), "P"));

        // ---- il file cambia le giornate: si rigenera SOLO la parte dell'import, le scelte a mano restano ----
        var r3 = J(team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna@x.it", 600m, ("2026-03-01", 4m)) })));
        var after = Cal(anna, 2026, 3);
        check(after.Any(a => a.Id == kept.Id && a.Kind == "RF") && after.Any(a => a.Id == moved.Id) && after.Any(a => a.Day == manual && a.Kind == "P"), "le assenze messe a mano (RF, X ribadita, P) restano tutte");
        check(after.Count(a => a.Source == "import") == 4 && after.Count(a => a.Source == "import" && a.Kind == "X") == 4, "le giornate nuove (4) sono rigenerate, e solo quelle dell'import sono state toccate");
        check(after.Where(a => a.Source == "import").All(a => a.Day != manual && a.Day != kept.Day && a.Day != moved.Day), "le nuove X non finiscono sopra le assenze messe a mano");
        check(Cal(anna, 2026, 4).Count == 10 && J(team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna@x.it", 600m) }))).GetProperty("calendarDaysAdded").GetInt32() == 0, "gli altri mesi non si toccano; una riga senza mesi non cambia il calendario");

        // ---- non bastano i giorni liberi ----
        var r4 = J(team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Verdi Luca", "luca@x.it", 900m, ("2026-03-01", 22m)) })));
        check(Cal(luca, 2026, 3).Count == 22 && r4.GetProperty("warnings").EnumerateArray().Count() == 0, "22 giornate in un mese da 22 giorni lavorativi: tutto inserito, nessun avviso");
        var busyMember = new TeamMember { AmbienteId = env.Id, Risorsa = "Molto Occupata", Email = "occ@x.it", Cor = 100m }; db.TeamMembers.Add(busyMember); db.SaveChanges();
        foreach (var d in working.Take(10)) db.TeamAbsences.Add(new TeamAbsence { AmbienteId = env.Id, TeamMemberId = busyMember.Id, Day = d, Kind = "X" }); db.SaveChanges();
        var r5 = J(team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Molto Occupata", "occ@x.it", 100m, ("2026-03-01", 18m)) })));
        var warn = string.Join(" ", r5.GetProperty("warnings").EnumerateArray().Select(w => w.GetString()));
        check(Cal(busyMember.Id, 2026, 3).Count == 22 && Cal(busyMember.Id, 2026, 3).Count(a => a.Source == "import") == 12 && warn.Contains("Molto Occupata 2026-03") && warn.Contains("inserite 12") && warn.Contains("6 no"), "10 giorni gia' occupati: le X vanno solo sui 12 liberi, e l'avviso dice che 6 giornate non ci stanno");

        // ---- zero giornate toglie le X dell'import di quel mese, ma non le assenze vere ----
        var before0 = Cal(busyMember.Id, 2026, 3);
        team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Molto Occupata", "occ@x.it", 100m, ("2026-03-01", 0m)) }));
        check(Cal(busyMember.Id, 2026, 3).Count == 10 && Cal(busyMember.Id, 2026, 3).All(a => a.Source == null) && !db.TeamEfforts.AsNoTracking().Any(e => e.TeamMemberId == busyMember.Id), "zero giornate: tolte le X dell'import e le giornate, restano le 10 assenze vere");

        // dopo lo zero il mese e' «da rifare»: riportando le giornate, le X tornano
        team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Molto Occupata", "occ@x.it", 100m, ("2026-03-01", 18m)) }));
        check(Cal(busyMember.Id, 2026, 3).Count(a => a.Source == "import") == 12, "dopo uno zero, riportare le giornate nello stesso mese rimette le X (il mese era da rifare)");

        // ---- risorse diverse con le stesse giornate: giorni diversi (il seme dipende dalla risorsa) ----
        var twin1 = new TeamMember { AmbienteId = env.Id, Risorsa = "Gemello Uno", Email = "g1@x.it", Cor = 100m }; var twin2 = new TeamMember { AmbienteId = env.Id, Risorsa = "Gemello Due", Email = "g2@x.it", Cor = 100m }; var twin3 = new TeamMember { AmbienteId = env.Id, Risorsa = "Gemello Tre", Email = "g3@x.it", Cor = 100m };
        db.TeamMembers.AddRange(twin1, twin2, twin3); db.SaveChanges();
        team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Gemello Uno", "g1@x.it", 100m, ("2026-05-01", 4m)), Row("Gemello Due", "g2@x.it", 100m, ("2026-05-01", 4m)), Row("Gemello Tre", "g3@x.it", 100m, ("2026-05-01", 4m)) }));
        var sets = new[] { twin1.Id, twin2.Id, twin3.Id }.Select(id => string.Join(",", Cal(id, 2026, 5).Select(a => a.Day.Day))).Distinct().Count();
        check(sets >= 2, "tre risorse con le stesse giornate non hanno tutte gli stessi giorni (non e' sempre lo stesso schema)");

        // ---- mesi vuoti nel file non cancellano il calendario degli altri mesi ----
        check(Cal(anna, 2026, 4).Count == 10, "un mese che il file non nomina resta com'era");

        // ---- il costo si calcola in automatico dalle X del calendario (X = 1 giornata, M e P = mezza) x COR: niente import, niente dati salvati ----
        // contratto SENZA nessun import: il calendario e' compilato a mano
        var manualEnv = new Ambiente { CodiceContratto = "EFC-MAN", IsActive = true }; db.Ambienti.Add(manualEnv); db.SaveChanges();
        var bruno = new TeamMember { AmbienteId = manualEnv.Id, Risorsa = "Bruno Manuale", Email = "bruno@x.it", Ambito = "PM", Cor = 500m }; var carla = new TeamMember { AmbienteId = manualEnv.Id, Risorsa = "Carla Senzacor", Email = "carla@x.it", Ambito = "PM" };
        db.TeamMembers.AddRange(bruno, carla); db.SaveChanges();
        var handCal = Abs("Admin", manualEnv.Id); var march2 = new[] { "2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05" };
        foreach (var d in march2) handCal.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, d, "X"));
        handCal.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-03-06", "M")); handCal.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-03-09", "P"));
        handCal.SetDay(new TeamAbsencesController.SetRequest(carla.Id, "2026-03-02", "X"));
        JsonElement CostsOf(string role, int ambiente, string from = "2026-03-01", string to = "2026-03-31") => JsonDocument.Parse(JsonSerializer.Serialize(((OkObjectResult)Abs(role, ambiente).Get(from, to)).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement.GetProperty("costs");
        JsonElement? CostRow(JsonElement costs, int memberId, string month) { foreach (var r in costs.GetProperty("rows").EnumerateArray()) if (r.GetProperty("memberId").GetInt32() == memberId && r.GetProperty("month").GetString() == month) return r; return null; }
        var c1 = CostsOf("Admin", manualEnv.Id);
        check(!db.TeamEfforts.Any(e => e.AmbienteId == manualEnv.Id), "in questo contratto non e' stato importato niente (nessuna giornata salvata)");
        var bm = CostRow(c1, bruno.Id, "2026-03")!.Value;
        check(bm.GetProperty("days").GetDecimal() == 5m && bm.GetProperty("cost").GetDecimal() == 2500m, "4 X + una M + una P = 5 giornate x COR 500 = 2.500, anche senza nessun import");
        check(CostRow(c1, carla.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 1m && CostRow(c1, carla.Id, "2026-03")!.Value.GetProperty("cost").ValueKind == JsonValueKind.Null, "senza COR le giornate ci sono e il costo e' vuoto (null), non zero");

        // ogni modifica del calendario cambia il costo, da sola
        handCal.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-03-10", "X"));
        check(CostRow(CostsOf("Admin", manualEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("cost").GetDecimal() == 3000m, "aggiungo una X: 6 giornate = 3.000");
        handCal.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-03-02", null));
        check(CostRow(CostsOf("Admin", manualEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("cost").GetDecimal() == 2500m, "tolgo una X: 5 giornate = 2.500");
        handCal.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-03-03", "RF"));
        check(CostRow(CostsOf("Admin", manualEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("cost").GetDecimal() == 2000m, "una X cambiata in recupero ferie (RF) non e' piu' una giornata lavorata: 4 giornate = 2.000");
        handCal.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-03-04", "SP"));
        check(CostRow(CostsOf("Admin", manualEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 3m, "anche il Santo Patrono non conta: 3 giornate");
        handCal.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-03-04", "M"));
        check(CostRow(CostsOf("Admin", manualEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 3.5m, "una M vale mezza giornata: 3,5");
        bruno.Cor = 700m; db.SaveChanges();
        check(CostRow(CostsOf("Admin", manualEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("cost").GetDecimal() == 2450m, "se cambia il COR della risorsa, il costo cambia subito (3,5 x 700 = 2.450)");
        bruno.Cor = 500m; db.SaveChanges();

        // tipi scritti con minuscole o spazi (dati vecchi o scritti a mano nel database): contano come i corrispondenti
        db.TeamAbsences.Add(new TeamAbsence { AmbienteId = manualEnv.Id, TeamMemberId = carla.Id, Day = D(2026, 3, 11), Kind = " x " }); db.TeamAbsences.Add(new TeamAbsence { AmbienteId = manualEnv.Id, TeamMemberId = carla.Id, Day = D(2026, 3, 12), Kind = "m" }); db.SaveChanges();
        check(CostRow(CostsOf("Admin", manualEnv.Id), carla.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 2.5m, "« x » e «m» scritti con minuscole e spazi contano come X e M: 1 + 1 + 0,5 = 2,5");
        // i centesimi: il costo si arrotonda a due decimali
        var cents = new TeamMember { AmbienteId = manualEnv.Id, Risorsa = "Centesimi Esatti", Email = "c@x.it", Cor = 601.358946150928m }; db.TeamMembers.Add(cents); db.SaveChanges();
        foreach (var d in new[] { "2026-03-02", "2026-03-03", "2026-03-04" }) handCal.SetDay(new TeamAbsencesController.SetRequest(cents.Id, d, "X"));
        check(CostRow(CostsOf("Admin", manualEnv.Id), cents.Id, "2026-03")!.Value.GetProperty("cost").GetDecimal() == 1804.08m, "3 x 601,358946… = 1.804,08: il costo e' arrotondato ai centesimi");

        // mezzo centesimo: lo stesso arrotondamento del browser (verso l'alto), non quello «al pari» di .NET (0,5 x 3,01 = 1,505 -> 1,51 e non 1,50)
        check(WorkedDays.Cost(0.5m, 3.01m) == 1.51m && WorkedDays.Cost(1m, 0.005m) == 0.01m && WorkedDays.Cost(2.5m, 0.01m) == 0.03m && WorkedDays.Cost(3m, 601.358946150928m) == 1804.08m, "il costo arrotonda il mezzo centesimo per eccesso, come il browser: i due non possono differire di un centesimo");
        check(WorkedDays.Cost(2m, null) == null && WorkedDays.Cost(2m, 0m) == null && WorkedDays.Cost(0m, 100m) == 0m, "senza COR niente costo; zero giornate costano zero");
        check(WorkedDays.Weight("X") == 1m && WorkedDays.Weight("M") == 0.5m && WorkedDays.Weight("P") == 0.5m && WorkedDays.Weight("RP") == 0m && WorkedDays.Weight("RF") == 0m && WorkedDays.Weight("SP") == 0m && WorkedDays.Weight(null) == 0m && WorkedDays.Weight("Z") == 0m, "pesi: X 1, M e P 0,5; recuperi, patrono e tipi sconosciuti 0");

        // i mesi sono separati, e i giorni non lavorativi non contano
        handCal.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-04-01", "X")); handCal.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-04-07", "X"));
        var two = CostsOf("Admin", manualEnv.Id, "2026-03-01", "2026-04-30"); check(CostRow(two, bruno.Id, "2026-04")!.Value.GetProperty("days").GetDecimal() == 2m && CostRow(two, bruno.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 3.5m, "con piu' mesi, uno per volta: marzo 3,5 e aprile 2");
        db.TeamAbsences.Add(new TeamAbsence { AmbienteId = manualEnv.Id, TeamMemberId = bruno.Id, Day = D(2026, 3, 14), Kind = "X" }); db.SaveChanges();     // un sabato scritto a forza (da un vecchio import)
        check(CostRow(CostsOf("Admin", manualEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 3.5m, "una X scritta su un sabato non e' una giornata lavorata");
        check(CostRow(CostsOf("Admin", manualEnv.Id, "2026-06-01", "2026-06-30"), bruno.Id, "2026-06") == null && CostsOf("Admin", manualEnv.Id, "2026-06-01", "2026-06-30").GetProperty("rows").GetArrayLength() == 0, "un mese senza giorni non ha nessuna riga di costo");

        // un festivo aggiunto dal team (chiusura) non e' una giornata lavorata, anche se ci sta scritta una X
        db.TeamHolidays.Add(new TeamHoliday { AmbienteId = manualEnv.Id, Day = D(2026, 3, 16), Name = "Chiusura" }); db.TeamAbsences.Add(new TeamAbsence { AmbienteId = manualEnv.Id, TeamMemberId = cents.Id, Day = D(2026, 3, 16), Kind = "X" }); db.SaveChanges();
        check(CostRow(CostsOf("Admin", manualEnv.Id), cents.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 3m, "una X scritta sul giorno di chiusura aggiunto dal team non e' una giornata lavorata");
        check(Team("Admin", manualEnv.Id) is var tm && J(tm.GetEfforts()).EnumerateArray().Single(x => x.GetProperty("memberId").GetInt32() == cents.Id && x.GetProperty("month").GetString() == "2026-03").GetProperty("days").GetDecimal() == 3m, "anche nell'elenco per la scheda della risorsa il giorno di chiusura non conta");
        // chi importa e chi no: stessa regola, stesso risultato
        db.TeamEfforts.RemoveRange(db.TeamEfforts.Where(e => e.AmbienteId == env.Id)); db.SaveChanges();
        var annaNow = CostRow(CostsOf("Admin", env.Id), anna, "2026-03")!.Value;
        check(annaNow.GetProperty("days").GetDecimal() == Weight(Cal(anna, 2026, 3).Where(a => AbsenceCalendar.Find(a.Kind)!.Group == "ferie" && a.Kind is "X" or "M" or "P")) && annaNow.GetProperty("cost").GetDecimal() == annaNow.GetProperty("days").GetDecimal() * 600m, "dopo un import il costo e' lo stesso calcolo sulle X messe nel calendario: anche cancellando i dati importati il costo resta (non dipende da loro)");

        // i costi: solo per Admin e SuperAdmin
        check(JsonDocument.Parse(JsonSerializer.Serialize(((OkObjectResult)Abs("SuperAdmin", env.Id).Get("2026-03-01", "2026-03-31")).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement.GetProperty("costs").ValueKind == JsonValueKind.Object, "anche il SuperAdmin riceve i costi");
        foreach (var role in new[] { "Editor", "Developer", "Bid Manager", "Client" })
        {
            var text = JsonSerializer.Serialize(((OkObjectResult)Abs(role, manualEnv.Id).Get("2026-03-01", "2026-03-31")).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
            check(JsonDocument.Parse(text).RootElement.GetProperty("costs").ValueKind == JsonValueKind.Null && !text.Contains("2500") && !text.Contains("\"cost\"") && !text.Contains("\"days\":3.5"), $"{role}: «costs» e' vuoto (null): nessun costo e nessuna giornata lavorata nella risposta");
            check(!text.Contains("500"), $"{role}: nemmeno il COR");
        }

        // contratti separati: ognuno ha i suoi costi
        var foreign = new TeamMember { AmbienteId = other.Id, Risorsa = "Altro Contratto", Email = "ac@x.it", Cor = 1000m }; db.TeamMembers.Add(foreign); db.SaveChanges();
        foreach (var d in new[] { "2026-03-02", "2026-03-03", "2026-03-04" }) Abs("Admin", other.Id).SetDay(new TeamAbsencesController.SetRequest(foreign.Id, d, "X"));
        check(CostRow(CostsOf("Admin", other.Id), foreign.Id, "2026-03")!.Value.GetProperty("cost").GetDecimal() == 3000m, "un altro contratto ha i suoi costi (3 x 1000)");
        check(CostRow(CostsOf("Admin", manualEnv.Id), foreign.Id, "2026-03") == null && CostRow(CostsOf("Admin", other.Id), bruno.Id, "2026-03") == null && !CostsOf("Admin", env.Id).GetProperty("rows").EnumerateArray().Any(r => r.GetProperty("memberId").GetInt32() == foreign.Id), "e nessun contratto vede i costi di un altro");
        var empty = new Ambiente { CodiceContratto = "EFC-VUOTO", IsActive = true }; db.Ambienti.Add(empty); db.SaveChanges(); db.TeamMembers.Add(new TeamMember { AmbienteId = empty.Id, Risorsa = "Solo Anagrafica", Cor = 100m }); db.SaveChanges();
        check(CostsOf("Admin", empty.Id).GetProperty("rows").GetArrayLength() == 0, "un contratto con risorse ma senza nessun giorno nel calendario non ha costi (non e' un errore)");

        // il file da condividere con il cliente non contiene mai costi
        var exportBytes = ((FileContentResult)Abs("Editor", manualEnv.Id).Export("2026-03-01", "2026-03-31")).FileContents;
        using (var wb = new ClosedXML.Excel.XLWorkbook(new MemoryStream(exportBytes))) { var all = string.Join(" ", wb.Worksheets.SelectMany(w => w.CellsUsed().Select(c => c.GetString()))); check(!all.Contains("2500") && !all.Contains("2.500") && !all.Contains("Costo") && !all.Contains("COR"), "l'Excel da condividere con il cliente non contiene mai costi ne' COR"); }

        // anche l'elenco delle giornate (per la scheda della risorsa) e' calcolato dal calendario
        var list = J(Team("Admin", manualEnv.Id).GetEfforts()).EnumerateArray().ToList();
        check(list.Any(x => x.GetProperty("memberId").GetInt32() == bruno.Id && x.GetProperty("month").GetString() == "2026-03" && x.GetProperty("days").GetDecimal() == 3.5m && x.GetProperty("cost").GetDecimal() == 1750m), "l'elenco delle giornate per la scheda risorsa segue il calendario (3,5 x 500 = 1.750)");
        check(!J(Team("Admin", empty.Id).GetEfforts()).EnumerateArray().Any() && !J(Team("Admin", other.Id).GetEfforts()).EnumerateArray().Any(x => x.GetProperty("memberId").GetInt32() == bruno.Id), "e per contratto: un contratto vuoto non ne ha, e non vede quelle degli altri");
        var otherList = J(Team("Admin", other.Id).GetEfforts()).EnumerateArray().Select(x => x.GetProperty("memberId").GetInt32()).Distinct().ToList();
        check(otherList.SequenceEqual(new[] { foreign.Id }), "l'elenco di un contratto contiene SOLO le sue risorse (nessuna di quelle degli altri contratti, che pure hanno giornate)");
        var envList = J(Team("Admin", env.Id).GetEfforts()).EnumerateArray().Select(x => x.GetProperty("memberId").GetInt32()).Distinct().ToList();
        check(!envList.Contains(foreign.Id) && !envList.Contains(bruno.Id) && envList.Contains(anna), "e un altro ancora vede le sue (Anna) e non quelle altrui");
        // un'assenza di una risorsa di un altro contratto scritta per errore con l'AmbienteId di questo non entra nei costi di questo
        db.TeamAbsences.Add(new TeamAbsence { AmbienteId = manualEnv.Id, TeamMemberId = foreign.Id, Day = D(2026, 3, 18), Kind = "X" }); db.SaveChanges();
        check(CostRow(CostsOf("Admin", manualEnv.Id), foreign.Id, "2026-03") == null && !J(Team("Admin", manualEnv.Id).GetEfforts()).EnumerateArray().Any(x => x.GetProperty("memberId").GetInt32() == foreign.Id), "un'assenza di una risorsa che non e' di questo contratto non genera nessun costo");
    }
}
