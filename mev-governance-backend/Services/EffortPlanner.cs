using MevGovernanceBackend.Models;

namespace MevGovernanceBackend.Services;

// Dalle giornate lavorate di un mese ai giorni del calendario: «7,5 giornate» diventano 7 giorni interi (X) piu' una mezza giornata (M), scelti a caso fra i giorni lavorativi LIBERI del mese.
// Tutto qui e' puro (nessun database): il caso e' un seme, cosi' lo stesso mese dello stesso lavoratore da' sempre gli stessi giorni (rifare l'import non li sposta) e si puo' provare.
public record PlannedDay(DateOnly Day, string Kind);

public record EffortPlan(List<PlannedDay> Days, decimal Placed, decimal Missing, int FreeDays, int WorkingDays);

public static class EffortPlanner
{
    public const string FullDay = "L", HalfDay = "LM";           // l'import crea giorni di LAVORO: L (intero) e LM (mezza giornata). Le X restano le ferie.

    /// <summary>Le giornate che il calendario puo' rappresentare: mezzi giorni (un quarto di giornata non esiste), per difetto.</summary>
    public static decimal Representable(decimal days) => Math.Floor(days * 2m) / 2m;

    /// <summary>I giorni lavorativi di un mese (niente sabato, domenica, festivi).</summary>
    public static List<DateOnly> WorkingDaysOf(DateOnly month, IReadOnlyDictionary<DateOnly, string> holidays)
    {
        var first = new DateOnly(month.Year, month.Month, 1); var last = first.AddMonths(1).AddDays(-1);
        var days = new List<DateOnly>(); for (var d = first; d <= last; d = d.AddDays(1)) if (AbsenceCalendar.IsWorkingDay(d, holidays)) days.Add(d);
        return days;
    }

    /// <summary>Un seme stabile da risorsa e mese (non usa il generatore casuale del sistema: quello cambia a ogni avvio).</summary>
    public static int Seed(int memberId, DateOnly month) { unchecked { var h = 17; h = h * 31 + memberId; h = h * 31 + month.Year; h = h * 31 + month.Month; return h; } }

    /// <summary>
    /// Sceglie i giorni. «busy»: i giorni gia' occupati da altre assenze (non si toccano). Le giornate si arrotondano al mezzo giorno piu' vicino verso il basso
    /// (un quarto di giornata non esiste nel calendario). Se i giorni liberi non bastano si mette quello che c'e' e si dice quanto manca.
    /// </summary>
    public static EffortPlan Plan(decimal days, DateOnly month, IReadOnlyDictionary<DateOnly, string> holidays, ISet<DateOnly> busy, int seed)
    {
        var working = WorkingDaysOf(month, holidays); var free = working.Where(d => !busy.Contains(d)).ToList();
        var want = Representable(days); if (want <= 0) return new EffortPlan(new List<PlannedDay>(), 0, 0, free.Count, working.Count);
        var whole = (int)Math.Floor(want); var half = want - whole > 0;
        var rng = new Random(seed); var shuffled = free.OrderBy(_ => rng.Next()).ToList();     // mescolati in modo ripetibile (stesso seme, stesso ordine)
        var chosen = new List<PlannedDay>(); var placed = 0m;
        foreach (var d in shuffled.Take(whole)) { chosen.Add(new PlannedDay(d, FullDay)); placed += 1m; }
        if (half && shuffled.Count > chosen.Count) { chosen.Add(new PlannedDay(shuffled[chosen.Count], HalfDay)); placed += 0.5m; }
        chosen.Sort((a, b) => a.Day.CompareTo(b.Day));
        return new EffortPlan(chosen, placed, want - placed, free.Count, working.Count);
    }
}
