using System.Security.Claims;
using System.Text.Json;
using ClosedXML.Excel;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MevGovernanceBackend.Controllers;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;

// Gestione Presenze delle risorse del Team: le regole di calcolo, chi puo' scrivere, l'import del file Excel che usate oggi e l'Excel per il cliente (letto davvero).
public static class AbsenceRegression
{
    static DateOnly D(int y, int m, int d) => new(y, m, d);
    static JsonElement J(object? value) => JsonDocument.Parse(JsonSerializer.Serialize(value is ObjectResult o ? o.Value : value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement;   // come la risposta vera: camelCase

    public static async Task Run(AppDbContext db, Action<bool, string> check)
    {
        // ---------- regole pure ----------
        check(AbsenceCalendar.Easter(2026) == D(2026, 4, 5) && AbsenceCalendar.Easter(2027) == D(2027, 3, 28) && AbsenceCalendar.Easter(2025) == D(2025, 4, 20), "Pasqua: 5/4/2026, 28/3/2027, 20/4/2025");
        var h26 = AbsenceCalendar.Holidays(D(2026, 1, 1), D(2026, 12, 31));
        check(h26.Count == 11 && h26.ContainsKey(D(2026, 4, 6)) && h26.ContainsKey(D(2026, 12, 26)) && !h26.ContainsKey(D(2026, 12, 7)), "2026: 11 festivi nazionali, con Pasquetta (6/4) e Santo Stefano, e il 7 dicembre NON e' festivo");
        check(AbsenceCalendar.WorkingDays(D(2026, 1, 1), D(2026, 1, 31), AbsenceCalendar.Holidays(D(2026, 1, 1), D(2026, 1, 31))) == 20, "gennaio 2026: 20 giorni lavorativi (22 feriali meno Capodanno e Epifania)");
        check(AbsenceCalendar.WorkingDays(D(2026, 2, 1), D(2026, 2, 28), AbsenceCalendar.Holidays(D(2026, 2, 1), D(2026, 2, 28))) == 20, "febbraio 2026: 20 giorni lavorativi");
        check(AbsenceCalendar.Find("m")!.Weight == 0.5m && AbsenceCalendar.Find("P")!.Weight == 0.5m && AbsenceCalendar.Find("x")!.Weight == 1m && AbsenceCalendar.Find("Z") == null && AbsenceCalendar.Find(null) == null, "mattina e pomeriggio valgono 0,5, il giorno intero 1; un codice sconosciuto non esiste");
        check(AbsenceCalendar.Kinds.Select(k => k.Code).SequenceEqual(new[] { "X", "M", "P", "RP", "RF", "SP", "L", "LM", "LP" }) && AbsenceCalendar.Kinds.Select(k => k.Color).Distinct().Count() == 9, "nove tipi, ognuno con un colore diverso: sei assenze (X M P RP RF SP) e tre giorni di lavoro (L LM LP)");
        check(AbsenceCalendar.Kinds.Where(k => k.Group == "lavoro").Select(k => k.Code).SequenceEqual(new[] { "L", "LM", "LP" }) && AbsenceCalendar.Find("L")!.Weight == 1m && AbsenceCalendar.Find("lm")!.Weight == 0.5m && AbsenceCalendar.Find("LP")!.Weight == 0.5m, "L vale una giornata, LM e LP mezza giornata, e stanno nel gruppo «lavoro»");
        check(AbsenceCalendar.IsWork("L") && AbsenceCalendar.IsWork(" lm ") && AbsenceCalendar.IsWork("LP") && !AbsenceCalendar.IsWork("X") && !AbsenceCalendar.IsWork("M") && !AbsenceCalendar.IsWork("RF") && !AbsenceCalendar.IsWork(null) && !AbsenceCalendar.IsWork("Z"), "sono di lavoro solo L, LM e LP");
        var week = new[] { new TeamAbsence { Day = D(2026, 3, 2), Kind = "X" }, new TeamAbsence { Day = D(2026, 3, 3), Kind = "M" }, new TeamAbsence { Day = D(2026, 3, 4), Kind = "P" }, new TeamAbsence { Day = D(2026, 3, 5), Kind = "RP" }, new TeamAbsence { Day = D(2026, 3, 6), Kind = "RF" }, new TeamAbsence { Day = D(2026, 3, 7), Kind = "X" } };
        var holidaysMarch = AbsenceCalendar.Holidays(D(2026, 3, 1), D(2026, 3, 31)); var t = AbsenceCalendar.TotalsFor(week, D(2026, 3, 1), D(2026, 3, 31), holidaysMarch);
        check(t.Ferie == 2m && t.Recuperi == 2m && t.Patrono == 0 && t.Assenze == 4m && t.WorkingDays == 22 && t.Available == 18m, "i totali separano ferie/permessi (1+0,5+0,5), recuperi (RP+RF) e patrono; il sabato scritto per errore non conta; disponibili = 22 - 4");
        var onHoliday = AbsenceCalendar.TotalsFor(new[] { new TeamAbsence { Day = D(2026, 12, 25), Kind = "X" }, new TeamAbsence { Day = D(2026, 12, 24), Kind = "X" } }, D(2026, 12, 1), D(2026, 12, 31), AbsenceCalendar.Holidays(D(2026, 12, 1), D(2026, 12, 31)));
        check(onHoliday.Assenze == 1m, "un'assenza caduta sul Natale non toglie un giorno: conta solo il 24");
        check(AbsenceCalendar.TotalsFor(new[] { new TeamAbsence { Day = D(2026, 2, 3), Kind = "X" } }, D(2026, 3, 1), D(2026, 3, 31), holidaysMarch).Assenze == 0, "un'assenza fuori dal periodo non conta");
        check(AbsenceCalendar.TotalsFor(Enumerable.Range(1, 31).Select(i => new TeamAbsence { Day = D(2026, 3, 1).AddDays(i - 1), Kind = "X" }), D(2026, 3, 1), D(2026, 3, 31), holidaysMarch).Available == 0, "i giorni disponibili non vanno mai sotto zero");
        check(AbsenceCalendar.TotalsFor(new[] { new TeamAbsence { Day = D(2026, 6, 29), Kind = "SP" } }, D(2026, 6, 1), D(2026, 6, 30), AbsenceCalendar.Holidays(D(2026, 6, 1), D(2026, 6, 30))).Patrono == 1m, "il Santo Patrono e' un giorno a parte");
        var custom = new[] { new TeamHoliday { Day = D(2026, 6, 29), Name = "Santi Pietro e Paolo" } };
        check(AbsenceCalendar.Holidays(D(2026, 6, 1), D(2026, 6, 30), custom).ContainsKey(D(2026, 6, 29)) && AbsenceCalendar.WorkingDays(D(2026, 6, 1), D(2026, 6, 30), AbsenceCalendar.Holidays(D(2026, 6, 1), D(2026, 6, 30), custom)) == 20, "un festivo aggiunto dal team toglie un giorno lavorativo (giugno: 21 -> 20)");

        // ---------- nomi ----------
        var team = new List<TeamMember> { new() { Id = 1, Risorsa = "Mauro Stefanelli" }, new() { Id = 2, Risorsa = "Maria Rossi" }, new() { Id = 3, Risorsa = "Anna Maria Bianchi" }, new() { Id = 4, Risorsa = "Giulio Pistis" }, new() { Id = 5, Risorsa = "Giulio Pistis" } };
        check(AbsenceCalendar.Match("Stefanelli Mauro", team).Member?.Id == 1 && !AbsenceCalendar.Match("Stefanelli Mauro", team).Approximate, "«Cognome Nome» si abbina a «Nome Cognome»");
        check(AbsenceCalendar.NameKey("  Falò   Stefano ") == AbsenceCalendar.NameKey("STEFANO FALO'"), "maiuscole, accenti, apostrofi e spazi non contano");
        check(AbsenceCalendar.Match("Bianchi Anna", team).Member?.Id == 3 && AbsenceCalendar.Match("Bianchi Anna", team).Approximate, "un nome incompleto che corrisponde a UNA sola risorsa e' abbinato ma segnato «da controllare»");
        check(AbsenceCalendar.Match("Pistis Giulio", team).Member == null, "due risorse con lo stesso nome: non si indovina, resta da abbinare a mano");
        check(AbsenceCalendar.Match("Verdi Luca", team).Member == null && AbsenceCalendar.Match("", team).Member == null, "un nome sconosciuto o vuoto non si abbina");
        check(AbsenceCalendar.Match("Maria", team).Member == null && AbsenceCalendar.Match("Rossi", team).Member == null, "una sola parola non basta per abbinare, nemmeno se una sola risorsa la contiene (Rossi potrebbe essere un'altra persona)");
        check(AbsenceCalendar.NameKey("Müller Zoë") == AbsenceCalendar.NameKey("zoe muller") && AbsenceCalendar.NameKey("Müller") == "muller", "un accento IN MEZZO alla parola non spezza il nome (Müller = Muller)");
        var duplicated = AbsenceCalendar.TotalsFor(new[] { new TeamAbsence { Day = D(2026, 3, 2), Kind = "X" }, new TeamAbsence { Day = D(2026, 3, 2), Kind = "X" } }, D(2026, 3, 2), D(2026, 3, 2), AbsenceCalendar.Holidays(D(2026, 3, 2), D(2026, 3, 2)));
        check(duplicated.Available == 0, "anche con dati doppi (due righe lo stesso giorno) i disponibili restano a zero, mai negativi");

        // ---------- API ----------
        var environment = new Ambiente { CodiceContratto = "ABS-1", IsActive = true }; var other = new Ambiente { CodiceContratto = "ABS-2", IsActive = true }; db.Ambienti.AddRange(environment, other); db.SaveChanges();
        var anna = new TeamMember { AmbienteId = environment.Id, Risorsa = "Anna Rossi", Ambito = "Collaudo" }; var luca = new TeamMember { AmbienteId = environment.Id, Risorsa = "Luca Verdi", Ambito = "Collaudo", DataUscita = D(2026, 1, 31) };
        var foreign = new TeamMember { AmbienteId = other.Id, Risorsa = "Altro Contratto" }; db.TeamMembers.AddRange(anna, luca, foreign); db.SaveChanges();
        TeamAbsencesController As(string role, int env) => new(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Name, "mauro"), new Claim(ClaimTypes.Role, role), new Claim("ambienteId", env.ToString()) }, "test")) } } };
        var admin = As("Admin", environment.Id);

        var january = J(admin.Get("2026-01-01", "2026-01-31")); var month = january.GetProperty("months")[0];
        check(january.GetProperty("months").GetArrayLength() == 1 && month.GetProperty("workingDays").GetInt32() == 20 && month.GetProperty("label").GetString() == "Gennaio 2026" && month.GetProperty("days").GetArrayLength() == 31, "il calendario di gennaio 2026: 31 giorni, 20 lavorativi");
        check(january.GetProperty("contract").GetString() == "ABS-1", "la risposta dice il contratto (lo stesso dell'Excel)");
        check(january.GetProperty("kinds").GetArrayLength() == 9 && january.GetProperty("canEdit").GetBoolean() && !J(As("Editor", environment.Id).Get("2026-01-01", "2026-01-31")).GetProperty("canEdit").GetBoolean(), "i nove tipi arrivano dal server; chi non e' Admin/SuperAdmin legge soltanto");
        check(month.GetProperty("days")[0].GetProperty("holiday").GetString() == "Capodanno" && month.GetProperty("days")[2].GetProperty("weekend").GetBoolean(), "1 gennaio festivo (Capodanno), il 3 e' sabato");
        var names = month.GetProperty("rows").EnumerateArray().Select(r => r.GetProperty("name").GetString()).ToList();
        check(names.SequenceEqual(new[] { "Anna Rossi", "Luca Verdi" }) && !names.Contains("Altro Contratto"), "le risorse del contratto, con chi ha lasciato il mese ancora presente; non quelle di un altro contratto");
        check(J(admin.Get("2026-02-01", "2026-02-28")).GetProperty("months")[0].GetProperty("rows").EnumerateArray().Select(r => r.GetProperty("name").GetString()).SequenceEqual(new[] { "Anna Rossi" }), "da febbraio chi e' uscito il 31 gennaio non compare piu'");
        check(admin.Get("2026-01-01", "2025-01-01") is BadRequestObjectResult && admin.Get("boh", "2026-01-31") is BadRequestObjectResult && admin.Get("2024-01-01", "2026-12-31") is BadRequestObjectResult && admin.Get(null, null) is BadRequestObjectResult, "periodo al contrario, date illeggibili, piu' di 24 mesi o mancante: rifiutati con un messaggio");

        // scrivere
        check(admin.SetDay(new(anna.Id, "2026-01-12", "X")) is OkObjectResult && admin.SetDay(new(anna.Id, "2026-01-13", "M")) is OkObjectResult, "Admin imposta un giorno intero e una mattina");
        var row = J(admin.Get("2026-01-01", "2026-01-31")).GetProperty("months")[0].GetProperty("rows")[0];
        check(row.GetProperty("cells").GetProperty("12").GetString() == "X" && row.GetProperty("cells").GetProperty("13").GetString() == "M" && row.GetProperty("totals").GetProperty("assenze").GetDecimal() == 1.5m && row.GetProperty("totals").GetProperty("available").GetDecimal() == 18.5m, "la griglia e i totali vedono subito le due assenze: 1,5 giorni, 18,5 disponibili");
        admin.SetDay(new(anna.Id, "2026-01-12", "P"));
        check(db.TeamAbsences.Count(a => a.TeamMemberId == anna.Id && a.Day == D(2026, 1, 12)) == 1 && db.TeamAbsences.First(a => a.TeamMemberId == anna.Id && a.Day == D(2026, 1, 12)).Kind == "P" && db.TeamAbsences.First(a => a.Day == D(2026, 1, 12)).UpdatedBy == "mauro", "cambiare il tipo di un giorno lo SOSTITUISCE (mai due righe per lo stesso giorno) e registra chi l'ha fatto");
        check(admin.SetDay(new(anna.Id, "2026-01-12", null)) is OkObjectResult && !db.TeamAbsences.Any(a => a.Day == D(2026, 1, 12)), "un tipo vuoto toglie l'assenza");
        check(admin.SetDay(new(anna.Id, "2026-01-10", "X")) is BadRequestObjectResult && admin.SetDay(new(anna.Id, "2026-01-06", "X")) is BadRequestObjectResult, "non si scrive su un sabato (10/1) ne' sull'Epifania (6/1)");
        check(admin.SetDay(new(anna.Id, "2026-01-14", "Z")) is BadRequestObjectResult && admin.SetDay(new(anna.Id, "14/01/2026", "X")) is BadRequestObjectResult, "tipo sconosciuto o data in formato sbagliato: rifiutati");
        check(admin.SetDay(new(foreign.Id, "2026-01-14", "X")) is NotFoundObjectResult && admin.SetDay(new(99999, "2026-01-14", "X")) is NotFoundObjectResult, "una risorsa di un altro contratto o inesistente non si tocca");
        foreach (var method in new[] { "AddHoliday", "DeleteHoliday", "ImportPreview", "ImportApply" })
            check(typeof(TeamAbsencesController).GetMethod(method)!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Cast<Microsoft.AspNetCore.Authorization.AuthorizeAttribute>().Any(a => a.Policy == "AdminOrSuper"), $"{method} e' riservato ad Admin e SuperAdmin");
        foreach (var method in new[] { "SetDay", "SetRange" }) check(!typeof(TeamAbsencesController).GetMethod(method)!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Cast<Microsoft.AspNetCore.Authorization.AuthorizeAttribute>().Any(a => a.Policy == "AdminOrSuper"), $"{method}: non e' piu' solo per gli amministratori, ma controlla CHI e' la risorsa (vedi sotto)");
        check(!typeof(TeamAbsencesController).GetMethod("Get")!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Any() && typeof(TeamAbsencesController).GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Any(), "leggere (e scaricare l'Excel) basta essere autenticati: lo vedono tutti quelli che vedono la pagina");

        // periodo
        var range = J(admin.SetRange(new(anna.Id, "2026-02-02", "2026-02-13", "X", null)));
        check(range.GetProperty("set").GetInt32() == 10 && range.GetProperty("skippedNonWorking").GetInt32() == 2 && db.TeamAbsences.Count(a => a.TeamMemberId == anna.Id && a.Day >= D(2026, 2, 1) && a.Day <= D(2026, 2, 28)) == 10, "ferie dal 2 al 13 febbraio: 10 giorni scritti, sabato e domenica saltati");
        admin.SetDay(new(anna.Id, "2026-02-04", "M"));
        var again = J(admin.SetRange(new(anna.Id, "2026-02-02", "2026-02-13", "X", null)));
        check(again.GetProperty("keptExisting").GetInt32() == 10 && again.GetProperty("set").GetInt32() == 0 && db.TeamAbsences.First(a => a.Day == D(2026, 2, 4)).Kind == "M", "ripetere il periodo senza «sovrascrivi» non cambia nulla di quello che c'e' gia' (la mattina del 4 resta)");
        var over = J(admin.SetRange(new(anna.Id, "2026-02-02", "2026-02-13", "RP", true)));
        check(over.GetProperty("set").GetInt32() == 10 && db.TeamAbsences.Where(a => a.TeamMemberId == anna.Id && a.Day >= D(2026, 2, 1) && a.Day <= D(2026, 2, 28)).All(a => a.Kind == "RP"), "con «sovrascrivi» tutto il periodo diventa del nuovo tipo");
        var cleared = J(admin.SetRange(new(anna.Id, "2026-02-02", "2026-02-13", null, null)));
        check(cleared.GetProperty("removed").GetInt32() == 10 && !db.TeamAbsences.Any(a => a.TeamMemberId == anna.Id && a.Day >= D(2026, 2, 1) && a.Day <= D(2026, 2, 28)), "togliere un periodo cancella i suoi giorni");
        check(admin.SetRange(new(anna.Id, "2026-02-13", "2026-02-02", "X", null)) is BadRequestObjectResult && admin.SetRange(new(anna.Id, "2026-01-01", "2028-01-01", "X", null)) is BadRequestObjectResult && admin.SetRange(new(foreign.Id, "2026-02-02", "2026-02-03", "X", null)) is NotFoundObjectResult, "periodo al contrario, piu' di un anno, risorsa di un altro contratto: rifiutati");

        // festivi aggiunti
        admin.SetDay(new(anna.Id, "2026-06-29", "SP"));
        check(admin.AddHoliday(new("2026-06-29", "")) is BadRequestObjectResult && admin.AddHoliday(new("2026-12-25", "Natale")) is ConflictObjectResult && admin.AddHoliday(new("2026-06-29", new string('a', 81))) is BadRequestObjectResult, "festivo senza nome, uguale a uno nazionale o con nome troppo lungo: rifiutato");
        var added = J(admin.AddHoliday(new("2026-06-29", "Santi Pietro e Paolo")));
        check(added.GetProperty("removedAbsences").GetInt32() == 1 && !db.TeamAbsences.Any(a => a.Day == D(2026, 6, 29)) && db.TeamHolidays.Count(h => h.Day == D(2026, 6, 29)) == 1, "aggiungere un festivo toglie le assenze gia' scritte quel giorno (non e' piu' lavorativo)");
        check(J(admin.Get("2026-06-01", "2026-06-30")).GetProperty("months")[0].GetProperty("workingDays").GetInt32() == 20 && admin.SetDay(new(anna.Id, "2026-06-29", "SP")) is BadRequestObjectResult, "giugno ora ha 20 giorni lavorativi e il 29 non accetta assenze");
        check(J(As("Admin", other.Id).Get("2026-06-01", "2026-06-30")).GetProperty("months")[0].GetProperty("workingDays").GetInt32() == 21, "il festivo di un contratto non vale per un altro");
        var holidayId = db.TeamHolidays.First(h => h.Day == D(2026, 6, 29)).Id;
        check(As("Admin", other.Id).DeleteHoliday(holidayId) is NotFoundResult && admin.DeleteHoliday(holidayId) is NoContentResult && !db.TeamHolidays.Any(), "un festivo si cancella solo dal proprio contratto");

        // il Team: cancellare o reimportare una risorsa
        admin.SetDay(new(anna.Id, "2026-03-02", "X")); admin.SetDay(new(luca.Id, "2026-01-14", "X"));
        var teamController = new TeamController(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, "Admin"), new Claim("ambienteId", environment.Id.ToString()) }, "test")) } } };
        teamController.Import(new() { new TeamMemberRequest { Risorsa = "ANNA ROSSI", Ambito = "Collaudo 2" }, new TeamMemberRequest { Risorsa = "Nuova Persona" } });
        var annaAfter = db.TeamMembers.First(m => m.AmbienteId == environment.Id && m.Risorsa == "ANNA ROSSI");
        check(annaAfter.Id == anna.Id && annaAfter.Ambito == "Collaudo 2" && db.TeamAbsences.Any(a => a.TeamMemberId == anna.Id && a.Day == D(2026, 3, 2)), "reimportare il Team lascia LA STESSA riga a chi c'era (anche se cambia maiuscole): le sue ferie restano");
        check(!db.TeamAbsences.Any(a => a.TeamMemberId == luca.Id) && db.TeamMembers.Count(m => m.AmbienteId == environment.Id) == 2 && db.TeamMembers.Any(m => m.Id == foreign.Id), "chi non c'e' piu' nel nuovo elenco esce con le sue assenze (non restano orfane); le risorse di un altro contratto non si toccano");
        teamController.Delete(anna.Id);
        check(!db.TeamAbsences.Any(a => a.TeamMemberId == anna.Id), "eliminare una risorsa elimina anche le sue ferie");
        db.TeamMembers.Add(new TeamMember { AmbienteId = environment.Id, Risorsa = "Anna Rossi", Ambito = "Collaudo" }); db.SaveChanges();

        // ---------- export Excel, letto davvero ----------
        var ann = db.TeamMembers.First(m => m.AmbienteId == environment.Id && m.Risorsa == "Anna Rossi");
        admin.SetDay(new(ann.Id, "2026-01-12", "X")); admin.SetDay(new(ann.Id, "2026-01-13", "M")); admin.SetDay(new(ann.Id, "2026-02-16", "RP"));
        var export = admin.Export("2026-01-01", "2026-02-28");
        check(export is FileContentResult f && f.ContentType.Contains("spreadsheetml") && f.FileDownloadName == "Gestione Presenze 202601-202602.xlsx", "l'export e' un .xlsx con il periodo nel nome");
        using (var book = new XLWorkbook(new MemoryStream(((FileContentResult)export).FileContents)))
        {
            check(book.Worksheets.Select(w => w.Name).SequenceEqual(new[] { "Riepilogo", "Gen 2026", "Feb 2026" }), "un foglio di riepilogo e uno per mese");
            check(book.Worksheet("Riepilogo").Cell(1, 1).GetString() == "Gestione Presenze · Riepilogo", "il titolo del foglio Riepilogo porta il nome della sezione");
            check(!book.Worksheets.Any(w => w.CellsUsed().Any(c => c.GetString().StartsWith("Ferie e permessi ·"))), "nessun foglio usa il vecchio nome come titolo");
            var gen = book.Worksheet("Gen 2026"); var header = Enumerable.Range(1, 40).Select(c => gen.Cell(4, c).GetString()).ToList();
            check(gen.Cell(1, 1).GetString() == "Gestione Presenze · Gennaio 2026" && gen.Cell(2, 1).GetString().Contains("Contratto ABS-1") && gen.Cell(2, 1).GetString().Contains("20 giorni lavorativi"), "il titolo dice il mese, il contratto e i giorni lavorativi");
            var rowIndex = Enumerable.Range(6, 6).First(r => gen.Cell(r, 2).GetString() == "Anna Rossi");
            check(gen.Cell(rowIndex, 3 + 11).GetString() == "X" && gen.Cell(rowIndex, 3 + 12).GetString() == "M", "il 12 gennaio e' X e il 13 e' M, nelle colonne giuste");
            check(gen.Cell(rowIndex, 3).GetString() == "F" && gen.Cell(rowIndex, 3 + 5).GetString() == "F" && gen.Cell(rowIndex, 3 + 2).GetString() == "", "1 e 6 gennaio sono F (festivo); il sabato 3 e' vuoto ma grigio");
            check(gen.Cell(rowIndex, 3 + 11).Style.Fill.BackgroundColor.Color.ToArgb() == System.Drawing.ColorTranslator.FromHtml("#92D050").ToArgb() && gen.Cell(rowIndex, 3 + 2).Style.Fill.BackgroundColor.Color.ToArgb() == System.Drawing.ColorTranslator.FromHtml("#E7E6E6").ToArgb(), "i colori: verde per il giorno intero, grigio per il fine settimana");
            var after = 3 + 31; check(gen.Cell(4, after).GetString() == "Ferie e permessi" && gen.Cell(4, after + 4).GetString() == "Giorni disponibili", "dopo i giorni ci sono i cinque totali");
            check(gen.Cell(rowIndex, after).GetDouble() == 1.5 && gen.Cell(rowIndex, after + 3).GetDouble() == 1.5 && gen.Cell(rowIndex, after + 4).GetDouble() == 18.5, "totali di Anna a gennaio: 1,5 ferie, 1,5 assenze, 18,5 disponibili");
            check(gen.CellsUsed().Any(c => c.GetString().StartsWith("Festività del mese: 1: Capodanno") && c.GetString().Contains("6: Epifania")) && gen.CellsUsed().Any(c => c.GetString() == "Mattina (mezza giornata)"), "sotto il calendario ci sono i festivi del mese e la legenda");
            check(!gen.CellsUsed().Any(c => c.HasFormula) && book.Worksheet("Riepilogo").CellsUsed().All(c => !c.HasFormula), "nessuna formula: il cliente apre numeri gia' calcolati, uguali a quelli della pagina");
            var summary = book.Worksheet("Riepilogo"); var annaRow = Enumerable.Range(5, 6).First(r => summary.Cell(r, 2).GetString() == "Anna Rossi");
            check(summary.Cell(4, 3).GetString() == "Gen 2026" && summary.Cell(annaRow, 3).GetDouble() == 1.5 && summary.Cell(annaRow, 4).GetDouble() == 1.0 && summary.Cell(annaRow, 5).GetDouble() == 2.5, "riepilogo: gennaio 1,5, febbraio 1 (il recupero), totale 2,5");
            check(gen.PageSetup.PageOrientation == XLPageOrientation.Landscape && gen.PageSetup.PagesWide == 1, "si stampa in orizzontale su una pagina di larghezza");
        }
        check(admin.Export("2026-02-01", "2026-01-01") is BadRequestObjectResult && As("Client", environment.Id).Export("2026-01-01", "2026-01-31") is FileContentResult, "periodo al contrario rifiutato; anche un utente in sola lettura scarica l'Excel");

        // ---------- ogni utente modifica le SUE ferie, riconosciuto dall'email ----------
        await OwnLeaveChecks(db, check, environment, other);

        // ---------- import dal file ----------
        await ImportChecks(db, check, environment, other);
    }

    static async Task OwnLeaveChecks(AppDbContext db, Action<bool, string> check, Ambiente environment, Ambiente other)
    {
        // la funzione che pulisce l'email: quella di Excel arriva con spazi, maiuscole e a volte un punto o un mailto:
        check(AbsenceCalendar.NormalizeEmail("  Mauro.Stefanelli@Capgemini.com ") == "mauro.stefanelli@capgemini.com", "l'email si confronta senza spazi e senza maiuscole");
        check(AbsenceCalendar.NormalizeEmail("stefano.falo@capgemini.com\u00A0") == "stefano.falo@capgemini.com" && AbsenceCalendar.NormalizeEmail("mailto:a.b@c.it") == "a.b@c.it" && AbsenceCalendar.NormalizeEmail("a.b@c.it;") == "a.b@c.it", "anche lo spazio «strano» di Excel, un mailto: e un punto e virgola finale non contano");
        check(AbsenceCalendar.NormalizeEmail("\u00A0\u200Bstefano.falo@capgemini.com\u00A0 ") == "stefano.falo@capgemini.com" && AbsenceCalendar.NormalizeEmail("stefano\u200B.falo@capgemini.com") == "stefano.falo@capgemini.com", "uno spazio invisibile (non separabile, di larghezza zero) davanti o DENTRO l'indirizzo non lo rompe");
        check(AbsenceCalendar.NormalizeEmail("non un indirizzo") == null && AbsenceCalendar.NormalizeEmail("a@b@c.it") == null && AbsenceCalendar.NormalizeEmail("@c.it") == null && AbsenceCalendar.NormalizeEmail("a@") == null && AbsenceCalendar.NormalizeEmail("") == null && AbsenceCalendar.NormalizeEmail(null) == null, "una stringa che non e' un indirizzo non e' un'email: non si abbina a nessuno");

        var anna = new TeamMember { AmbienteId = environment.Id, Risorsa = "Anna Rossi", Ambito = "Collaudo", Email = "anna.rossi@capgemini.com" };
        var luca = new TeamMember { AmbienteId = environment.Id, Risorsa = "Luca Verdi", Ambito = "Collaudo", Email = "luca.verdi@capgemini.com" };
        var senza = new TeamMember { AmbienteId = environment.Id, Risorsa = "Senza Email", Ambito = "Collaudo" };
        var doppia1 = new TeamMember { AmbienteId = environment.Id, Risorsa = "Doppia Uno", Email = "doppia@capgemini.com" }; var doppia2 = new TeamMember { AmbienteId = environment.Id, Risorsa = "Doppia Due", Email = "DOPPIA@capgemini.com " };
        var altroContratto = new TeamMember { AmbienteId = other.Id, Risorsa = "Anna Rossi Altrove", Email = "anna.rossi@capgemini.com" };
        db.TeamMembers.AddRange(anna, luca, senza, doppia1, doppia2, altroContratto);
        AppUser Account(string name, string role, string email) { var user = new AppUser { Username = name, FullName = name, Email = email, Role = role, PasswordHash = "x", IsActive = true }; db.Users.Add(user); db.SaveChanges(); return user; }
        var annaUser = Account("anna.u", "Editor", " Anna.Rossi@Capgemini.com "); var lucaUser = Account("luca.u", "Client", "luca.verdi@capgemini.com"); var noEmail = Account("niente.u", "Developer", ""); var stranger = Account("estraneo.u", "Editor", "estraneo@capgemini.com");
        var doppiaUser = Account("doppia.u", "Editor", "doppia@capgemini.com"); var adminUser = Account("admin.u", "Admin", "altra@capgemini.com");
        TeamAbsencesController As(AppUser user, string role, int env) => new(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()), new Claim(ClaimTypes.Name, user.Username), new Claim(ClaimTypes.Role, role), new Claim("ambienteId", env.ToString()) }, "test")) } } };
        var day = "2026-09-14"; bool Has(int memberId) => db.TeamAbsences.AsNoTracking().Any(a => a.TeamMemberId == memberId && a.Day == D(2026, 9, 14));

        // ---- la propria riga ----
        var mine = As(annaUser, "Editor", environment.Id);
        check(mine.SetDay(new(anna.Id, day, "X")) is OkObjectResult && Has(anna.Id), "un Editor con la stessa email della risorsa (anche scritta con maiuscole e spazi) inserisce le SUE ferie");
        check(db.TeamAbsences.AsNoTracking().First(a => a.TeamMemberId == anna.Id && a.Day == D(2026, 9, 14)).UpdatedBy == "anna.u", "resta scritto chi ha inserito");
        check(mine.SetDay(new(anna.Id, day, null)) is OkObjectResult && !Has(anna.Id), "e le toglie");
        var range = J(mine.SetRange(new(anna.Id, "2026-09-14", "2026-09-18", "X", null)));
        check(range.GetProperty("set").GetInt32() == 5 && db.TeamAbsences.Count(a => a.TeamMemberId == anna.Id && a.Day >= D(2026, 9, 14) && a.Day <= D(2026, 9, 18)) == 5, "inserisce anche un periodo di ferie per se stessa");

        // ---- le righe degli altri ----
        check(mine.SetDay(new(luca.Id, day, "X")) is ObjectResult { StatusCode: 403 } && !Has(luca.Id), "non puo' inserire le ferie di un collega");
        check(mine.SetRange(new(luca.Id, "2026-09-14", "2026-09-18", "X", null)) is ObjectResult { StatusCode: 403 } && !db.TeamAbsences.Any(a => a.TeamMemberId == luca.Id), "ne' un periodo di un collega");
        check(mine.SetDay(new(senza.Id, day, "X")) is ObjectResult { StatusCode: 403 } && !Has(senza.Id), "ne' di una risorsa senza email");
        db.TeamAbsences.Add(new TeamAbsence { AmbienteId = environment.Id, TeamMemberId = luca.Id, Day = D(2026, 9, 21), Kind = "X" }); db.SaveChanges();
        check(mine.SetDay(new(luca.Id, "2026-09-21", null)) is ObjectResult { StatusCode: 403 } && db.TeamAbsences.Any(a => a.TeamMemberId == luca.Id && a.Day == D(2026, 9, 21)), "ne' togliere quelle di un collega");
        check(mine.SetRange(new(luca.Id, "2026-09-21", "2026-09-21", null, null)) is ObjectResult { StatusCode: 403 } && db.TeamAbsences.Any(a => a.TeamMemberId == luca.Id && a.Day == D(2026, 9, 21)), "(nemmeno con «togli il periodo»)");
        check(mine.SetDay(new(altroContratto.Id, day, "X")) is ObjectResult { StatusCode: 403 } && !db.TeamAbsences.Any(a => a.TeamMemberId == altroContratto.Id), "la risorsa con la stessa email in un ALTRO contratto non si tocca");

        // ---- il Client (cliente) con la propria email ----
        check(As(lucaUser, "Client", environment.Id).SetDay(new(luca.Id, "2026-09-22", "P")) is OkObjectResult && db.TeamAbsences.Any(a => a.TeamMemberId == luca.Id && a.Day == D(2026, 9, 22) && a.Kind == "P"), "un utente Client modifica le proprie ferie, come scelto");
        check(As(lucaUser, "Client", environment.Id).SetDay(new(anna.Id, "2026-09-22", "P")) is ObjectResult { StatusCode: 403 }, "ma non quelle degli altri");

        // ---- chi non puo' ----
        check(As(noEmail, "Developer", environment.Id).SetDay(new(anna.Id, day, "X")) is ObjectResult { StatusCode: 403 } && As(stranger, "Editor", environment.Id).SetDay(new(anna.Id, day, "X")) is ObjectResult { StatusCode: 403 }, "un account senza email, o con un'email che nessuna risorsa ha, non modifica nulla");
        check(As(doppiaUser, "Editor", environment.Id).SetDay(new(doppia1.Id, day, "X")) is ObjectResult { StatusCode: 403 } && As(doppiaUser, "Editor", environment.Id).SetDay(new(doppia2.Id, day, "X")) is ObjectResult { StatusCode: 403 }, "se la stessa email e' su DUE risorse non si indovina: nessuna delle due");

        // ---- Admin ----
        check(As(adminUser, "Admin", environment.Id).SetDay(new(luca.Id, day, "X")) is OkObjectResult && Has(luca.Id), "Admin continua a modificare tutti, anche con un'altra email");
        check(As(adminUser, "SuperAdmin", environment.Id).SetDay(new(senza.Id, day, "X")) is OkObjectResult, "SuperAdmin anche le risorse senza email");

        // ---- cosa dice il calendario a chi lo apre ----
        JsonElement Me(TeamAbsencesController c) => J(c.Get("2026-09-01", "2026-09-30")).GetProperty("me");
        check(Me(mine).GetProperty("status").GetString() == "ok" && Me(mine).GetProperty("memberId").GetInt32() == anna.Id && Me(mine).GetProperty("name").GetString() == "Anna Rossi" && !J(mine.Get("2026-09-01", "2026-09-30")).GetProperty("canEdit").GetBoolean(), "il calendario dice chi sei (Anna Rossi) e che non sei amministratore");
        check(Me(As(noEmail, "Developer", environment.Id)).GetProperty("status").GetString() == "no-account-email" && Me(As(stranger, "Editor", environment.Id)).GetProperty("status").GetString() == "no-match" && Me(As(doppiaUser, "Editor", environment.Id)).GetProperty("status").GetString() == "ambiguous", "e il motivo per cui non puoi modificare: account senza email, nessuna risorsa con la tua email, email doppia");
        var ghost = new TeamAbsencesController(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, "Editor"), new Claim("ambienteId", environment.Id.ToString()) }, "test")) } } };
        db.TeamAbsences.RemoveRange(db.TeamAbsences.Where(a => a.TeamMemberId == anna.Id)); db.SaveChanges(); db.ChangeTracker.Clear();      // il giorno parte vuoto: cosi' si vede se il fantasma scrive
        check(Me(ghost).GetProperty("status").GetString() == "no-user" && ghost.SetDay(new(anna.Id, day, "X")) is ObjectResult { StatusCode: 403 } && !Has(anna.Id), "un token senza identita' non e' nessuno: legge, ma non modifica niente");
        var removed = As(new AppUser { Id = 9999 }, "Editor", environment.Id);
        check(Me(removed).GetProperty("status").GetString() == "no-account-email" && removed.SetDay(new(anna.Id, day, "X")) is ObjectResult { StatusCode: 403 }, "un account non piu' presente nel database non modifica niente");
        check(J(As(adminUser, "Admin", environment.Id).Get("2026-09-01", "2026-09-30")).GetProperty("canEdit").GetBoolean(), "Admin ha canEdit");
        check(As(stranger, "Editor", environment.Id).Get("2026-09-01", "2026-09-30") is OkObjectResult && As(stranger, "Editor", environment.Id).Export("2026-09-01", "2026-09-30") is FileContentResult, "chi non puo' modificare legge comunque il calendario e scarica l'Excel");

        // ---- il resto resta agli amministratori ----
        foreach (var method in new[] { "AddHoliday", "DeleteHoliday", "ImportPreview", "ImportApply" })
            check(typeof(TeamAbsencesController).GetMethod(method)!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Cast<Microsoft.AspNetCore.Authorization.AuthorizeAttribute>().Any(a => a.Policy == "AdminOrSuper"), $"{method} resta riservato ad Admin e SuperAdmin");

        // ---- l'email arriva dal file e si salva pulita ----
        var team = new TeamController(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, "Admin"), new Claim("ambienteId", other.Id.ToString()) }, "test")) } } };
        team.Import(new() { new TeamMemberRequest { Risorsa = "Prima Persona", Email = "  Prima.Persona@Capgemini.com\u00A0" }, new TeamMemberRequest { Risorsa = "Seconda Persona", Email = "" }, new TeamMemberRequest { Risorsa = "Terza Persona", Email = "da definire" } });
        var stored = db.TeamMembers.AsNoTracking().Where(m => m.AmbienteId == other.Id).ToDictionary(m => m.Risorsa, m => m.Email);
        check(stored["Prima Persona"] == "prima.persona@capgemini.com", "l'email importata dall'Excel si salva senza spazi e in minuscolo");
        check(stored["Seconda Persona"] == null, "una cella email vuota resta senza email");
        check(stored["Terza Persona"] == "da definire", "un testo che non e' un'email non si cancella (ma non abbina nessuno)");
        team.Import(new() { new TeamMemberRequest { Risorsa = "Prima Persona", Email = "nuova.email@capgemini.com" } });
        check(db.TeamMembers.AsNoTracking().Single(m => m.AmbienteId == other.Id).Email == "nuova.email@capgemini.com", "reimportando il file l'email di chi c'era si aggiorna");
        var edit = team.Update(db.TeamMembers.AsNoTracking().Single(m => m.AmbienteId == other.Id).Id, new TeamMemberRequest { Risorsa = "Prima Persona", Email = " NUOVA.Email@Capgemini.com " });
        check(db.TeamMembers.AsNoTracking().Single(m => m.AmbienteId == other.Id).Email == "nuova.email@capgemini.com", "anche dalla scheda di modifica l'email si salva pulita");

        // pulizia: i dati di questo blocco non devono finire nei controlli che seguono
        db.TeamAbsences.RemoveRange(db.TeamAbsences.Where(a => a.AmbienteId == environment.Id)); db.TeamMembers.RemoveRange(db.TeamMembers.Where(m => m.AmbienteId == environment.Id || m.AmbienteId == other.Id)); db.Users.RemoveRange(db.Users.Where(u => u.Username.EndsWith(".u"))); db.SaveChanges(); db.ChangeTracker.Clear();
    }

    static async Task ImportChecks(AppDbContext db, Action<bool, string> check, Ambiente environment, Ambiente other)
    {
        // un file costruito qui, con la stessa forma di quello reale (mesi uniti, giorni, F, totali con formule, legenda sotto)
        byte[] Build(Action<IXLWorksheet>? extra = null)
        {
            using var book = new XLWorkbook(); var ws = book.AddWorksheet("FERIE");
            ws.Cell(2, 4).Value = "GENNAIO_2026"; ws.Range(2, 4, 2, 34).Merge();
            for (var d = 1; d <= 31; d++) ws.Cell(3, 3 + d).Value = d;
            ws.Cell(3, 35).Value = "Tot"; ws.Cell(2, 37).Value = "FEBBRAIO_2026"; for (var d = 1; d <= 28; d++) ws.Cell(3, 36 + d).Value = d;
            ws.Cell(3, 1).Value = "Ambito"; ws.Cell(3, 2).Value = "NOME RISORSA";
            ws.Cell(4, 1).Value = "Collaudo"; ws.Cell(4, 2).Value = "Rossi Anna";
            ws.Cell(4, 4).Value = "F"; ws.Cell(4, 3 + 12).Value = "x"; ws.Cell(4, 3 + 13).Value = "X"; ws.Cell(4, 3 + 14).Value = "M"; ws.Cell(4, 3 + 15).Value = "P"; ws.Cell(4, 3 + 19).Value = "R"; ws.Cell(4, 3 + 20).Value = "2"; ws.Cell(4, 3 + 21).Value = "RP"; ws.Cell(4, 3 + 22).Value = "RF"; ws.Cell(4, 3 + 26).Value = "SP"; ws.Cell(4, 3 + 28).Value = "x"; ws.Cell(4, 36 + 10).Value = "x";            // 28 gennaio e 10 febbraio
            ws.Cell(4, 35).FormulaA1 = "COUNTIF(D4:AH4,\"x\")"; ws.Cell(4, 3 + 29).FormulaA1 = "IF(1=1,\"x\",\"\")";            // una formula DENTRO la zona dei giorni (29 gennaio): non e' un'assenza scritta da una persona
            ws.Cell(5, 1).Value = "Collaudo"; ws.Cell(5, 2).Value = "Sconosciuto Mario"; ws.Cell(5, 3 + 12).Value = "x";
            ws.Cell(6, 1).Value = "PM"; ws.Cell(6, 2).Value = "Verdi Lucia"; ws.Cell(6, 3 + 8).Value = "F";            // F l'8 gennaio scritta da UNA persona su tre: un errore, non una chiusura
            ws.Cell(4, 36 + 9).Value = "F"; ws.Cell(5, 36 + 9).Value = "F"; ws.Cell(6, 36 + 9).Value = "F";            // F il 9 febbraio scritta da TUTTI: una chiusura vera
            ws.Cell(8, 2).Value = "Mattina"; ws.Cell(9, 2).Value = "x";            // la legenda sotto la lista non e' una persona
            extra?.Invoke(ws); using var stream = new MemoryStream(); book.SaveAs(stream); return stream.ToArray();
        }
        var file = AbsenceFileImport.Read(new MemoryStream(Build()));
        check(file.Months.SequenceEqual(new[] { "Gennaio 2026", "Febbraio 2026" }) && file.People.Count == 3 && file.People.Select(p => p.Name).SequenceEqual(new[] { "Rossi Anna", "Sconosciuto Mario", "Verdi Lucia" }), "il file: 2 mesi, 3 persone; la legenda sotto la lista non e' una persona");
        var rossi = file.People[0]; var kindsByDay = rossi.Entries.ToDictionary(e => e.Day.Day, e => e.Code);
        check(!kindsByDay.ContainsKey(29), "una cella con formula nella zona dei giorni non e' un'assenza: si leggono solo i valori scritti");
        check(kindsByDay[12] == "X" && kindsByDay[13] == "X" && kindsByDay[14] == "M" && kindsByDay[15] == "P" && kindsByDay[21] == "RP" && kindsByDay[22] == "RF" && kindsByDay[26] == "SP", "x e X sono il giorno intero; M, P, RP, RF e SP restano quelli che sono");
        check(rossi.Ignored.Select(i => i.Raw).OrderBy(x => x).SequenceEqual(new[] { "2", "R" }) && !rossi.Entries.Any(e => e.Day.Day == 1 && e.Day.Month == 1), "«R» e «2» non si capiscono: finiscono tra quelli ignorati (da mostrare), non diventano assenze; la F non e' un'assenza");
        check(file.ClosureDays.SequenceEqual(new[] { D(2026, 2, 9) }), "una F scritta da quasi tutti e' una chiusura (9 febbraio); una F scritta da una persona su tre (8 gennaio) non lo e'");
        check(file.People[2].Ignored.Any(i => i.Raw == "F" && i.Day == D(2026, 1, 8)), "la F isolata dell'8 gennaio finisce tra le voci non capite di chi l'ha scritta, cosi' si vede");
        check(file.FCounts[D(2026, 2, 9)] == 3, "per ogni giorno si sa quante persone hanno scritto F");
        check(rossi.Entries.Count(e => e.Day.Month == 2 && e.Day.Day == 10) == 1, "la cella di febbraio e' nel mese giusto (10/2)");
        check(AbsenceFileImport.TryMonth("APRILE_2023", out var y, out var m) && y == 2023 && m == 4 && AbsenceFileImport.TryMonth("settembre 2027", out _, out var m2) && m2 == 9 && !AbsenceFileImport.TryMonth("MESE_2026", out _, out _) && !AbsenceFileImport.TryMonth("APRILE_1999", out _, out _), "i mesi si leggono in italiano; mesi o anni strani no");
        var bad = false; try { using var empty = new XLWorkbook(); empty.AddWorksheet("Altro").Cell(1, 1).Value = "niente"; var ms = new MemoryStream(); empty.SaveAs(ms); ms.Position = 0; AbsenceFileImport.Read(ms); } catch (InvalidDataException e) { bad = e.Message.Contains("mesi"); }
        check(bad, "un file senza i mesi da' un messaggio chiaro invece di caricare niente");

        // anteprima e conferma
        var rossiMember = new TeamMember { AmbienteId = environment.Id, Risorsa = "Anna Rossi", Ambito = "Collaudo" }; var luciaMember = new TeamMember { AmbienteId = environment.Id, Risorsa = "Lucia Verdi" };
        db.TeamMembers.RemoveRange(db.TeamMembers.Where(t => t.AmbienteId == environment.Id)); db.TeamAbsences.RemoveRange(db.TeamAbsences.Where(a => a.AmbienteId == environment.Id)); db.SaveChanges();
        db.TeamMembers.AddRange(rossiMember, luciaMember); db.SaveChanges();
        var controller = new TeamAbsencesController(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Name, "mauro"), new Claim(ClaimTypes.Role, "Admin"), new Claim("ambienteId", environment.Id.ToString()) }, "test")) } } };
        IFormFile Upload(byte[] bytes, string name = "ferie.xlsx") => new FormFile(new MemoryStream(bytes), 0, bytes.Length, "file", name);
        var preview = J(await controller.ImportPreview(Upload(Build())));
        var people = preview.GetProperty("people").EnumerateArray().ToList();
        check(people.Count == 3 && people[0].GetProperty("memberId").GetInt32() == rossiMember.Id && !people[0].GetProperty("approximate").GetBoolean() && people[2].GetProperty("memberId").GetInt32() == luciaMember.Id && people[1].GetProperty("memberId").ValueKind == JsonValueKind.Null, "anteprima: Rossi Anna e Verdi Lucia si abbinano da sole, Sconosciuto Mario no");
        check(people[0].GetProperty("ignoredCount").GetInt32() == 2 && people[0].GetProperty("entries").GetInt32() == people[0].GetProperty("byKind").EnumerateObject().Sum(k => k.Value.GetInt32()), "anteprima: dice quante voci non ha capito e quante ne scrivera'");
        check(db.TeamAbsences.Count(a => a.AmbienteId == environment.Id) == 0, "l'anteprima NON scrive niente");
        check(preview.GetProperty("closureDays").EnumerateArray().Select(c => c.GetProperty("day").GetString()).SequenceEqual(new[] { "2026-02-09" }) && preview.GetProperty("closureDays")[0].GetProperty("peopleWithF").GetInt32() == 3, "l'anteprima segnala come chiusura solo il 9 febbraio (3 persone su 3 hanno scritto F); l'8 gennaio no");
        var match = JsonSerializer.Serialize(new[] { new { name = "Rossi Anna", memberId = rossiMember.Id }, new { name = "Verdi Lucia", memberId = luciaMember.Id } });
        var applied = J(await controller.ImportApply(Upload(Build()), match, false, false));
        check(applied.GetProperty("people").GetInt32() == 2 && applied.GetProperty("written").GetInt32() == 8 + 1 + 0, "conferma: scrive le assenze delle due persone abbinate (x2 giorni interi, M, P, RP, RF, SP e una a febbraio)");
        check(!db.TeamAbsences.Any(a => a.Day == D(2026, 1, 12) && a.TeamMemberId != rossiMember.Id && a.TeamMemberId != luciaMember.Id) && db.TeamAbsences.Count(a => a.AmbienteId == environment.Id) == 9, "chi non era abbinato (Sconosciuto Mario) non scrive niente");
        check(db.TeamAbsences.First(a => a.TeamMemberId == rossiMember.Id && a.Day == D(2026, 1, 14)).Kind == "M" && db.TeamAbsences.First(a => a.TeamMemberId == rossiMember.Id && a.Day == D(2026, 1, 26)).Kind == "SP", "i tipi arrivano giusti");
        var twice = J(await controller.ImportApply(Upload(Build()), match, false, false));
        check(twice.GetProperty("written").GetInt32() == 0 && twice.GetProperty("replaced").GetInt32() == 0 && db.TeamAbsences.Count(a => a.AmbienteId == environment.Id) == 9, "importare due volte lo stesso file non duplica niente");
        db.TeamAbsences.First(a => a.TeamMemberId == rossiMember.Id && a.Day == D(2026, 1, 14)).Kind = "X"; db.TeamAbsences.Add(new TeamAbsence { AmbienteId = environment.Id, TeamMemberId = rossiMember.Id, Day = D(2026, 1, 20), Kind = "X" }); db.SaveChanges();
        var merged = J(await controller.ImportApply(Upload(Build()), match, false, false));
        check(merged.GetProperty("replaced").GetInt32() == 1 && db.TeamAbsences.Any(a => a.TeamMemberId == rossiMember.Id && a.Day == D(2026, 1, 20)) && db.TeamAbsences.First(a => a.TeamMemberId == rossiMember.Id && a.Day == D(2026, 1, 14)).Kind == "M", "senza «sostituisci» il file corregge i giorni che contiene e lascia quelli che ha in piu' l'app");
        var replaceAll = J(await controller.ImportApply(Upload(Build()), match, true, false));
        check(replaceAll.GetProperty("cleared").GetInt32() == 1 && !db.TeamAbsences.Any(a => a.TeamMemberId == rossiMember.Id && a.Day == D(2026, 1, 20)), "con «sostituisci» i giorni che il file non ha vengono tolti (solo per le persone abbinate, nel periodo del file)");
        check(!(await controller.ImportApply(Upload(Build()), "[{\"name\":\"Rossi Anna\",\"memberId\":99999}]", false, false) is OkObjectResult) && !(await controller.ImportApply(Upload(Build()), JsonSerializer.Serialize(new[] { new { name = "Rossi Anna", memberId = rossiMember.Id }, new { name = "Verdi Lucia", memberId = rossiMember.Id } }), false, false) is OkObjectResult) && !(await controller.ImportApply(Upload(Build()), "{rotto", false, false) is OkObjectResult), "abbinamento a una risorsa inesistente, due nomi sulla stessa risorsa o abbinamenti illeggibili: rifiutati");
        var foreignMember = new TeamMember { AmbienteId = other.Id, Risorsa = "Estranea" }; db.TeamMembers.Add(foreignMember); db.SaveChanges();
        check(!(await controller.ImportApply(Upload(Build()), JsonSerializer.Serialize(new[] { new { name = "Rossi Anna", memberId = foreignMember.Id } }), false, false) is OkObjectResult), "non si abbina una persona del file a una risorsa di un altro contratto");
        var closures = J(await controller.ImportApply(Upload(Build()), match, false, true));
        check(closures.GetProperty("addedClosures").GetInt32() == 1 && db.TeamHolidays.Any(h => h.AmbienteId == environment.Id && h.Day == D(2026, 2, 9)) && !db.TeamHolidays.Any(h => h.AmbienteId == environment.Id && h.Day == D(2026, 1, 8)), "con «aggiungi le chiusure» il 9 febbraio diventa un festivo dell'app; l'8 gennaio no");
        check(await controller.ImportPreview(null) is BadRequestObjectResult && await controller.ImportPreview(Upload(new byte[] { 1, 2, 3 })) is BadRequestObjectResult && await controller.ImportPreview(Upload(Build(), "ferie.xls")) is BadRequestObjectResult && await controller.ImportPreview(Upload(new byte[] { 1, 2, 3 }, "x.xlsx")) is BadRequestObjectResult, "nessun file, file non Excel, estensione sbagliata o file rotto: messaggio chiaro, nessuna eccezione");
        check(typeof(TeamAbsencesController).GetMethod("ImportPreview")!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Mvc.RequestSizeLimitAttribute), true).Length == 1, "l'import ha un limite di dimensione");

        // il file vero, se c'e'
        var path = Environment.GetEnvironmentVariable("ABSENCE_FILE_TEST");
        if (string.IsNullOrEmpty(path) || !File.Exists(path)) { Console.WriteLine("(ABSENCE_FILE_TEST non impostata: salto il file vero delle ferie)"); return; }
        using var real = File.OpenRead(path); var parsed = AbsenceFileImport.Read(real);
        var national = AbsenceCalendar.Holidays(parsed.From!.Value, parsed.To!.Value);
        check(parsed.Months.Count == 23 && parsed.People.Count == 18 && parsed.From == D(2023, 4, 1) && parsed.To == D(2027, 9, 30), "file vero: 23 mesi, 18 persone, da aprile 2023 a settembre 2027");
        check(parsed.People.Sum(p => p.Entries.Count) > 600 && parsed.People.All(p => p.Entries.All(e => !AbsenceCalendar.IsWeekend(e.Day))), "file vero: nessuna assenza cade nel fine settimana");
        var shouldBeF = national.Keys.Where(d => !AbsenceCalendar.IsWeekend(d) && parsed.Months.Contains($"{AbsenceReport.MonthName(d.Month)} {d.Year}") && d >= D(2026, 1, 1)).ToList();
        check(shouldBeF.All(parsed.ClosureDays.Contains), "file vero: ogni festivo nazionale che calcolo (da gennaio 2026) e' una F anche nel file");
        check(!parsed.ClosureDays.Contains(D(2026, 12, 7)) && parsed.People.First(p => p.Name.StartsWith("Falo")).Ignored.Any(i => i.Raw == "F" && i.Day == D(2026, 12, 7)), "file vero: la F del 7 dicembre 2026 e' di UNA persona su 18 (Falo') mentre altre 13 quel giorno sono in ferie: NON e' una chiusura, e le loro ferie restano");
        check(parsed.People.Where(p => !p.Name.StartsWith("Falo")).Sum(p => p.Entries.Count(e => e.Day == D(2026, 12, 7))) == 14, "file vero: il 7 dicembre 2026 ci sono 14 assenze (13 x/X e un RP)");
        check(parsed.People.SelectMany(p => p.Ignored).Select(i => i.Raw).OrderBy(x => x).SequenceEqual(new[] { "2", "F", "R", "R", "R" }), "file vero: i soli valori non capiti sono R (tre volte), un «2» e la F isolata del 7 dicembre");
        check(parsed.People.SelectMany(p => p.Entries).GroupBy(e => e.Code).ToDictionary(g => g.Key, g => g.Count()) is var counts && counts["X"] == 646 && counts["M"] == 13 && counts["P"] == 11 && counts["SP"] == 11 && counts["RP"] == 2 && counts["RF"] == 2, "file vero: 646 giorni interi (x e X), 13 mattine, 11 pomeriggi, 11 patrono, 2 RP e 2 RF");
    }
}
