using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MevGovernanceBackend.Controllers;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;

// Il foglio «Costo Team»: risorse e giornate per mese. NON toglie nessuno; chi c'e' si aggiorna, chi manca si aggiunge, ferie e giornate degli altri restano.
public static class TeamCostImportRegression
{
    static JsonElement J(object? value) => JsonDocument.Parse(JsonSerializer.Serialize(value is ObjectResult o ? o.Value : value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement;
    static CostRow Row(string name, string? email, string? ambito, string? grade, decimal? cor, params (string Month, decimal Days)[] days) => new() { Risorsa = name, Email = email, Ambito = ambito, Grade = grade, Cor = cor, Giorni = days.ToDictionary(d => d.Month, d => d.Days) };

    public static async Task Run(AppDbContext db, Action<bool, string> check)
    {
        var env = new Ambiente { CodiceContratto = "COST-1", IsActive = true }; var other = new Ambiente { CodiceContratto = "COST-2", IsActive = true }; db.Ambienti.AddRange(env, other); await db.SaveChangesAsync();
        TeamController As(string role, int ambiente) => new(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, role), new Claim("ambienteId", ambiente.ToString()), new Claim(ClaimTypes.NameIdentifier, "1") }, "test")) } } };
        var admin = As("Admin", env.Id);
        TeamMember Add(string name, string? email, int ambiente, string? ambito = null, decimal? cor = null, string? grade = null) { var m = new TeamMember { AmbienteId = ambiente, Risorsa = name, Email = email, Ambito = ambito, Cor = cor, Grade = grade, Note = "nota mia", DataIngresso = new DateOnly(2023, 1, 1) }; db.TeamMembers.Add(m); db.SaveChanges(); return m; }
        var anna = Add("Rossi Anna", "anna.rossi@x.it", env.Id, "PM", 500m, "OLD"); var gino = Add("Bianchi Gino", null, env.Id, "Collaudo", 300m); var estranea = Add("Altro Contratto", "altro@x.it", other.Id, "X", 100m);
        db.TeamAbsences.Add(new TeamAbsence { AmbienteId = env.Id, TeamMemberId = gino.Id, Day = new DateOnly(2026, 3, 10), Kind = "X" }); db.SaveChanges();

        // ---- l'abbinamento ----
        var members = db.TeamMembers.Where(t => t.AmbienteId == env.Id).ToList();
        check(TeamCostImport.FindMember(Row("Altro Nome", "ANNA.ROSSI@x.it ", null, null, null), members).Member?.Id == anna.Id, "abbina per e-mail (maiuscole e spazi non contano), anche se il nome e' diverso");
        check(TeamCostImport.FindMember(Row("Gino Bianchi", null, null, null, null), members).Member?.Id == gino.Id, "senza e-mail abbina per nome, anche con cognome e nome scambiati");
        check(TeamCostImport.FindMember(Row("Mai Vista", "mai@x.it", null, null, null), members).Member == null, "chi non c'e' non si abbina");
        var dup = members.Concat(new[] { new TeamMember { Id = 999, Risorsa = "Doppia", Email = "anna.rossi@x.it" } }).ToList();
        check(TeamCostImport.FindMember(Row("Rossi Anna", "anna.rossi@x.it", null, null, null), dup).Problem!.Contains("più risorse"), "un'e-mail su due risorse non si indovina: si segnala");
        check(TeamCostImport.FindMember(new CostRow { Cognome = "Bianchi", Nome = "Gino" }, members).Member?.Id == gino.Id, "senza «Risorsa» si usa «Cognome Nome»");

        // ---- l'import: aggiorna, aggiunge, non toglie ----
        var rows = new List<CostRow>
        {
            Row("Rossi Anna", "anna.rossi@x.it", "Governance", "DAP1", 600m, ("2026-03-01", 7m), ("2026-04-01", 10.5m)),
            Row("Nuova Persona", "nuova@x.it", "MLC", "AAP4", 336m, ("2026-03-01", 5m)),
        };
        var result = J(admin.ImportCost(new TeamController.CostImportRequest(rows)));
        check(result.GetProperty("created").GetInt32() == 1 && result.GetProperty("updated").GetInt32() == 1 && result.GetProperty("effortsAdded").GetInt32() == 3, "1 nuova, 1 aggiornata, 3 mesi salvati");
        var a = db.TeamMembers.AsNoTracking().Single(t => t.Id == anna.Id);
        check(a.Ambito == "Governance" && a.Grade == "DAP1" && a.Cor == 600m && a.Note == "nota mia" && a.DataIngresso == new DateOnly(2023, 1, 1), "l'esistente prende ambito, grade e COR dal file e tiene tutto il resto (note, data di ingresso)");
        var n = db.TeamMembers.AsNoTracking().Single(t => t.Risorsa == "Nuova Persona" && t.AmbienteId == env.Id);
        check(n.Ambito == "MLC" && n.Cor == 336m && n.Email == "nuova@x.it" && n.PercImpegno == 100, "la nuova nasce nel contratto attivo con i dati del file");
        check(db.TeamMembers.AsNoTracking().Any(t => t.Id == gino.Id) && db.TeamAbsences.AsNoTracking().Any(x => x.TeamMemberId == gino.Id), "chi NON e' nel file resta, con le sue ferie");
        check(db.TeamMembers.AsNoTracking().Single(t => t.Id == estranea.Id).Cor == 100m, "un altro contratto non si tocca");
        check(db.TeamEfforts.AsNoTracking().Count(e => e.AmbienteId == env.Id) == 3 && db.TeamEfforts.AsNoTracking().Single(e => e.TeamMemberId == anna.Id && e.Month == new DateOnly(2026, 4, 1)).Days == 10.5m, "le giornate sono salvate per risorsa e mese");

        // ---- una cella vuota non cancella un dato ----
        admin.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna.rossi@x.it", null, null, null) }));
        var kept = db.TeamMembers.AsNoTracking().Single(t => t.Id == anna.Id);
        check(kept.Ambito == "Governance" && kept.Grade == "DAP1" && kept.Cor == 600m && kept.Email == "anna.rossi@x.it", "ambito, grade, COR ed e-mail vuoti nel file non cancellano quelli che c'erano");
        check(db.TeamEfforts.AsNoTracking().Count(e => e.TeamMemberId == anna.Id) == 2, "i mesi che il file non nomina restano");

        // abbinata per NOME con e-mail vuota nel file: l'e-mail che aveva resta
        var byNameOnly = Add("Solo Nome", "solo.nome@x.it", env.Id, "PM", 200m);
        admin.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Nome Solo", null, null, null, null) }));
        check(db.TeamMembers.AsNoTracking().Single(t => t.Id == byNameOnly.Id).Email == "solo.nome@x.it", "una risorsa abbinata per nome, con l'e-mail vuota nel file, tiene la sua e-mail");
        db.TeamMembers.Remove(db.TeamMembers.Single(t => t.Id == byNameOnly.Id)); db.SaveChanges();

        // ---- ripetere l'import: stessi numeri, niente duplicati; un mese cambiato si aggiorna; zero giornate toglie il mese ----
        var again = J(admin.ImportCost(new TeamController.CostImportRequest(rows)));
        check(again.GetProperty("created").GetInt32() == 0 && again.GetProperty("effortsAdded").GetInt32() == 0 && again.GetProperty("effortsUpdated").GetInt32() == 0 && db.TeamMembers.Count(t => t.AmbienteId == env.Id) == 3, "ripetere lo stesso file non duplica ne' risorse ne' giornate");
        admin.ImportCost(new TeamController.CostImportRequest(new List<CostRow> { Row("Rossi Anna", "anna.rossi@x.it", null, null, null, ("2026-03-01", 12m), ("2026-04-01", 0m)) }));
        check(db.TeamEfforts.AsNoTracking().Single(e => e.TeamMemberId == anna.Id && e.Month == new DateOnly(2026, 3, 1)).Days == 12m && !db.TeamEfforts.AsNoTracking().Any(e => e.TeamMemberId == anna.Id && e.Month == new DateOnly(2026, 4, 1)), "un mese cambiato si aggiorna; zero giornate toglie il mese");

        // ---- lo stesso mese due volte nel file per la stessa risorsa: vale l'ultimo, una sola riga ----
        var repeated = TeamCostImport.Plan(new List<CostRow> { Row("Rossi Anna", "anna.rossi@x.it", null, null, null, ("2026-07-01", 3m)), Row("Rossi Anna", "anna.rossi@x.it", null, null, null, ("2026-07-01", 9m)) }, db.TeamMembers.Where(t => t.AmbienteId == env.Id).ToList(), env.Id);
        check(repeated.Efforts.Count == 1 && repeated.Efforts[0].Days == 9m && repeated.Warnings.Any(w => w.Contains("più volte")), "lo stesso mese due volte per la stessa risorsa: una sola riga, vale l'ultima, e lo dice");
        check(TeamCostImport.Plan(new List<CostRow> { Row("Rossi Anna", "anna.rossi@x.it", null, null, null, ("2026-07-01", 7.456m)) }, db.TeamMembers.Where(t => t.AmbienteId == env.Id).ToList(), env.Id).Efforts[0].Days == 7.46m, "le giornate si arrotondano a due decimali");

        // ---- dati non validi ----
        var bad = TeamCostImport.Plan(new List<CostRow> { Row("Rossi Anna", "anna.rossi@x.it", null, null, null, ("2026-03-15", 5m), ("boh", 3m), ("2026-05-01", 45m), ("2026-06-01", -2m)) }, db.TeamMembers.Where(t => t.AmbienteId == env.Id).ToList(), env.Id);
        check(bad.Efforts.Count == 0 && bad.Warnings.Count == 4, "un mese che non e' il primo, un mese illeggibile, piu' di 31 giornate o giornate negative si saltano, ognuno con il suo avviso");
        check(TeamCostImport.Plan(new List<CostRow> { new() { Risorsa = "  " } }, members, env.Id).Warnings.Any(w => w.Contains("senza il nome")), "una riga senza nome si salta e lo dice");
        var twice = TeamCostImport.Plan(new List<CostRow> { Row("Stessa Persona", "s@x.it", "A", null, 100m, ("2026-03-01", 5m)), Row("Persona Stessa", null, "B", null, null, ("2026-04-01", 4m)) }, new List<TeamMember>(), env.Id);
        check(twice.Created == 1 && twice.Efforts.Count == 2 && twice.Warnings.Any(w => w.Contains("più volte")), "la stessa persona due volte nel file (nuova) e' una sola risorsa, e lo dice");
        check(TeamCostImport.Plan(Enumerable.Range(0, TeamCostImport.MaxRows + 5).Select(i => Row("P" + i, null, null, null, null)).ToList(), new List<TeamMember>(), env.Id).Created == TeamCostImport.MaxRows, "oltre il limite di righe si legge solo fino al limite, e lo dice");
        check(admin.ImportCost(new TeamController.CostImportRequest(new List<CostRow>())) is BadRequestObjectResult && admin.ImportCost(new TeamController.CostImportRequest(null!)) is BadRequestObjectResult, "un file senza risorse e' rifiutato");

        // ---- chi puo' ----
        check(typeof(TeamController).GetMethod("ImportCost")!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Length > 0 && typeof(TeamController).GetMethod("GetEfforts")!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Length > 0, "import e lettura delle giornate sono riservati ad Admin e SuperAdmin (policy sul metodo)");

        // ---- lettura ----
        var list = J(admin.GetEfforts()).EnumerateArray().ToList();
        check(list.All(x => x.GetProperty("month").GetString()!.Length == 7) && list.Any(x => x.GetProperty("memberId").GetInt32() == n.Id && x.GetProperty("month").GetString() == "2026-03" && x.GetProperty("days").GetDecimal() == 5m), "la lettura da' risorsa, mese «aaaa-mm» e giornate");
        check(!J(As("Admin", other.Id).GetEfforts()).EnumerateArray().Any(), "un altro contratto non vede le giornate di questo");

        // ---- eliminare una risorsa elimina anche le sue giornate; l'import TEAM_LAVORO di chi esce pure ----
        admin.Delete(n.Id); check(!db.TeamEfforts.AsNoTracking().Any(e => e.TeamMemberId == n.Id), "eliminando una risorsa si tolgono anche le sue giornate");
        db.TeamEfforts.Add(new TeamEffort { AmbienteId = env.Id, TeamMemberId = gino.Id, Month = new DateOnly(2026, 3, 1), Days = 4m }); db.SaveChanges();
        admin.Import(new List<TeamMemberRequest> { new() { Risorsa = "Bianchi Gino" } });
        check(!db.TeamEfforts.AsNoTracking().Any(e => e.TeamMemberId == anna.Id) && db.TeamMembers.AsNoTracking().Any(t => t.Id == gino.Id), "l'import dell'anagrafica toglie le giornate di chi esce");
        check(db.TeamEfforts.AsNoTracking().Any(e => e.TeamMemberId == gino.Id && e.Days == 4m), "e NON quelle di chi resta");
    }
}
