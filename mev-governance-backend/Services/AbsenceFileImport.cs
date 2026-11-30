using System.Globalization;
using ClosedXML.Excel;

namespace MevGovernanceBackend.Services;

public record ImportedPerson(string Name, string? Ambito, List<(DateOnly Day, string Code)> Entries, List<(DateOnly Day, string Raw)> Ignored);
public record ImportedFile(string Sheet, List<ImportedPerson> People, List<DateOnly> ClosureDays, DateOnly? From, DateOnly? To, List<string> Months, Dictionary<DateOnly, int> FCounts);

/// <summary>Legge il foglio «FERIE» come lo usate oggi: una riga di mesi (APRILE_2023, …), sotto i giorni 1..31, una riga per risorsa con x / M / P / RP / RF / SP e F per i festivi.
/// Si leggono SOLO le celle dei giorni: le colonne dei totali (con formule) e la legenda non vengono mai interpretate.</summary>
public static class AbsenceFileImport
{
    static readonly string[] MonthNames = { "GENNAIO", "FEBBRAIO", "MARZO", "APRILE", "MAGGIO", "GIUGNO", "LUGLIO", "AGOSTO", "SETTEMBRE", "OTTOBRE", "NOVEMBRE", "DICEMBRE" };

    public static bool TryMonth(string? text, out int year, out int month)
    {
        year = 0; month = 0; var parts = (text ?? "").Trim().ToUpperInvariant().Replace(' ', '_').Split('_', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length != 2 || !int.TryParse(parts[1], out year) || year < 2000 || year > 2100) return false;
        month = Array.IndexOf(MonthNames, parts[0]) + 1; return month > 0;
    }

    /// <summary>Il codice del file diventa un codice dell'app. null = non importato (e finisce nell'elenco dei «non capiti»); «F» e' il festivo e non e' un'assenza.</summary>
    public static string? Map(string raw)
    {
        switch (raw.Trim().ToUpperInvariant()) { case "X": return "X"; case "M": return "M"; case "P": return "P"; case "RP": return "RP"; case "RF": return "RF"; case "SP": return "SP"; default: return null; }
    }

    public static ImportedFile Read(Stream stream)
    {
        using var book = new XLWorkbook(stream);
        var sheet = book.Worksheets.FirstOrDefault(w => string.Equals(w.Name.Trim(), "FERIE", StringComparison.OrdinalIgnoreCase)) ?? book.Worksheets.FirstOrDefault(w => w.Visibility == XLWorksheetVisibility.Visible)
            ?? throw new InvalidDataException("Il file non ha fogli.");
        var last = sheet.LastColumnUsed()?.ColumnNumber() ?? 0;
        // le intestazioni dei mesi: la cella con «APRILE_2023» sta sulla prima colonna del mese (le celle sono unite)
        var starts = new List<(int Column, int Year, int Month)>();
        for (var c = 1; c <= last; c++) if (TryMonth(sheet.Cell(2, c).GetString(), out var y, out var m)) starts.Add((c, y, m));
        if (starts.Count == 0) throw new InvalidDataException("Non trovo i mesi nella seconda riga (es. APRILE_2023). Il foglio deve essere quello delle ferie.");

        var dayColumns = new List<(int Column, DateOnly Day)>();
        for (var i = 0; i < starts.Count; i++)
        {
            var end = i + 1 < starts.Count ? starts[i + 1].Column - 1 : last;
            for (var c = starts[i].Column; c <= end; c++)
            {
                var cell = sheet.Cell(3, c); if (cell.DataType != XLDataType.Number) continue;
                var number = (int)cell.GetDouble(); if (number < 1 || number > DateTime.DaysInMonth(starts[i].Year, starts[i].Month)) continue;
                dayColumns.Add((c, new DateOnly(starts[i].Year, starts[i].Month, number)));
            }
        }

        var people = new List<ImportedPerson>(); var fCount = new Dictionary<DateOnly, int>(); var fOwners = new List<(ImportedPerson Person, DateOnly Day)>();
        var lastRow = sheet.LastRowUsed()?.RowNumber() ?? 0;
        for (var r = 4; r <= lastRow; r++)
        {
            var name = sheet.Cell(r, 2).GetString().Trim(); if (name.Length == 0) break;             // la lista finisce alla prima riga senza nome (sotto c'e' la legenda)
            var person = new ImportedPerson(name, sheet.Cell(r, 1).GetString().Trim() is { Length: > 0 } ambito ? ambito : null, new(), new());
            foreach (var (column, day) in dayColumns)
            {
                var cell = sheet.Cell(r, column); if (cell.IsEmpty() || cell.HasFormula) continue;
                var raw = cell.GetString().Trim(); if (raw.Length == 0) continue;
                if (raw.Equals("F", StringComparison.OrdinalIgnoreCase)) { fCount[day] = fCount.GetValueOrDefault(day) + 1; fOwners.Add((person, day)); continue; }
                var code = Map(raw);
                if (code == null) person.Ignored.Add((day, raw)); else person.Entries.Add((day, code));
            }
            people.Add(person);
        }
        // un nome ripetuto nel file sarebbe ambiguo: si unisce in una sola persona
        // Una «F» e' una chiusura di TUTTI solo se la mettono (quasi) tutti: una «F» isolata, su un giorno che per gli altri e' lavorativo (un ponte), NON chiude nessuno.
        // Per chi l'ha scritta resta una voce non capita, cosi' si vede; le assenze degli altri quel giorno restano assenze vere.
        var closure = new SortedSet<DateOnly>(fCount.Where(f => f.Value * 2 >= people.Count).Select(f => f.Key));
        foreach (var (owner, day) in fOwners)
            if (!closure.Contains(day) && !AbsenceCalendar.IsWeekend(day) && !AbsenceCalendar.NationalHolidays(day.Year).Any(h => h.Day == day)) owner.Ignored.Add((day, "F"));
        var merged = people.GroupBy(p => AbsenceCalendar.NameKey(p.Name)).Select(g => g.Count() == 1 ? g.First() : new ImportedPerson(g.First().Name, g.First().Ambito, g.SelectMany(p => p.Entries).GroupBy(e => e.Day).Select(x => x.Last()).ToList(), g.SelectMany(p => p.Ignored).ToList())).ToList();
        var months = starts.Select(s => $"{AbsenceReport.MonthName(s.Month)} {s.Year}").ToList();
        var ordered = starts.Select(s => new DateOnly(s.Year, s.Month, 1)).OrderBy(d => d).ToList();
        return new ImportedFile(sheet.Name, merged, closure.ToList(), ordered.First(), ordered.Last().AddMonths(1).AddDays(-1), months, fCount);
    }

    public static string Describe(DateOnly day) => day.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture);
}
