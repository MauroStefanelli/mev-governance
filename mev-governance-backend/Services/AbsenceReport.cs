using System.Globalization;
using MevGovernanceBackend.Models;

namespace MevGovernanceBackend.Services;

public record AbsenceDayInfo(int Day, string Weekday, bool Weekend, string? Holiday);
public record AbsenceRow(int MemberId, string Name, string? Ambito, Dictionary<int, string> Cells, AbsenceCalendar.Totals Totals);
public record AbsenceMonth(int Year, int Month, string Label, int WorkingDays, List<AbsenceDayInfo> Days, List<AbsenceRow> Rows);

/// <summary>Il calendario di un periodo, mese per mese: e' LO STESSO oggetto che disegna la griglia, il PDF e l'Excel, cosi' i totali non possono differire.</summary>
public static class AbsenceReport
{
    static readonly CultureInfo It = CultureInfo.GetCultureInfo("it-IT");
    static readonly string[] Letters = { "D", "L", "M", "M", "G", "V", "S" };      // domenica … sabato
    public static string MonthName(int month) => It.TextInfo.ToTitleCase(It.DateTimeFormat.GetMonthName(month));

    public static List<AbsenceMonth> Build(DateOnly from, DateOnly to, IReadOnlyList<TeamMember> members, IReadOnlyList<TeamAbsence> absences, IReadOnlyList<TeamHoliday> customHolidays)
    {
        var months = new List<AbsenceMonth>();
        var first = new DateOnly(from.Year, from.Month, 1); var last = new DateOnly(to.Year, to.Month, DateTime.DaysInMonth(to.Year, to.Month));
        var holidays = AbsenceCalendar.Holidays(first, last, customHolidays);
        for (var start = first; start <= last; start = start.AddMonths(1))
        {
            var end = new DateOnly(start.Year, start.Month, DateTime.DaysInMonth(start.Year, start.Month));
            var days = Enumerable.Range(1, end.Day).Select(d => { var date = new DateOnly(start.Year, start.Month, d); return new AbsenceDayInfo(d, Letters[(int)date.DayOfWeek], AbsenceCalendar.IsWeekend(date), holidays.TryGetValue(date, out var name) ? name : null); }).ToList();
            var inMonth = absences.Where(a => a.Day >= start && a.Day <= end).ToList();
            var rows = members
                .Where(m => (m.DataIngresso == null || m.DataIngresso <= end) && (m.DataUscita == null || m.DataUscita >= start) || inMonth.Any(a => a.TeamMemberId == m.Id))
                .OrderBy(m => string.IsNullOrWhiteSpace(m.Ambito) ? 1 : 0).ThenBy(m => m.Ambito ?? "", StringComparer.OrdinalIgnoreCase).ThenBy(m => m.Risorsa, StringComparer.OrdinalIgnoreCase)
                .Select(m =>
                {
                    var mine = inMonth.Where(a => a.TeamMemberId == m.Id).ToList();
                    var cells = mine.Where(a => AbsenceCalendar.Find(a.Kind) != null).ToDictionary(a => a.Day.Day, a => AbsenceCalendar.Find(a.Kind)!.Code);
                    return new AbsenceRow(m.Id, m.Risorsa, string.IsNullOrWhiteSpace(m.Ambito) ? null : m.Ambito, cells, AbsenceCalendar.TotalsFor(mine, start, end, holidays));
                }).ToList();
            months.Add(new AbsenceMonth(start.Year, start.Month, $"{MonthName(start.Month)} {start.Year}", AbsenceCalendar.WorkingDays(start, end, holidays), days, rows));
        }
        return months;
    }
}
