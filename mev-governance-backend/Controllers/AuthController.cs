using MevGovernanceBackend.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;

namespace MevGovernanceBackend.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly IConfiguration _config;

    public AuthController(AppDbContext db, IConfiguration config)
    {
        _db = db;
        _config = config;
    }

    // ============================================================
    // LOGIN
    // ============================================================
    [HttpPost("login")]
    [AllowAnonymous]
    public IActionResult Login([FromBody] LoginRequest request)
    {
        var user = _db.Users.FirstOrDefault(u =>
            u.Username == request.Username && u.IsActive);

        if (user == null || !BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
            return Unauthorized("Credenziali non valide");

        user.LastLogin = DateTime.UtcNow;
        user.LastLogout = null;

        _db.UserAccessLogs.Add(new UserAccessLog
        {
            UserId = user.Id,
            Username = user.Username,
            FullName = user.FullName,
            Role = user.Role,
            LoginAt = DateTime.UtcNow,
        });

        // Recupera gli ambienti accessibili all'utente
        var ambienti = GetAmbientiForUser(user);
        var defaultAmbienteId = ambienti.FirstOrDefault()?.Id ?? 0;

        var roles = ContractRoles.ForUser(_db, user, defaultAmbienteId);
        var token = GenerateToken(user, defaultAmbienteId, roles);

        var refreshToken = GenerateRefreshToken();
        user.RefreshToken = refreshToken;
        user.RefreshTokenExpiry = DateTime.UtcNow.AddDays(7);

        _db.SaveChanges();

        // Leggi Theme via query raw (colonna NotMapped, aggiunta via ALTER TABLE al boot)
        string userTheme = "light";
        try {
            var conn = _db.Database.GetDbConnection();
            if (conn.State != System.Data.ConnectionState.Open) conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = $"SELECT \"Theme\" FROM \"{_db.Model.FindEntityType(typeof(AppUser))!.GetSchema()}\".\"Users\" WHERE \"Id\" = @id";
            var p = cmd.CreateParameter(); p.ParameterName = "@id"; p.Value = user.Id; cmd.Parameters.Add(p);
            var raw = cmd.ExecuteScalar();
            if (raw != null && raw != DBNull.Value) userTheme = raw.ToString()!;
        } catch { /* colonna non ancora presente: default light */ }

        return Ok(new
        {
            id = user.Id,
            token,
            refreshToken,
            username = user.Username,
            fullName = user.FullName,
            gender = user.Gender,
            role = ContractUsers.TopRole(roles),
            roles = ContractUsers.ByPower(roles),
            ambienti,
            ambienteId = defaultAmbienteId,
            theme = userTheme
        });
    }

    // ============================================================
    // GET /api/auth/my-ambienti
    // ============================================================
    [HttpGet("my-ambienti")]
    [Authorize]
    public IActionResult GetMyAmbienti()
    {
        var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
        var user = _db.Users.FirstOrDefault(u => u.Id == userId);
        if (user == null) return Unauthorized();

        return Ok(GetAmbientiForUser(user));
    }

    // ============================================================
    // POST /api/auth/switch-ambiente
    // Genera un nuovo token con un ambienteId diverso
    // ============================================================
    [HttpPost("switch-ambiente")]
    [Authorize]
    public IActionResult SwitchAmbiente([FromBody] SwitchAmbienteRequest request)
    {
        var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
        var user = _db.Users.FirstOrDefault(u => u.Id == userId);
        if (user == null) return Unauthorized();

        var ambienti = GetAmbientiForUser(user);
        if (!ambienti.Any(a => a.Id == request.AmbienteId))
            return Forbid();

        var newToken = GenerateToken(user, request.AmbienteId, GetUserRoles(user.Id));
        var roles = ContractRoles.ForUser(_db, user, request.AmbienteId);
        return Ok(new { token = newToken, ambienteId = request.AmbienteId, roles = ContractUsers.ByPower(roles), role = ContractUsers.TopRole(roles) });
    }

    // Helper: restituisce gli ambienti visibili all'utente
    private List<AmbienteDto> GetAmbientiForUser(AppUser user)
    {
        // SuperAdmin vede tutti gli ambienti attivi
        if (user.Role == "SuperAdmin" || GetUserRoles(user.Id).Contains("SuperAdmin"))
        {
            return _db.Ambienti
                .Where(a => a.IsActive)
                .OrderBy(a => a.CodiceContratto)
                .Select(a => new AmbienteDto(a.Id, a.CodiceContratto, a.Descrizione))
                .ToList();
        }

        // Gli altri vedono solo gli ambienti a cui sono associati
        return (from ua in _db.UserAmbienti
                join a in _db.Ambienti on ua.AmbienteId equals a.Id
                where ua.UserId == user.Id && a.IsActive
                orderby a.CodiceContratto
                select new AmbienteDto(a.Id, a.CodiceContratto, a.Descrizione))
               .ToList();
    }

    // ============================================================
    // REFRESH TOKEN
    // ============================================================
    [HttpPost("refresh")]
    [AllowAnonymous]
    public IActionResult Refresh([FromBody] RefreshRequest request)
    {
        var user = _db.Users.FirstOrDefault(u =>
            u.RefreshToken == request.RefreshToken);

        if (user == null || user.RefreshTokenExpiry == null || user.RefreshTokenExpiry < DateTime.UtcNow)
            return Unauthorized("Refresh token non valido");

        // Preserva l'ambienteId corrente dal vecchio token (se presente)
        var currentAmbienteId = 0;
        if (request.CurrentToken != null)
        {
            try
            {
                var handler = new JwtSecurityTokenHandler();
                var jwt = handler.ReadJwtToken(request.CurrentToken);
                var claim = jwt.Claims.FirstOrDefault(c => c.Type == "ambienteId");
                if (claim != null) currentAmbienteId = int.Parse(claim.Value);
            }
            catch { /* ignora token malformato */ }
        }

        if (!GetAmbientiForUser(user).Any(a => a.Id == currentAmbienteId)) currentAmbienteId = 0;
        var effectiveRoles = ContractRoles.ForUser(_db, user, currentAmbienteId);
        var newJwt = GenerateToken(user, currentAmbienteId, effectiveRoles);
        var newRefresh = GenerateRefreshToken();

        user.RefreshToken = newRefresh;
        user.RefreshTokenExpiry = DateTime.UtcNow.AddDays(7);

        _db.SaveChanges();

        return Ok(new
        {
            token = newJwt,
            refreshToken = newRefresh,
            roles = ContractUsers.ByPower(effectiveRoles), role = ContractUsers.TopRole(effectiveRoles), ambienteId = currentAmbienteId
        });
    }

    // ============================================================
    // LOGOUT
    // ============================================================
    [HttpPost("logout")]
    [Authorize]
    public IActionResult Logout()
    {
        var userId = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (userId == null) return Unauthorized();

        var user = _db.Users.FirstOrDefault(u => u.Id == int.Parse(userId));
        if (user != null)
        {
            user.LastLogout = DateTime.UtcNow;
            user.RefreshToken = null;
            user.RefreshTokenExpiry = null;

            var lastLog = _db.UserAccessLogs
                .Where(l => l.UserId == user.Id && l.LogoutAt == null)
                .OrderByDescending(l => l.LoginAt)
                .FirstOrDefault();

            if (lastLog != null)
                lastLog.LogoutAt = DateTime.UtcNow;

            _db.SaveChanges();
        }

        return Ok(new { message = "Logout registrato" });
    }

    // Il contratto attivo (dal token) e se chi guarda e' SuperAdmin: da qui dipende quali utenti si vedono e si gestiscono.
    int ActiveAmbienteId => int.TryParse(User.FindFirst("ambienteId")?.Value, out var id) ? id : 0;
    bool ViewerIsSuperAdmin => User.IsInRole("SuperAdmin");
    // Un Admin vede e gestisce solo gli utenti del suo contratto (e mai i SuperAdmin); il SuperAdmin tutti. Un utente fuori dal perimetro per lui «non esiste» (404, come se non ci fosse).
    AppUser? Manageable(int id) => ContractUsers.Visible(_db, ViewerIsSuperAdmin, ActiveAmbienteId).FirstOrDefault(u => u.Id == id);

    // ============================================================
    // GET USERS (pagina Utenti ✅)
    // ============================================================
    [HttpGet("users")]
    [Authorize]
    public IActionResult GetUsers()
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();

        var users = ContractUsers.Visible(_db, ViewerIsSuperAdmin, ActiveAmbienteId)
            .OrderBy(u => u.Username)
            .Select(u => new
            {
                u.Id,
                u.Username,
                u.FullName,
                u.Email,
                u.Gender,
                u.Role,
                u.IsActive,
                u.SendEmail,
                u.LastLogin,
                u.LastLogout,
                u.AiKeyEnabled,
                u.AiApiKey
            })
            .ToList();

        var extraRoles = new List<KeyValuePair<int, string>>();
        try
        {
            extraRoles = _db.UserRoles
                .Where(ur => users.Select(u => u.Id).Contains(ur.UserId))
                .Select(ur => new KeyValuePair<int, string>(ur.UserId, ur.Role))
                .ToList();
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"[USER-ROLES] GetUsers warning: {ex.Message}");
        }

        // Leggi Theme via query raw per tutti gli utenti (NotMapped, colonna aggiunta via ALTER TABLE)
        var themes = new Dictionary<int, string>();
        try
        {
            var sch = _db.Model.FindEntityType(typeof(AppUser))!.GetSchema() ?? "dev";
            var conn = _db.Database.GetDbConnection();
            if (conn.State != System.Data.ConnectionState.Open) conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = $"SELECT \"Id\", \"Theme\" FROM \"{sch}\".\"Users\" WHERE \"Id\" = ANY(@ids)";
            var pids = cmd.CreateParameter(); pids.ParameterName = "@ids"; pids.Value = users.Select(x => x.Id).ToArray(); cmd.Parameters.Add(pids);
            using var reader = cmd.ExecuteReader();
            while (reader.Read())
            {
                int uid = reader.GetInt32(0);
                string th = reader.IsDBNull(1) ? "light" : (reader.GetString(1) ?? "light");
                themes[uid] = th;
            }
        }
        catch { /* colonna non ancora presente */ }

        var result = users.Select(u => new
        {
            u.Id,
            u.Username,
            u.FullName,
            u.Email,
            gender = u.Gender,
            u.Role,
            roles = extraRoles.Where(x => x.Key == u.Id).Select(x => x.Value).ToList(),
            u.IsActive,
            u.SendEmail,
            u.LastLogin,
            u.LastLogout,
            theme = themes.TryGetValue(u.Id, out var t) ? t : "light",
            u.AiKeyEnabled,
            hasAiKey = !string.IsNullOrEmpty(u.AiApiKey)
        }).ToList();

        return Ok(result);
    }

    // ============================================================
    // Delete USERS (pagina Utenti ✅)
    // ============================================================
    [HttpDelete("users/{id}")]
    [Authorize]
    public IActionResult DeleteUser(int id)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();

        var user = Manageable(id);

        if (user == null)
            return NotFound("Utente non trovato");

        _db.Users.Remove(user);
        _db.SaveChanges();

        return Ok(new { message = "Utente eliminato" });
    }

    // ============================================================
    // PUT /api/auth/users/{id}/role — cambia ruolo utente
    // ============================================================
    [HttpPut("users/{id}/role")]
    [Authorize]
    public IActionResult UpdateUserRole(int id, [FromBody] UpdateRoleRequest request)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();

        var validRoles = new[] { "Admin", "Editor", "SuperAdmin", "Client", "Developer", "Bid Manager" };
        if (!validRoles.Contains(request.Role))
            return BadRequest("Ruolo non valido. Valori accettati: SuperAdmin, Admin, Editor, Client, Developer, Bid Manager");

        var user = Manageable(id);
        if (user == null)
            return NotFound("Utente non trovato");
        if (request.Role == "SuperAdmin" && !ViewerIsSuperAdmin) return StatusCode(403, "Il ruolo SuperAdmin può darlo solo un SuperAdmin.");

        user.Role = request.Role;
        _db.SaveChanges();

        return Ok(new { id = user.Id, username = user.Username, role = user.Role, roles = GetUserRoles(user.Id) });
    }

    // ============================================================
    // GET /api/auth/users/{id}/roles — elenco ruoli aggiuntivi utente
    // ============================================================
    [HttpGet("users/{id}/roles")]
    [Authorize]
    public IActionResult GetUserRolesEndpoint(int id)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();

        var user = Manageable(id);
        if (user == null)
            return NotFound("Utente non trovato");

        return Ok(new { userId = user.Id, role = user.Role, roles = GetUserRoles(user.Id) });
    }

    // ============================================================
    // PUT /api/auth/users/{id}/roles — imposta ruoli aggiuntivi utente
    // Body: { "roles": ["Developer", ...] } (il ruolo primario resta in user.Role)
    // ============================================================
    [HttpPut("users/{id}/roles")]
    [Authorize]
    public IActionResult SetUserRolesEndpoint(int id, [FromBody] SetRolesRequest request)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();

        var user = Manageable(id);
        if (user == null)
            return NotFound("Utente non trovato");
        if (!ViewerIsSuperAdmin && (request.Roles ?? new List<string>()).Contains("SuperAdmin")) return StatusCode(403, "Il ruolo SuperAdmin può darlo solo un SuperAdmin.");

        var validRoles = new[] { "Admin", "Editor", "SuperAdmin", "Client", "Developer", "Bid Manager" };
        var clean = (request.Roles ?? new List<string>())
            .Where(r => !string.IsNullOrWhiteSpace(r) && r != user.Role)
            .Where(r => validRoles.Contains(r))
            .Distinct()
            .ToList();

        try
        {
            var existing = _db.UserRoles.Where(ur => ur.UserId == id).ToList();
            _db.UserRoles.RemoveRange(existing);
            foreach (var r in clean)
                _db.UserRoles.Add(new UserRole { UserId = id, Role = r });
            _db.SaveChanges();
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"[SET-USER-ROLES] Error: {ex.Message}\n{ex.InnerException?.Message}");
            return StatusCode(500, new { message = $"Errore salvataggio ruoli: {ex.Message}" });
        }

        return Ok(new { id = user.Id, username = user.Username, role = user.Role, roles = GetUserRoles(user.Id) });
    }

    [HttpPost("users")]
    [Authorize]
    public IActionResult CreateUser([FromBody] CreateUserRequest request)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();

        if (_db.Users.Any(u => u.Username == request.Username))
            return BadRequest("Username già esistente");
        if (request.Role == "SuperAdmin" && !ViewerIsSuperAdmin) return StatusCode(403, "Il ruolo SuperAdmin può darlo solo un SuperAdmin.");
        // Un Admin (non SuperAdmin) crea utenti per il SUO contratto: senza un contratto attivo non saprebbe dove metterlo (e non lo vedrebbe piu')
        if (!ViewerIsSuperAdmin && !_db.Ambienti.Any(a => a.Id == ActiveAmbienteId && a.IsActive)) return BadRequest("Non c'è un contratto attivo a cui associare il nuovo utente: scegli un contratto e riprova.");

        var user = new AppUser
        {
            Username = request.Username,
            FullName = request.FullName,
            Email = request.Email,
            Gender = request.Gender is "M" or "F" ? request.Gender : null,
            Role = request.Role,
            IsActive = true,
            SendEmail = true,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password)
        };

        using var tx = _db.Database.BeginTransaction();
        _db.Users.Add(user);
        _db.SaveChanges();
        // L'utente creato da un Admin appartiene subito al suo contratto, con il ruolo scelto: cosi' lo vede e lo gestisce. (Il SuperAdmin lo associa dove vuole.)
        if (!ViewerIsSuperAdmin && ContractRoles.Allowed.Contains(request.Role ?? ""))
            _db.UserAmbienti.Add(new UserAmbiente { UserId = user.Id, AmbienteId = ActiveAmbienteId, Ruolo = ContractRoles.Store(new[] { request.Role! }) });
        _db.SaveChanges(); tx.Commit();

        return Ok(new
        {
            user.Id,
            user.Username
        });
    }

    // PUT /api/auth/users/{id} — modifica dati utente (username, fullName, email)
    [HttpPut("users/{id}")]
    [Authorize]
    public IActionResult UpdateUser(int id, [FromBody] UpdateUserRequest request)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();

        var user = Manageable(id);
        if (user == null) return NotFound("Utente non trovato");

        if (!string.IsNullOrWhiteSpace(request.Username) && request.Username != user.Username)
        {
            if (_db.Users.Any(u => u.Username == request.Username && u.Id != id))
                return BadRequest("Username già in uso");
            user.Username = request.Username.Trim();
        }
        if (request.FullName != null) user.FullName = request.FullName.Trim();
        if (request.Email != null) user.Email = request.Email.Trim();
        if (request.Gender != null)
        {
            var gender = request.Gender.Trim().ToUpperInvariant();
            if (gender != "" && gender != "M" && gender != "F") return BadRequest("Genere non valido: usa M, F oppure lascia vuoto.");
            user.Gender = gender == "" ? null : gender;
        }

        _db.SaveChanges();
        return Ok(new { user.Id, user.Username, user.FullName, user.Email, gender = user.Gender, user.Role });
    }

    // PUT /api/auth/users/{id}/toggle — attiva/disattiva utente
    [HttpPut("users/{id}/toggle")]
    [Authorize]
    public IActionResult ToggleUser(int id)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();
        var user = Manageable(id);
        if (user == null) return NotFound("Utente non trovato");
        user.IsActive = !user.IsActive;
        _db.SaveChanges();
        return Ok(new { user.Id, user.Username, user.IsActive });
    }

    // PUT /api/auth/users/{id}/toggleemail — abilita/disabilita invio email
    [HttpPut("users/{id}/toggleemail")]
    [Authorize]
    public IActionResult ToggleEmailUser(int id)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();
        var user = Manageable(id);
        if (user == null) return NotFound("Utente non trovato");
        user.SendEmail = !user.SendEmail;
        _db.SaveChanges();
        return Ok(new { user.Id, user.Username, user.SendEmail });
    }

    // PUT /api/auth/users/{id}/theme — imposta tema UI (solo SuperAdmin)
    [HttpPut("users/{id}/theme")]
    [Authorize]
    public IActionResult SetUserTheme(int id, [FromBody] SetThemeRequest request)
    {
        if (!User.IsInRole("SuperAdmin"))
            return Forbid();
        if (_db.Users.FirstOrDefault(u => u.Id == id) == null)
            return NotFound("Utente non trovato");
        var valid = new[] { "light", "dark" };
        var newTheme = valid.Contains(request.Theme) ? request.Theme : "light";
        try
        {
            var sch = _db.Model.FindEntityType(typeof(AppUser))!.GetSchema() ?? "dev";
            var conn = _db.Database.GetDbConnection();
            if (conn.State != System.Data.ConnectionState.Open) conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = $"UPDATE \"{sch}\".\"Users\" SET \"Theme\" = @theme WHERE \"Id\" = @id";
            var p1 = cmd.CreateParameter(); p1.ParameterName = "@theme"; p1.Value = newTheme; cmd.Parameters.Add(p1);
            var p2 = cmd.CreateParameter(); p2.ParameterName = "@id";    p2.Value = id;       cmd.Parameters.Add(p2);
            cmd.ExecuteNonQuery();
        }
        catch (Exception ex)
        {
            return StatusCode(500, $"Errore aggiornamento tema: {ex.Message}");
        }
        return Ok(new { Id = id, Theme = newTheme });
    }

    // PUT /api/auth/users/{id}/toggleaikey — abilita/disabilita accesso API key (Admin+SuperAdmin)
    [HttpPut("users/{id}/toggleaikey")]
    [Authorize]
    public IActionResult ToggleAiKey(int id)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();
        var user = Manageable(id);
        if (user == null) return NotFound("Utente non trovato");
        user.AiKeyEnabled = !user.AiKeyEnabled;
        _db.SaveChanges();
        return Ok(new { user.Id, user.Username, user.AiKeyEnabled });
    }

    // ============================================================
    // PUT /api/auth/me/password — cambio password self-service
    // ============================================================
    [HttpPut("me/password")]
    [Authorize]
    public async Task<IActionResult> ChangeMyPassword([FromBody] ChangeMyPasswordRequest req)
    {
        var idClaim = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!int.TryParse(idClaim, out var userId)) return Unauthorized();

        var user = await _db.Users.FindAsync(userId);
        if (user == null) return NotFound();

        if (!BCrypt.Net.BCrypt.Verify(req.OldPassword, user.PasswordHash))
            return BadRequest(new { message = "Password attuale non corretta" });

        if (string.IsNullOrWhiteSpace(req.NewPassword) || req.NewPassword.Length < 6)
            return BadRequest(new { message = "La nuova password deve avere almeno 6 caratteri" });

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.NewPassword);
        await _db.SaveChangesAsync();
        return Ok(new { message = "Password aggiornata" });
    }

    // ============================================================
    // PUT /api/auth/users/{id}/password — reset password (Admin)
    // ============================================================
    [HttpPut("users/{id}/password")]
    [Authorize]
    public async Task<IActionResult> ResetUserPassword(int id, [FromBody] ResetPasswordRequest req)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();

        var user = Manageable(id);
        if (user == null) return NotFound();

        if (string.IsNullOrWhiteSpace(req.NewPassword) || req.NewPassword.Length < 4)
            return BadRequest(new { message = "Password troppo corta (min 4 caratteri)" });

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.NewPassword);
        await _db.SaveChangesAsync();
        return Ok(new { message = "Password aggiornata", id });
    }

    // ============================================================
    // PUT /api/auth/me/aikey — manteniamo per retrocompatibilità
    // ============================================================
    [HttpPut("me/aikey")]
    [Authorize]
    public async Task<IActionResult> SaveMyAiKey([FromBody] SaveAiKeyRequest req)
    {
        var idClaim = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!int.TryParse(idClaim, out var userId)) return Unauthorized();
        var user = await _db.Users.FindAsync(userId);
        if (user == null) return NotFound();
        user.AiApiKey = string.IsNullOrWhiteSpace(req.ApiKey) ? null : req.ApiKey.Trim();
        await _db.SaveChangesAsync();
        return Ok(new { message = "API key aggiornata", hasKey = user.AiApiKey != null });
    }

    // ============================================================
    // PUT /api/auth/me/aisettings — salva configurazione AI completa
    // ============================================================
    [HttpPut("me/aisettings")]
    [Authorize]
    public async Task<IActionResult> SaveMyAiSettings([FromBody] SaveAiSettingsRequest req)
    {
        var idClaim = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!int.TryParse(idClaim, out var userId)) return Unauthorized();
        var user = await _db.Users.FindAsync(userId);
        if (user == null) return NotFound();

        if (req.ApiKey  != null) user.AiApiKey   = string.IsNullOrWhiteSpace(req.ApiKey)   ? null : req.ApiKey.Trim();
        if (req.Endpoint != null) user.AiEndpoint = string.IsNullOrWhiteSpace(req.Endpoint) ? null : req.Endpoint.Trim();
        if (req.Model    != null) user.AiModel    = string.IsNullOrWhiteSpace(req.Model)    ? null : req.Model.Trim();
        if (req.Style    != null) user.AiStyle    = string.IsNullOrWhiteSpace(req.Style)    ? null : req.Style.Trim();
        if (req.AuthMode != null) user.AiAuthMode = string.IsNullOrWhiteSpace(req.AuthMode) ? null : req.AuthMode.Trim();

        await _db.SaveChangesAsync();
        return Ok(new {
            message   = "Configurazione AI aggiornata",
            hasKey    = user.AiApiKey   != null,
            endpoint  = user.AiEndpoint,
            model     = user.AiModel,
            style     = user.AiStyle,
            authMode  = user.AiAuthMode
        });
    }

    // ============================================================
     // GET /api/auth/me — profilo self (include configurazione AI)
     // ============================================================
     [HttpGet("me")]
     [Authorize]
     public async Task<IActionResult> GetMe()
     {
         var idClaim = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
         if (!int.TryParse(idClaim, out var userId)) return Unauthorized();
         var user = await _db.Users.FindAsync(userId);
         if (user == null) return NotFound();

         // Leggi Theme via query raw (NotMapped)
         string theme = "light";
         try {
             var sch = _db.Model.FindEntityType(typeof(AppUser))!.GetSchema() ?? "dev";
             var conn = _db.Database.GetDbConnection();
             if (conn.State != System.Data.ConnectionState.Open) conn.Open();
             using var cmd = conn.CreateCommand();
             cmd.CommandText = $"SELECT \"Theme\" FROM \"{sch}\".\"Users\" WHERE \"Id\" = @id";
             var p = cmd.CreateParameter(); p.ParameterName = "@id"; p.Value = userId; cmd.Parameters.Add(p);
             var raw = cmd.ExecuteScalar();
             if (raw != null && raw != DBNull.Value) theme = raw.ToString()!;
         } catch { /* colonna non ancora presente */ }

         return Ok(new {
             user.Id, user.Username, user.FullName, user.Email, user.Role, gender = user.Gender,
             hasAiKey      = !string.IsNullOrEmpty(user.AiApiKey),
             aiKeyEnabled  = user.AiKeyEnabled,
             aiEndpoint    = user.AiEndpoint,
             aiModel       = user.AiModel,
             aiStyle       = user.AiStyle,
             aiAuthMode    = user.AiAuthMode,
             theme
         });
     }

     // PUT /api/auth/me/theme — imposta il proprio tema UI (self-service)
     [HttpPut("me/theme")]
     [Authorize]
     public IActionResult SetMyTheme([FromBody] SetThemeRequest request)
     {
         var idClaim = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
         if (!int.TryParse(idClaim, out var userId)) return Unauthorized();
         var valid = new[] { "light", "dark" };
         var newTheme = valid.Contains(request.Theme) ? request.Theme : "light";
         try
         {
             var sch = _db.Model.FindEntityType(typeof(AppUser))!.GetSchema() ?? "dev";
             var conn = _db.Database.GetDbConnection();
             if (conn.State != System.Data.ConnectionState.Open) conn.Open();
             using var cmd = conn.CreateCommand();
             cmd.CommandText = $"UPDATE \"{sch}\".\"Users\" SET \"Theme\" = @theme WHERE \"Id\" = @id";
             var p1 = cmd.CreateParameter(); p1.ParameterName = "@theme"; p1.Value = newTheme; cmd.Parameters.Add(p1);
             var p2 = cmd.CreateParameter(); p2.ParameterName = "@id";    p2.Value = userId;   cmd.Parameters.Add(p2);
             cmd.ExecuteNonQuery();
         }
         catch (Exception ex)
         {
             return StatusCode(500, $"Errore aggiornamento tema: {ex.Message}");
         }
         return Ok(new { theme = newTheme });
     }

    // ============================================================
    // EDITOR LOGINS
    // ============================================================
    [HttpGet("editor-logins")]
    [Authorize]
    public IActionResult GetEditorLogins([FromQuery] DateTime? since)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();

        var query = _db.Users
            .Where(u => u.Role == "Editor" && u.LastLogin != null);

        if (since.HasValue)
            query = query.Where(u => u.LastLogin > since.Value);

        var result = query
            .Select(u => new
            {
                u.Id,
                u.Username,
                u.FullName,
                u.LastLogin,
                u.LastLogout
            })
            .ToList();

        return Ok(result);
    }

    // ============================================================
    // ACCESS LOG UTENTE (storico login/logout)
    // ============================================================
    [HttpGet("users/{id}/access-log")]
    [Authorize]
    public IActionResult GetUserAccessLog(int id)
    {
        if (!User.IsInRole("Admin") && !User.IsInRole("SuperAdmin"))
            return Forbid();

        if (Manageable(id) == null) return NotFound("Utente non trovato");
        var logs = _db.UserAccessLogs
            .Where(l => l.UserId == id)
            .OrderByDescending(l => l.LoginAt)
            .Select(l => new
            {
                l.Id,
                l.LoginAt,
                l.LogoutAt,
            })
            .ToList();

        return Ok(logs);
    }

    // ============================================================
    // GENERATE JWT
    // ============================================================
    private string GenerateToken(AppUser user, int ambienteId = 0, IEnumerable<string>? extraRoles = null)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_config["Jwt:Key"]!));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var expires = DateTime.UtcNow.AddMinutes(60);

        var claims = new List<Claim>
        {
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Name, user.Username),
            new Claim("fullName", user.FullName),
            new Claim("ambienteId", ambienteId.ToString())
        };
        if (user.Gender is "M" or "F") claims.Add(new Claim("gender", user.Gender));

        // Roles come from the selected contract. The account role contributes only "Client" (see ContractRoles.TokenRoles):
        // the per-app permission matrix needs it, and it grants no powers. Admin/Developer/Editor/Bid Manager never come from the account.
        foreach (var role in ContractRoles.TokenRoles(ContractRoles.ForUser(_db, user, ambienteId), user.Role))
            claims.Add(new Claim(ClaimTypes.Role, role));

        var token = new JwtSecurityToken(
            issuer: _config["Jwt:Issuer"],
            audience: _config["Jwt:Audience"],
            claims: claims,
            expires: expires,
            signingCredentials: creds
        );

        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    // ============================================================
    // RUOLI MULTIPLI
    // Restituisce i ruoli aggiuntivi dell'utente (escluso il primario user.Role)
    // La tabella UserRoles permette di associare più ruoli a un utente.
    // ============================================================
    private List<string> GetUserRoles(int userId)
    {
        // Best-effort: se la tabella UserRoles non esiste ancora (primo deploy)
        // o il DB non la supporta, il login NON deve fallire → lista vuota.
        try
        {
            return _db.UserRoles
                .Where(ur => ur.UserId == userId && !string.IsNullOrEmpty(ur.Role))
                .Select(ur => ur.Role)
                .Distinct()
                .ToList();
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"[USER-ROLES] Warning: {ex.Message}");
            return new List<string>();
        }
    }

    // ============================================================
    // GENERATE REFRESH TOKEN
    // ============================================================
    private string GenerateRefreshToken()
    {
        return Convert.ToBase64String(Guid.NewGuid().ToByteArray());
    }
}

// ============================================================
// EMERGENCY RESET — ripristina password admin
// Protetto da chiave segreta, da rimuovere dopo l'uso
// ============================================================
[ApiController]
[Route("api/auth")]
public class EmergencyController : ControllerBase
{
    private readonly AppDbContext _db;
    private const string EmergencyKey = "MEV-RESET-2025-Capgemini";

    public EmergencyController(AppDbContext db) { _db = db; }

    /// <summary>
    /// Esegue ALTER TABLE DDL di emergenza per aggiungere colonne mancanti senza usare EF.
    /// Utile quando il modello EF è stato aggiornato ma il DB non ha ancora le nuove colonne.
    /// </summary>
    [HttpPost("emergency-ddl")]
    [AllowAnonymous]
    public async Task<IActionResult> EmergencyDdl([FromBody] EmergencyResetRequest req)
    {
        if (req.Key != EmergencyKey)
            return Unauthorized(new { message = "Chiave non valida" });

        var schema = (Environment.GetEnvironmentVariable("DB_SCHEMA") ?? "public").Trim().ToLower();
        var sch = System.Text.RegularExpressions.Regex.IsMatch(schema, @"^[a-zA-Z0-9_]+$") ? schema : "public";

        var conn = _db.Database.GetDbConnection();
        await conn.OpenAsync();
        try
        {
            using var cmd = conn.CreateCommand();
            cmd.CommandText = $@"
                ALTER TABLE ""{sch}"".""Users"" ADD COLUMN IF NOT EXISTS ""AiApiKey""   TEXT NULL;
                ALTER TABLE ""{sch}"".""Users"" ADD COLUMN IF NOT EXISTS ""AiEndpoint"" TEXT NULL;
                ALTER TABLE ""{sch}"".""Users"" ADD COLUMN IF NOT EXISTS ""AiModel""    TEXT NULL;
                ALTER TABLE ""{sch}"".""Users"" ADD COLUMN IF NOT EXISTS ""AiStyle""    TEXT NULL;
                ALTER TABLE ""{sch}"".""Users"" ADD COLUMN IF NOT EXISTS ""AiAuthMode"" TEXT NULL;
            ";
            await cmd.ExecuteNonQueryAsync();
            return Ok(new { message = $"ALTER TABLE eseguita su schema '{sch}'.Users.AiApiKey — OK" });
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { message = ex.Message });
        }
        finally
        {
            await conn.CloseAsync();
        }
    }

    [HttpPost("emergency-reset")]
    [AllowAnonymous]
    public async Task<IActionResult> EmergencyReset([FromBody] EmergencyResetRequest req)
    {
        if (req.Key != EmergencyKey)
            return Unauthorized(new { message = "Chiave non valida" });

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Username == "MSTEFANE");
        if (user == null)
        {
            // Crea utente se non esiste
            user = new AppUser
            {
                Username     = "MSTEFANE",
                FullName     = "Mauro Stefanelli",
                Email        = "mauro.stefanelli@capgemini.com",
                Role         = "Admin",
                IsActive     = true,
                SendEmail    = false,
            };
            _db.Users.Add(user);
        }
        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.NewPassword);
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Password aggiornata per {user.Username}" });
    }
}

public record EmergencyResetRequest(string Key, string NewPassword);


public record CreateUserRequest(
    string Username,
    string FullName,
    string Email,
    string Password,
    string Role,
    string? Gender = null
);

// ============================================================
// DTO
// ============================================================
public record LoginRequest(string Username, string Password);
public record RefreshRequest(string RefreshToken, string? CurrentToken = null);
public record UpdateRoleRequest(string Role);
public record SetRolesRequest(List<string> Roles);
public record SwitchAmbienteRequest(int AmbienteId);
public record ChangeMyPasswordRequest(string OldPassword, string NewPassword);
public record ResetPasswordRequest(string NewPassword);
public record SaveAiKeyRequest(string? ApiKey);
public record SaveAiSettingsRequest(string? ApiKey, string? Endpoint, string? Model, string? Style, string? AuthMode);
public record AmbienteDto(int Id, string CodiceContratto, string Descrizione);
public record UpdateUserRequest(string? Username, string? FullName, string? Email, string? Gender = null);
public record SetThemeRequest(string Theme);