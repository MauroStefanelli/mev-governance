using MevGovernanceBackend.Models;

namespace MevGovernanceBackend.Services;

// Le giornate lavorate e il loro costo si calcolano SEMPRE dal calendario «Gestione Presenze» del contratto: ogni X vale una giornata, ogni M o P mezza giornata,
// e ogni giornata costa il COR della risorsa. Niente e' salvato: se si aggiunge, toglie o cambia un giorno, o cambia il COR, il costo cambia da solo.
// Le regole stanno qui, senza database, cosi' si provano da sole.
public record WorkedMonth(int MemberId, string Month, decimal Days, decimal? Cost);

public static class WorkedDays
{
    /// <summary>I tipi di giorno che contano come giornata lavorata, con il loro peso: L (lavoro) 1, LM e LP (mezza giornata) 0,5. Ferie e permessi (X, M, P), recuperi (RP, RF) e Santo Patrono (SP) no: non sono giornate lavorate e non costano.</summary>
    public static decimal Weight(string? kind) => (kind ?? "").Trim().ToUpperInvariant() switch { "L" => 1m, "LM" => 0.5m, "LP" => 0.5m, _ => 0m };

    /// <summary>Il costo di una quantita' di giornate: giornate x COR, a due decimali (mezzo centesimo verso l'alto, come nel browser). Senza COR (vuoto o zero) il costo non c'e': non si inventa zero.</summary>
    public static decimal? Cost(decimal days, decimal? cor) => cor is > 0 ? Math.Round(days * cor.Value, 2, MidpointRounding.AwayFromZero) : null;      // mezzo centesimo verso l'alto: lo stesso arrotondamento che usa il browser

    /// <summary>
    /// Per ogni risorsa e mese con almeno una giornata lavorata: giornate e costo. «holidays»: un'assenza scritta su un sabato, una domenica o un festivo non e' una giornata
    /// lavorata (come nei totali del calendario). Le risorse di altri contratti non entrano: si passano solo quelle del contratto.
    /// </summary>
    public static List<WorkedMonth> Compute(IEnumerable<TeamAbsence> absences, IEnumerable<TeamMember> members, IReadOnlyDictionary<DateOnly, string> holidays)
    {
        var cor = members.ToDictionary(m => m.Id, m => m.Cor);
        return absences
            .Where(a => cor.ContainsKey(a.TeamMemberId) && Weight(a.Kind) > 0 && AbsenceCalendar.IsWorkingDay(a.Day, holidays))
            .GroupBy(a => (a.TeamMemberId, a.Day.Year, a.Day.Month))
            .Select(g => { var days = g.Sum(a => Weight(a.Kind)); return new WorkedMonth(g.Key.TeamMemberId, $"{g.Key.Year:0000}-{g.Key.Month:00}", days, Cost(days, cor[g.Key.TeamMemberId])); })
            .OrderBy(w => w.MemberId).ThenBy(w => w.Month).ToList();
    }
}
