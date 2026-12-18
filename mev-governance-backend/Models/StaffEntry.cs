namespace MevGovernanceBackend.Models;

/// <summary>
/// Una persona dell'anagrafica aziendale (file BCS, pagina «Staffing»): serve a compilare la scheda di una risorsa del Team scegliendola da un elenco.
/// Si riconosce dal PERN (la matricola, unica in tutto il file): il nome NON basta, perche' ci sono omonimi (CATAPANO ANGELO ha due matricole).
/// L'elenco e' per contratto e si sostituisce per intero a ogni nuovo file: chi non e' piu' nel file sparisce dall'elenco (le risorse del Team gia' create non cambiano).
/// </summary>
public class StaffEntry
{
    public int Id { get; set; }
    public int AmbienteId { get; set; }
    /// <summary>La matricola (PERN): chiave della persona nel file. Mai vuota.</summary>
    public string Pern { get; set; } = "";
    /// <summary>Cognome e nome come scritti nel file, senza il «(grade)» finale. Es. «FAGOTTI MARCO».</summary>
    public string Name { get; set; } = "";
    /// <summary>Il nome senza accenti e in minuscolo, con le parole in ordine alfabetico: serve a cercare e ad abbinare «Rossi Mario» a «Mario Rossi».</summary>
    public string NameKey { get; set; } = "";
    /// <summary>Il nome senza accenti, apostrofi, spazi e maiuscole («D'ANGELO SERENA» -> «dangeloserena»): serve alla ricerca, dove si scrive come viene.</summary>
    public string Squashed { get; set; } = "";
    public string? Email { get; set; }
    public string? Grade { get; set; }
    public string? Cdc { get; set; }
    public string? Practice { get; set; }
    /// <summary>Costo standard del GRADE (ADRC). Null se il file non lo dice.</summary>
    public decimal? Adrc { get; set; }
}

/// <summary>L'ultimo file caricato per un contratto: quando, da chi, quante persone e il coefficiente con cui si ricava il COR dall'ADRC.</summary>
public class StaffDirectoryInfo
{
    public int Id { get; set; }
    public int AmbienteId { get; set; }
    public string? FileName { get; set; }
    /// <summary>La data di aggiornamento scritta nel file (se c'e').</summary>
    public DateOnly? FileDate { get; set; }
    public int People { get; set; }
    public string? ImportedBy { get; set; }
    public DateTime ImportedAt { get; set; } = DateTime.UtcNow;
    /// <summary>COR = ADRC x questo numero. Nel Team risulta 1,5625 (verificato su 19 risorse); lo sceglie l'Admin.</summary>
    public decimal CorFactor { get; set; } = 1.5625m;
}
