using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;

namespace MevGovernanceBackend.Controllers;

// L'anagrafica aziendale (file BCS) per scegliere una risorsa del Team. Tutto riservato ad Admin e SuperAdmin: l'elenco contiene ADRC e COR (costi), come l'anagrafica del Team.
//  * Il file e' letto nel browser; qui arrivano solo le righe utili (matricola, nome, e-mail, GRADE, CDC, Practice, ADRC).
//  * L'elenco e' per contratto e si sostituisce per intero a ogni caricamento. Le risorse del Team NON cambiano da sole: le differenze si vedono e si confermano.
[ApiController]
[Route("api/team/staff")]
[Authorize(Policy = "AdminOrSuper")]
public class StaffDirectoryController : BaseController
{
    private readonly AppDbContext _db;
    public StaffDirectoryController(AppDbContext db) { _db = db; }
    string Who => User.Identity?.Name ?? "";

    public record ImportRequest(List<StaffDirectory.Row>? Rows, string? FileName, string? FileDate, bool Apply);
    public record FactorRequest(decimal Factor);
    public record ApplyChange(int MemberId, List<string>? Fields);
    public record ApplyRequest(List<ApplyChange>? Changes);

    static decimal FactorOf(StaffDirectoryInfo? info) => info?.CorFactor ?? StaffDirectory.DefaultCorFactor;
    object InfoView(StaffDirectoryInfo? info) => info == null
        ? new { loaded = false, people = 0, corFactor = StaffDirectory.DefaultCorFactor }
        : new { loaded = true, fileName = info.FileName, fileDate = info.FileDate?.ToString("yyyy-MM-dd"), people = info.People, importedBy = info.ImportedBy, importedAt = info.ImportedAt, corFactor = info.CorFactor };

    // ── GET api/team/staff: lo stato dell'elenco (c'e'? di quando? quante persone? coefficiente del COR) ──
    [HttpGet]
    public IActionResult Status() => Ok(InfoView(_db.StaffDirectories.AsNoTracking().FirstOrDefault(d => d.AmbienteId == GetAmbienteId())));

    // ── GET api/team/staff/search?q=fagotti: chi corrisponde, con i valori che la scheda riceverebbe ──
    [HttpGet("search")]
    public IActionResult SearchPeople([FromQuery] string? q, [FromQuery] int limit = 30)
    {
        var environment = GetAmbienteId();
        var info = _db.StaffDirectories.AsNoTracking().FirstOrDefault(d => d.AmbienteId == environment);
        if (info == null) return Ok(new { loaded = false, results = Array.Empty<object>(), total = 0 });
        var words = (q ?? "").Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries).Select(StaffDirectory.Squash).Where(w => w.Length > 0).ToArray();
        if ((q ?? "").Trim().Length < 2 || words.Length == 0) return Ok(new { loaded = true, results = Array.Empty<object>(), total = 0, tooShort = true });
        // dal database si portano in memoria solo i candidati che contengono la prima parola: bastano per poi affinare con tutte le altre
        var first = words[0];
        var candidates = _db.StaffEntries.AsNoTracking().Where(e => e.AmbienteId == environment && e.Squashed.Contains(first)).ToList();
        var hits = StaffDirectory.Search(candidates, q, limit);
        var total = candidates.Count(e => words.All(w => e.Squashed.Contains(w)));
        var factor = FactorOf(info);
        return Ok(new { loaded = true, total, results = hits.Select(e => StaffDirectory.FillFor(e, factor)) });
    }

    // ── POST api/team/staff/import: anteprima (apply=false, non scrive) o caricamento (apply=true, sostituisce l'elenco) ──
    [HttpPost("import")]
    [RequestSizeLimit(12 * 1024 * 1024)]
    public IActionResult Import([FromBody] ImportRequest request)
    {
        var environment = GetAmbienteId();
        if (request?.Rows == null || request.Rows.Count == 0) return BadRequest(new { message = "Il file non contiene nessuna persona." });
        var plan = StaffDirectory.Build(request.Rows, environment);
        if (plan.Entries.Count == 0) return BadRequest(new { message = "Non ho trovato nessuna persona con matricola e nome." });
        var info = _db.StaffDirectories.FirstOrDefault(d => d.AmbienteId == environment);
        var factor = FactorOf(info);
        DateOnly? fileDate = DateOnly.TryParseExact((request.FileDate ?? "").Trim(), "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var parsed) ? parsed : null;

        // cosa cambia rispetto all'elenco di prima, e rispetto alle risorse del Team (sempre, anche per la sola anteprima)
        var before = _db.StaffEntries.AsNoTracking().Where(e => e.AmbienteId == environment).Select(e => e.Pern).ToHashSet(StringComparer.Ordinal);
        var now = plan.Entries.Select(e => e.Pern).ToHashSet(StringComparer.Ordinal);
        var members = _db.TeamMembers.AsNoTracking().Where(t => t.AmbienteId == environment).ToList();
        var compare = StaffDirectory.CompareWithTeam(members, plan.Entries, factor);
        object Summary(bool applied) => new
        {
            applied, people = plan.Entries.Count, added = now.Count(p => !before.Contains(p)), removed = before.Count(p => !now.Contains(p)), skipped = plan.Skipped, duplicates = plan.Duplicates, warnings = plan.Warnings,
            fileDate = fileDate?.ToString("yyyy-MM-dd"), corFactor = factor, teamChanges = compare.Diffs, teamSame = compare.Same, teamNotFound = compare.NotFound, teamAmbiguous = compare.Ambiguous,
        };
        if (request.Apply != true) return Ok(Summary(false));

        using var tx = _db.Database.BeginTransaction();
        _db.StaffEntries.RemoveRange(_db.StaffEntries.Where(e => e.AmbienteId == environment));
        _db.SaveChanges();
        _db.StaffEntries.AddRange(plan.Entries);
        if (info == null) { info = new StaffDirectoryInfo { AmbienteId = environment, CorFactor = StaffDirectory.DefaultCorFactor }; _db.StaffDirectories.Add(info); }
        info.FileName = string.IsNullOrWhiteSpace(request.FileName) ? null : request.FileName.Trim()[..Math.Min(request.FileName.Trim().Length, 200)];
        info.FileDate = fileDate; info.People = plan.Entries.Count; info.ImportedBy = Who; info.ImportedAt = DateTime.UtcNow;
        _db.SaveChanges(); tx.Commit();
        return Ok(Summary(true));
    }

    // ── PUT api/team/staff/factor: il coefficiente con cui il COR si ricava dall'ADRC ──
    [HttpPut("factor")]
    public IActionResult SetFactor([FromBody] FactorRequest request)
    {
        if (request == null || !StaffDirectory.ValidFactor(request.Factor)) return BadRequest(new { message = $"Il coefficiente deve essere tra {StaffDirectory.MinCorFactor:0.##} e {StaffDirectory.MaxCorFactor:0.##}." });
        var environment = GetAmbienteId();
        var info = _db.StaffDirectories.FirstOrDefault(d => d.AmbienteId == environment);
        if (info == null) { info = new StaffDirectoryInfo { AmbienteId = environment }; _db.StaffDirectories.Add(info); }
        info.CorFactor = Math.Round(request.Factor, 4); _db.SaveChanges();
        return Ok(InfoView(info));
    }

    // ── GET api/team/staff/compare: cosa cambierebbe nelle risorse del Team con l'elenco attuale ──
    [HttpGet("compare")]
    public IActionResult CompareNow()
    {
        var environment = GetAmbienteId();
        var info = _db.StaffDirectories.AsNoTracking().FirstOrDefault(d => d.AmbienteId == environment);
        if (info == null) return Ok(new { loaded = false });
        var members = _db.TeamMembers.AsNoTracking().Where(t => t.AmbienteId == environment).ToList();
        var entries = _db.StaffEntries.AsNoTracking().Where(e => e.AmbienteId == environment).ToList();
        var compare = StaffDirectory.CompareWithTeam(members, entries, FactorOf(info));
        return Ok(new { loaded = true, corFactor = FactorOf(info), changes = compare.Diffs, same = compare.Same, notFound = compare.NotFound, ambiguous = compare.Ambiguous });
    }

    // ── POST api/team/staff/apply: applica alle risorse SOLO le modifiche scelte (risorsa + campi) ──
    [HttpPost("apply")]
    public IActionResult ApplyChanges([FromBody] ApplyRequest request)
    {
        var environment = GetAmbienteId();
        var info = _db.StaffDirectories.AsNoTracking().FirstOrDefault(d => d.AmbienteId == environment);
        if (info == null) return BadRequest(new { message = "Non c'è nessun elenco caricato." });
        if (request?.Changes == null || request.Changes.Count == 0) return BadRequest(new { message = "Non hai scelto nessuna modifica." });
        var ids = request.Changes.Select(c => c.MemberId).Distinct().ToList();
        var members = _db.TeamMembers.Where(t => t.AmbienteId == environment && ids.Contains(t.Id)).ToList();
        if (members.Count != ids.Count) return BadRequest(new { message = "Una risorsa scelta non esiste in questo contratto." });
        var entries = _db.StaffEntries.AsNoTracking().Where(e => e.AmbienteId == environment).ToList();
        // le differenze si ricalcolano qui, sull'elenco di adesso: quello che si scrive e' sempre il valore del file, mai un testo mandato dal browser
        var compare = StaffDirectory.CompareWithTeam(_db.TeamMembers.AsNoTracking().Where(t => t.AmbienteId == environment).ToList(), entries, FactorOf(info));
        var byMember = compare.Diffs.ToDictionary(d => d.MemberId);
        var entryByPern = entries.ToDictionary(e => e.Pern, StringComparer.Ordinal);
        int fields = 0, people = 0; var skipped = new List<string>();
        foreach (var change in request.Changes)
        {
            var member = members.First(m => m.Id == change.MemberId);
            if (!byMember.TryGetValue(change.MemberId, out var diff)) { skipped.Add($"{member.Risorsa}: non c'è più niente da aggiornare."); continue; }
            var wanted = (change.Fields == null || change.Fields.Count == 0 ? diff.Changes.Select(c => c.Field) : change.Fields).ToHashSet(StringComparer.Ordinal);
            var any = false; var factor = FactorOf(info);
            var wasDerived = StaffDirectory.IsDerivedCor(member, factor); var oldAdrc = member.Adrc; var oldBasis = member.CorBasis;
            foreach (var c in diff.Changes.Where(c => wanted.Contains(c.Field)))
            {
                switch (c.Field)
                {
                    case "grade": member.Grade = c.New; break;
                    case "cdc": member.Cdc = c.New; break;
                    case "practice": member.Practice = c.New; break;
                    case "adrc": member.Adrc = decimal.Parse(c.New!, System.Globalization.CultureInfo.InvariantCulture); break;
                    case "cor": member.Cor = decimal.Parse(c.New!, System.Globalization.CultureInfo.InvariantCulture); break;
                    default: continue;
                }
                fields++; any = true;
            }
            // l'ADRC e' cambiato ma il COR no: si ricorda l'ADRC da cui il COR era stato calcolato, cosi' il COR resta proponibile. Se il COR si e' aggiornato non serve piu'.
            var corApplied = wanted.Contains("cor") && diff.Changes.Any(c => c.Field == "cor"); var adrcApplied = wanted.Contains("adrc") && diff.Changes.Any(c => c.Field == "adrc");
            if (corApplied) member.CorBasis = null; else if (adrcApplied && wasDerived) member.CorBasis = oldAdrc is > 0 && StaffDirectory.CorFrom(oldAdrc, factor) == (member.Cor == null ? null : Math.Round(member.Cor.Value, 2, MidpointRounding.AwayFromZero)) ? oldAdrc : oldBasis;
            if (any) people++;
        }
        _db.SaveChanges();
        return Ok(new { people, fields, skipped });
    }
}
