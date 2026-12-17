using System.Globalization;
using System.Text;
using MevGovernanceBackend.Models;

namespace MevGovernanceBackend.Services;

/// <summary>Un tipo di assenza: il codice che si scrive nel calendario, quanto pesa e in quale totale finisce.</summary>
public record AbsenceKind(string Code, string Label, decimal Weight, string Group, string Color);

/// <summary>Le regole di ferie e permessi: tipi, festivita' italiane, giorni lavorativi e totali. Una sola fonte per la pagina, l'import e l'export.</summary>
public static class AbsenceCalendar
{
    // Gruppi: «ferie» (ferie e permessi), «recupero» (recuperi), «patrono» (festa del patrono). Mattina e pomeriggio valgono mezza giornata.
    public static readonly IReadOnlyList<AbsenceKind> Kinds = new[]
    {
        new AbsenceKind("X",  "Giorno intero",  1.0m, "ferie",    "92D050"),
        new AbsenceKind("M",  "Mattina",        0.5m, "ferie",    "FFE699"),
        new AbsenceKind("P",  "Pomeriggio",     0.5m, "ferie",    "9DC3E6"),
        new AbsenceKind("RP", "Recupero PIP",   1.0m, "recupero", "C9A0DC"),
        new AbsenceKind("RF", "Recupero ferie", 1.0m, "recupero", "F4B183"),
        new AbsenceKind("SP", "Santo Patrono",  1.0m, "patrono",  "FF99CC"),
        // Giorni di LAVORO (non sono assenze): L giorno intero, LM mattina, LP pomeriggio. Stanno nel gruppo «lavoro»: non entrano in ferie, recuperi, patrono ne' disponibili, e sono quelli che hanno un costo.
        new AbsenceKind("L",  "Lavoro",          1.0m, "lavoro",   "5B9BD5"),
        new AbsenceKind("LM", "Lavoro mattina",  0.5m, "lavoro",   "9BC2E6"),
        new AbsenceKind("LP", "Lavoro pomeriggio", 0.5m, "lavoro", "BDD7EE"),
    };
    public const string WorkGroup = "lavoro";
    public static bool IsWork(string? code) => string.Equals(Find(code)?.Group, WorkGroup, StringComparison.Ordinal);
    public static AbsenceKind? Find(string? code) => Kinds.FirstOrDefault(k => string.Equals(k.Code, (code ?? "").Trim(), StringComparison.OrdinalIgnoreCase));

    // ---- festivita' nazionali italiane (calcolate: nessuna tabella da tenere aggiornata) ----
    public static DateOnly Easter(int year)
    {
        // Algoritmo di Gauss/Meeus per il calendario gregoriano.
        int a = year % 19, b = year / 100, c = year % 100, d = b / 4, e = b % 4, f = (b + 8) / 25, g = (b - f + 1) / 3;
        int h = (19 * a + b - d - g + 15) % 30, i = c / 4, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = (a + 11 * h + 22 * l) / 451;
        int month = (h + l - 7 * m + 114) / 31, day = (h + l - 7 * m + 114) % 31 + 1;
        return new DateOnly(year, month, day);
    }

    public static IReadOnlyList<(DateOnly Day, string Name)> NationalHolidays(int year) => new List<(DateOnly, string)>
    {
        (new(year, 1, 1), "Capodanno"), (new(year, 1, 6), "Epifania"), (Easter(year).AddDays(1), "Lunedì dell’Angelo"),
        (new(year, 4, 25), "Festa della Liberazione"), (new(year, 5, 1), "Festa del Lavoro"), (new(year, 6, 2), "Festa della Repubblica"),
        (new(year, 8, 15), "Ferragosto"), (new(year, 11, 1), "Ognissanti"), (new(year, 12, 8), "Immacolata Concezione"),
        (new(year, 12, 25), "Natale"), (new(year, 12, 26), "Santo Stefano"),
    };

    /// <summary>I festivi del periodo: nazionali (calcolati) piu' quelli aggiunti dal team.</summary>
    public static SortedDictionary<DateOnly, string> Holidays(DateOnly from, DateOnly to, IEnumerable<TeamHoliday>? custom = null)
    {
        var result = new SortedDictionary<DateOnly, string>();
        for (var y = from.Year; y <= to.Year; y++) foreach (var (day, name) in NationalHolidays(y)) if (day >= from && day <= to) result[day] = name;
        foreach (var h in custom ?? Enumerable.Empty<TeamHoliday>()) if (h.Day >= from && h.Day <= to) result[h.Day] = string.IsNullOrWhiteSpace(h.Name) ? "Festività" : h.Name;
        return result;
    }

    public static bool IsWeekend(DateOnly day) => day.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday;
    public static bool IsWorkingDay(DateOnly day, IReadOnlyDictionary<DateOnly, string> holidays) => !IsWeekend(day) && !holidays.ContainsKey(day);
    public static int WorkingDays(DateOnly from, DateOnly to, IReadOnlyDictionary<DateOnly, string> holidays)
    {
        var count = 0; for (var day = from; day <= to; day = day.AddDays(1)) if (IsWorkingDay(day, holidays)) count++; return count;
    }

    /// <summary>I totali di una risorsa in un periodo. «Disponibili» = giorni lavorativi meno tutte le assenze (anche i recuperi e il patrono, che non si lavora).</summary>
    // «Lavorati»: le giornate segnate dall'import del foglio «Costo Team» (X e M con Source = «import»). Sono giorni LAVORATI, non assenze: non entrano in ferie, recuperi, patrono, totale ne' disponibili.
    public record Totals(decimal Ferie, decimal Recuperi, decimal Patrono, decimal Assenze, int WorkingDays, decimal Available, decimal Worked = 0);
    public const string ImportSource = "import";
    /// <summary>Marchio delle L scritte da «Riempi con L»: non fissano la Data Ingresso (il riempimento parte dal primo giorno del periodo scelto). Se una persona le tocca a mano il marchio sparisce.</summary>
    public const string FillSource = "fill";
    public static bool IsWorkedDay(TeamAbsence a) => IsWork(a.Kind);                  // un giorno e' «lavorato» se il suo TIPO e' di lavoro (L, LM, LP): non dipende da chi l'ha messo
    public static Totals TotalsFor(IEnumerable<TeamAbsence> absences, DateOnly from, DateOnly to, IReadOnlyDictionary<DateOnly, string> holidays)
    {
        decimal ferie = 0, recuperi = 0, patrono = 0, worked = 0;
        foreach (var a in absences)
        {
            if (a.Day < from || a.Day > to || !IsWorkingDay(a.Day, holidays)) continue;       // un'assenza caduta su un festivo non toglie nulla
            var kind = Find(a.Kind); if (kind == null) continue;
            if (IsWorkedDay(a)) { worked += kind.Weight; continue; }                        // giorno lavorato (dall'import): non e' un'assenza
            if (kind.Group == "ferie") ferie += kind.Weight; else if (kind.Group == "recupero") recuperi += kind.Weight; else patrono += kind.Weight;
        }
        var working = WorkingDays(from, to, holidays); var total = ferie + recuperi + patrono;
        return new Totals(ferie, recuperi, patrono, total, working, Math.Max(0, working - total), worked);
    }

    // ---- email: l'unico dato che lega un utente a una risorsa del Team ----
    /// <summary>Email pronta per il confronto: senza spazi (anche quelli invisibili di Excel: quello di larghezza zero va tolto a mano, quello non separabile lo toglie gia' Trim) e in minuscolo. Una stringa che non e' un indirizzo (senza @, con spazi in mezzo) vale «nessuna email».</summary>
    public static string? NormalizeEmail(string? value)
    {
        var text = (value ?? "").Replace("\u200B", "").Trim().TrimEnd('.', ';', ',').Trim().ToLowerInvariant();
        if (text.StartsWith("mailto:")) text = text[7..].Trim();
        var at = text.IndexOf('@');
        return text.Length > 3 && at > 0 && at == text.LastIndexOf('@') && at < text.Length - 1 && !text.Any(char.IsWhiteSpace) ? text : null;
    }

    // ---- nomi: il file usa «Cognome Nome», la pagina Team puo' avere «Nome Cognome» ----
    public static string NameKey(string? name)
    {
        var folded = new StringBuilder();
        foreach (var ch in (name ?? "").Normalize(NormalizationForm.FormD)) { var cat = CharUnicodeInfo.GetUnicodeCategory(ch); if (cat != UnicodeCategory.NonSpacingMark) folded.Append(char.IsLetterOrDigit(ch) ? char.ToLowerInvariant(ch) : ' '); }
        return string.Join(' ', folded.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries).Order(StringComparer.Ordinal));
    }

    /// <summary>Abbina un nome del file a una risorsa del Team: prima uguale a meno dell'ordine, poi (solo se UNA sola) con le parole del nome contenute nell'altro.</summary>
    public static (TeamMember? Member, bool Approximate) Match(string name, IReadOnlyList<TeamMember> members)
    {
        var key = NameKey(name); if (key.Length == 0) return (null, false);
        var exact = members.Where(m => NameKey(m.Risorsa) == key).ToList(); if (exact.Count == 1) return (exact[0], false); if (exact.Count > 1) return (null, false);
        var words = key.Split(' ').ToHashSet();
        var loose = members.Where(m => { var other = NameKey(m.Risorsa).Split(' ').ToHashSet(); return other.Count >= 2 && words.Count >= 2 && (other.IsSubsetOf(words) || words.IsSubsetOf(other)); }).ToList();
        return loose.Count == 1 ? (loose[0], true) : (null, false);
    }
}
