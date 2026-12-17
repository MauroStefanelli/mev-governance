using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;

namespace MevGovernanceBackend.Controllers;

[ApiController]
[Route("api/team")]
[Authorize]
public class TeamController : BaseController
{
    private readonly AppDbContext _db;

    public TeamController(AppDbContext db)
    {
        _db = db;
    }

    // ── GET /api/team ─────────────────────────────────────────────────────────
    // L'anagrafica completa (costi, grade, CDC, e-mail, note) la leggono solo Admin e SuperAdmin. Chiunque altro nel contratto riceve il minimo che serve a
    // «Gestione Presenze»: chi c'e' (id, nome, ambito) e da quando a quando e' in servizio. Prima la riceveva intera chiunque fosse autenticato.
    [HttpGet]
    public IActionResult GetAll()
    {
        var ambienteId = GetAmbienteId();
        var items = _db.TeamMembers
            .Where(t => t.AmbienteId == ambienteId)
            .OrderBy(t => t.Risorsa)
            .ToList();
        if (User.IsInRole("Admin") || User.IsInRole("SuperAdmin")) return Ok(items);
        return Ok(items.Select(t => new { t.Id, t.AmbienteId, t.Risorsa, t.Ambito, t.DataIngresso, t.DataUscita }));
    }

    // ── POST /api/team ────────────────────────────────────────────────────────
    [HttpPost]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult Create([FromBody] TeamMemberRequest req)
    {
        var ambienteId = GetAmbienteId();
        var item = MapFromRequest(req, ambienteId);
        _db.TeamMembers.Add(item);
        _db.SaveChanges();
        return CreatedAtAction(nameof(GetAll), new { }, item);
    }

    // ── PUT /api/team/{id} ────────────────────────────────────────────────────
    [HttpPut("{id}")]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult Update(int id, [FromBody] TeamMemberRequest req)
    {
        var ambienteId = GetAmbienteId();
        var item = _db.TeamMembers.FirstOrDefault(t => t.Id == id && t.AmbienteId == ambienteId);
        if (item == null) return NotFound();

        item.Risorsa          = req.Risorsa ?? "";
        item.Ambito           = req.Ambito;
        item.Specialita       = req.Specialita;
        item.PosteApplication = req.PosteApplication;
        item.Note             = req.Note;
        item.RisorsaGrade     = req.RisorsaGrade;
        item.Grade            = req.Grade;
        item.Cdc              = req.Cdc;
        item.Practice         = req.Practice;
        item.Adrc             = req.Adrc;
        item.Cor              = req.Cor;
        item.CorpId           = req.CorpId;
        item.Email            = StoredEmail(req.Email);
        item.DataIngresso     = req.DataIngresso;
        item.DataUscita       = req.DataUscita;
        item.PercImpegno      = req.PercImpegno ?? 100;
        if (req.Extra != null) item.Extra = TeamMember.CleanExtra(req.Extra);       // senza «Extra» nella richiesta i dati del file restano com'erano

        _db.SaveChanges();
        return Ok(item);
    }

    // ── DELETE /api/team/{id} ─────────────────────────────────────────────────
    [HttpDelete("{id}")]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult Delete(int id)
    {
        var ambienteId = GetAmbienteId();
        var item = _db.TeamMembers.FirstOrDefault(t => t.Id == id && t.AmbienteId == ambienteId);
        if (item == null) return NotFound();
        _db.TeamAbsences.RemoveRange(_db.TeamAbsences.Where(a => a.AmbienteId == ambienteId && a.TeamMemberId == id));   // le sue ferie non restano orfane
        _db.TeamEfforts.RemoveRange(_db.TeamEfforts.Where(e => e.AmbienteId == ambienteId && e.TeamMemberId == id));      // e le sue giornate
        _db.TeamMembers.Remove(item);
        _db.SaveChanges();
        return NoContent();
    }

    // ── POST /api/team/import ─────────────────────────────────────────────────
    [HttpPost("import")]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult Import([FromBody] List<TeamMemberRequest> rows)
    {
        var ambienteId = GetAmbienteId();
        var existing = _db.TeamMembers.Where(t => t.AmbienteId == ambienteId).ToList();
        // Chi c'era e c'e' ancora (stesso nome) resta LA STESSA riga, con lo stesso Id: cosi' le sue ferie e i suoi permessi non si perdono.
        var byName = new Dictionary<string, Queue<TeamMember>>();
        foreach (var member in existing) { var key = Services.AbsenceCalendar.NameKey(member.Risorsa); if (!byName.TryGetValue(key, out var queue)) byName[key] = queue = new Queue<TeamMember>(); queue.Enqueue(member); }
        var kept = new HashSet<int>();
        foreach (var req in rows)
        {
            var fresh = MapFromRequest(req, ambienteId);
            if (byName.TryGetValue(Services.AbsenceCalendar.NameKey(fresh.Risorsa), out var queue) && queue.Count > 0)
            {
                var current = queue.Dequeue(); kept.Add(current.Id);
                fresh.Id = current.Id; if (req.Extra == null) fresh.ExtraJson = current.ExtraJson; _db.Entry(current).CurrentValues.SetValues(fresh);
            }
            else _db.TeamMembers.Add(fresh);
        }
        var gone = existing.Where(m => !kept.Contains(m.Id)).ToList();
        var goneIds = gone.Select(m => m.Id).ToList();
        _db.TeamAbsences.RemoveRange(_db.TeamAbsences.Where(a => a.AmbienteId == ambienteId && goneIds.Contains(a.TeamMemberId)));
        _db.TeamEfforts.RemoveRange(_db.TeamEfforts.Where(e => e.AmbienteId == ambienteId && goneIds.Contains(e.TeamMemberId)));
        _db.TeamMembers.RemoveRange(gone);

        _db.SaveChanges();
        return Ok(new { imported = rows.Count, kept = kept.Count, removed = gone.Count });
    }

    // ── POST /api/team/import-cost ────────────────────────────────────────────
    // Foglio «Costo Team»: risorse (ambito, grade, COR, e-mail) e giornate impegnate per mese. NON toglie nessuno: chi c'e' si aggiorna, chi manca si aggiunge.
    // Le giornate del file sostituiscono quelle gia' salvate degli stessi mesi per le risorse del file; i mesi che il file non ha restano come sono.
    public record CostImportRequest(List<CostRow>? Rows);
    class CalendarCounters { public int Added, Removed, Months; }

    [HttpPost("import-cost")]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult ImportCost([FromBody] CostImportRequest request)
    {
        var ambienteId = GetAmbienteId();
        var rows = request?.Rows ?? new List<CostRow>();
        if (rows.Count == 0) return BadRequest(new { message = "Il file non contiene nessuna risorsa." });
        var existing = _db.TeamMembers.Where(t => t.AmbienteId == ambienteId).ToList();
        var plan = Services.TeamCostImport.Plan(rows, existing, ambienteId);
        var calendar = new CalendarCounters();
        using var tx = _db.Database.BeginTransaction();
        foreach (var (member, _, isNew, _) in plan.Members.Where(m => m.IsNew).DistinctBy(m => m.Member)) if (member.Id == 0) _db.TeamMembers.Add(member);
        _db.SaveChanges();   // gli Id delle risorse nuove servono alle giornate
        var members = plan.Efforts.Select(e => e.Member.Id).Distinct().ToList();
        var saved = _db.TeamEfforts.Where(e => e.AmbienteId == ambienteId && members.Contains(e.TeamMemberId)).ToList();
        var months = plan.Efforts.Select(e => e.Month).Distinct().ToList();
        // I giorni gia' occupati (ferie e permessi veri, e le X di una volta) per mese e risorsa: si leggono una volta sola
        var from = months.Count == 0 ? default : months.Min(); var to = months.Count == 0 ? default : months.Max().AddMonths(1).AddDays(-1);
        var absences = months.Count == 0 ? new List<TeamAbsence>() : _db.TeamAbsences.Where(a => a.AmbienteId == ambienteId && members.Contains(a.TeamMemberId) && a.Day >= from && a.Day <= to).ToList();
        var custom = months.Count == 0 ? new List<TeamHoliday>() : _db.TeamHolidays.Where(h => h.AmbienteId == ambienteId && h.Day >= from && h.Day <= to).ToList();
        var holidays = months.Count == 0 ? new SortedDictionary<DateOnly, string>() : AbsenceCalendar.Holidays(from, to, custom);
        foreach (var (member, month, days) in plan.Efforts)
        {
            var current = saved.FirstOrDefault(e => e.TeamMemberId == member.Id && e.Month == month);
            if (days == 0) { if (current != null) { _db.TeamEfforts.Remove(current); plan.EffortsRemoved++; } }
            else if (current == null) { current = new TeamEffort { AmbienteId = ambienteId, TeamMemberId = member.Id, Month = month, Days = days }; _db.TeamEfforts.Add(current); saved.Add(current); plan.EffortsAdded++; }
            else if (current.Days != days) { current.Days = days; plan.EffortsUpdated++; }
            // Il calendario «Gestione Presenze»: si rifa SOLO se le giornate di questo mese sono nuove o cambiate rispetto all'ultima volta.
            // Cosi' rifare lo stesso import non sposta i giorni, e chi ha tolto o spostato una X a mano non se la ritrova.
            if (current != null && days > 0 && current.AppliedDays == days) continue;
            if (current == null && days == 0) continue;
            var monthEnd = month.AddMonths(1).AddDays(-1);
            var mine = absences.Where(a => a.TeamMemberId == member.Id && a.Day >= month && a.Day <= monthEnd).ToList();
            foreach (var old in mine.Where(a => a.Source == "import").ToList()) { _db.TeamAbsences.Remove(old); absences.Remove(old); calendar.Removed++; }
            if (days == 0) { if (current != null) current.AppliedDays = null; continue; }
            var busy = mine.Where(a => a.Source != "import").Select(a => a.Day).ToHashSet();
            var placed = EffortPlanner.Plan(days, month, holidays, busy, EffortPlanner.Seed(member.Id, month));
            foreach (var d in placed.Days) { var row = new TeamAbsence { AmbienteId = ambienteId, TeamMemberId = member.Id, Day = d.Day, Kind = d.Kind, Source = "import", UpdatedBy = User.Identity?.Name, UpdatedAt = DateTime.UtcNow }; _db.TeamAbsences.Add(row); absences.Add(row); }
            calendar.Added += placed.Days.Count; calendar.Months++;
            if (current != null) current.AppliedDays = days;          // le giornate DEL FILE gia' applicate (anche se il calendario ne mostra un po' meno: mezzi giorni, giorni liberi): cosi' si confrontano sempre le stesse cose
            if (placed.Missing > 0) plan.Warnings.Add($"{member.Risorsa} {month:yyyy-MM}: nel file ci sono {days:0.##} giornate ma i giorni lavorativi liberi sono solo {placed.FreeDays}: inserite {placed.Placed:0.##} nel calendario, {placed.Missing:0.##} no (gli altri giorni hanno già ferie o permessi, o non ce ne sono abbastanza).");
        }
        _db.SaveChanges(); var entryDatesSet = EntryDates.Sync(_db, ambienteId); tx.Commit();       // chi non ha Data Ingresso la riceve dal primo giorno di lavoro del calendario
        return Ok(new { entryDatesSet, created = plan.Created, updated = plan.Updated, effortsAdded = plan.EffortsAdded, effortsUpdated = plan.EffortsUpdated, effortsRemoved = plan.EffortsRemoved, calendarDaysAdded = calendar.Added, calendarDaysRemoved = calendar.Removed, calendarMonths = calendar.Months, warnings = plan.Warnings });
    }

    // ── GET /api/team/efforts ─────────────────────────────────────────────────
    // Le giornate lavorate per mese di ogni risorsa e il loro costo, calcolati dal calendario «Gestione Presenze» di questo contratto (X = 1 giornata, M e P = mezza giornata) x il COR.
    // Non e' un dato salvato: segue ogni modifica del calendario. Solo Admin e SuperAdmin (come l'anagrafica con i costi).
    [HttpGet("efforts")]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult GetEfforts()
    {
        var ambienteId = GetAmbienteId();
        var members = _db.TeamMembers.Where(t => t.AmbienteId == ambienteId).ToList();
        var absences = _db.TeamAbsences.Where(a => a.AmbienteId == ambienteId).ToList();
        if (absences.Count == 0) return Ok(new List<object>());
        var holidays = AbsenceCalendar.Holidays(absences.Min(a => a.Day), absences.Max(a => a.Day), _db.TeamHolidays.Where(h => h.AmbienteId == ambienteId).ToList());
        return Ok(WorkedDays.Compute(absences, members, holidays).Select(w => new { memberId = w.MemberId, month = w.Month, days = w.Days, cost = w.Cost }));
    }

    // ── Accesso all'app per un membro del Team ───────────────────────────────
    // «Crea l'account e associalo a questo contratto»: un solo passo, in una transazione (o ci sono l'account E l'associazione, o non c'e' niente).
    // Cosi' chi crea un membro non deve passare da «Gestione Utenti» e poi da «Gestione Contratti».
    public record GrantAccessRequest(string? Username, string? Password, string? AccountRole, string[]? ContractRoles, string? Gender = null);
    static readonly string[] AccountRoles = { "Editor", "Admin", "Client", "Developer" };       // SuperAdmin non si assegna da qui: ha accesso a tutto e si sceglie in Gestione Utenti

    [HttpGet("{id:int}/access")]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult GetAccess(int id)
    {
        var environment = GetAmbienteId(); var member = _db.TeamMembers.FirstOrDefault(t => t.Id == id && t.AmbienteId == environment);
        if (member == null) return NotFound();
        var email = Services.AbsenceCalendar.NormalizeEmail(member.Email);
        var accounts = email == null ? new List<AppUser>() : _db.Users.AsEnumerable().Where(u => Services.AbsenceCalendar.NormalizeEmail(u.Email) == email).ToList();
        var linked = accounts.Select(u => new { u.Id, u.Username, u.FullName, u.Role, linked = _db.UserAmbienti.Any(x => x.UserId == u.Id && x.AmbienteId == environment), roles = Services.ContractRoles.Read(_db.UserAmbienti.Where(x => x.UserId == u.Id && x.AmbienteId == environment).Select(x => x.Ruolo).FirstOrDefault()) }).ToList();
        return Ok(new { memberId = member.Id, name = member.Risorsa, email = member.Email, hasEmail = email != null, accounts = linked, suggestedUsername = SuggestUsername(member.Risorsa, member.Email) });
    }

    [HttpPost("{id:int}/access")]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult GrantAccess(int id, [FromBody] GrantAccessRequest request)
    {
        var environment = GetAmbienteId();
        var member = _db.TeamMembers.FirstOrDefault(t => t.Id == id && t.AmbienteId == environment);
        if (member == null) return NotFound(new { message = "Risorsa non trovata in questo contratto." });
        if (!_db.Ambienti.Any(a => a.Id == environment && a.IsActive)) return BadRequest(new { message = "Il contratto attivo non è disponibile." });
        var email = Services.AbsenceCalendar.NormalizeEmail(member.Email);
        if (email == null) return BadRequest(new { message = "Per creare l'accesso la risorsa deve avere un'e-mail valida: è quella che collega l'account alle sue ferie." });
        var roles = (request.ContractRoles ?? Array.Empty<string>()).Where(r => !string.IsNullOrWhiteSpace(r)).Distinct().ToArray();
        if (roles.Length == 0 || roles.Any(r => !Services.ContractRoles.Allowed.Contains(r))) return BadRequest(new { message = "Scegli almeno un ruolo nel contratto tra: " + string.Join(", ", Services.ContractRoles.Allowed) + "." });
        // un Admin non puo' dare a un altro piu' potere di quanto ne abbia: i ruoli nel contratto che aprono le funzioni di amministrazione li da' solo il SuperAdmin
        if (!User.IsInRole("SuperAdmin") && roles.Contains("Admin")) return StatusCode(403, new { message = "Il ruolo Admin nel contratto può darlo solo un SuperAdmin." });

        var existing = _db.Users.AsEnumerable().Where(u => Services.AbsenceCalendar.NormalizeEmail(u.Email) == email).ToList();
        if (existing.Count > 1) return Conflict(new { message = "Più account hanno la stessa e-mail: correggi gli account in Gestione Utenti prima di associarli." });
        using var tx = _db.Database.BeginTransaction();
        AppUser account; var created = false;
        if (existing.Count == 1)
        {
            account = existing[0];
            if (account.Role == "SuperAdmin" || _db.UserRoles.Any(r => r.UserId == account.Id && r.Role == "SuperAdmin")) return BadRequest(new { message = "L'account di questa e-mail è un SuperAdmin: ha già accesso a tutti i contratti." });
        }
        else
        {
            var username = (request.Username ?? "").Trim(); var password = request.Password ?? ""; var accountRole = string.IsNullOrWhiteSpace(request.AccountRole) ? "Editor" : request.AccountRole.Trim();
            if (username.Length < 3 || username.Length > 60 || username.Any(char.IsWhiteSpace)) return BadRequest(new { message = "Il nome utente deve avere da 3 a 60 caratteri, senza spazi." });
            if (password.Length < 8) return BadRequest(new { message = "La password iniziale deve avere almeno 8 caratteri." });
            if (!AccountRoles.Contains(accountRole)) return BadRequest(new { message = "Ruolo dell'account non valido. Valori: " + string.Join(", ", AccountRoles) + "." });
            if (!User.IsInRole("SuperAdmin") && accountRole == "Admin") return StatusCode(403, new { message = "Il ruolo Admin per l'account può darlo solo un SuperAdmin." });
            if (_db.Users.Any(u => u.Username == username)) return Conflict(new { message = $"Il nome utente «{username}» esiste già: scegline un altro." });
            account = new AppUser { Username = username, FullName = member.Risorsa, Email = email, Gender = request.Gender is "M" or "F" ? request.Gender : null, Role = accountRole, IsActive = true, SendEmail = false, PasswordHash = BCrypt.Net.BCrypt.HashPassword(password) };
            _db.Users.Add(account); _db.SaveChanges(); created = true;
        }
        var link = _db.UserAmbienti.FirstOrDefault(x => x.UserId == account.Id && x.AmbienteId == environment);
        var alreadyLinked = link != null;
        if (link == null) _db.UserAmbienti.Add(new UserAmbiente { UserId = account.Id, AmbienteId = environment, Ruolo = Services.ContractRoles.Store(roles) });
        else link.Ruolo = Services.ContractRoles.Store(roles);
        _db.SaveChanges(); tx.Commit();
        return Ok(new { userId = account.Id, username = account.Username, createdAccount = created, alreadyLinked, contractRoles = roles });
    }

    static string SuggestUsername(string? name, string? email)
    {
        var fromMail = (email ?? "").Split('@')[0].Trim().ToLowerInvariant();
        if (fromMail.Length >= 3 && !fromMail.Any(char.IsWhiteSpace)) return fromMail;
        var words = Services.AbsenceCalendar.NameKey(name).Split(' ', StringSplitOptions.RemoveEmptyEntries);
        return string.Join('.', words);
    }

    // ── Helper ────────────────────────────────────────────────────────────────
    // L'email si salva pulita (minuscola, senza spazi). Se quello che c'e' scritto non e' un indirizzo, resta com'e' (solo senza spazi ai bordi): non si cancella un dato.
    private static string? StoredEmail(string? value) => Services.AbsenceCalendar.NormalizeEmail(value) ?? (string.IsNullOrWhiteSpace(value) ? null : value.Trim());
    private static TeamMember MapFromRequest(TeamMemberRequest req, int ambienteId) => new()
    {
        AmbienteId       = ambienteId,
        Risorsa          = req.Risorsa ?? "",
        Ambito           = req.Ambito,
        Specialita       = req.Specialita,
        PosteApplication = req.PosteApplication,
        Note             = req.Note,
        RisorsaGrade     = req.RisorsaGrade,
        Grade            = req.Grade,
        Cdc              = req.Cdc,
        Practice         = req.Practice,
        Adrc             = req.Adrc,
        Cor              = req.Cor,
        CorpId           = req.CorpId,
        Email            = StoredEmail(req.Email),
        DataIngresso     = req.DataIngresso,
        DataUscita       = req.DataUscita,
        PercImpegno      = req.PercImpegno ?? 100,
        Extra            = TeamMember.CleanExtra(req.Extra),
    };
}

public class TeamMemberRequest
{
    public string?   Risorsa          { get; set; }
    public string?   Ambito           { get; set; }
    public string?   Specialita       { get; set; }
    public string?   PosteApplication { get; set; }
    public string?   Note             { get; set; }
    public string?   RisorsaGrade     { get; set; }
    public string?   Grade            { get; set; }
    public string?   Cdc              { get; set; }
    public string?   Practice         { get; set; }
    public decimal?  Adrc             { get; set; }
    public decimal?  Cor              { get; set; }
    public string?   CorpId           { get; set; }
    public string?   Email            { get; set; }
    public DateOnly? DataIngresso     { get; set; }
    public DateOnly? DataUscita       { get; set; }
    public decimal?  PercImpegno      { get; set; }
    public Dictionary<string, string?>? Extra { get; set; }
}
