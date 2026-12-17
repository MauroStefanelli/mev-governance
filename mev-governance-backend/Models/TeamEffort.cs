namespace MevGovernanceBackend.Models;

/// <summary>Le giornate impegnate da una risorsa del Team in un mese (dal foglio «Costo Team» del file Excel). Il costo non si salva: e' sempre giornate x COR della risorsa.</summary>
public class TeamEffort
{
    public int Id { get; set; }
    public int AmbienteId { get; set; }
    public int TeamMemberId { get; set; }
    /// <summary>Il primo giorno del mese (es. 2026-03-01).</summary>
    public DateOnly Month { get; set; }
    public decimal Days { get; set; }
    /// <summary>Le giornate che l'ultimo import ha messo nel calendario «Gestione Presenze» per questo mese. Servono a capire se un nuovo import cambia qualcosa.</summary>
    public decimal? AppliedDays { get; set; }
}
