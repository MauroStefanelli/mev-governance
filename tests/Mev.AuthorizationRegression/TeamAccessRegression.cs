using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MevGovernanceBackend.Controllers;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;

// Un membro del Team puo' avere il suo account e il suo accesso al contratto creati in UN passo, dalla scheda del membro.
public static class TeamAccessRegression
{
    static int rowsOf(IActionResult r) => JsonDocument.Parse(JsonSerializer.Serialize(((OkObjectResult)r).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement.GetArrayLength();
    static JsonElement J(object? value) => JsonDocument.Parse(JsonSerializer.Serialize(value is ObjectResult o ? o.Value : value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement;

    public static async Task Run(AppDbContext db, Action<bool, string> check)
    {
        var env = new Ambiente { CodiceContratto = "ACC-1", IsActive = true }; var other = new Ambiente { CodiceContratto = "ACC-2", IsActive = true }; var closed = new Ambiente { CodiceContratto = "ACC-3", IsActive = false };
        db.Ambienti.AddRange(env, other, closed); await db.SaveChangesAsync();
        TeamController As(string role, int ambiente) => new(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Name, role.ToLower()), new Claim(ClaimTypes.Role, role), new Claim("ambienteId", ambiente.ToString()) }, "test")) } } };
        TeamMember Member(string name, string? email, int ambiente) { var m = new TeamMember { AmbienteId = ambiente, Risorsa = name, Email = email }; db.TeamMembers.Add(m); db.SaveChanges(); return m; }
        var admin = As("Admin", env.Id); var super = As("SuperAdmin", env.Id);
        string[] Roles(int userId, int ambiente) => ContractRoles.Read(db.UserAmbienti.AsNoTracking().Where(x => x.UserId == userId && x.AmbienteId == ambiente).Select(x => x.Ruolo).FirstOrDefault());

        // ---- il caso normale: un nuovo membro con la sua email ----
        var anna = Member("Anna Rossi", "anna.rossi@capgemini.com", env.Id);
        var result = J(admin.GrantAccess(anna.Id, new(" anna.rossi ", "Password1!", "Editor", new[] { "Editor" })));
        var account = db.Users.AsNoTracking().Single(u => u.Username == "anna.rossi");
        check(result.GetProperty("createdAccount").GetBoolean() && !result.GetProperty("alreadyLinked").GetBoolean(), "un solo passo: crea l'account e lo associa al contratto");
        check(account.FullName == "Anna Rossi" && account.Email == "anna.rossi@capgemini.com" && account.Role == "Editor" && account.IsActive && !account.SendEmail, "nome ed e-mail dell'account sono quelli della scheda del membro (e-mail già pulita); attivo, senza notifiche automatiche");
        check(BCrypt.Net.BCrypt.Verify("Password1!", account.PasswordHash) && account.PasswordHash != "Password1!", "la password è salvata come hash, e con quella si entra");
        check(Roles(account.Id, env.Id).SequenceEqual(new[] { "Editor" }), "è associato al contratto attivo con il ruolo scelto");
        check(!db.UserAmbienti.Any(x => x.UserId == account.Id && x.AmbienteId == other.Id), "e SOLO a quello: non agli altri contratti");

        // ---- piu' ruoli nel contratto, e il ruolo dell'account ----
        var luca = Member("Luca Verdi", "luca.verdi@capgemini.com", env.Id);
        admin.GrantAccess(luca.Id, new("luca.verdi", "Password1!", "Developer", new[] { "Developer", "Editor", "Developer" }));
        check(Roles(db.Users.Single(u => u.Username == "luca.verdi").Id, env.Id).OrderBy(x => x).SequenceEqual(new[] { "Developer", "Editor" }) && db.Users.Single(u => u.Username == "luca.verdi").Role == "Developer", "più ruoli nel contratto (senza doppioni) e il ruolo dell'account");

        // ---- un membro scritto PRIMA della pulizia delle e-mail (maiuscole e spazi nel database) ----
        var old = Member("Vecchio Dato", "  Vecchio.Dato@Capgemini.COM ", env.Id);
        admin.GrantAccess(old.Id, new("vecchio.dato", "Password1!", "Editor", new[] { "Editor" }));
        check(db.Users.AsNoTracking().Single(u => u.Username == "vecchio.dato").Email == "vecchio.dato@capgemini.com", "anche se la scheda del membro ha un'e-mail sporca (dato vecchio), l'account nasce con l'e-mail pulita: cosi' coincide con quella che si confronta per le ferie");
        var duplicated = J(admin.GrantAccess(Member("Ruoli Doppi", "ruoli.doppi@capgemini.com", env.Id).Id, new("ruoli.doppi", "Password1!", "Editor", new[] { "Editor", "Editor", "Developer", " ", "Developer" })));
        check(duplicated.GetProperty("contractRoles").GetArrayLength() == 2, "i ruoli ripetuti o vuoti si contano una volta sola, anche nella risposta");

        // ---- chi lo puo' fare ----
        var mario = Member("Mario Neri", "mario.neri@capgemini.com", env.Id);
        foreach (var role in new[] { "Editor", "Developer", "Bid Manager", "Client" }) check(typeof(TeamController).GetMethod("GrantAccess")!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Cast<Microsoft.AspNetCore.Authorization.AuthorizeAttribute>().Any(a => a.Policy == "AdminOrSuper") && role != "Admin", $"{role}: la creazione dell'accesso richiede AdminOrSuper");
        check(typeof(TeamController).GetMethod("GetAccess")!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Cast<Microsoft.AspNetCore.Authorization.AuthorizeAttribute>().Any(a => a.Policy == "AdminOrSuper"), "anche solo vedere lo stato dell'accesso è per Admin e SuperAdmin");
        check(admin.GrantAccess(mario.Id, new("mario.neri", "Password1!", "Editor", new[] { "Admin" })) is ObjectResult { StatusCode: 403 } && !db.Users.Any(u => u.Username == "mario.neri"), "un Admin NON può dare il ruolo Admin nel contratto (non può dare più potere di quello che ha) e non resta un account a metà");
        check(admin.GrantAccess(mario.Id, new("mario.neri", "Password1!", "Admin", new[] { "Editor" })) is ObjectResult { StatusCode: 403 } && !db.Users.Any(u => u.Username == "mario.neri"), "né Admin come ruolo dell'account");
        check(super.GrantAccess(mario.Id, new("mario.neri", "Password1!", "Admin", new[] { "Admin", "Editor" })) is OkObjectResult && Roles(db.Users.Single(u => u.Username == "mario.neri").Id, env.Id).Contains("Admin"), "un SuperAdmin sì");
        check(admin.GrantAccess(Member("Sara Bianchi", "sara@capgemini.com", env.Id).Id, new("sara.b", "Password1!", "SuperAdmin", new[] { "Editor" })) is BadRequestObjectResult && !db.Users.Any(u => u.Username == "sara.b"), "SuperAdmin non si assegna da qui: nessuno, nemmeno un SuperAdmin");
        check(super.GrantAccess(Member("Anna Bis", "anna.bis@capgemini.com", env.Id).Id, new("anna.bis", "Password1!", "SuperAdmin", new[] { "Editor" })) is BadRequestObjectResult, "(nemmeno un SuperAdmin lo crea da qui)");

        // ---- contratto: solo quello attivo, e solo le sue risorse ----
        var elsewhere = Member("Altrove Persona", "altrove@capgemini.com", other.Id);
        check(admin.GrantAccess(elsewhere.Id, new("altrove", "Password1!", "Editor", new[] { "Editor" })) is NotFoundObjectResult && !db.Users.Any(u => u.Username == "altrove"), "una risorsa di un altro contratto non si tocca");
        check(admin.GrantAccess(99999, new("x", "Password1!", "Editor", new[] { "Editor" })) is NotFoundObjectResult, "una risorsa inesistente neppure");
        var inactive = Member("Chiuso Persona", "chiuso@capgemini.com", closed.Id);
        check(As("Admin", closed.Id).GrantAccess(inactive.Id, new("chiuso", "Password1!", "Editor", new[] { "Editor" })) is BadRequestObjectResult && !db.Users.Any(u => u.Username == "chiuso"), "un contratto non attivo non riceve nuovi accessi");

        // ---- dati mancanti o sbagliati: niente a meta' ----
        var nomail = Member("Senza Email", null, env.Id);
        check(admin.GrantAccess(nomail.Id, new("senza.email", "Password1!", "Editor", new[] { "Editor" })) is BadRequestObjectResult b1 && b1.Value!.ToString()!.Contains("e-mail"), "senza e-mail nella scheda non si crea l'accesso, e il messaggio lo dice (è l'e-mail che lega l'account alle ferie)");
        var junk = Member("Testo Strano", "da definire", env.Id);
        check(admin.GrantAccess(junk.Id, new("testo.strano", "Password1!", "Editor", new[] { "Editor" })) is BadRequestObjectResult, "un testo che non è un'e-mail non basta");
        var checks = Member("Controlli Persona", "controlli@capgemini.com", env.Id);
        check(admin.GrantAccess(checks.Id, new("controlli", "Password1!", "Editor", Array.Empty<string>())) is BadRequestObjectResult && admin.GrantAccess(checks.Id, new("controlli", "Password1!", "Editor", null)) is BadRequestObjectResult && admin.GrantAccess(checks.Id, new("controlli", "Password1!", "Editor", new[] { "Boss" })) is BadRequestObjectResult, "serve almeno un ruolo nel contratto, tra quelli ammessi");
        check(admin.GrantAccess(checks.Id, new("controlli", "corta", "Editor", new[] { "Editor" })) is BadRequestObjectResult && admin.GrantAccess(checks.Id, new("controlli", "", "Editor", new[] { "Editor" })) is BadRequestObjectResult && admin.GrantAccess(checks.Id, new("controlli", null, "Editor", new[] { "Editor" })) is BadRequestObjectResult, "la password iniziale ha almeno 8 caratteri");
        check(admin.GrantAccess(checks.Id, new("co", "Password1!", "Editor", new[] { "Editor" })) is BadRequestObjectResult && admin.GrantAccess(checks.Id, new("con spazi", "Password1!", "Editor", new[] { "Editor" })) is BadRequestObjectResult && admin.GrantAccess(checks.Id, new("", "Password1!", "Editor", new[] { "Editor" })) is BadRequestObjectResult && admin.GrantAccess(checks.Id, new(new string('a', 61), "Password1!", "Editor", new[] { "Editor" })) is BadRequestObjectResult, "nome utente: da 3 a 60 caratteri e senza spazi");
        check(admin.GrantAccess(checks.Id, new("controlli", "Password1!", "Boss", new[] { "Editor" })) is BadRequestObjectResult, "ruolo dell'account sconosciuto: rifiutato");
        check(!db.Users.Any(u => u.Username == "controlli") && !db.UserAmbienti.Any(x => db.Users.Any(u => u.Id == x.UserId && u.Username == "controlli")), "tutti quei rifiuti non hanno lasciato nulla: né account né associazione");
        check(admin.GrantAccess(checks.Id, new("anna.rossi", "Password1!", "Editor", new[] { "Editor" })) is ConflictObjectResult && !db.Users.Any(u => u.Username == "controlli"), "un nome utente già usato da un altro: errore chiaro");

        // ---- l'account esiste gia' (stessa e-mail): si associa soltanto, senza crearne un altro ----
        var existing = new AppUser { Username = "gia.presente", FullName = "Gia Presente", Email = " GIA.Presente@Capgemini.com ", Role = "Editor", PasswordHash = "x", IsActive = true }; db.Users.Add(existing); db.SaveChanges();
        var already = Member("Gia Presente", "gia.presente@capgemini.com", env.Id); var usersBefore = db.Users.Count();
        var linked = J(admin.GrantAccess(already.Id, new("altro.nome", "Password1!", "Client", new[] { "Client" })));
        check(!linked.GetProperty("createdAccount").GetBoolean() && db.Users.Count() == usersBefore && linked.GetProperty("username").GetString() == "gia.presente" && Roles(existing.Id, env.Id).SequenceEqual(new[] { "Client" }), "se l'account con quell'e-mail c'è già (anche scritta con maiuscole e spazi) NON se ne crea un altro: si associa quello al contratto");
        check(db.Users.AsNoTracking().Single(u => u.Id == existing.Id).PasswordHash == "x" && db.Users.AsNoTracking().Single(u => u.Id == existing.Id).Role == "Editor", "e la sua password e il suo ruolo di account non vengono toccati");
        var again = J(admin.GrantAccess(already.Id, new(null, null, null, new[] { "Editor", "Developer" })));
        check(again.GetProperty("alreadyLinked").GetBoolean() && Roles(existing.Id, env.Id).OrderBy(x => x).SequenceEqual(new[] { "Developer", "Editor" }) && db.UserAmbienti.Count(x => x.UserId == existing.Id && x.AmbienteId == env.Id) == 1, "ripetere non duplica l'associazione: aggiorna i ruoli nel contratto");
        var dup1 = new AppUser { Username = "doppio.uno", FullName = "D1", Email = "doppio@capgemini.com", Role = "Editor", PasswordHash = "x", IsActive = true }; var dup2 = new AppUser { Username = "doppio.due", FullName = "D2", Email = "DOPPIO@capgemini.com", Role = "Editor", PasswordHash = "x", IsActive = true }; db.Users.AddRange(dup1, dup2); db.SaveChanges();
        check(admin.GrantAccess(Member("Doppio Persona", "doppio@capgemini.com", env.Id).Id, new("nuovo", "Password1!", "Editor", new[] { "Editor" })) is ConflictObjectResult, "due account con la stessa e-mail: non si indovina quale, errore chiaro");
        var boss = new AppUser { Username = "capo.u", FullName = "Capo", Email = "capo@capgemini.com", Role = "SuperAdmin", PasswordHash = "x", IsActive = true }; db.Users.Add(boss); db.SaveChanges();
        check(admin.GrantAccess(Member("Capo Persona", "capo@capgemini.com", env.Id).Id, new("x", "Password1!", "Editor", new[] { "Editor" })) is BadRequestObjectResult && !db.UserAmbienti.Any(x => x.UserId == boss.Id), "se l'e-mail è di un SuperAdmin non gli si crea nessuna associazione (ha già tutto)");

        // ---- il collegamento con le ferie funziona subito ----
        var absences = new TeamAbsencesController(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.NameIdentifier, account.Id.ToString()), new Claim(ClaimTypes.Name, "anna.rossi"), new Claim(ClaimTypes.Role, "Editor"), new Claim("ambienteId", env.Id.ToString()) }, "test")) } } };
        check(absences.SetDay(new(anna.Id, "2026-09-14", "X")) is OkObjectResult, "l'account appena creato modifica subito le PROPRIE ferie (la sua e-mail è quella della risorsa)");
        check(absences.SetDay(new(luca.Id, "2026-09-14", "X")) is ObjectResult { StatusCode: 403 }, "e non quelle degli altri");

        // ---- l'anagrafica completa (costi, grade, CDC, e-mail, note) la leggono solo Admin e SuperAdmin ----
        var costly = new TeamMember { AmbienteId = env.Id, Risorsa = "Costosa Persona", Ambito = "PM", Grade = "G7", Cdc = "CDC9", Practice = "Prac", Adrc = 111m, Cor = 222m, CorpId = "corp1", Email = "costosa@capgemini.com", Note = "nota riservata", DataIngresso = new DateOnly(2024, 1, 1), DataUscita = new DateOnly(2031, 1, 1) };
        db.TeamMembers.Add(costly); db.SaveChanges();
        string Raw(IActionResult r) => JsonSerializer.Serialize(((OkObjectResult)r).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        var full = Raw(admin.GetAll()); check(full.Contains("\"cor\":222") && full.Contains("\"adrc\":111") && full.Contains("costosa@capgemini.com") && full.Contains("nota riservata") && full.Contains("\"grade\":\"G7\""), "un Admin riceve l'anagrafica COMPLETA (costi, grade, e-mail, note)");
        check(Raw(super.GetAll()).Contains("\"cor\":222"), "e un SuperAdmin pure");
        foreach (var role in new[] { "Editor", "Developer", "Bid Manager", "Client" })
        {
            var reduced = Raw(As(role, env.Id).GetAll()); var rows = JsonDocument.Parse(reduced).RootElement;
            check(!reduced.Contains("222") && !reduced.Contains("111") && !reduced.Contains("costosa@capgemini.com") && !reduced.Contains("nota riservata") && !reduced.Contains("G7") && !reduced.Contains("CDC9") && !reduced.Contains("corp1") && !reduced.Contains("Prac"), $"{role}: nell'elenco del Team non arrivano costi, grade, CDC, practice, e-mail, corp id né note");
            var one = rows.EnumerateArray().First(r => r.GetProperty("risorsa").GetString() == "Costosa Persona");
            check(one.GetProperty("id").GetInt32() == costly.Id && one.GetProperty("ambito").GetString() == "PM" && one.GetProperty("dataIngresso").GetString() == "2024-01-01" && one.GetProperty("dataUscita").GetString() == "2031-01-01", $"{role}: riceve comunque id, nome, ambito e date di servizio (servono al calendario)");
            check(one.EnumerateObject().Select(p => p.Name).OrderBy(x => x).SequenceEqual(new[] { "ambienteId", "ambito", "dataIngresso", "dataUscita", "id", "risorsa" }), $"{role}: i campi sono SOLO questi sei");
        }
        check(rowsOf(As("Editor", env.Id).GetAll()) == db.TeamMembers.Count(m => m.AmbienteId == env.Id), "l'elenco ridotto ha tutte le risorse del contratto, non meno");
        check(!Raw(As("Editor", other.Id).GetAll()).Contains("Costosa Persona"), "e solo quelle del proprio contratto");

        // ---- cosa dice la scheda prima di creare ----
        var info = J(admin.GetAccess(anna.Id));
        check(info.GetProperty("accounts").GetArrayLength() == 1 && info.GetProperty("accounts")[0].GetProperty("linked").GetBoolean() && info.GetProperty("accounts")[0].GetProperty("username").GetString() == "anna.rossi", "la scheda mostra l'account già collegato");
        var infoNew = J(admin.GetAccess(Member("Nuova Persona", "nuova.persona@capgemini.com", env.Id).Id));
        check(infoNew.GetProperty("accounts").GetArrayLength() == 0 && infoNew.GetProperty("suggestedUsername").GetString() == "nuova.persona" && infoNew.GetProperty("hasEmail").GetBoolean(), "per un membro senza account propone un nome utente dalla e-mail");
        check(!J(admin.GetAccess(nomail.Id)).GetProperty("hasEmail").GetBoolean() && admin.GetAccess(elsewhere.Id) is NotFoundResult, "senza e-mail lo dice; un membro di un altro contratto non si vede");
        var infoName = J(admin.GetAccess(Member("Maria Grazia Esposito", "x", env.Id).Id));
        check(infoName.GetProperty("suggestedUsername").GetString() == "esposito.grazia.maria", "senza un'e-mail utile il nome utente si propone dalle parole del nome (in ordine alfabetico, come il confronto dei nomi)");
        check(J(admin.GetAccess(Member("Persona Con Mail", "ab", env.Id).Id)).GetProperty("suggestedUsername").GetString() == "con.mail.persona", "un'e-mail troppo corta per fare da nome utente non si usa");
    }
}
