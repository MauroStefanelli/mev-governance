using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MevGovernanceBackend.Controllers;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;

// Giorni di LAVORO nel calendario «Gestione Presenze»: L (intero), LM (mattina), LP (pomeriggio). Le X, M e P sono ferie e permessi e non costano mai.
// L'import del foglio «Costo Team» mette L e LM nei giorni lavorativi liberi; il costo e' sempre giornate di lavoro x COR; la conversione trasforma le X/M/P dell'import in L/LM/LP.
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
        var april = AbsenceCalendar.Holidays(D(2026, 4, 1), D(2026, 4, 30)); check(EffortPlanner.WorkingDaysOf(D(2026, 4, 1), april).Count == 21 && !EffortPlanner.WorkingDaysOf(D(2026, 4, 1), april).Contains(D(2026, 4, 6)), "aprile 2026: 21 giorni lavorativi (senza Pasquetta)");
        var p7 = EffortPlanner.Plan(7m, march, holidays, none, 1);
        check(p7.Days.Count == 7 && p7.Days.All(d => d.Kind == "L") && p7.Placed == 7m && p7.Missing == 0 && p7.Days.Select(d => d.Day).Distinct().Count() == 7, "7 giornate = 7 giorni di LAVORO (L) diversi");
        check(p7.Days.All(d => working.Contains(d.Day)), "tutti in giorni lavorativi (mai sabato, domenica o festivi)");
        var p75 = EffortPlanner.Plan(7.5m, march, holidays, none, 1);
        check(p75.Days.Count(d => d.Kind == "L") == 7 && p75.Days.Count(d => d.Kind == "LM") == 1 && p75.Placed == 7.5m && p75.Days.Select(d => d.Day).Distinct().Count() == 8, "7,5 giornate = 7 L e una LM (lavoro mattina), su giorni diversi");
        check(EffortPlanner.Plan(0.5m, march, holidays, none, 1).Days.Single().Kind == "LM" && EffortPlanner.Plan(0m, march, holidays, none, 1).Days.Count == 0, "mezza giornata = una LM; zero = niente");
        check(EffortPlanner.Plan(7.25m, march, holidays, none, 1).Placed == 7m && EffortPlanner.Plan(7.75m, march, holidays, none, 1).Placed == 7.5m && EffortPlanner.Representable(7.99m) == 7.5m, "un quarto di giornata non esiste: si arrotonda al mezzo giorno inferiore");
        check(EffortPlanner.Plan(22m, march, holidays, none, 1).Days.Count == 22, "tutti i giorni lavorativi del mese si possono riempire");
        var over = EffortPlanner.Plan(25m, march, holidays, none, 1); check(over.Days.Count == 22 && over.Missing == 3m, "piu' giornate dei giorni lavorativi: si riempie il mese e si dice quanto manca");
        var busy = new HashSet<DateOnly>(working.Take(5)); var withBusy = EffortPlanner.Plan(20m, march, holidays, busy, 1);
        check(withBusy.Days.Count == 17 && withBusy.Days.All(d => !busy.Contains(d.Day)) && withBusy.Missing == 3m, "i giorni gia' occupati non si toccano: se i liberi non bastano manca il resto, detto");
        check(EffortPlanner.Plan(7m, march, holidays, none, 5).Days.Select(d => d.Day).SequenceEqual(EffortPlanner.Plan(7m, march, holidays, none, 5).Days.Select(d => d.Day)) && !EffortPlanner.Plan(7m, march, holidays, none, 5).Days.Select(d => d.Day).SequenceEqual(EffortPlanner.Plan(7m, march, holidays, none, 6).Days.Select(d => d.Day)), "stesso seme stessi giorni, semi diversi giorni diversi");
        check(EffortPlanner.Seed(1, march) != EffortPlanner.Seed(2, march) && EffortPlanner.Seed(1, march) != EffortPlanner.Seed(1, D(2026, 4, 1)), "il seme dipende dalla risorsa e dal mese");
        check(EffortPlanner.Plan(7m, march, holidays, none, 1).Days.Select(d => d.Day).SequenceEqual(EffortPlanner.Plan(7m, march, holidays, none, 1).Days.Select(d => d.Day).OrderBy(d => d)), "i giorni sono in ordine di data");
        check(EffortPlanner.WorkingDaysOf(march, new Dictionary<DateOnly, string>(holidays) { [D(2026, 3, 10)] = "x" }).Count == 21, "un festivo aggiunto dal team non e' un giorno lavorativo");

        // ---- cosa conta come lavoro, e quanto costa ----
        check(WorkedDays.Weight("L") == 1m && WorkedDays.Weight("lm") == 0.5m && WorkedDays.Weight(" LP ") == 0.5m, "L vale 1, LM e LP 0,5 (anche scritti con minuscole o spazi)");
        check(WorkedDays.Weight("X") == 0m && WorkedDays.Weight("M") == 0m && WorkedDays.Weight("P") == 0m && WorkedDays.Weight("RP") == 0m && WorkedDays.Weight("RF") == 0m && WorkedDays.Weight("SP") == 0m && WorkedDays.Weight(null) == 0m && WorkedDays.Weight("Z") == 0m, "ferie, permessi, recuperi, patrono e sconosciuti non sono lavoro e non costano");
        check(WorkedDays.Cost(0.5m, 3.01m) == 1.51m && WorkedDays.Cost(1m, 0.005m) == 0.01m && WorkedDays.Cost(3m, 601.358946150928m) == 1804.08m && WorkedDays.Cost(2m, null) == null && WorkedDays.Cost(2m, 0m) == null && WorkedDays.Cost(0m, 100m) == 0m, "costo = giornate x COR, mezzo centesimo per eccesso; senza COR niente costo");

        // ---- i totali: il lavoro non e' assenza ----
        var totals = AbsenceCalendar.TotalsFor(new[] { new TeamAbsence { Day = D(2026, 3, 2), Kind = "L" }, new TeamAbsence { Day = D(2026, 3, 3), Kind = "LM" }, new TeamAbsence { Day = D(2026, 3, 4), Kind = "X" }, new TeamAbsence { Day = D(2026, 3, 5), Kind = "RF" }, new TeamAbsence { Day = D(2026, 3, 6), Kind = "LP" }, new TeamAbsence { Day = D(2026, 3, 9), Kind = "M" } }, D(2026, 3, 1), D(2026, 3, 31), holidays);
        check(totals.Worked == 2m && totals.Ferie == 1.5m && totals.Recuperi == 1m && totals.Assenze == 2.5m && totals.Available == 19.5m, "L, LM e LP = 2 lavorati; la X e la M = 1,5 ferie; RF = 1 recupero; assenze 2,5 e disponibili 22 - 2,5 = 19,5");
        check(AbsenceCalendar.TotalsFor(new[] { new TeamAbsence { Day = D(2026, 3, 7), Kind = "L" } }, D(2026, 3, 1), D(2026, 3, 31), holidays).Worked == 0m, "un sabato non e' un giorno lavorato");
        check(AbsenceCalendar.TotalsFor(new[] { new TeamAbsence { Day = D(2026, 3, 2), Kind = "X", Source = "import" } }, D(2026, 3, 1), D(2026, 3, 31), holidays) is { Worked: 0m, Ferie: 1m }, "una X, anche se creata dall'import, e' una ferie: conta il tipo, non chi l'ha messa");

        // ---- l'import scrive L e LM nel calendario ----
        var env = new Ambiente { CodiceContratto = "EFC-1", IsActive = true }; var other = new Ambiente { CodiceContratto = "EFC-2", IsActive = true }; db.Ambienti.AddRange(env, other); await db.SaveChangesAsync();
        ControllerContext Ctx(string role, int ambiente, string name = "tester") => new() { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, role), new Claim("ambienteId", ambiente.ToString()), new Claim(ClaimTypes.NameIdentifier, "1"), new Claim(ClaimTypes.Name, name) }, "test")) } };
        TeamController Team(string role, int ambiente) => new(db) { ControllerContext = Ctx(role, ambiente) };
        TeamAbsencesController Abs(string role, int ambiente) => new(db) { ControllerContext = Ctx(role, ambiente) };
        var team = Team("Admin", env.Id);
        CostRow Row(string name, string email, decimal cor, params (string Month, decimal Days)[] days) => new() { Risorsa = name, Email = email, Ambito = "PM", Cor = cor, Giorni = days.ToDictionary(d => d.Month, d => d.Days) };
        List<TeamAbsence> Cal(int memberId, int y, int m) => db.TeamAbsences.AsNoTracking().Where(a => a.TeamMemberId == memberId && a.Day.Year == y && a.Day.Month == m).OrderBy(a => a.Day).ToList();
        int Id(string name) => db.TeamMembers.AsNoTracking().Single(t => t.AmbienteId == env.Id && t.Risorsa == name).Id;
        JsonElement Costs(string role, int ambiente, string from = "2026-03-01", string to = "2026-03-31") => JsonDocument.Parse(JsonSerializer.Serialize(((OkObjectResult)Abs(role, ambiente).Get(from, to)).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement.GetProperty("costs");
        JsonElement? CostRow(JsonElement costs, int memberId, string month) { foreach (var r in costs.GetProperty("rows").EnumerateArray()) if (r.GetProperty("memberId").GetInt32() == memberId && r.GetProperty("month").GetString() == month) return r; return null; }
        JsonElement TotalsOf(int ambiente, int memberId, string role = "Admin") => J(Abs(role, ambiente).Get("2026-03-01", "2026-03-31")).GetProperty("months")[0].GetProperty("rows").EnumerateArray().First(r => r.GetProperty("memberId").GetInt32() == memberId).GetProperty("totals");

        var r1 = J(team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna@x.it", 600m, ("2026-03-01", 7.5m), ("2026-04-01", 10m)), Row("Verdi Luca", "luca@x.it", 900m, ("2026-03-01", 3m)) })));
        var anna = Id("Rossi Anna"); var luca = Id("Verdi Luca"); var annaMarch = Cal(anna, 2026, 3);
        check(r1.GetProperty("calendarDaysAdded").GetInt32() == 8 + 10 + 3 && r1.GetProperty("calendarMonths").GetInt32() == 3, "l'esito dice quanti giorni sono finiti nel calendario e per quanti mesi");
        check(annaMarch.Count == 8 && annaMarch.Count(a => a.Kind == "L") == 7 && annaMarch.Count(a => a.Kind == "LM") == 1 && Weight(annaMarch) == 7.5m && !annaMarch.Any(a => a.Kind is "X" or "M" or "P"), "marzo di Anna: 7 L + 1 LM = 7,5 giornate di lavoro, e nessuna X");
        check(annaMarch.All(a => AbsenceCalendar.IsWorkingDay(a.Day, holidays)), "tutte in giorni lavorativi");
        check(Cal(anna, 2026, 4).Count == 10 && Cal(anna, 2026, 4).All(a => a.Kind == "L") && Cal(luca, 2026, 3).Count == 3 && Cal(luca, 2026, 3).All(a => a.Kind == "L"), "aprile di Anna (10 L) e marzo di Luca (3 L)");
        check(annaMarch.All(a => a.Source == "import" && a.UpdatedBy == "tester"), "i giorni creati dall'import hanno il marchio «import» e chi li ha creati");
        check(db.TeamEfforts.AsNoTracking().Single(e => e.TeamMemberId == anna && e.Month == march).AppliedDays == 7.5m, "si ricorda quante giornate sono state messe nel calendario");
        var annaTotals = TotalsOf(env.Id, anna);
        check(annaTotals.GetProperty("worked").GetDecimal() == 7.5m && annaTotals.GetProperty("ferie").GetDecimal() == 0m && annaTotals.GetProperty("assenze").GetDecimal() == 0m && annaTotals.GetProperty("available").GetDecimal() == annaTotals.GetProperty("workingDays").GetDecimal(), "nel calendario: 7,5 lavorati, nessuna ferie, tutti i giorni disponibili");
        var annaCost = CostRow(Costs("Admin", env.Id), anna, "2026-03")!.Value; check(annaCost.GetProperty("days").GetDecimal() == 7.5m && annaCost.GetProperty("cost").GetDecimal() == 4500m, "costo = 7,5 giornate di lavoro x 600 = 4.500");

        // ---- rifare l'import non cambia niente ----
        var before = Cal(anna, 2026, 3).Select(a => (a.Day, a.Kind)).ToList();
        var r2 = J(team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna@x.it", 600m, ("2026-03-01", 7.5m), ("2026-04-01", 10m)), Row("Verdi Luca", "luca@x.it", 900m, ("2026-03-01", 3m)) })));
        check(r2.GetProperty("calendarDaysAdded").GetInt32() == 0 && r2.GetProperty("calendarDaysRemoved").GetInt32() == 0 && Cal(anna, 2026, 3).Select(a => (a.Day, a.Kind)).SequenceEqual(before), "rifare lo stesso import non sposta ne' aggiunge niente");
        var odd = new TeamMember { AmbienteId = env.Id, Risorsa = "Decimali Strani", Email = "dec@x.it", Cor = 100m }; db.TeamMembers.Add(odd); db.SaveChanges(); var oddRows = new List<CostRow> { Row("Decimali Strani", "dec@x.it", 100m, ("2026-03-01", 12.63m), ("2026-04-01", 9.25m)) };
        team.ImportCost(new TeamController.CostImportRequest(oddRows)); var oddBefore = Cal(odd.Id, 2026, 3).Select(a => (a.Day, a.Kind)).ToList();
        check(Weight(Cal(odd.Id, 2026, 3)) == 12.5m && Weight(Cal(odd.Id, 2026, 4)) == 9m, "12,63 giornate = 12,5 nel calendario; 9,25 = 9");
        var oddAgain = J(team.ImportCost(new TeamController.CostImportRequest(oddRows)));
        check(oddAgain.GetProperty("calendarDaysAdded").GetInt32() == 0 && oddAgain.GetProperty("calendarDaysRemoved").GetInt32() == 0 && Cal(odd.Id, 2026, 3).Select(a => (a.Day, a.Kind)).SequenceEqual(oddBefore) && db.TeamEfforts.AsNoTracking().Single(e => e.TeamMemberId == odd.Id && e.Month == march).AppliedDays == 12.63m, "con giornate decimali il secondo import non rimette mano al calendario");

        // ---- cosa mette la persona a mano ----
        var handEnv = new Ambiente { CodiceContratto = "EFC-MAN", IsActive = true }; db.Ambienti.Add(handEnv); db.SaveChanges();
        var bruno = new TeamMember { AmbienteId = handEnv.Id, Risorsa = "Bruno Manuale", Email = "bruno@x.it", Ambito = "PM", Cor = 500m }; var carla = new TeamMember { AmbienteId = handEnv.Id, Risorsa = "Carla Senzacor", Email = "carla@x.it", Ambito = "PM" };
        db.TeamMembers.AddRange(bruno, carla); db.SaveChanges(); var hand = Abs("Admin", handEnv.Id);
        void Set(int memberId, string day, string? kind) => hand.SetDay(new TeamAbsencesController.SetRequest(memberId, day, kind));
        check(hand.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-03-02", "L")) is OkObjectResult && db.TeamAbsences.AsNoTracking().Single(a => a.TeamMemberId == bruno.Id).Kind == "L", "si puo' inserire una L a mano");
        Set(bruno.Id, "2026-03-03", "L"); Set(bruno.Id, "2026-03-04", "L"); Set(bruno.Id, "2026-03-05", "LM"); Set(bruno.Id, "2026-03-06", "LP"); Set(bruno.Id, "2026-03-09", "X"); Set(bruno.Id, "2026-03-10", "M"); Set(carla.Id, "2026-03-02", "L");
        check(hand.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-03-07", "L")) is BadRequestObjectResult && hand.SetDay(new TeamAbsencesController.SetRequest(bruno.Id, "2026-03-11", "Q")) is BadRequestObjectResult, "una L su un sabato, o un tipo che non esiste, e' rifiutato come per le altre assenze");
        check(!db.TeamEfforts.Any(e => e.AmbienteId == handEnv.Id), "in questo contratto non c'e' stato nessun import");
        var bm = CostRow(Costs("Admin", handEnv.Id), bruno.Id, "2026-03")!.Value;
        check(bm.GetProperty("days").GetDecimal() == 4m && bm.GetProperty("cost").GetDecimal() == 2000m, "3 L + una LM + una LP = 4 giornate x COR 500 = 2.000: la X (ferie) e la M (permesso) non costano");
        check(CostRow(Costs("Admin", handEnv.Id), carla.Id, "2026-03")!.Value.GetProperty("cost").ValueKind == JsonValueKind.Null, "senza COR le giornate ci sono e il costo e' vuoto (null), non zero");
        var brunoTotals = TotalsOf(handEnv.Id, bruno.Id); check(brunoTotals.GetProperty("worked").GetDecimal() == 4m && brunoTotals.GetProperty("ferie").GetDecimal() == 1.5m && brunoTotals.GetProperty("available").GetDecimal() == brunoTotals.GetProperty("workingDays").GetDecimal() - 1.5m, "4 lavorati; 1,5 ferie (la X e la M); disponibili = giorni lavorativi - 1,5");
        // ogni modifica cambia il costo da sola
        Set(bruno.Id, "2026-03-12", "L"); check(CostRow(Costs("Admin", handEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("cost").GetDecimal() == 2500m, "aggiungo una L: 5 giornate = 2.500");
        Set(bruno.Id, "2026-03-02", null); check(CostRow(Costs("Admin", handEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("cost").GetDecimal() == 2000m, "tolgo una L: 4 giornate = 2.000");
        Set(bruno.Id, "2026-03-03", "RF"); check(CostRow(Costs("Admin", handEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 3m, "una L cambiata in recupero ferie non e' piu' lavoro: 3 giornate");
        Set(bruno.Id, "2026-03-04", "X"); check(CostRow(Costs("Admin", handEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 2m, "una L cambiata in ferie (X): 2 giornate");
        Set(bruno.Id, "2026-03-04", "L"); Set(bruno.Id, "2026-03-03", "L");
        bruno.Cor = 700m; db.SaveChanges(); check(CostRow(Costs("Admin", handEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("cost").GetDecimal() == 2800m, "se cambia il COR il costo cambia subito (4 giornate x 700 = 2.800)"); bruno.Cor = 500m; db.SaveChanges();
        // mesi separati, giorni non lavorativi, festivi del team
        Set(bruno.Id, "2026-04-01", "L"); Set(bruno.Id, "2026-04-07", "L");
        var two = Costs("Admin", handEnv.Id, "2026-03-01", "2026-04-30"); check(CostRow(two, bruno.Id, "2026-04")!.Value.GetProperty("days").GetDecimal() == 2m && CostRow(two, bruno.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 4m, "con piu' mesi, uno per volta: marzo 4 (L, L, LM, LP, L) e aprile 2");
        db.TeamAbsences.Add(new TeamAbsence { AmbienteId = handEnv.Id, TeamMemberId = bruno.Id, Day = D(2026, 3, 14), Kind = "L" }); db.TeamHolidays.Add(new TeamHoliday { AmbienteId = handEnv.Id, Day = D(2026, 3, 16), Name = "Chiusura" }); db.TeamAbsences.Add(new TeamAbsence { AmbienteId = handEnv.Id, TeamMemberId = bruno.Id, Day = D(2026, 3, 16), Kind = "L" }); db.SaveChanges();
        check(CostRow(Costs("Admin", handEnv.Id), bruno.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 4m, "una L scritta su un sabato o sul giorno di chiusura del team non e' una giornata lavorata");
        check(CostRow(Costs("Admin", handEnv.Id, "2026-06-01", "2026-06-30"), bruno.Id, "2026-06") == null, "un mese senza giorni non ha nessuna riga di costo");
        db.TeamAbsences.Add(new TeamAbsence { AmbienteId = handEnv.Id, TeamMemberId = carla.Id, Day = D(2026, 3, 11), Kind = " l " }); db.TeamAbsences.Add(new TeamAbsence { AmbienteId = handEnv.Id, TeamMemberId = carla.Id, Day = D(2026, 3, 12), Kind = "lm" }); db.SaveChanges();
        check(CostRow(Costs("Admin", handEnv.Id), carla.Id, "2026-03")!.Value.GetProperty("days").GetDecimal() == 2.5m, "« l » e «lm» con minuscole e spazi contano come L e LM: 1 + 1 + 0,5");
        var cents = new TeamMember { AmbienteId = handEnv.Id, Risorsa = "Centesimi Esatti", Email = "c@x.it", Cor = 601.358946150928m }; db.TeamMembers.Add(cents); db.SaveChanges(); foreach (var d in new[] { "2026-03-02", "2026-03-03", "2026-03-04" }) Set(cents.Id, d, "L");
        check(CostRow(Costs("Admin", handEnv.Id), cents.Id, "2026-03")!.Value.GetProperty("cost").GetDecimal() == 1804.08m, "3 x 601,358946… = 1.804,08");

        // ---- una modifica a mano non si perde, e il file che cambia rifa' solo l'import ----
        var keptDay = Cal(anna, 2026, 3).First(a => a.Kind == "L"); var movedDay = Cal(anna, 2026, 3).Last(a => a.Kind == "L");
        hand = Abs("Admin", env.Id);
        hand.SetDay(new TeamAbsencesController.SetRequest(anna, keptDay.Day.ToString("yyyy-MM-dd"), "RF"));
        check(db.TeamAbsences.AsNoTracking().Single(a => a.Id == keptDay.Id).Source == null && db.TeamAbsences.AsNoTracking().Single(a => a.Id == keptDay.Id).Kind == "RF", "un giorno cambiato a mano non e' piu' dell'import");
        hand.SetDay(new TeamAbsencesController.SetRequest(anna, movedDay.Day.ToString("yyyy-MM-dd"), "L"));
        check(db.TeamAbsences.AsNoTracking().Single(a => a.Id == movedDay.Id).Source == null, "anche riscrivere la stessa L a mano la fa diventare «della persona»");
        var manualDay = D(2026, 3, 31); if (Cal(anna, 2026, 3).Any(a => a.Day == manualDay)) manualDay = D(2026, 3, 30);
        hand.SetDay(new TeamAbsencesController.SetRequest(anna, manualDay.ToString("yyyy-MM-dd"), "P"));
        team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna@x.it", 600m, ("2026-03-01", 4m)) }));
        var after = Cal(anna, 2026, 3);
        check(after.Any(a => a.Id == keptDay.Id && a.Kind == "RF") && after.Any(a => a.Id == movedDay.Id) && after.Any(a => a.Day == manualDay && a.Kind == "P"), "le assenze e i giorni messi a mano restano tutti");
        check(after.Count(a => a.Source == "import") == 4 && after.Count(a => a.Source == "import" && a.Kind == "L") == 4, "le 4 giornate nuove sono rigenerate come L, e solo quelle dell'import sono state toccate");
        check(after.Where(a => a.Source == "import").All(a => a.Day != manualDay && a.Day != keptDay.Day && a.Day != movedDay.Day), "e non finiscono sopra i giorni messi a mano");
        check(Cal(anna, 2026, 4).Count == 10 && J(team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna@x.it", 600m) }))).GetProperty("calendarDaysAdded").GetInt32() == 0, "gli altri mesi non si toccano; una riga senza mesi non cambia il calendario");
        var r4 = J(team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Verdi Luca", "luca@x.it", 900m, ("2026-03-01", 22m)) })));
        check(Cal(luca, 2026, 3).Count == 22 && r4.GetProperty("warnings").GetArrayLength() == 0, "22 giornate in un mese da 22 giorni lavorativi: tutto inserito, nessun avviso");
        var occupied = new TeamMember { AmbienteId = env.Id, Risorsa = "Molto Occupata", Email = "occ@x.it", Cor = 100m }; db.TeamMembers.Add(occupied); db.SaveChanges();
        foreach (var d in working.Take(10)) db.TeamAbsences.Add(new TeamAbsence { AmbienteId = env.Id, TeamMemberId = occupied.Id, Day = d, Kind = "X" }); db.SaveChanges();
        var r5 = J(team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Molto Occupata", "occ@x.it", 100m, ("2026-03-01", 18m)) }))); var warn = string.Join(" ", r5.GetProperty("warnings").EnumerateArray().Select(w => w.GetString()));
        check(Cal(occupied.Id, 2026, 3).Count == 22 && Cal(occupied.Id, 2026, 3).Count(a => a.Source == "import") == 12 && warn.Contains("Molto Occupata 2026-03") && warn.Contains("inserite 12") && warn.Contains("6 no"), "10 giorni di ferie gia' presenti: le L vanno solo sui 12 liberi, e l'avviso dice che 6 giornate non ci stanno");
        team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Molto Occupata", "occ@x.it", 100m, ("2026-03-01", 0m)) }));
        check(Cal(occupied.Id, 2026, 3).Count == 10 && Cal(occupied.Id, 2026, 3).All(a => a.Source == null && a.Kind == "X") && !db.TeamEfforts.AsNoTracking().Any(e => e.TeamMemberId == occupied.Id), "zero giornate: tolte le L dell'import, restano le 10 ferie");
        team.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Molto Occupata", "occ@x.it", 100m, ("2026-03-01", 18m)) }));
        check(Cal(occupied.Id, 2026, 3).Count(a => a.Source == "import") == 12, "dopo uno zero, riportare le giornate rimette le L");
        var twins = new[] { "Gemello Uno", "Gemello Due", "Gemello Tre" }.Select((n, i) => new TeamMember { AmbienteId = env.Id, Risorsa = n, Email = $"g{i}@x.it", Cor = 100m }).ToList(); db.TeamMembers.AddRange(twins); db.SaveChanges();
        team.ImportCost(new TeamController.CostImportRequest(twins.Select((t, i) => Row(t.Risorsa, $"g{i}@x.it", 100m, ("2026-05-01", 4m))).ToList()));
        check(twins.Select(t => string.Join(",", Cal(t.Id, 2026, 5).Select(a => a.Day.Day))).Distinct().Count() >= 2, "tre risorse con le stesse giornate non hanno tutte gli stessi giorni");

        // ---- la conversione: le X/M/P dell'import diventano L/LM/LP ----
        var wrong = new Ambiente { CodiceContratto = "EFC-WRONG", IsActive = true }; db.Ambienti.Add(wrong); db.SaveChanges();
        var wanda = new TeamMember { AmbienteId = wrong.Id, Risorsa = "Wanda Vecchia", Email = "w@x.it", Cor = 400m }; var walter = new TeamMember { AmbienteId = wrong.Id, Risorsa = "Walter Ferie", Email = "wf@x.it", Cor = 400m }; db.TeamMembers.AddRange(wanda, walter); db.SaveChanges();
        void Old(TeamMember m, int day, string kind, string? source) => db.TeamAbsences.Add(new TeamAbsence { AmbienteId = wrong.Id, TeamMemberId = m.Id, Day = D(2026, 3, day), Kind = kind, Source = source });
        Old(wanda, 2, "X", "import"); Old(wanda, 3, "X", "import"); Old(wanda, 4, "M", "import"); Old(wanda, 5, "P", "import"); Old(wanda, 6, "RF", "import"); Old(wanda, 9, "X", null);          // 3 X + M + P dell'import, un RF dell'import, una X a mano
        Old(walter, 2, "X", null); Old(walter, 3, "X", null); db.SaveChanges();
        db.TeamAbsences.Add(new TeamAbsence { AmbienteId = env.Id, TeamMemberId = anna, Day = D(2026, 9, 1), Kind = "X", Source = "import" }); db.SaveChanges();            // un'altra X dell'import, ma in un altro contratto
        var conv = Abs("Admin", wrong.Id);
        check(CostRow(Costs("Admin", wrong.Id), wanda.Id, "2026-03") == null, "prima della conversione quelle X non sono lavoro: costo zero");
        var preview = J(conv.ConvertImported(new TeamAbsencesController.ConvertRequest(false)));
        check(!preview.GetProperty("applied").GetBoolean() && preview.GetProperty("rows").GetInt32() == 4 && preview.GetProperty("days").GetDecimal() == 3m, "l'anteprima dice che cambierebbero 4 giorni (2 X, una M, una P) = 3 giornate");
        var who = preview.GetProperty("people").EnumerateArray().Single(); check(who.GetProperty("name").GetString() == "Wanda Vecchia" && who.GetProperty("x").GetInt32() == 2 && who.GetProperty("m").GetInt32() == 1 && who.GetProperty("p").GetInt32() == 1, "e per chi: Wanda, con 2 X, 1 M e 1 P");
        check(preview.GetProperty("keptAsHoliday").GetInt32() == 3, "dice anche quanti giorni messi a mano restano ferie (la X di Wanda e le due di Walter)");
        check(db.TeamAbsences.AsNoTracking().Count(a => a.AmbienteId == wrong.Id && a.Kind == "L") == 0, "l'anteprima non cambia niente");
        var done = J(conv.ConvertImported(new TeamAbsencesController.ConvertRequest(true)));
        check(done.GetProperty("applied").GetBoolean() && done.GetProperty("rows").GetInt32() == 4, "applicata: 4 giorni convertiti");
        var wCal = Cal(wanda.Id, 2026, 3);
        check(wCal.Count(a => a.Kind == "L") == 2 && wCal.Count(a => a.Kind == "LM") == 1 && wCal.Count(a => a.Kind == "LP") == 1, "X -> L, M -> LM, P -> LP");
        check(wCal.Any(a => a.Kind == "X" && a.Source == null) && wCal.Any(a => a.Kind == "RF"), "la X messa a mano e il recupero ferie restano come erano");
        check(Cal(walter.Id, 2026, 3).All(a => a.Kind == "X"), "chi ha solo ferie a mano non viene toccato");
        check(db.TeamAbsences.AsNoTracking().Single(a => a.AmbienteId == env.Id && a.Day == D(2026, 9, 1)).Kind == "X", "e un altro contratto non viene toccato");
        check(wCal.Where(a => a.Kind is "L" or "LM" or "LP").All(a => a.Source == "import"), "le L convertite restano marcate «import»");
        var wc = CostRow(Costs("Admin", wrong.Id), wanda.Id, "2026-03")!.Value; check(wc.GetProperty("days").GetDecimal() == 3m && wc.GetProperty("cost").GetDecimal() == 1200m, "ora costano: 2 L + LM + LP = 3 giornate x 400 = 1.200");
        var wt = TotalsOf(wrong.Id, wanda.Id); check(wt.GetProperty("worked").GetDecimal() == 3m && wt.GetProperty("ferie").GetDecimal() == 1m && wt.GetProperty("recuperi").GetDecimal() == 1m, "nel calendario: 3 lavorati, 1 ferie (la X a mano), 1 recupero");
        var again = J(conv.ConvertImported(new TeamAbsencesController.ConvertRequest(true)));
        check(again.GetProperty("rows").GetInt32() == 0 && !J(conv.ConvertImported(new TeamAbsencesController.ConvertRequest(false))).GetProperty("people").EnumerateArray().Any(), "rifarla e' sicuro: non c'e' piu' niente da convertire");
        check(typeof(TeamAbsencesController).GetMethod("ConvertImported")!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Length > 0, "la conversione e' riservata ad Admin e SuperAdmin (policy sul metodo)");
        check(J(Abs("Admin", env.Id).ConvertImported(new TeamAbsencesController.ConvertRequest(false))).GetProperty("rows").GetInt32() >= 1, "ogni contratto vede solo le sue X: quello di Anna ha la sua X dell'import");

        // ---- riempire con L tutti i giorni vuoti ----
        var fillEnv = new Ambiente { CodiceContratto = "EFC-FILL", IsActive = true }; db.Ambienti.Add(fillEnv); db.SaveChanges();
        TeamMember Person(string name, decimal? cor, DateOnly? from = null, DateOnly? to = null) { var m = new TeamMember { AmbienteId = fillEnv.Id, Risorsa = name, Email = name.Replace(" ", "") + "@x.it", Cor = cor, DataIngresso = from, DataUscita = to }; db.TeamMembers.Add(m); db.SaveChanges(); return m; }
        var fa = Person("Fill Piena", 100m); var fb = Person("Fill Entrata", 200m, D(2026, 3, 16)); var fc = Person("Fill Uscita", 300m, null, D(2026, 3, 13)); var fd = Person("Fill SenzaCor", null);
        void Put(TeamMember m, int day, string kind, string? source = null) => db.TeamAbsences.Add(new TeamAbsence { AmbienteId = fillEnv.Id, TeamMemberId = m.Id, Day = D(2026, 3, day), Kind = kind, Source = source });
        Put(fa, 2, "X"); Put(fa, 3, "RF"); Put(fa, 4, "L", "import"); Put(fa, 5, "LM"); Put(fa, 7, "X"); db.SaveChanges();          // il 7 e' un sabato: non e' un giorno lavorativo
        db.TeamHolidays.Add(new TeamHoliday { AmbienteId = fillEnv.Id, Day = D(2026, 3, 20), Name = "Festa locale" }); db.SaveChanges();
        var fillAdmin = Abs("Admin", fillEnv.Id);
        var fillBefore = db.TeamAbsences.AsNoTracking().Count(a => a.AmbienteId == fillEnv.Id);
        var fpreview = J(fillAdmin.FillWork(new TeamAbsencesController.FillRequest("2026-03-01", "2026-03-31", false)));
        // marzo 2026: 22 giorni lavorativi, meno il 20 (festa locale) = 21
        check(!fpreview.GetProperty("applied").GetBoolean() && db.TeamAbsences.AsNoTracking().Count(a => a.AmbienteId == fillEnv.Id) == fillBefore, "l'anteprima non scrive niente");
        int FillDays(TeamMember m) { var e = fpreview.GetProperty("people").EnumerateArray().FirstOrDefault(x => x.GetProperty("memberId").GetInt32() == m.Id); return e.ValueKind == JsonValueKind.Undefined ? 0 : (int)e.GetProperty("days").GetDecimal(); }
        check(FillDays(fa) == 21 - 4, "Fill Piena: 21 giorni lavorativi meno i 4 che hanno gia' un tipo (X, RF, L, LM) = 17; il sabato con la X non conta");
        check(FillDays(fb) == 11 && FillDays(fc) == 10, "chi entra il 16 ha 11 giorni (16-31 senza il 20), chi esce il 13 ne ha 10 (1-13)");
        check(FillDays(fd) == 21 && fpreview.GetProperty("withoutCor").EnumerateArray().Select(x => x.GetString()).SequenceEqual(new[] { "Fill SenzaCor" }), "senza COR i giorni ci sono ma il costo no, e l'anteprima lo segnala");
        check(fpreview.GetProperty("cost").GetDecimal() == 17 * 100m + 11 * 200m + 10 * 300m && fpreview.GetProperty("rows").GetInt32() == 17 + 11 + 10 + 21, "costo totale = giorni x COR di chi ce l'ha; righe = somma dei giorni");
        check(fpreview.GetProperty("outsideOrganico").GetInt32() > 0, "dice anche quanti giorni salta perche' fuori dall'organico");
        var fdone = J(fillAdmin.FillWork(new TeamAbsencesController.FillRequest("2026-03-01", "2026-03-31", true)));
        check(fdone.GetProperty("applied").GetBoolean() && db.TeamAbsences.AsNoTracking().Count(a => a.AmbienteId == fillEnv.Id) == fillBefore + 17 + 11 + 10 + 21, "applicata: scritte tutte le righe dell'anteprima");
        var faCal = Cal(fa.Id, 2026, 3);
        check(faCal.Single(a => a.Day == D(2026, 3, 2)).Kind == "X" && faCal.Single(a => a.Day == D(2026, 3, 3)).Kind == "RF" && faCal.Single(a => a.Day == D(2026, 3, 4)).Source == "import" && faCal.Single(a => a.Day == D(2026, 3, 5)).Kind == "LM", "i giorni che avevano gia' un tipo non cambiano (nemmeno quelli dell'import)");
        check(faCal.Single(a => a.Day == D(2026, 3, 9)).Kind == "L" && faCal.Single(a => a.Day == D(2026, 3, 9)).Source == "fill", "i giorni vuoti sono L con il marchio «fill» (non «import»: un import non le cancella; non fissano la Data Ingresso)");
        check(!faCal.Any(a => a.Day == D(2026, 3, 14) || a.Day == D(2026, 3, 15) || a.Day == D(2026, 3, 20)) && faCal.Single(a => a.Day == D(2026, 3, 7)).Kind == "X", "sabati, domeniche e la festa locale restano vuoti");
        check(!Cal(fb.Id, 2026, 3).Any(a => a.Day < D(2026, 3, 16)) && !Cal(fc.Id, 2026, 3).Any(a => a.Day > D(2026, 3, 13)), "nessun giorno prima dell'ingresso o dopo l'uscita");
        var fillCost = CostRow(Costs("Admin", fillEnv.Id), fa.Id, "2026-03")!.Value; check(fillCost.GetProperty("days").GetDecimal() == 18.5m && fillCost.GetProperty("cost").GetDecimal() == 1850m, "il costo segue le L: 17 nuove + la L e la LM che c'erano gia' = 18,5 giornate x 100");
        var fagain = J(fillAdmin.FillWork(new TeamAbsencesController.FillRequest("2026-03-01", "2026-03-31", true)));
        check(fagain.GetProperty("rows").GetInt32() == 0 && !fagain.GetProperty("applied").GetBoolean() && db.TeamAbsences.AsNoTracking().Count(a => a.AmbienteId == fillEnv.Id) == fillBefore + 59, "rifarlo non cambia niente: non ci sono piu' giorni vuoti");
        var beforeImport = Cal(fa.Id, 2026, 3).Select(x => (x.Day, x.Kind)).ToList();
        Team("Admin", fillEnv.Id).ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Fill Piena", "FillPiena@x.it", 100m, ("2026-03-01", 4m)) }));
        check(Cal(fa.Id, 2026, 3).Select(x => (x.Day, x.Kind)).SequenceEqual(beforeImport) && Cal(fa.Id, 2026, 3).Count(x => x.Source == "import") == 1, "un import «Costo Team» dopo il riempimento non cancella ne' sposta le L scritte (l'unico giorno «import» e' quello di prima)");
        check(J(fillAdmin.FillWork(new TeamAbsencesController.FillRequest("2026-03-01", "2026-03-31", false))).GetProperty("rows").GetInt32() == 0, "e dopo l'import non ci sono comunque giorni vuoti da riempire");
        foreach (var bad in new[] { new TeamAbsencesController.FillRequest(null, "2026-03-31", true), new TeamAbsencesController.FillRequest("2026-03-31", "2026-03-01", true), new TeamAbsencesController.FillRequest("2024-01-01", "2026-12-31", true), new TeamAbsencesController.FillRequest("ieri", "oggi", true) }) check(fillAdmin.FillWork(bad) is BadRequestObjectResult, "periodo non valido, rovesciato, oltre 24 mesi o non una data: 400, niente scritto");
        check(typeof(TeamAbsencesController).GetMethod("FillWork")!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Length > 0, "e' riservato ad Admin e SuperAdmin (policy sul metodo)");
        check(J(Abs("Admin", env.Id).FillWork(new TeamAbsencesController.FillRequest("2026-03-01", "2026-03-31", false))).GetProperty("people").EnumerateArray().All(x => x.GetProperty("memberId").GetInt32() != fa.Id), "un altro contratto non vede ne' riempie le risorse di questo");

        // ---- Data Ingresso mancante: il primo giorno di lavoro del calendario ----
        var entEnv = new Ambiente { CodiceContratto = "EFC-INGRESSO", IsActive = true }; db.Ambienti.Add(entEnv); db.SaveChanges();
        TeamMember Res(string name, DateOnly? entry = null, DateOnly? exit = null, decimal? cor = 100m) { var m = new TeamMember { AmbienteId = entEnv.Id, Risorsa = name, Email = name.Replace(" ", "") + "@x.it", Cor = cor, DataIngresso = entry, DataUscita = exit }; db.TeamMembers.Add(m); db.SaveChanges(); return m; }
        DateOnly? EntryOf(TeamMember m) => db.TeamMembers.AsNoTracking().Single(t => t.Id == m.Id).DataIngresso;
        var eAdmin = Abs("Admin", entEnv.Id); var eTeam = Team("Admin", entEnv.Id);
        var e1 = Res("Ing Senza"); var e2 = Res("Ing Con", D(2026, 1, 12)); var e3 = Res("Ing Mezza"); var e4 = Res("Ing Fill"); var e5 = Res("Ing Uscita", null, D(2026, 3, 6)); var e6 = Res("Ing Ferie");
        eAdmin.SetDay(new TeamAbsencesController.SetRequest(e1.Id, "2026-03-11", "L")); check(EntryOf(e1) == D(2026, 3, 11), "una L scritta a mano fissa la Data Ingresso di chi non ce l'ha");
        eAdmin.SetDay(new TeamAbsencesController.SetRequest(e1.Id, "2026-03-04", "L")); check(EntryOf(e1) == D(2026, 3, 11), "una volta scritta, la data non si sposta piu' (nemmeno con una L precedente): e' scritta solo dove e' vuota");
        eAdmin.SetDay(new TeamAbsencesController.SetRequest(e2.Id, "2026-03-04", "L")); check(EntryOf(e2) == D(2026, 1, 12), "una Data Ingresso gia' presente non si tocca mai");
        eAdmin.SetDay(new TeamAbsencesController.SetRequest(e3.Id, "2026-03-05", "LM")); check(EntryOf(e3) == D(2026, 3, 5), "anche una mezza giornata (LM) e' un giorno di lavoro");
        eAdmin.SetDay(new TeamAbsencesController.SetRequest(e6.Id, "2026-03-03", "X")); eAdmin.SetDay(new TeamAbsencesController.SetRequest(e6.Id, "2026-03-04", "RF")); eAdmin.SetDay(new TeamAbsencesController.SetRequest(e6.Id, "2026-03-05", "SP")); check(EntryOf(e6) == null, "ferie, permessi, recuperi e patrono non sono lavoro: la data resta vuota");
        eAdmin.SetRange(new TeamAbsencesController.RangeRequest(e6.Id, "2026-03-16", "2026-03-18", "L", true)); check(EntryOf(e6) == D(2026, 3, 16), "anche un periodo di L (Inserisci un periodo) fissa il primo giorno");
        var ePrima = J(eAdmin.SetDay(new TeamAbsencesController.SetRequest(e5.Id, "2026-03-09", "L"))); check(EntryOf(e5) == null && ePrima.GetProperty("entryDatesSet").GetInt32() == 0, "se la Data Uscita e' prima del primo giorno di lavoro non si scrive niente (date incoerenti)");
        eAdmin.SetDay(new TeamAbsencesController.SetRequest(e5.Id, "2026-03-04", "L")); check(EntryOf(e5) == D(2026, 3, 4), "con una L dentro l'organico la data viene scritta, e il risultato dice quante ne ha scritte");
        var eFill = J(eAdmin.FillWork(new TeamAbsencesController.FillRequest("2026-03-02", "2026-03-31", true)));
        check(EntryOf(e4) == null && db.TeamAbsences.AsNoTracking().Where(a => a.TeamMemberId == e4.Id).All(a => a.Source == "fill"), "«Riempi con L» scrive le L con il marchio «fill» e NON fissa la Data Ingresso (partirebbe dal primo giorno del periodo)");
        check(db.TeamAbsences.AsNoTracking().Where(a => a.TeamMemberId == e1.Id && a.Source == "fill").All(a => a.Kind == "L"), "le L del riempimento hanno il marchio");
        eAdmin.SetDay(new TeamAbsencesController.SetRequest(e4.Id, "2026-03-17", "LM")); check(EntryOf(e4) == D(2026, 3, 17), "se una persona scrive a mano un giorno di lavoro, quello conta (anche con le L del riempimento attorno)");
        eAdmin.SetDay(new TeamAbsencesController.SetRequest(e4.Id, "2026-03-03", "L")); check(EntryOf(e4) == D(2026, 3, 17), "e la data resta quella gia' scritta");
        var e7 = Res("Ing Ritocco"); eAdmin.FillWork(new TeamAbsencesController.FillRequest("2026-03-02", "2026-03-31", true)); var touched = db.TeamAbsences.Single(a => a.TeamMemberId == e7.Id && a.Day == D(2026, 3, 6));
        check(EntryOf(e7) == null, "dopo il riempimento Ing Ritocco non ha data"); eAdmin.SetDay(new TeamAbsencesController.SetRequest(e7.Id, "2026-03-06", "L")); check(EntryOf(e7) == D(2026, 3, 6) && db.TeamAbsences.AsNoTracking().Single(a => a.Id == touched.Id).Source == null, "riscrivere a mano una L del riempimento le toglie il marchio e da li' conta");
        var e8 = Res("Ing Import"); eTeam.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Ing Import", "IngImport@x.it", 100m, ("2026-03-01", 5m)) }));
        var firstImport = db.TeamAbsences.AsNoTracking().Where(a => a.TeamMemberId == e8.Id && a.Source == "import").Min(a => a.Day);
        check(EntryOf(e8) == firstImport && firstImport >= D(2026, 3, 2), "l'import «Costo Team» (L con marchio «import») fissa la Data Ingresso sul primo giorno inserito");
        var imported = J(eTeam.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Ing Import", "IngImport@x.it", 100m, ("2026-03-01", 5m)) }))); check(imported.GetProperty("entryDatesSet").GetInt32() == 0 && EntryOf(e8) == firstImport, "rifare l'import non cambia niente e dice 0 date scritte");
        var e9 = Res("Ing Convertita"); db.TeamAbsences.AddRange(new TeamAbsence { AmbienteId = entEnv.Id, TeamMemberId = e9.Id, Day = D(2026, 3, 10), Kind = "X", Source = "import" }, new TeamAbsence { AmbienteId = entEnv.Id, TeamMemberId = e9.Id, Day = D(2026, 3, 12), Kind = "X", Source = "import" }); db.SaveChanges();
        var eOnlyX = Res("Ing Solo X"); eAdmin.SetDay(new TeamAbsencesController.SetRequest(eOnlyX.Id, "2026-03-03", "X")); eAdmin.SetDay(new TeamAbsencesController.SetRequest(eOnlyX.Id, "2026-03-04", "M")); eAdmin.SetDay(new TeamAbsencesController.SetRequest(eOnlyX.Id, "2026-03-05", "RP"));
        check(EntryOf(eOnlyX) == null && !EntryDates.Compute(db, entEnv.Id).ContainsKey(eOnlyX.Id), "chi ha solo X, M, P e recuperi non ha nessuna data: sono assenze, non lavoro");
        check(EntryOf(e9) == null, "le X dell'import non sono lavoro: finche' non si convertono non c'e' nessuna data");
        var preview9 = J(eAdmin.ConvertImported(new TeamAbsencesController.ConvertRequest(false))); check(EntryOf(e9) == null && !preview9.GetProperty("applied").GetBoolean(), "l'anteprima della conversione non scrive la data");
        var conv9 = J(eAdmin.ConvertImported(new TeamAbsencesController.ConvertRequest(true))); check(EntryOf(e9) == D(2026, 3, 10) && conv9.GetProperty("entryDatesSet").GetInt32() >= 1, "dopo «X -> L» la data e' il primo giorno convertito");
        var e10 = Res("Ing Altro Contratto"); var other10 = new Ambiente { CodiceContratto = "EFC-ING2", IsActive = true }; db.Ambienti.Add(other10); db.SaveChanges();
        var foreign10 = new TeamMember { AmbienteId = other10.Id, Risorsa = "Ing Estraneo", Email = "ie@x.it", Cor = 100m }; db.TeamMembers.Add(foreign10); db.SaveChanges();
        Abs("Admin", other10.Id).SetDay(new TeamAbsencesController.SetRequest(foreign10.Id, "2026-03-03", "L")); check(EntryOf(foreign10) == D(2026, 3, 3) && EntryOf(e10) == null, "ogni contratto scrive solo le date delle sue risorse");
        var fresh = new TeamMember { AmbienteId = entEnv.Id, Risorsa = "Ing Nessuna L" }; db.TeamMembers.Add(fresh); db.SaveChanges(); EntryDates.Sync(db, entEnv.Id); check(EntryOf(fresh) == null, "chi non ha nessun giorno di lavoro resta senza data (non si inventa)");
        // le due difese si provano ciascuna da sola: Compute non propone nulla per chi ha gia' la data, e Apply non sovrascrive ne' esce dal contratto
        check(!EntryDates.Compute(db, entEnv.Id).ContainsKey(e2.Id), "Compute non propone una data per chi ce l'ha gia' (anche se ha giorni di lavoro piu' tardi)");
        var forced = new Dictionary<int, DateOnly> { [e2.Id] = D(2026, 3, 4), [foreign10.Id] = D(2030, 1, 1), [fresh.Id] = D(2026, 3, 9) };
        var writtenForced = EntryDates.Apply(db, entEnv.Id, forced); db.SaveChanges();
        check(EntryOf(e2) == D(2026, 1, 12) && EntryOf(foreign10) == D(2026, 3, 3) && EntryOf(fresh) == D(2026, 3, 9) && writtenForced == 1, "Apply, anche se glielo si chiede, non sovrascrive una data presente e non tocca risorse di un altro contratto: scrive solo dove e' vuoto, in questo contratto");
        db.TeamMembers.Single(t => t.Id == fresh.Id).DataIngresso = null; db.SaveChanges();
        check(EntryDates.Compute(db, entEnv.Id).Count == 0 || EntryDates.Compute(db, entEnv.Id).All(x => x.Value >= D(2026, 3, 1)), "Compute non scrive e non propone date inventate");
        // ---- i costi: solo per Admin e SuperAdmin ----
        check(JsonDocument.Parse(JsonSerializer.Serialize(((OkObjectResult)Abs("SuperAdmin", handEnv.Id).Get("2026-03-01", "2026-03-31")).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement.GetProperty("costs").ValueKind == JsonValueKind.Object, "anche il SuperAdmin riceve i costi");
        foreach (var role in new[] { "Editor", "Developer", "Bid Manager", "Client" })
        {
            var text = JsonSerializer.Serialize(((OkObjectResult)Abs(role, handEnv.Id).Get("2026-03-01", "2026-03-31")).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
            check(JsonDocument.Parse(text).RootElement.GetProperty("costs").ValueKind == JsonValueKind.Null && !text.Contains("\"cost\"") && !text.Contains("2500"), $"{role}: «costs» e' vuoto (null): nessun costo nella risposta"); check(!text.Contains("500"), $"{role}: nemmeno il COR");
        }
        var foreign = new TeamMember { AmbienteId = other.Id, Risorsa = "Altro Contratto", Email = "ac@x.it", Cor = 1000m }; db.TeamMembers.Add(foreign); db.SaveChanges();
        foreach (var d in new[] { "2026-03-02", "2026-03-03", "2026-03-04" }) Abs("Admin", other.Id).SetDay(new TeamAbsencesController.SetRequest(foreign.Id, d, "L"));
        check(CostRow(Costs("Admin", other.Id), foreign.Id, "2026-03")!.Value.GetProperty("cost").GetDecimal() == 3000m, "un altro contratto ha i suoi costi (3 x 1000)");
        check(CostRow(Costs("Admin", handEnv.Id), foreign.Id, "2026-03") == null && !Costs("Admin", env.Id).GetProperty("rows").EnumerateArray().Any(r => r.GetProperty("memberId").GetInt32() == foreign.Id), "e nessun contratto vede i costi di un altro");
        db.TeamAbsences.Add(new TeamAbsence { AmbienteId = handEnv.Id, TeamMemberId = foreign.Id, Day = D(2026, 3, 18), Kind = "L" }); db.SaveChanges();
        check(CostRow(Costs("Admin", handEnv.Id), foreign.Id, "2026-03") == null, "un'assenza di una risorsa che non e' di questo contratto non genera nessun costo");
        var empty = new Ambiente { CodiceContratto = "EFC-VUOTO", IsActive = true }; db.Ambienti.Add(empty); db.SaveChanges(); db.TeamMembers.Add(new TeamMember { AmbienteId = empty.Id, Risorsa = "Solo Anagrafica", Cor = 100m }); db.SaveChanges();
        check(Costs("Admin", empty.Id).GetProperty("rows").GetArrayLength() == 0, "un contratto con risorse ma senza nessun giorno di lavoro non ha costi (non e' un errore)");

        // ---- il file per il cliente non ha mai costi ne' lavorati; l'elenco per la scheda risorsa e' calcolato dal calendario ----
        using (var wb = new ClosedXML.Excel.XLWorkbook(new MemoryStream(((FileContentResult)Abs("Editor", handEnv.Id).Export("2026-03-01", "2026-03-31")).FileContents))) { var all = string.Join(" ", wb.Worksheets.SelectMany(w => w.CellsUsed().Select(c => c.GetString()))); check(!all.Contains("2500") && !all.Contains("2.500") && !all.Contains("Costo") && !all.Contains("COR") && !all.Contains("Lavorati"), "l'Excel da condividere con il cliente non contiene mai costi, COR o lavorati"); }
        var list = J(Team("Admin", handEnv.Id).GetEfforts()).EnumerateArray().ToList();
        check(list.Any(x => x.GetProperty("memberId").GetInt32() == bruno.Id && x.GetProperty("month").GetString() == "2026-03" && x.GetProperty("days").GetDecimal() == 4m && x.GetProperty("cost").GetDecimal() == 2000m), "l'elenco per la scheda risorsa segue il calendario (4 x 500 = 2.000)");
        check(!J(Team("Admin", empty.Id).GetEfforts()).EnumerateArray().Any() && J(Team("Admin", other.Id).GetEfforts()).EnumerateArray().Select(x => x.GetProperty("memberId").GetInt32()).Distinct().SequenceEqual(new[] { foreign.Id }), "e per contratto: un contratto vuoto non ne ha, e un altro vede solo le sue");
    }
}
