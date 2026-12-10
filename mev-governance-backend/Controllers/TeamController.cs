using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;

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
    [HttpGet]
    public IActionResult GetAll()
    {
        var ambienteId = GetAmbienteId();
        var items = _db.TeamMembers
            .Where(t => t.AmbienteId == ambienteId)
            .OrderBy(t => t.Risorsa)
            .ToList();
        return Ok(items);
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
                fresh.Id = current.Id; _db.Entry(current).CurrentValues.SetValues(fresh);
            }
            else _db.TeamMembers.Add(fresh);
        }
        var gone = existing.Where(m => !kept.Contains(m.Id)).ToList();
        var goneIds = gone.Select(m => m.Id).ToList();
        _db.TeamAbsences.RemoveRange(_db.TeamAbsences.Where(a => a.AmbienteId == ambienteId && goneIds.Contains(a.TeamMemberId)));
        _db.TeamMembers.RemoveRange(gone);

        _db.SaveChanges();
        return Ok(new { imported = rows.Count, kept = kept.Count, removed = gone.Count });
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
}
