using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;

namespace MevGovernanceBackend.Services;

// La «Data Ingresso» di una risorsa che non ce l'ha si ricava dal calendario «Gestione Presenze»: e' il PRIMO giorno con un giorno di lavoro (L, LM o LP).
//  * Si scrive SOLO dove la data e' vuota: una data gia' presente (dal file del Team o scritta a mano) non si tocca mai.
//  * Non contano le L scritte da «Riempi con L» (marchio «fill»): quel riempimento parte dal primo giorno del periodo scelto, e l'ingresso sarebbe un dato inventato.
//    Se una persona le modifica a mano perdono il marchio e da quel momento contano.
//  * Se la Data Uscita e' prima di quel giorno non si scrive niente (date incoerenti: lo decide una persona).
public static class EntryDates
{
    /// <summary>Per ogni risorsa del contratto SENZA Data Ingresso e CON almeno un giorno di lavoro valido: il primo giorno. Non scrive.</summary>
    public static Dictionary<int, DateOnly> Compute(AppDbContext db, int environment)
    {
        var empty = db.TeamMembers.Where(t => t.AmbienteId == environment && t.DataIngresso == null).Select(t => new { t.Id, t.DataUscita }).ToList();
        if (empty.Count == 0) return new Dictionary<int, DateOnly>();
        var ids = empty.Select(m => m.Id).ToList();
        var work = db.TeamAbsences.Where(a => a.AmbienteId == environment && ids.Contains(a.TeamMemberId) && (a.Kind == "L" || a.Kind == "LM" || a.Kind == "LP"))
            .Select(a => new { a.TeamMemberId, a.Day, a.Source, a.Kind }).ToList()
            .Where(a => AbsenceCalendar.IsWork(a.Kind) && a.Source != AbsenceCalendar.FillSource);
        var first = work.GroupBy(a => a.TeamMemberId).ToDictionary(g => g.Key, g => g.Min(a => a.Day));
        var result = new Dictionary<int, DateOnly>();
        foreach (var member in empty)
            if (first.TryGetValue(member.Id, out var day) && (member.DataUscita == null || day <= member.DataUscita)) result[member.Id] = day;
        return result;
    }

    /// <summary>Scrive le date calcolate sulle risorse (solo dove la data e' ancora vuota). Non salva: lo fa chi chiama. Restituisce quante ne ha scritte.</summary>
    public static int Apply(AppDbContext db, int environment, IReadOnlyDictionary<int, DateOnly> dates)
    {
        if (dates.Count == 0) return 0;
        var ids = dates.Keys.ToList(); var written = 0;
        foreach (var member in db.TeamMembers.Where(t => t.AmbienteId == environment && ids.Contains(t.Id)).ToList())
            if (member.DataIngresso == null) { member.DataIngresso = dates[member.Id]; written++; }
        return written;
    }

    /// <summary>Calcola e scrive in un colpo solo, e salva. Per i punti dove il calendario e' appena cambiato.</summary>
    public static int Sync(AppDbContext db, int environment)
    {
        var written = Apply(db, environment, Compute(db, environment));
        if (written > 0) db.SaveChanges();
        return written;
    }
}
