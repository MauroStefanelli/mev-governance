using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;

namespace MevGovernanceBackend.Controllers;

// Gestione Presenze delle risorse del Team (ferie, permessi, recuperi e giorni di lavoro). Tutti quelli che vedono la pagina leggono; scrivono solo Admin e SuperAdmin (come l'anagrafica del Team).
[ApiController]
[Route("api/team/absences")]
[Authorize]
public class TeamAbsencesController : BaseController
{
    public const int MaxMonths = 24;
    private readonly AppDbContext _db;
    public TeamAbsencesController(AppDbContext db) { _db = db; }

    public record SetRequest(int MemberId, string Day, string? Kind);
    public record RangeRequest(int MemberId, string From, string To, string? Kind, bool? OverwriteExisting);
    public record HolidayRequest(string Day, string? Name);

    static bool TryDay(string? text, out DateOnly day) => DateOnly.TryParseExact((text ?? "").Trim(), "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out day);
    static bool Allowed(string? kind) => string.IsNullOrWhiteSpace(kind) || AbsenceCalendar.Find(kind) != null;
    string Who => User.Identity?.Name ?? "";
    bool IsAdmin => User.IsInRole("Admin") || User.IsInRole("SuperAdmin");

    /// <summary>La risorsa del Team collegata a chi sta guardando: quella che ha la SUA stessa email (quella dell'account). Un'email scritta su due risorse non si indovina: nessuna delle due.</summary>
    public record Link(int? MemberId, string? MemberName, string Status);   // Status: ok | no-account-email | no-match | ambiguous | no-user
    Link MyLink(int environment)
    {
        if (!int.TryParse(User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, out var userId)) return new(null, null, "no-user");
        var email = AbsenceCalendar.NormalizeEmail(_db.Users.Where(u => u.Id == userId).Select(u => u.Email).FirstOrDefault());
        if (email == null) return new(null, null, "no-account-email");
        var matches = _db.TeamMembers.Where(t => t.AmbienteId == environment && t.Email != null).AsEnumerable().Where(t => AbsenceCalendar.NormalizeEmail(t.Email) == email).ToList();
        return matches.Count == 1 ? new(matches[0].Id, matches[0].Risorsa, "ok") : new(null, null, matches.Count == 0 ? "no-match" : "ambiguous");
    }
    /// <summary>Admin e SuperAdmin modificano le assenze di tutti; gli altri solo quelle della risorsa con la propria email.</summary>
    bool MayEdit(int environment, int memberId) => IsAdmin || MyLink(environment).MemberId == memberId;

    // ── GET api/team/absences?from=2026-01-01&to=2026-06-30 ──────────────────
    [HttpGet]
    public IActionResult Get([FromQuery] string? from, [FromQuery] string? to)
    {
        var environment = GetAmbienteId();
        if (!TryDay(from, out var start) || !TryDay(to, out var end)) return BadRequest(new { message = "Indica il periodo con from e to nel formato aaaa-mm-gg." });
        if (end < start) return BadRequest(new { message = "La data di fine è prima di quella di inizio." });
        if ((end.Year - start.Year) * 12 + end.Month - start.Month + 1 > MaxMonths) return BadRequest(new { message = $"Il periodo può avere al massimo {MaxMonths} mesi." });
        return Ok(Report(environment, start, end));
    }

    object Report(int environment, DateOnly start, DateOnly end)
    {
        var members = _db.TeamMembers.Where(t => t.AmbienteId == environment).ToList();
        var first = new DateOnly(start.Year, start.Month, 1); var last = new DateOnly(end.Year, end.Month, DateTime.DaysInMonth(end.Year, end.Month));
        var absences = _db.TeamAbsences.Where(a => a.AmbienteId == environment && a.Day >= first && a.Day <= last).ToList();
        var holidays = _db.TeamHolidays.Where(h => h.AmbienteId == environment && h.Day >= first && h.Day <= last).OrderBy(h => h.Day).ToList();
        // Costo del mese (giornate lavorate x COR): e' un dato riservato. Solo Admin e SuperAdmin lo ricevono; per gli altri la risposta non contiene ne' i costi ne' il COR.
        var costs = IsAdmin ? new { rows = WorkedDays.Compute(absences, members, AbsenceCalendar.Holidays(first, last, holidays)).Select(w => new { memberId = w.MemberId, month = w.Month, days = w.Days, cost = w.Cost }) } : null;
        return new
        {
            from = first.ToString("yyyy-MM-dd"), to = last.ToString("yyyy-MM-dd"),
            contract = _db.Ambienti.Where(a => a.Id == environment).Select(a => a.CodiceContratto).FirstOrDefault(),
            kinds = AbsenceCalendar.Kinds.Select(k => new { code = k.Code, label = k.Label, weight = k.Weight, group = k.Group, color = k.Color }),
            months = AbsenceReport.Build(first, last, members, absences, holidays),
            customHolidays = holidays.Select(h => new { id = h.Id, day = h.Day.ToString("yyyy-MM-dd"), name = h.Name }),
            costs,
            canEdit = IsAdmin,
            me = MyLink(environment) is var link ? new { memberId = link.MemberId, name = link.MemberName, status = link.Status } : null,
        };
    }

    // ── GET api/team/absences/export?from=…&to=… : l'Excel da condividere con il cliente (lo vedono tutti quelli che vedono la pagina) ──
    [HttpGet("export")]
    public IActionResult Export([FromQuery] string? from, [FromQuery] string? to)
    {
        var environment = GetAmbienteId();
        if (!TryDay(from, out var start) || !TryDay(to, out var end)) return BadRequest(new { message = "Indica il periodo con from e to nel formato aaaa-mm-gg." });
        if (end < start) return BadRequest(new { message = "La data di fine è prima di quella di inizio." });
        if ((end.Year - start.Year) * 12 + end.Month - start.Month + 1 > MaxMonths) return BadRequest(new { message = $"Il periodo può avere al massimo {MaxMonths} mesi." });
        var members = _db.TeamMembers.Where(t => t.AmbienteId == environment).ToList();
        var first = new DateOnly(start.Year, start.Month, 1); var last = new DateOnly(end.Year, end.Month, DateTime.DaysInMonth(end.Year, end.Month));
        var months = AbsenceReport.Build(first, last, members, _db.TeamAbsences.Where(a => a.AmbienteId == environment && a.Day >= first && a.Day <= last).ToList(), _db.TeamHolidays.Where(h => h.AmbienteId == environment && h.Day >= first && h.Day <= last).ToList());
        var contract = _db.Ambienti.Where(a => a.Id == environment).Select(a => a.CodiceContratto).FirstOrDefault();
        var bytes = AbsenceWorkbookExport.Build(months, DateTime.Now, contract, $"{months.First().Label} – {months.Last().Label}");
        return File(bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", $"Gestione Presenze {first:yyyyMM}-{last:yyyyMM}.xlsx");
    }

    // ── POST api/team/absences/import/preview: legge il file e dice cosa farebbe, senza scrivere nulla ──
    public const long MaxImportBytes = 10 * 1024 * 1024;
    [HttpPost("import/preview")]
    [Authorize(Policy = "AdminOrSuper")]
    [RequestSizeLimit(MaxImportBytes)]
    public async Task<IActionResult> ImportPreview(IFormFile? file)
    {
        var environment = GetAmbienteId();
        var read = await ReadFile(file); if (read.Error != null) return BadRequest(new { message = read.Error });
        var members = _db.TeamMembers.Where(t => t.AmbienteId == environment).ToList();
        var saved = _db.TeamHolidays.Where(h => h.AmbienteId == environment).ToList();
        var holidays = AbsenceCalendar.Holidays(read.File!.From!.Value, read.File.To!.Value, saved);
        var closures = read.File.ClosureDays.Where(d => !holidays.ContainsKey(d) && !AbsenceCalendar.IsWeekend(d)).ToList();       // «F» nel file che non e' un festivo nazionale (ponti, chiusure)
        var people = read.File.People.Select(person =>
        {
            var (member, approximate) = AbsenceCalendar.Match(person.Name, members);
            var onClosure = person.Entries.Count(e => !AbsenceCalendar.IsWorkingDay(e.Day, holidays));
            return new
            {
                name = person.Name, ambito = person.Ambito, memberId = member?.Id, memberName = member?.Risorsa, approximate,
                entries = person.Entries.Count, onNonWorkingDays = onClosure,
                ignored = person.Ignored.Take(5).Select(i => new { day = i.Day.ToString("yyyy-MM-dd"), value = i.Raw }),
                ignoredCount = person.Ignored.Count,
                byKind = person.Entries.GroupBy(e => e.Code).ToDictionary(g => g.Key, g => g.Count()),
            };
        }).ToList();
        var closureDays = closures.Select(d => new { day = d.ToString("yyyy-MM-dd"), peopleWithF = read.File.FCounts.GetValueOrDefault(d), peopleTotal = read.File.People.Count, peopleWithAbsence = read.File.People.Count(p => p.Entries.Any(e => e.Day == d)) }).ToList();
        return Ok(new { sheet = read.File.Sheet, months = read.File.Months, from = read.File.From!.Value.ToString("yyyy-MM-dd"), to = read.File.To.Value.ToString("yyyy-MM-dd"), people, closureDays });
    }

    public record ApplyEntry(string Name, int MemberId);
    // ── POST api/team/absences/import/apply: stesso file + gli abbinamenti scelti (nome del file → risorsa) ──
    [HttpPost("import/apply")]
    [Authorize(Policy = "AdminOrSuper")]
    [RequestSizeLimit(MaxImportBytes)]
    public async Task<IActionResult> ImportApply(IFormFile? file, [FromForm] string? matches, [FromForm] bool replace = false, [FromForm] bool addClosures = false)
    {
        var environment = GetAmbienteId();
        var read = await ReadFile(file); if (read.Error != null) return BadRequest(new { message = read.Error });
        List<ApplyEntry> chosen;
        try { chosen = System.Text.Json.JsonSerializer.Deserialize<List<ApplyEntry>>(matches ?? "[]", new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? new(); } catch { return BadRequest(new { message = "Gli abbinamenti non sono leggibili." }); }
        var members = _db.TeamMembers.Where(t => t.AmbienteId == environment).ToDictionary(t => t.Id);
        if (chosen.Any(c => !members.ContainsKey(c.MemberId))) return BadRequest(new { message = "Un abbinamento punta a una risorsa che non esiste in questo contratto." });
        if (chosen.GroupBy(c => c.MemberId).Any(g => g.Count() > 1)) return BadRequest(new { message = "Due nomi del file sono abbinati alla stessa risorsa." });
        var byName = chosen.ToDictionary(c => AbsenceCalendar.NameKey(c.Name), c => c.MemberId);
        var from = read.File!.From!.Value; var to = read.File.To!.Value;
        var savedHolidays = _db.TeamHolidays.Where(h => h.AmbienteId == environment).ToList();
        var addedClosures = 0;
        if (addClosures)
            foreach (var day in read.File.ClosureDays.Where(d => !AbsenceCalendar.IsWeekend(d) && !AbsenceCalendar.NationalHolidays(d.Year).Any(h => h.Day == d) && savedHolidays.All(h => h.Day != d)))
            { var added = new TeamHoliday { AmbienteId = environment, Day = day, Name = "Chiusura (dal file ferie)" }; _db.TeamHolidays.Add(added); savedHolidays.Add(added); addedClosures++; }
        var holidays = AbsenceCalendar.Holidays(from, to, savedHolidays);
        int written = 0, replaced = 0, skippedNonWorking = 0, people = 0, cleared = 0;
        foreach (var person in read.File.People)
        {
            if (!byName.TryGetValue(AbsenceCalendar.NameKey(person.Name), out var memberId)) continue; people++;
            var existing = _db.TeamAbsences.Where(a => a.AmbienteId == environment && a.TeamMemberId == memberId && a.Day >= from && a.Day <= to).ToDictionary(a => a.Day);
            if (replace) { var keep = person.Entries.Select(e => e.Day).ToHashSet(); foreach (var old in existing.Values.Where(a => !keep.Contains(a.Day)).ToList()) { _db.TeamAbsences.Remove(old); existing.Remove(old.Day); cleared++; } }
            foreach (var (day, code) in person.Entries)
            {
                if (!AbsenceCalendar.IsWorkingDay(day, holidays)) { skippedNonWorking++; continue; }
                if (existing.TryGetValue(day, out var current)) { if (current.Kind != code) { current.Kind = code; current.UpdatedBy = Who; current.UpdatedAt = DateTime.UtcNow; current.Source = null; replaced++; } }
                else { _db.TeamAbsences.Add(new TeamAbsence { AmbienteId = environment, TeamMemberId = memberId, Day = day, Kind = code, UpdatedBy = Who, UpdatedAt = DateTime.UtcNow }); written++; }
            }
        }
        _db.SaveChanges();
        return Ok(new { people, written, replaced, cleared, skippedNonWorking, addedClosures });
    }

    async Task<(ImportedFile? File, string? Error)> ReadFile(IFormFile? file)
    {
        if (file == null || file.Length == 0) return (null, "Scegli il file Excel delle ferie.");
        if (file.Length > MaxImportBytes) return (null, "Il file supera i 10 MB.");
        if (!file.FileName.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase)) return (null, "Il file deve essere un Excel .xlsx.");
        try { using var memory = new MemoryStream(); await file.CopyToAsync(memory); memory.Position = 0; return (AbsenceFileImport.Read(memory), null); }
        catch (InvalidDataException e) { return (null, e.Message); }
        catch (Exception) { return (null, "Non riesco a leggere il file: controlla che sia un Excel .xlsx non protetto da password."); }
    }

    // ── PUT api/team/absences/day: imposta (o toglie, con Kind vuoto) un giorno di una risorsa ──
    [HttpPut("day")]
    public IActionResult SetDay([FromBody] SetRequest request)
    {
        var environment = GetAmbienteId();
        if (!MayEdit(environment, request.MemberId)) return StatusCode(403, new { message = "Puoi modificare solo le tue ferie e i tuoi permessi: la tua email deve essere uguale a quella della risorsa." });
        if (!TryDay(request.Day, out var day)) return BadRequest(new { message = "Data non valida." });
        if (!Allowed(request.Kind)) return BadRequest(new { message = "Tipo di assenza non valido." });
        if (!_db.TeamMembers.Any(t => t.Id == request.MemberId && t.AmbienteId == environment)) return NotFound(new { message = "Risorsa non trovata in questo contratto." });
        if (!string.IsNullOrWhiteSpace(request.Kind) && !IsWorkable(environment, day)) return BadRequest(new { message = "Il giorno è un sabato, una domenica o un festivo: non si inseriscono assenze." });
        Apply(environment, request.MemberId, day, request.Kind);
        _db.SaveChanges();
        var entryDatesSet = EntryDates.Sync(_db, environment);      // un giorno di lavoro scritto a mano puo' fissare la Data Ingresso di chi non ce l'ha
        return Ok(new { saved = true, entryDatesSet });
    }

    // ── PUT api/team/absences/range: stesso tipo su piu' giorni lavorativi (ferie dal … al …) ──
    [HttpPut("range")]
    public IActionResult SetRange([FromBody] RangeRequest request)
    {
        var environment = GetAmbienteId();
        if (!MayEdit(environment, request.MemberId)) return StatusCode(403, new { message = "Puoi modificare solo le tue ferie e i tuoi permessi: la tua email deve essere uguale a quella della risorsa." });
        if (!TryDay(request.From, out var from) || !TryDay(request.To, out var to)) return BadRequest(new { message = "Date non valide." });
        if (to < from) return BadRequest(new { message = "La data di fine è prima di quella di inizio." });
        if (to.DayNumber - from.DayNumber > 366) return BadRequest(new { message = "Il periodo può durare al massimo un anno." });
        if (!Allowed(request.Kind)) return BadRequest(new { message = "Tipo di assenza non valido." });
        if (!_db.TeamMembers.Any(t => t.Id == request.MemberId && t.AmbienteId == environment)) return NotFound(new { message = "Risorsa non trovata in questo contratto." });
        var holidays = AbsenceCalendar.Holidays(from, to, _db.TeamHolidays.Where(h => h.AmbienteId == environment && h.Day >= from && h.Day <= to).ToList());
        var existing = _db.TeamAbsences.Where(a => a.AmbienteId == environment && a.TeamMemberId == request.MemberId && a.Day >= from && a.Day <= to).ToDictionary(a => a.Day);
        int set = 0, skipped = 0, kept = 0, removed = 0; var clearing = string.IsNullOrWhiteSpace(request.Kind);
        for (var day = from; day <= to; day = day.AddDays(1))
        {
            if (!AbsenceCalendar.IsWorkingDay(day, holidays)) { skipped++; continue; }
            if (clearing) { if (existing.TryGetValue(day, out var old)) { _db.TeamAbsences.Remove(old); removed++; } continue; }
            if (existing.ContainsKey(day) && request.OverwriteExisting != true) { kept++; continue; }
            Apply(environment, request.MemberId, day, request.Kind); set++;
        }
        _db.SaveChanges();
        var entryDatesSet = EntryDates.Sync(_db, environment);
        return Ok(new { set, removed, skippedNonWorking = skipped, keptExisting = kept, entryDatesSet });
    }

    // ── Dalle X dell'import ai giorni di LAVORO (L, LM, LP) ──────────────────────────────────────────────────────────────────────────
    // Nel contratto dove l'import ha segnato le giornate lavorate con X, M e P (cioe' come ferie), questi giorni vanno trasformati in L, LM e LP.
    // Si convertono SOLO i giorni creati dall'import (marchio «import»): le X inserite a mano restano ferie. Prima si guarda cosa cambierebbe (senza scrivere), poi si applica.
    static readonly Dictionary<string, string> ToWork = new(StringComparer.OrdinalIgnoreCase) { ["X"] = "L", ["M"] = "LM", ["P"] = "LP" };
    public record ConvertRequest(bool Apply);

    [HttpPost("convert-import")]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult ConvertImported([FromBody] ConvertRequest request)
    {
        var environment = GetAmbienteId();
        var targets = _db.TeamAbsences.Where(a => a.AmbienteId == environment && a.Source == AbsenceCalendar.ImportSource).ToList().Where(a => ToWork.ContainsKey((a.Kind ?? "").Trim())).ToList();
        var names = _db.TeamMembers.Where(t => t.AmbienteId == environment).ToDictionary(t => t.Id, t => t.Risorsa);
        var people = targets.GroupBy(a => a.TeamMemberId).Select(g => new { memberId = g.Key, name = names.GetValueOrDefault(g.Key) ?? "?", x = g.Count(a => a.Kind.Trim().ToUpperInvariant() == "X"), m = g.Count(a => a.Kind.Trim().ToUpperInvariant() == "M"), p = g.Count(a => a.Kind.Trim().ToUpperInvariant() == "P"), days = g.Sum(a => AbsenceCalendar.Find(a.Kind)!.Weight) }).OrderBy(p => p.name).ToList();
        var manual = _db.TeamAbsences.Count(a => a.AmbienteId == environment && a.Source != AbsenceCalendar.ImportSource && (a.Kind == "X" || a.Kind == "M" || a.Kind == "P"));
        if (request?.Apply != true) return Ok(new { applied = false, rows = targets.Count, days = targets.Sum(a => AbsenceCalendar.Find(a.Kind)!.Weight), people, keptAsHoliday = manual });
        using var tx = _db.Database.BeginTransaction();
        foreach (var a in targets) { a.Kind = ToWork[a.Kind.Trim()]; a.UpdatedBy = Who; a.UpdatedAt = DateTime.UtcNow; }      // il marchio «import» resta: sono ancora giorni che l'import puo' rigenerare
        _db.SaveChanges(); var entryDatesSet = EntryDates.Sync(_db, environment); tx.Commit();
        return Ok(new { applied = true, rows = targets.Count, days = targets.Sum(a => AbsenceCalendar.Find(a.Kind)!.Weight), people, keptAsHoliday = manual, entryDatesSet });
    }

    // ── Riempire con L tutti i giorni VUOTI del periodo ───────────────────────────────────────────────────────────────────────────────
    // Per ogni risorsa in organico nel giorno (Data Ingresso <= giorno <= Data Uscita; date vuote = nessun limite) e per ogni giorno lavorativo senza NESSUN tipo (ne' ferie, ne' recuperi,
    // ne' lavoro) si scrive «L». Non si tocca mai un giorno che ha gia' un tipo. Prima l'anteprima (giorni e costo, senza scrivere), poi la conferma.
    // I giorni scritti sono «inseriti da una persona» (senza marchio «import»): un nuovo import «Costo Team» non li cancella ne' li sposta.
    public record FillRequest(string? From, string? To, bool Apply);

    [HttpPost("fill-work")]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult FillWork([FromBody] FillRequest request)
    {
        var environment = GetAmbienteId();
        if (request == null || !TryDay(request.From, out var from) || !TryDay(request.To, out var to)) return BadRequest(new { message = "Indica il periodo con From e To nel formato aaaa-mm-gg." });
        if (to < from) return BadRequest(new { message = "La data di fine è prima di quella di inizio." });
        if ((to.Year - from.Year) * 12 + to.Month - from.Month + 1 > MaxMonths) return BadRequest(new { message = $"Il periodo può avere al massimo {MaxMonths} mesi." });
        var members = _db.TeamMembers.Where(t => t.AmbienteId == environment).OrderBy(t => t.Risorsa).ToList();
        var holidays = AbsenceCalendar.Holidays(from, to, _db.TeamHolidays.Where(h => h.AmbienteId == environment && h.Day >= from && h.Day <= to).ToList());
        var taken = _db.TeamAbsences.Where(a => a.AmbienteId == environment && a.Day >= from && a.Day <= to).Select(a => new { a.TeamMemberId, a.Day }).ToList().Select(a => (a.TeamMemberId, a.Day)).ToHashSet();
        var toAdd = new List<TeamAbsence>(); var people = new List<object>(); decimal totalCost = 0; var withoutCor = new List<string>(); var outsideOrganico = 0;
        foreach (var member in members)
        {
            var days = 0;
            for (var day = from; day <= to; day = day.AddDays(1))
            {
                if (!AbsenceCalendar.IsWorkingDay(day, holidays) || taken.Contains((member.Id, day))) continue;
                if ((member.DataIngresso != null && day < member.DataIngresso) || (member.DataUscita != null && day > member.DataUscita)) { outsideOrganico++; continue; }
                days++; toAdd.Add(new TeamAbsence { AmbienteId = environment, TeamMemberId = member.Id, Day = day, Kind = "L", Source = AbsenceCalendar.FillSource, UpdatedBy = Who, UpdatedAt = DateTime.UtcNow });
            }
            if (days == 0) continue;
            var cost = WorkedDays.Cost(days, member.Cor); if (cost != null) totalCost += cost.Value; else withoutCor.Add(member.Risorsa);
            people.Add(new { memberId = member.Id, name = member.Risorsa, days, cost });
        }
        var result = new { applied = false, rows = toAdd.Count, cost = totalCost, people, withoutCor, outsideOrganico };
        if (request.Apply != true || toAdd.Count == 0) return Ok(result);
        using var tx = _db.Database.BeginTransaction();
        _db.TeamAbsences.AddRange(toAdd); _db.SaveChanges(); tx.Commit();
        return Ok(result with { applied = true });
    }

    bool IsWorkable(int environment, DateOnly day) => AbsenceCalendar.IsWorkingDay(day, AbsenceCalendar.Holidays(day, day, _db.TeamHolidays.Where(h => h.AmbienteId == environment && h.Day == day).ToList()));

    void Apply(int environment, int memberId, DateOnly day, string? kind)
    {
        var current = _db.TeamAbsences.FirstOrDefault(a => a.AmbienteId == environment && a.TeamMemberId == memberId && a.Day == day);
        var code = AbsenceCalendar.Find(kind)?.Code;
        if (code == null) { if (current != null) _db.TeamAbsences.Remove(current); return; }
        if (current == null) _db.TeamAbsences.Add(new TeamAbsence { AmbienteId = environment, TeamMemberId = memberId, Day = day, Kind = code, UpdatedBy = Who, UpdatedAt = DateTime.UtcNow });
        else { current.Kind = code; current.UpdatedBy = Who; current.UpdatedAt = DateTime.UtcNow; current.Source = null; }      // toccato da una persona: non e' piu' «dell'import», non si rigenera
    }

    // ── festivi aggiunti dal team (quelli nazionali sono calcolati) ──
    [HttpPost("holidays")]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult AddHoliday([FromBody] HolidayRequest request)
    {
        var environment = GetAmbienteId();
        if (!TryDay(request.Day, out var day)) return BadRequest(new { message = "Data non valida." });
        var name = (request.Name ?? "").Trim(); if (name.Length == 0) return BadRequest(new { message = "Scrivi il nome della festività." });
        if (name.Length > 80) return BadRequest(new { message = "Il nome può avere al massimo 80 caratteri." });
        if (AbsenceCalendar.NationalHolidays(day.Year).Any(h => h.Day == day)) return Conflict(new { message = "È già una festività nazionale." });
        var current = _db.TeamHolidays.FirstOrDefault(h => h.AmbienteId == environment && h.Day == day);
        if (current == null) _db.TeamHolidays.Add(new TeamHoliday { AmbienteId = environment, Day = day, Name = name }); else current.Name = name;
        // un'assenza gia' scritta su quel giorno non ha piu' senso: il giorno non e' piu' lavorativo
        var clash = _db.TeamAbsences.Where(a => a.AmbienteId == environment && a.Day == day).ToList(); _db.TeamAbsences.RemoveRange(clash);
        _db.SaveChanges();
        return Ok(new { saved = true, removedAbsences = clash.Count });
    }

    [HttpDelete("holidays/{id:int}")]
    [Authorize(Policy = "AdminOrSuper")]
    public IActionResult DeleteHoliday(int id)
    {
        var item = _db.TeamHolidays.FirstOrDefault(h => h.Id == id && h.AmbienteId == GetAmbienteId());
        if (item == null) return NotFound();
        _db.TeamHolidays.Remove(item); _db.SaveChanges();
        return NoContent();
    }
}
