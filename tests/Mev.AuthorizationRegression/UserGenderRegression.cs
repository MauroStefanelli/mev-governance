using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using MevGovernanceBackend.Controllers;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;

// Il genere dell'utente decide «Benvenuto» o «Benvenuta»: si imposta in Gestione Utenti (nuovo utente e modifica), non si indovina dal nome.
public static class UserGenderRegression
{
    static JsonElement J(object? value) => JsonDocument.Parse(JsonSerializer.Serialize(value is ObjectResult o ? o.Value : value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement;

    public static async Task Run(AppDbContext db, IConfiguration config, Action<bool, string> check)
    {
        AuthController As(string role, int? userId = null) => new(db, config) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, role), new Claim(ClaimTypes.NameIdentifier, (userId ?? 1).ToString()), new Claim(ClaimTypes.Name, role.ToLower()) }, "test")) } } };
        var admin = As("SuperAdmin");   // qui si prova il genere, non il perimetro dei contratti: chi gestisce tutti gli utenti è il SuperAdmin
        AppUser Fresh(string name, string? gender = null) { var u = new AppUser { Username = name, FullName = name, Email = name + "@x.it", Role = "Editor", PasswordHash = "x", IsActive = true, Gender = gender }; db.Users.Add(u); db.SaveChanges(); return u; }

        // ---- creare un utente con il genere ----
        check(admin.CreateUser(new CreateUserRequest("annamaria.r", "Annamaria Rossi", "annamaria@x.it", "Password1!", "Editor", "F")) is OkObjectResult && db.Users.AsNoTracking().Single(u => u.Username == "annamaria.r").Gender == "F", "un nuovo utente nasce con il genere indicato (Annamaria, F)");
        check(admin.CreateUser(new CreateUserRequest("luca.v", "Luca Verdi", "luca@x.it", "Password1!", "Editor", "M")) is OkObjectResult && db.Users.AsNoTracking().Single(u => u.Username == "luca.v").Gender == "M", "e maschile");
        admin.CreateUser(new CreateUserRequest("senza.g", "Senza Genere", "sg@x.it", "Password1!", "Editor"));
        check(db.Users.AsNoTracking().Single(u => u.Username == "senza.g").Gender == null, "senza genere resta «non indicato» (nessun valore inventato)");
        admin.CreateUser(new CreateUserRequest("strano.g", "Strano Genere", "st@x.it", "Password1!", "Editor", "X"));
        check(db.Users.AsNoTracking().Single(u => u.Username == "strano.g").Gender == null, "un genere che non è M o F alla creazione si ignora (non si salva spazzatura)");

        // ---- modificare ----
        var target = Fresh("modifica.g");
        check(admin.UpdateUser(target.Id, new UpdateUserRequest(null, null, null, "f")) is OkObjectResult && db.Users.AsNoTracking().Single(u => u.Id == target.Id).Gender == "F", "la modifica accetta anche la minuscola e salva «F»");
        check(J(admin.UpdateUser(target.Id, new UpdateUserRequest(null, null, null, "M"))).GetProperty("gender").GetString() == "M", "la risposta dice il genere salvato");
        check(admin.UpdateUser(target.Id, new UpdateUserRequest(null, null, null, "")) is OkObjectResult && db.Users.AsNoTracking().Single(u => u.Id == target.Id).Gender == null, "un valore vuoto toglie il genere (torna «non indicato»)");
        admin.UpdateUser(target.Id, new UpdateUserRequest(null, null, null, "F"));
        check(admin.UpdateUser(target.Id, new UpdateUserRequest(null, "Nuovo Nome", null, null)) is OkObjectResult && db.Users.AsNoTracking().Single(u => u.Id == target.Id).Gender == "F", "modificare altro (il nome) NON cancella il genere: «null» vuol dire «non toccare»");
        check(admin.UpdateUser(target.Id, new UpdateUserRequest(null, null, null, "Donna")) is BadRequestObjectResult && db.Users.AsNoTracking().Single(u => u.Id == target.Id).Gender == "F", "un genere non valido è rifiutato e non cambia nulla");
        check(typeof(AuthController).GetMethod("UpdateUser")!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true).Length > 0 && As("Editor").UpdateUser(target.Id, new UpdateUserRequest(null, null, null, "M")) is ForbidResult && db.Users.AsNoTracking().Single(u => u.Id == target.Id).Gender == "F", "solo Admin e SuperAdmin cambiano il genere di un utente");

        // ---- lo vede l'elenco e il profilo ----
        var list = JsonSerializer.Serialize(((OkObjectResult)admin.GetUsers()).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web)); var users = JsonDocument.Parse(list).RootElement;
        check(users.EnumerateArray().First(u => u.GetProperty("username").GetString() == "annamaria.r").GetProperty("gender").GetString() == "F" && users.EnumerateArray().First(u => u.GetProperty("username").GetString() == "senza.g").GetProperty("gender").ValueKind == JsonValueKind.Null, "l'elenco utenti riporta il genere (null se non indicato), cosi' la modifica lo mostra");
        var me = J(await As("Editor", db.Users.AsNoTracking().Single(u => u.Username == "annamaria.r").Id).GetMe()); check(me.GetProperty("gender").GetString() == "F", "il profilo personale lo riporta");

        // ---- il login lo porta con se': nella risposta e nel token (cosi' la Home lo sa anche dopo aver ricaricato la pagina) ----
        var amb = new Ambiente { CodiceContratto = "LOGIN-G", IsActive = true }; db.Ambienti.Add(amb); db.SaveChanges();
        var anna = db.Users.Single(u => u.Username == "annamaria.r"); anna.PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password1!"); db.UserAmbienti.Add(new UserAmbiente { UserId = anna.Id, AmbienteId = amb.Id, Ruolo = "Editor" }); db.SaveChanges();
        var login = As("Editor").Login(new LoginRequest("annamaria.r", "Password1!")); var body = J(login);
        check(body.GetProperty("gender").GetString() == "F", "il login risponde con il genere");
        var jwt = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(body.GetProperty("token").GetString()); check(jwt.Claims.Any(c => c.Type == "gender" && c.Value == "F"), "e il token ha il claim «gender»: la Home lo ritrova dopo un ricaricamento della pagina");
        var neutral = db.Users.Single(u => u.Username == "senza.g"); neutral.PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password1!"); db.UserAmbienti.Add(new UserAmbiente { UserId = neutral.Id, AmbienteId = amb.Id, Ruolo = "Editor" }); db.SaveChanges();
        var neutralBody = J(As("Editor").Login(new LoginRequest("senza.g", "Password1!"))); var neutralJwt = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(neutralBody.GetProperty("token").GetString());
        check(neutralBody.GetProperty("gender").ValueKind == JsonValueKind.Null && !neutralJwt.Claims.Any(c => c.Type == "gender"), "chi non ha il genere non ha nemmeno il claim (nessun valore inventato)");

        // ---- dal team: l'account creato dalla scheda del membro ----
        var env = new Ambiente { CodiceContratto = "GEN-1", IsActive = true }; db.Ambienti.Add(env); db.SaveChanges();
        var member = new TeamMember { AmbienteId = env.Id, Risorsa = "Annamaria Bianchi", Email = "annamaria.b@capgemini.com" }; db.TeamMembers.Add(member); db.SaveChanges();
        var team = new TeamController(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, "Admin"), new Claim("ambienteId", env.Id.ToString()) }, "test")) } } };
        team.GrantAccess(member.Id, new("annamaria.b", "Password1!", "Editor", new[] { "Editor" }, "F"));
        check(db.Users.AsNoTracking().Single(u => u.Username == "annamaria.b").Gender == "F", "anche l'account creato dalla scheda del Team puo' avere il genere");
        var member2 = new TeamMember { AmbienteId = env.Id, Risorsa = "Altra Persona", Email = "altra@capgemini.com" }; db.TeamMembers.Add(member2); db.SaveChanges();
        team.GrantAccess(member2.Id, new("altra.p", "Password1!", "Editor", new[] { "Editor" }, "boh"));
        check(db.Users.AsNoTracking().Single(u => u.Username == "altra.p").Gender == null, "un valore sconosciuto dal Team si ignora");
    }
}
