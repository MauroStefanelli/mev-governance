namespace MevGovernanceBackend.Models;

/// <summary>Un giorno di assenza di una risorsa del Team. Un solo tipo per giorno (vedi AbsenceKinds).</summary>
public class TeamAbsence
{
    public int Id { get; set; }
    public int AmbienteId { get; set; }
    public int TeamMemberId { get; set; }
    public DateOnly Day { get; set; }
    /// <summary>X giorno intero, M mattina, P pomeriggio, RP recupero PIP, RF recupero ferie, SP Santo Patrono.</summary>
    public string Kind { get; set; } = "X";
    public string? UpdatedBy { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Un giorno festivo AGGIUNTO a quelli nazionali (es. il patrono della sede). Quelli nazionali sono calcolati, non salvati.</summary>
public class TeamHoliday
{
    public int Id { get; set; }
    public int AmbienteId { get; set; }
    public DateOnly Day { get; set; }
    public string Name { get; set; } = "";
}
