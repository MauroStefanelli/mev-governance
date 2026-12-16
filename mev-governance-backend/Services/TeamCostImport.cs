using MevGovernanceBackend.Models;

namespace MevGovernanceBackend.Services;

// Import del foglio «Costo Team»: le risorse (con ambito, grade, COR, e-mail) e le giornate impegnate mese per mese.
// Differenza dall'import «TEAM_LAVORO»: qui NON si toglie nessuno. Chi c'e' gia' si aggiorna, chi manca si aggiunge, le ferie restano.
// Le regole sono qui, senza database, cosi' si provano da sole.
public class CostRow
{
    public string? Risorsa { get; set; }
    public string? Cognome { get; set; }
    public string? Nome { get; set; }
    public string? Email { get; set; }
    public string? Ambito { get; set; }
    public string? Grade { get; set; }
    public decimal? Cor { get; set; }
    /// <summary>Mese (primo giorno) → giornate.</summary>
    public Dictionary<string, decimal>? Giorni { get; set; }
}

public class CostImportPlan
{
    public List<(TeamMember Member, CostRow Row, bool IsNew, string MatchedBy)> Members { get; } = new();
    public List<(TeamMember Member, DateOnly Month, decimal Days)> Efforts { get; } = new();
    public List<string> Warnings { get; } = new();
    public int Created { get; set; }
    public int Updated { get; set; }
    public int EffortsAdded { get; set; }
    public int EffortsUpdated { get; set; }
    public int EffortsRemoved { get; set; }
}

public static class TeamCostImport
{
    public const int MaxRows = 2000, MaxMonths = 120;
    public static string DisplayName(CostRow r) => !string.IsNullOrWhiteSpace(r.Risorsa) ? r.Risorsa!.Trim() : $"{(r.Cognome ?? "").Trim()} {(r.Nome ?? "").Trim()}".Trim();

    /// <summary>Abbina ogni riga a una risorsa esistente: prima l'e-mail (se UNA sola risorsa la ha), poi il nome. Se piu' risorse corrispondono non si indovina: si segnala e si salta.</summary>
    public static (TeamMember? Member, string By, string? Problem) FindMember(CostRow row, IReadOnlyList<TeamMember> members)
    {
        var email = AbsenceCalendar.NormalizeEmail(row.Email);
        if (email != null)
        {
            var byEmail = members.Where(m => AbsenceCalendar.NormalizeEmail(m.Email) == email).ToList();
            if (byEmail.Count == 1) return (byEmail[0], "e-mail", null);
            if (byEmail.Count > 1) return (null, "", $"{DisplayName(row)}: l'e-mail {email} è scritta su più risorse del Team");
        }
        var name = DisplayName(row); var key = AbsenceCalendar.NameKey(name);
        if (key.Length == 0) return (null, "", "una riga senza nome della risorsa");
        var byName = members.Where(m => AbsenceCalendar.NameKey(m.Risorsa) == key).ToList();
        if (byName.Count == 1) return (byName[0], "nome", null);
        if (byName.Count > 1) return (null, "", $"{name}: più risorse del Team hanno lo stesso nome");
        return (null, "", null);
    }

    public static CostImportPlan Plan(IReadOnlyList<CostRow> rows, IReadOnlyList<TeamMember> existing, int ambienteId)
    {
        var plan = new CostImportPlan(); var known = existing.ToList(); var seenInFile = new HashSet<int>(); var seenNew = new Dictionary<string, TeamMember>();
        if (rows.Count > MaxRows) { plan.Warnings.Add($"Il file ha più di {MaxRows} righe: sono state lette solo le prime {MaxRows}."); rows = rows.Take(MaxRows).ToList(); }
        foreach (var row in rows)
        {
            var name = DisplayName(row); if (string.IsNullOrWhiteSpace(name)) { plan.Warnings.Add("Una riga senza il nome della risorsa è stata saltata."); continue; }
            var (member, by, problem) = FindMember(row, known);
            if (problem != null) { plan.Warnings.Add(problem + ": riga saltata."); continue; }
            var isNew = member == null;
            if (isNew)
            {
                var key = AbsenceCalendar.NameKey(name);
                // la stessa persona due volte nel file (due ambiti): una sola risorsa
                if (seenNew.TryGetValue(key, out var again)) { member = again; isNew = false; by = "nome (già nel file)"; plan.Warnings.Add($"{name} compare più volte nel file: si usa una sola risorsa e si sommano i mesi solo se non si ripetono."); }
                else
                {
                    member = new TeamMember { AmbienteId = ambienteId, Risorsa = name, PercImpegno = 100 };
                    seenNew[key] = member; plan.Created++;
                }
            }
            else
            {
                if (!seenInFile.Add(member!.Id)) plan.Warnings.Add($"{name} compare più volte nel file: si applicano tutte le righe, l'ultima prevale.");
                else plan.Updated++;
            }
            // Dati dell'anagrafica: si scrive solo cio' che il file dice. Una cella vuota NON cancella un dato che c'era.
            if (!string.IsNullOrWhiteSpace(row.Ambito)) member!.Ambito = row.Ambito!.Trim();
            if (!string.IsNullOrWhiteSpace(row.Grade)) member!.Grade = row.Grade!.Trim();
            if (row.Cor.HasValue && row.Cor > 0) member!.Cor = Math.Round(row.Cor.Value, 4);
            var mail = AbsenceCalendar.NormalizeEmail(row.Email); if (mail != null) member!.Email = mail;
            plan.Members.Add((member!, row, isNew, by));
            foreach (var (monthText, days) in row.Giorni ?? new())
            {
                if (!DateOnly.TryParseExact(monthText, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var month) || month.Day != 1) { plan.Warnings.Add($"{name}: mese «{monthText}» non valido, saltato."); continue; }
                if (days < 0 || days > 31) { plan.Warnings.Add($"{name}: {days} giornate nel mese {month:yyyy-MM} non sono valide (da 0 a 31): saltate."); continue; }
                plan.Efforts.RemoveAll(e => ReferenceEquals(e.Member, member) && e.Month == month);
                plan.Efforts.Add((member!, month, Math.Round(days, 2)));
            }
        }
        return plan;
    }
}
