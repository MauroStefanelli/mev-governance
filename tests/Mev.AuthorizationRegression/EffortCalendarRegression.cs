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

        // ---- i costi: solo per Admin e SuperAdmin ----
        db.TeamEfforts.RemoveRange(db.TeamEfforts.Where(e => e.AmbienteId == env.Id)); db.SaveChanges();
        team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna@x.it", 600m, ("2026-03-01", 7.5m)), Row("Senza Cor", "sc@x.it", 0m, ("2026-03-01", 4m)) }));
        string From(string role) => JsonSerializer.Serialize(((OkObjectResult)Abs(role, env.Id).Get("2026-03-01", "2026-03-31")).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        var adminJson = JsonDocument.Parse(From("Admin")).RootElement; var costs = adminJson.GetProperty("costs").GetProperty("rows").EnumerateArray().ToList();
        var annaCost = costs.Single(c => c.GetProperty("memberId").GetInt32() == anna);
        check(annaCost.GetProperty("month").GetString() == "2026-03" && annaCost.GetProperty("days").GetDecimal() == 7.5m && annaCost.GetProperty("cost").GetDecimal() == 4500m, "per l'Admin: giornate 7,5 e costo = 7,5 x 600 = 4.500");
        check(costs.Single(c => c.GetProperty("memberId").GetInt32() == Id("Senza Cor")).GetProperty("cost").ValueKind == JsonValueKind.Null, "senza COR il costo e' vuoto (null), non zero");
        check(JsonDocument.Parse(From("SuperAdmin")).RootElement.TryGetProperty("costs", out var sup) && sup.ValueKind == JsonValueKind.Object, "anche il SuperAdmin riceve i costi");
        foreach (var role in new[] { "Editor", "Developer", "Bid Manager", "Client" })
        {
            var text = From(role);
            check(JsonDocument.Parse(text).RootElement.GetProperty("costs").ValueKind == JsonValueKind.Null && !text.Contains("4500") && !text.Contains("\"cost\"") && !text.Contains("\"days\":7.5"), $"{role}: «costs» e' vuoto (null): nessun costo e nessuna giornata lavorata nella risposta");
            check(!text.Contains("600"), $"{role}: nemmeno il COR");
        }
        var foreign = new TeamMember { AmbienteId = other.Id, Risorsa = "Altro Contratto", Email = "ac@x.it", Cor = 1000m }; db.TeamMembers.Add(foreign); db.SaveChanges();
        db.TeamEfforts.Add(new TeamEffort { AmbienteId = other.Id, TeamMemberId = foreign.Id, Month = march, Days = 3m }); db.SaveChanges();
        var otherJson = JsonSerializer.Serialize(((OkObjectResult)Abs("Admin", other.Id).Get("2026-03-01", "2026-03-31")).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        check(!otherJson.Contains("4500") && otherJson.Contains("3000"), "un altro contratto vede i suoi costi (3 x 1000) e non quelli di questo");
        check(!From("Admin").Contains("3000") && !adminJson.GetProperty("costs").GetProperty("rows").EnumerateArray().Any(c => c.GetProperty("memberId").GetInt32() == foreign.Id), "e questo contratto non vede quelli dell'altro");
        var exportBytes = ((FileContentResult)Abs("Editor", env.Id).Export("2026-03-01", "2026-03-31")).FileContents;
        using (var wb = new ClosedXML.Excel.XLWorkbook(new MemoryStream(exportBytes))) { var all = string.Join(" ", wb.Worksheets.SelectMany(w => w.CellsUsed().Select(c => c.GetString()))); check(!all.Contains("4500") && !all.Contains("4.500") && !all.Contains("Costo") && !all.Contains("COR"), "l'Excel da condividere con il cliente non contiene mai costi ne' COR"); }
    }
}
