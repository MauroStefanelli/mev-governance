using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using MevGovernanceBackend.Controllers;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;

// «Gestione Utenti e Funzioni»: un Admin vede e gestisce solo gli utenti del SUO contratto (e mai i SuperAdmin); solo il SuperAdmin li vede tutti.
public static class ContractUsersRegression
{
    static JsonElement J(object? value) => JsonDocument.Parse(JsonSerializer.Serialize(value is ObjectResult o ? o.Value : value, new JsonSerializerOptions(JsonSerializerDefaults.Web))).RootElement;

    public static async Task Run(AppDbContext db, IConfiguration config, Action<bool, string> check)
    {
        var a = new Ambiente { CodiceContratto = "CU-A", IsActive = true }; var b = new Ambiente { CodiceContratto = "CU-B", IsActive = true }; db.Ambienti.AddRange(a, b); await db.SaveChangesAsync();
        AppUser User(string name, string role = "Editor") { var u = new AppUser { Username = name, FullName = name, Email = name + "@x.it", Role = role, PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password1!"), IsActive = true }; db.Users.Add(u); db.SaveChanges(); return u; }
        void Link(AppUser u, Ambiente env, params string[] roles) { db.UserAmbienti.Add(new UserAmbiente { UserId = u.Id, AmbienteId = env.Id, Ruolo = ContractRoles.Store(roles) }); db.SaveChanges(); }
        AuthController As(string role, int ambiente, int userId = 1) => new(db, config) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, role), new Claim("ambienteId", ambiente.ToString()), new Claim(ClaimTypes.NameIdentifier, userId.ToString()), new Claim(ClaimTypes.Name, "tester") }, "test")) } } };
        var anna = User("cu_anna"); var luca = User("cu_luca"); var zeno = User("cu_zeno"); var both = User("cu_both"); var nobody = User("cu_nessuno"); var sup = User("cu_super", "SuperAdmin"); var supExtra = User("cu_super2"); var adminA = User("cu_adminA", "Admin");
        db.UserRoles.Add(new UserRole { UserId = supExtra.Id, Role = "SuperAdmin" }); db.SaveChanges();
        Link(anna, a, "Editor"); Link(luca, a, "Developer"); Link(zeno, b, "Editor"); Link(both, a, "Client"); Link(both, b, "Editor"); Link(adminA, a, "Admin"); Link(sup, a, "Admin"); Link(supExtra, a, "Editor");
        string[] Names(IActionResult r) => J(r).EnumerateArray().Select(x => x.GetProperty("username").GetString()!).Where(n => n.StartsWith("cu_")).OrderBy(n => n).ToArray();

        // ---- l'elenco ----
        check(Names(As("Admin", a.Id).GetUsers()).SequenceEqual(new[] { "cu_adminA", "cu_anna", "cu_both", "cu_luca" }), "un Admin del contratto A vede solo gli utenti del contratto A (anche chi e' in due contratti), senza SuperAdmin");
        check(Names(As("Admin", b.Id).GetUsers()).SequenceEqual(new[] { "cu_both", "cu_zeno" }), "un Admin del contratto B vede solo quelli del B");
        check(!Names(As("Admin", a.Id).GetUsers()).Contains("cu_zeno") && !Names(As("Admin", a.Id).GetUsers()).Contains("cu_nessuno"), "non vede gli utenti di altri contratti, ne' quelli senza nessun contratto");
        var all = Names(As("SuperAdmin", a.Id).GetUsers()); check(new[] { "cu_adminA", "cu_anna", "cu_both", "cu_luca", "cu_nessuno", "cu_super", "cu_super2", "cu_zeno" }.All(all.Contains), "il SuperAdmin vede tutti gli utenti, di tutti i contratti (e anche chi non ne ha nessuno)");
        check(Names(As("SuperAdmin", 0).GetUsers()).Length == all.Length, "il SuperAdmin li vede tutti qualunque sia il contratto attivo (anche nessuno)");
        check(!Names(As("Admin", a.Id).GetUsers()).Any(n => n is "cu_super" or "cu_super2"), "i SuperAdmin non si vedono, anche se associati al contratto (con il ruolo in tabella o come ruolo aggiuntivo)");
        check(Names(As("Admin", 0).GetUsers()).Length == 0, "un Admin senza contratto attivo non vede nessuno");
        check(As("Editor", a.Id).GetUsers() is ForbidResult && As("Client", a.Id).GetUsers() is ForbidResult, "chi non e' Admin non vede l'elenco (come prima)");

        // ---- cosa contiene la riga: il ruolo e' uno solo e ben formato ----
        var listed = J(As("Admin", a.Id).GetUsers()).EnumerateArray().First(x => x.GetProperty("username").GetString() == "cu_anna");
        check(listed.TryGetProperty("roles", out _) && listed.TryGetProperty("hasAiKey", out _) && !listed.TryGetProperty("aiApiKey", out _), "la riga ha ruoli e se c'e' una chiave AI, ma non la chiave stessa");

        // ---- le azioni valgono solo sul proprio perimetro ----
        var adminA1 = As("Admin", a.Id);
        check(adminA1.UpdateUser(anna.Id, new UpdateUserRequest(null, "Anna Rossi", null, null)) is OkObjectResult && db.Users.AsNoTracking().Single(u => u.Id == anna.Id).FullName == "Anna Rossi", "l'Admin modifica un utente del suo contratto");
        check(adminA1.UpdateUser(zeno.Id, new UpdateUserRequest(null, "Hackerato", null, null)) is NotFoundObjectResult && db.Users.AsNoTracking().Single(u => u.Id == zeno.Id).FullName == "cu_zeno", "non modifica un utente di un altro contratto: per lui non esiste (404) e non cambia nulla");
        check(adminA1.UpdateUser(sup.Id, new UpdateUserRequest(null, "Hackerato", null, null)) is NotFoundObjectResult && db.Users.AsNoTracking().Single(u => u.Id == sup.Id).FullName == "cu_super", "e non modifica un SuperAdmin, anche se associato al suo contratto");
        check(adminA1.ToggleUser(zeno.Id) is NotFoundObjectResult && db.Users.AsNoTracking().Single(u => u.Id == zeno.Id).IsActive, "non disattiva un utente di un altro contratto");
        check(adminA1.ToggleUser(anna.Id) is OkObjectResult && !db.Users.AsNoTracking().Single(u => u.Id == anna.Id).IsActive, "disattiva uno del suo contratto"); adminA1.ToggleUser(anna.Id);
        check(adminA1.ToggleEmailUser(zeno.Id) is NotFoundObjectResult && adminA1.ToggleAiKey(zeno.Id) is NotFoundObjectResult, "ne' l'invio e-mail ne' la chiave AI di un altro contratto");
        check(adminA1.UpdateUserRole(zeno.Id, new UpdateRoleRequest("Admin")) is NotFoundObjectResult && db.Users.AsNoTracking().Single(u => u.Id == zeno.Id).Role == "Editor", "non cambia il ruolo di un utente di un altro contratto");
        check(adminA1.UpdateUserRole(anna.Id, new UpdateRoleRequest("Developer")) is OkObjectResult && db.Users.AsNoTracking().Single(u => u.Id == anna.Id).Role == "Developer", "cambia il ruolo di uno del suo contratto"); adminA1.UpdateUserRole(anna.Id, new UpdateRoleRequest("Editor"));
        check(adminA1.UpdateUserRole(anna.Id, new UpdateRoleRequest("SuperAdmin")) is ObjectResult { StatusCode: 403 } && db.Users.AsNoTracking().Single(u => u.Id == anna.Id).Role == "Editor", "un Admin non puo' fare SuperAdmin nessuno");
        check(adminA1.SetUserRolesEndpoint(anna.Id, new SetRolesRequest(new List<string> { "SuperAdmin" })) is ObjectResult { StatusCode: 403 } && !db.UserRoles.AsNoTracking().Any(r => r.UserId == anna.Id && r.Role == "SuperAdmin"), "ne' dare il ruolo aggiuntivo SuperAdmin");
        check(adminA1.SetUserRolesEndpoint(zeno.Id, new SetRolesRequest(new List<string> { "Developer" })) is NotFoundObjectResult && adminA1.GetUserRolesEndpoint(zeno.Id) is NotFoundObjectResult, "ne' leggere o cambiare i ruoli di un altro contratto");
        check((await adminA1.ResetUserPassword(zeno.Id, new ResetPasswordRequest("Nuova1234!"))) is NotFoundResult && BCrypt.Net.BCrypt.Verify("Password1!", db.Users.AsNoTracking().Single(u => u.Id == zeno.Id).PasswordHash), "non reimposta la password di un altro contratto");
        check((await adminA1.ResetUserPassword(sup.Id, new ResetPasswordRequest("Nuova1234!"))) is NotFoundResult && BCrypt.Net.BCrypt.Verify("Password1!", db.Users.AsNoTracking().Single(u => u.Id == sup.Id).PasswordHash), "e soprattutto non quella di un SuperAdmin");
        check((await adminA1.ResetUserPassword(luca.Id, new ResetPasswordRequest("Nuova1234!"))) is OkObjectResult && BCrypt.Net.BCrypt.Verify("Nuova1234!", db.Users.AsNoTracking().Single(u => u.Id == luca.Id).PasswordHash), "reimposta quella di uno del suo contratto");
        check(adminA1.GetUserAccessLog(zeno.Id) is NotFoundObjectResult && adminA1.GetUserAccessLog(luca.Id) is OkObjectResult, "il registro accessi vale solo per gli utenti del suo contratto");
        check(adminA1.DeleteUser(zeno.Id) is NotFoundObjectResult && db.Users.AsNoTracking().Any(u => u.Id == zeno.Id), "non elimina un utente di un altro contratto");
        check(adminA1.DeleteUser(sup.Id) is NotFoundObjectResult && db.Users.AsNoTracking().Any(u => u.Id == sup.Id), "e non elimina un SuperAdmin");
        check(adminA1.DeleteUser(luca.Id) is OkObjectResult && !db.Users.AsNoTracking().Any(u => u.Id == luca.Id), "elimina uno del suo contratto");

        // ---- il SuperAdmin puo' tutto, ovunque ----
        var root = As("SuperAdmin", a.Id);
        check(root.UpdateUser(zeno.Id, new UpdateUserRequest(null, "Zeno Neri", null, null)) is OkObjectResult && db.Users.AsNoTracking().Single(u => u.Id == zeno.Id).FullName == "Zeno Neri", "il SuperAdmin modifica anche chi e' di un altro contratto");
        check(root.UpdateUserRole(zeno.Id, new UpdateRoleRequest("SuperAdmin")) is OkObjectResult, "e puo' dare il ruolo SuperAdmin"); root.UpdateUserRole(zeno.Id, new UpdateRoleRequest("Editor"));
        check(root.ToggleUser(nobody.Id) is OkObjectResult, "e gestisce anche chi non ha nessun contratto"); root.ToggleUser(nobody.Id);

        // ---- creare un utente ----
        var created = J(As("Admin", b.Id).CreateUser(new CreateUserRequest("cu_nuovo", "Nuovo Utente", "n@x.it", "Password1!", "Editor"))); var nuovo = db.Users.AsNoTracking().Single(u => u.Username == "cu_nuovo");
        check(db.UserAmbienti.AsNoTracking().Where(x => x.UserId == nuovo.Id && x.AmbienteId == b.Id).AsEnumerable().Any(x => ContractRoles.Read(x.Ruolo).SequenceEqual(new[] { "Editor" })), "l'utente creato da un Admin e' subito associato al suo contratto, con il ruolo scelto");
        check(!db.UserAmbienti.AsNoTracking().Any(x => x.UserId == nuovo.Id && x.AmbienteId != b.Id), "e a nessun altro");
        check(Names(As("Admin", b.Id).GetUsers()).Contains("cu_nuovo") && !Names(As("Admin", a.Id).GetUsers()).Contains("cu_nuovo"), "lo vede subito nel suo elenco e non nell'altro");
        check(As("Admin", b.Id).CreateUser(new CreateUserRequest("cu_super3", "Super Tre", "s@x.it", "Password1!", "SuperAdmin")) is ObjectResult { StatusCode: 403 } && !db.Users.AsNoTracking().Any(u => u.Username == "cu_super3"), "un Admin non crea un SuperAdmin");
        check(As("Admin", 0).CreateUser(new CreateUserRequest("cu_orfano", "Orfano", "o@x.it", "Password1!", "Editor")) is BadRequestObjectResult && !db.Users.AsNoTracking().Any(u => u.Username == "cu_orfano"), "senza contratto attivo un Admin non crea utenti (non saprebbe dove metterli): niente utenti orfani");
        As("SuperAdmin", a.Id).CreateUser(new CreateUserRequest("cu_dalsuper", "Dal Super", "d@x.it", "Password1!", "Editor"));
        check(db.Users.AsNoTracking().Any(u => u.Username == "cu_dalsuper") && !db.UserAmbienti.AsNoTracking().Any(x => x.UserId == db.Users.First(u => u.Username == "cu_dalsuper").Id), "il SuperAdmin crea un utente senza associarlo a nessun contratto (lo associa dove vuole)");
        check(As("Admin", b.Id).CreateUser(new CreateUserRequest("cu_nuovo", "Doppio", "x@x.it", "Password1!", "Editor")) is BadRequestObjectResult, "un username gia' esistente e' rifiutato (anche se di un altro contratto)");

        // ---- il ruolo mostrato: il piu' alto, non il primo salvato ----
        check(ContractUsers.TopRole(new[] { "Editor", "Admin" }) == "Admin" && ContractUsers.TopRole(new[] { "Client", "Editor", "Developer" }) == "Developer" && ContractUsers.TopRole(new[] { "Bid Manager", "Client" }) == "Bid Manager" && ContractUsers.TopRole(Array.Empty<string>()) == "" && ContractUsers.TopRole(new[] { "Boh" }) == "Boh", "il ruolo mostrato e' il piu' alto: Editor+Admin = Admin");
        check(ContractUsers.ByPower(new[] { "Client", "Admin", "Editor", "Admin" }).SequenceEqual(new[] { "Admin", "Editor", "Client" }), "i ruoli sono in ordine di potere e senza ripetizioni");
        var mixed = User("cu_misto", "Admin"); Link(mixed, a, "Editor", "Admin");
        var login = J(As("Admin", a.Id).Login(new LoginRequest("cu_misto", "Password1!")));
        check(login.GetProperty("role").GetString() == "Admin" && login.GetProperty("roles").EnumerateArray().Select(x => x.GetString()).SequenceEqual(new[] { "Admin", "Editor" }), "al login un Admin che nel contratto ha salvato «Editor, Admin» vede «Admin» (prima vedeva «Editor»)");
        var switched = J(As("Admin", a.Id, mixed.Id).SwitchAmbiente(new SwitchAmbienteRequest(a.Id)));
        check(switched.GetProperty("role").GetString() == "Admin" && switched.GetProperty("roles").EnumerateArray().Select(x => x.GetString()).First() == "Admin", "anche cambiando contratto il ruolo mostrato e' il piu' alto");
        // il rinnovo del token (succede da solo in sessione): l'Admin deve restare «Admin», non tornare «Editor»
        var mixedUser = db.Users.Single(u => u.Username == "cu_misto"); mixedUser.RefreshToken = "refresh-misto"; mixedUser.RefreshTokenExpiry = DateTime.UtcNow.AddDays(1); db.SaveChanges();
        var tokenOfA = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().WriteToken(new System.IdentityModel.Tokens.Jwt.JwtSecurityToken(claims: new[] { new Claim("ambienteId", a.Id.ToString()) }));
        var refreshed = J(As("Admin", a.Id).Refresh(new RefreshRequest("refresh-misto", tokenOfA)));
        check(refreshed.GetProperty("role").GetString() == "Admin" && refreshed.GetProperty("roles").EnumerateArray().Select(x => x.GetString()).First() == "Admin" && refreshed.GetProperty("ambienteId").GetInt32() == a.Id, "anche dopo il rinnovo del token il ruolo mostrato e' «Admin» (e il contratto resta quello)");
        check(ContractUsers.IsSuperAdmin(db, sup.Id) && ContractUsers.IsSuperAdmin(db, supExtra.Id) && !ContractUsers.IsSuperAdmin(db, anna.Id), "SuperAdmin riconosciuto sia dal ruolo dell'account sia da un ruolo aggiuntivo");
    }
}
