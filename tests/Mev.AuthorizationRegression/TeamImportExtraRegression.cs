using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MevGovernanceBackend.Controllers;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;

// L'import del Team porta TUTTE le colonne della tabella TEAM_LAVORO: quelle note nei campi, le altre in «Extra» (per intestazione). Tutto deve poter essere riletto dal database, e restare dov'e' quando non lo si tocca.
public static class TeamImportExtraRegression
{
    static JsonElement J(object? value) => JsonDocument.Parse(JsonSerializer.Serialize(value is ObjectResult o ? o.Value : value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement;

    public static async Task Run(AppDbContext db, Action<bool, string> check)
    {
        var env = new Ambiente { CodiceContratto = "XTR-1", IsActive = true }; var other = new Ambiente { CodiceContratto = "XTR-2", IsActive = true }; db.Ambienti.AddRange(env, other); await db.SaveChangesAsync();
        TeamController As(string role, int ambiente) => new(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, role), new Claim("ambienteId", ambiente.ToString()), new Claim(ClaimTypes.NameIdentifier, "1") }, "test")) } } };
        var admin = As("Admin", env.Id);
        TeamMemberRequest Req(string name, Dictionary<string, string?>? extra, DateOnly? exit = null) => new() { Risorsa = name, Ambito = "PM", Grade = "D03R1", Cor = 653.26m, Email = name.Split(' ')[0] + "@Capgemini.com", DataUscita = exit, Extra = extra };
        TeamMember Reload(string name, int ambiente) => db.TeamMembers.AsNoTracking().Single(t => t.AmbienteId == ambiente && t.Risorsa == name);

        // ---- l'import salva le colonne extra e si rilegge dal database ----
        admin.Import(new List<TeamMemberRequest> { Req("Anna Rossi", new() { ["Condivisione"] = "NO", ["SEDE"] = "Roma", ["Serial Number"] = "ABC123", ["Telelavoro"] = "Sì" }), Req("Pino Vecchio", new() { ["Condivisione"] = "Destaffato il 31/07/26" }, new DateOnly(2026, 7, 31)) });
        var anna = Reload("Anna Rossi", env.Id);
        check(anna.Extra != null && anna.Extra.Count == 4 && anna.Extra["SEDE"] == "Roma" && anna.Extra["Serial Number"] == "ABC123" && anna.Extra["Telelavoro"] == "Sì" && anna.Extra["Condivisione"] == "NO", "l'import salva TUTTE le colonne extra, per intestazione, e si rileggono dal database");
        check(!string.IsNullOrEmpty(anna.ExtraJson) && anna.ExtraJson!.Contains("Serial Number"), "nel database e' un solo campo di testo (colonna «Extra»)");
        check(anna.Grade == "D03R1" && anna.Cor == 653.26m && anna.Email == "rossi@capgemini.com".Replace("rossi", "anna"), "e le colonne note restano nei loro campi (e-mail pulita)");
        check(Reload("Pino Vecchio", env.Id).DataUscita == new DateOnly(2026, 7, 31), "la «Data Uscita» del destaffato arriva dal file");
        var listed = J(admin.GetAll()).EnumerateArray().First(r => r.GetProperty("risorsa").GetString() == "Anna Rossi");
        check(listed.GetProperty("extra").GetProperty("SEDE").GetString() == "Roma" && !listed.TryGetProperty("extraJson", out _), "l'elenco le restituisce come «extra» (un elenco intestazione → valore), non come testo JSON grezzo");

        // ---- chi non e' amministratore non le riceve ----
        foreach (var role in new[] { "Editor", "Developer", "Bid Manager", "Client" })
        {
            var text = JsonSerializer.Serialize(((OkObjectResult)As(role, env.Id).GetAll()).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
            check(!text.Contains("Serial Number") && !text.Contains("ABC123") && !text.Contains("\"extra\"") && !text.Contains("Telelavoro"), $"{role}: le colonne extra (seriali dei computer, sede, ...) non arrivano");
        }

        // ---- ripetere l'import: stessa persona, stesso Id, extra aggiornati; senza «extra» restano quelli di prima ----
        var annaId = anna.Id;
        admin.Import(new List<TeamMemberRequest> { Req("Anna Rossi", new() { ["SEDE"] = "Milano" }), Req("Pino Vecchio", null, new DateOnly(2026, 7, 31)) });
        var again = Reload("Anna Rossi", env.Id);
        check(again.Id == annaId && again.Extra!.Count == 1 && again.Extra["SEDE"] == "Milano", "un nuovo import SOSTITUISCE le colonne extra di chi c'e' ancora (il file e' la fonte), con lo stesso Id (le ferie restano)");
        check(Reload("Pino Vecchio", env.Id).Extra!["Condivisione"] == "Destaffato il 31/07/26", "un import senza «extra» per una risorsa non cancella quelle che aveva");
        var annaEmpty = As("Admin", env.Id); annaEmpty.Import(new List<TeamMemberRequest> { Req("Anna Rossi", new Dictionary<string, string?>()), Req("Pino Vecchio", null, new DateOnly(2026, 7, 31)) });
        check(Reload("Anna Rossi", env.Id).Extra!.Count == 0, "un file senza colonne extra le svuota davvero (elenco vuoto, non «niente da dire»)");

        // ---- modifica dalla scheda: senza «extra» non si toccano, con «extra» si sostituiscono ----
        var pino = Reload("Pino Vecchio", env.Id);
        admin.Update(pino.Id, new TeamMemberRequest { Risorsa = "Pino Vecchio", Ambito = "ILP", DataUscita = new DateOnly(2026, 7, 31) });
        check(Reload("Pino Vecchio", env.Id).Extra!["Condivisione"] == "Destaffato il 31/07/26" && Reload("Pino Vecchio", env.Id).Ambito == "ILP", "modificare la scheda senza «extra» non cancella le colonne del file");
        admin.Update(pino.Id, new TeamMemberRequest { Risorsa = "Pino Vecchio", Extra = new() { ["Note"] = "x" } });
        check(Reload("Pino Vecchio", env.Id).Extra!.Count == 1 && Reload("Pino Vecchio", env.Id).Extra!["Note"] == "x", "con «extra» nella richiesta si sostituiscono");

        // ---- «Dati dettaglio Risorsa» modificabili: dalla scheda si cambia un valore, se ne svuota un altro, e si rilegge cosi' ----
        var edited = Reload("Anna Rossi", env.Id);
        admin.Update(edited.Id, new TeamMemberRequest { Risorsa = "Anna Rossi", Extra = new() { ["SEDE"] = "Torino", ["Telelavoro"] = "", ["Nuova"] = "x" } });
        var afterEdit = Reload("Anna Rossi", env.Id).Extra!;
        check(afterEdit["SEDE"] == "Torino" && afterEdit["Telelavoro"] == "" && afterEdit["Nuova"] == "x" && afterEdit.Count == 3, "dalla scheda si modifica un dato di dettaglio, si svuota un campo (la colonna resta) e il valore nuovo si rilegge dal database");
        check(J(admin.GetAll()).EnumerateArray().First(r => r.GetProperty("risorsa").GetString() == "Anna Rossi").GetProperty("extra").GetProperty("SEDE").GetString() == "Torino", "e l'elenco lo restituisce modificato");

        // ---- pulizia di cio' che arriva ----
        admin.Create(new TeamMemberRequest { Risorsa = "Pulita Persona", Extra = new() { [" Sede "] = "  Roma  ", [""] = "senza nome", ["Vuota"] = "   ", ["sede"] = "doppia", [new string('K', 200)] = "chiave lunga", ["Lunga"] = new string('V', 900) } });
        var clean = Reload("Pulita Persona", env.Id).Extra!;
        check(clean["Sede"] == "Roma" && !clean.ContainsKey("") && clean.ContainsKey("Vuota") && clean["Vuota"] == "" && clean.Count == 4, "intestazioni e valori puliti dagli spazi; intestazioni vuote e ripetute (anche con altre maiuscole) scartate; una colonna con valore vuoto resta (si puo' compilare)");
        check(clean.Keys.Any(k => k.Length == TeamMember.MaxExtraKey) && clean["Lunga"].Length == TeamMember.MaxExtraValue, "intestazioni e valori troppo lunghi sono accorciati a un limite");
        var many = new Dictionary<string, string?>(); for (var i = 0; i < 400; i++) many["Col" + i] = "v";
        admin.Create(new TeamMemberRequest { Risorsa = "Tante Colonne", Extra = many }); check(Reload("Tante Colonne", env.Id).Extra!.Count == TeamMember.MaxExtraColumns, "il numero di colonne e' limitato: non si salva un file qualunque");
        check(TeamMember.CleanExtra(null) == null, "senza elenco non c'e' niente da pulire");
        var damaged = db.TeamMembers.Single(t => t.AmbienteId == env.Id && t.Risorsa == "Pulita Persona"); damaged.ExtraJson = "non e json"; db.SaveChanges(); db.ChangeTracker.Clear();
        check(Reload("Pulita Persona", env.Id).Extra == null && J(admin.GetAll()).GetArrayLength() > 0, "un valore rovinato nel database non rompe l'elenco: vale come «nessun dato»");

        // ---- il contratto e' sempre quello attivo ----
        admin.Import(new List<TeamMemberRequest> { Req("Altra Persona", new() { ["SEDE"] = "Torino" }) });
        check(db.TeamMembers.Any(t => t.AmbienteId == env.Id && t.Risorsa == "Altra Persona") && !db.TeamMembers.Any(t => t.AmbienteId == other.Id), "l'import va nel contratto del token, e in nessun altro");
        check(As("Admin", other.Id).GetAll() is OkObjectResult o2 && !JsonSerializer.Serialize(o2.Value).Contains("Torino"), "un altro contratto non vede le colonne extra di questo");
        check(typeof(TeamController).GetMethod("Import")!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Length > 0, "l'import resta riservato ad Admin e SuperAdmin (policy sul metodo)");
    }
}
