using MevGovernanceBackend.Models;

namespace MevGovernanceBackend.Services;

// L'anagrafica aziendale (file BCS, pagina «Staffing»): la logica senza database, cosi' si prova da sola.
//  * Una persona si riconosce dalla MATRICOLA (PERN), non dal nome: nel file ci sono omonimi con matricole diverse.
//  * Il COR non e' nel file (e' sempre 0): si ricava dall'ADRC con un coefficiente (1,5625 di partenza, scelto dall'Admin).
//  * Il confronto con il Team abbina per e-mail (se una sola risorsa la ha), poi per nome (se una sola persona ha quel nome); se resta un dubbio non decide: lo dice.
public static class StaffDirectory
{
    public const int MaxPeople = 30000;
    public const decimal DefaultCorFactor = 1.5625m;
    public const decimal MinCorFactor = 0.01m;
    public const decimal MaxCorFactor = 10m;

    /// <summary>Una persona come arriva dal browser, gia' estratta dal file.</summary>
    public record Row(string? Pern, string? Name, string? Email, string? Grade, string? Cdc, string? Practice, decimal? Adrc);

    public class Plan
    {
        public List<StaffEntry> Entries { get; } = new();
        public List<string> Warnings { get; } = new();
        public int Skipped { get; set; }
        public int Duplicates { get; set; }
    }

    static string? Clean(string? value, int max) { var text = (value ?? "").Trim(); return text.Length == 0 ? null : (text.Length > max ? text[..max] : text); }

    /// <summary>La matricola scritta sempre allo stesso modo (numero o testo, senza spazi ne' «.0»).</summary>
    public static string? NormalizePern(string? value)
    {
        var text = (value ?? "").Trim(); if (text.Length == 0) return null;
        if (text.EndsWith(".0", StringComparison.Ordinal) && text[..^2].All(char.IsDigit)) text = text[..^2];
        return text.Length > 40 ? null : text;
    }

    /// <summary>L'elenco da salvare: righe senza matricola o senza nome scartate (e contate), matricole ripetute: vale l'ultima (e si dice), ADRC negativo o assurdo ignorato.</summary>
    public static Plan Build(IEnumerable<Row>? rows, int ambienteId)
    {
        var plan = new Plan(); var byPern = new Dictionary<string, StaffEntry>(StringComparer.Ordinal); var count = 0;
        foreach (var row in rows ?? Enumerable.Empty<Row>())
        {
            if (++count > MaxPeople) { plan.Warnings.Add($"Il file ha più di {MaxPeople} persone: ho letto le prime {MaxPeople}."); break; }
            var pern = NormalizePern(row.Pern); var name = Clean(row.Name, 200);
            if (pern == null || name == null) { plan.Skipped++; continue; }
            decimal? adrc = row.Adrc is > 0 and < 100000 ? Math.Round(row.Adrc.Value, 4) : null;
            var entry = new StaffEntry { AmbienteId = ambienteId, Pern = pern, Name = name, NameKey = AbsenceCalendar.NameKey(name), Squashed = Squash(name), Email = AbsenceCalendar.NormalizeEmail(row.Email), Grade = Clean(row.Grade, 40), Cdc = Clean(row.Cdc, 60), Practice = Clean(row.Practice, 120), Adrc = adrc };
            if (byPern.ContainsKey(pern)) plan.Duplicates++;
            byPern[pern] = entry;
        }
        plan.Entries.AddRange(byPern.Values);
        if (plan.Skipped > 0) plan.Warnings.Add($"{plan.Skipped} righe senza matricola o senza nome non sono state importate.");
        if (plan.Duplicates > 0) plan.Warnings.Add($"{plan.Duplicates} matricole comparivano più volte: vale l'ultima riga.");
        return plan;
    }

    /// <summary>COR = ADRC x coefficiente, a due decimali (mezzo centesimo verso l'alto, come il costo). Senza ADRC non c'e' COR.</summary>
    public static decimal? CorFrom(decimal? adrc, decimal factor) => adrc is > 0 ? Math.Round(adrc.Value * factor, 2, MidpointRounding.AwayFromZero) : null;
    public static bool ValidFactor(decimal factor) => factor >= MinCorFactor && factor <= MaxCorFactor;

    /// <summary>I valori che la scheda di una risorsa riceve scegliendo una persona. L'ADRC e' a due decimali come nel Team.</summary>
    public record Fill(string Pern, string Name, string? Email, string? Grade, string? Cdc, string? Practice, decimal? Adrc, decimal? Cor);
    public static Fill FillFor(StaffEntry entry, decimal factor) => new(entry.Pern, entry.Name, entry.Email, entry.Grade, entry.Cdc, entry.Practice, entry.Adrc is > 0 ? Math.Round(entry.Adrc.Value, 2, MidpointRounding.AwayFromZero) : null, CorFrom(entry.Adrc, factor));

    /// <summary>Il testo senza accenti, maiuscole, apostrofi ne' spazi: «D'ANGELO», «d angelo» e «dangelo» diventano tutti «dangelo». Serve alla ricerca, dove si scrive come viene.</summary>
    public static string Squash(string? text)
    {
        var sb = new System.Text.StringBuilder();
        foreach (var ch in (text ?? "").Normalize(System.Text.NormalizationForm.FormD))
            if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(ch) != System.Globalization.UnicodeCategory.NonSpacingMark && char.IsLetterOrDigit(ch)) sb.Append(char.ToLowerInvariant(ch));
        return sb.ToString();
    }

    /// <summary>
    /// La ricerca: tutte le parole del testo devono comparire nel nome, in qualsiasi ordine, senza accenti ne' maiuscole («rossi mario» trova «MARIO ROSSI»).
    /// Prima chi ha il nome UGUALE, poi chi ha le parole intere, poi chi le ha all'inizio, poi gli altri; a parita' per nome. Con meno di 2 caratteri non si cerca.
    /// </summary>
    public static List<StaffEntry> Search(IReadOnlyList<StaffEntry> entries, string? text, int limit = 30)
    {
        var key = AbsenceCalendar.NameKey(text); if ((text ?? "").Trim().Length < 2 || key.Length == 0) return new List<StaffEntry>();
        // le parole si cercano senza apostrofi: «dangelo» trova D'ANGELO, e «d angelo» anche
        var words = (text ?? "").Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries).Select(Squash).Where(w => w.Length > 0).ToArray(); if (words.Length == 0) return new List<StaffEntry>();
        // 0 = il nome e' uguale a quello cercato; 1 = ogni parola cercata e' una parola intera del nome; 2 = ogni parola e' l'inizio di una parola; 3 = compare solo dentro
        int Rank(StaffEntry e) { if (e.NameKey == key) return 0; var parts = e.NameKey.Split(' '); if (words.All(w => parts.Any(p => Squash(p) == w))) return 1; return words.All(w => parts.Any(p => Squash(p).StartsWith(w, StringComparison.Ordinal))) ? 2 : 3; }
        bool Matches(StaffEntry e) { var flat = e.Squashed.Length > 0 ? e.Squashed : Squash(e.Name); return words.All(w => flat.Contains(w, StringComparison.Ordinal)); }
        return entries.Where(Matches)
            .OrderBy(Rank).ThenBy(e => e.Name, StringComparer.Create(new System.Globalization.CultureInfo("it-IT"), true)).ThenBy(e => e.Pern, StringComparer.Ordinal).Take(Math.Clamp(limit, 1, 100)).ToList();
    }

    // ---- confronto con le risorse del Team dopo un nuovo file ----
    public record Change(string Field, string Label, string? Old, string? New);
    public record Diff(int MemberId, string Name, string Pern, string Reason, List<Change> Changes);
    public record Compare(List<Diff> Diffs, int Same, List<string> NotFound, List<string> Ambiguous);

    static string? Text(string? value) { var t = (value ?? "").Trim(); return t.Length == 0 ? null : t; }
    static string? Money(decimal? value) => value?.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture);

    /// <summary>Il COR della risorsa e' CALCOLATO (ADRC x coefficiente, dell'ADRC attuale o di quello da cui era stato calcolato prima) e non scritto a mano.</summary>
    public static bool IsDerivedCor(TeamMember member, decimal factor)
    {
        if (member.Cor == null) return false;
        var cor = Math.Round(member.Cor.Value, 2, MidpointRounding.AwayFromZero);
        return (member.Adrc is > 0 && CorFrom(member.Adrc, factor) == cor) || (member.CorBasis is > 0 && CorFrom(member.CorBasis, factor) == cor);
    }

    /// <summary>
    /// Per ogni risorsa del Team trovata nell'elenco, cosa cambierebbe: GRADE, CDC, Practice, ADRC e COR. Il COR cambia solo se la risorsa lo aveva uguale a ADRC x coefficiente
    /// (un COR scritto a mano e' una scelta: non lo si tocca). Una risorsa il cui nome corrisponde a piu' persone, o nessuna, non si tocca: e' elencata a parte.
    /// </summary>
    public static Compare CompareWithTeam(IReadOnlyList<TeamMember> members, IReadOnlyList<StaffEntry> entries, decimal factor)
    {
        var byEmail = entries.Where(e => e.Email != null).GroupBy(e => e.Email!).ToDictionary(g => g.Key, g => g.ToList());
        var byKey = entries.GroupBy(e => e.NameKey).ToDictionary(g => g.Key, g => g.ToList());
        var diffs = new List<Diff>(); var notFound = new List<string>(); var ambiguous = new List<string>(); var same = 0;
        foreach (var member in members)
        {
            StaffEntry? hit = null; var reason = "";
            var mail = AbsenceCalendar.NormalizeEmail(member.Email);
            if (mail != null && byEmail.TryGetValue(mail, out var byMail) && byMail.Count == 1) { hit = byMail[0]; reason = "e-mail"; }
            else
            {
                var key = AbsenceCalendar.NameKey(member.Risorsa);
                if (!byKey.TryGetValue(key, out var byName)) { notFound.Add(member.Risorsa); continue; }
                if (byName.Count > 1)
                {
                    // piu' persone con lo stesso nome: la matricola (PERN) scritta nei dati di dettaglio della risorsa puo' sciogliere il dubbio. Il Corp ID e' un'altra cosa (il codice di accesso) e non c'entra.
                    var pern = member.Pern ?? ""; var picked = pern.Length == 0 ? null : byName.FirstOrDefault(e => string.Equals(e.Pern, pern, StringComparison.OrdinalIgnoreCase));
                    if (picked == null) { ambiguous.Add(member.Risorsa); continue; }
                    hit = picked; reason = "matricola";
                }
                else { hit = byName[0]; reason = "nome"; }
            }
            var changes = new List<Change>();
            void Add(string field, string label, string? oldValue, string? newValue) { if (newValue != null && !string.Equals(Text(oldValue), newValue, StringComparison.Ordinal)) changes.Add(new Change(field, label, Text(oldValue), newValue)); }
            Add("grade", "GRADE", member.Grade, Text(hit.Grade)); Add("cdc", "CDC", member.Cdc, Text(hit.Cdc)); Add("practice", "Practice", member.Practice, Text(hit.Practice));
            var adrc = hit.Adrc is > 0 ? Math.Round(hit.Adrc.Value, 2, MidpointRounding.AwayFromZero) : (decimal?)null;
            Add("adrc", "ADRC", Money(member.Adrc), Money(adrc));
            // il COR si aggiorna con l'ADRC solo se prima era ADRC x coefficiente (cioe' calcolato e non scritto a mano)
            if ((member.Cor == null || IsDerivedCor(member, factor)) && adrc != null) Add("cor", "COR", Money(member.Cor), Money(CorFrom(adrc, factor)));
            if (changes.Count == 0) same++; else diffs.Add(new Diff(member.Id, member.Risorsa, hit.Pern, reason, changes));
        }
        return new Compare(diffs, same, notFound, ambiguous);
    }
}
