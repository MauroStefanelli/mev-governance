using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace MevGovernanceBackend.Models;

public class TeamMember
{
    public int Id { get; set; }
    public int AmbienteId { get; set; }

    public string Risorsa { get; set; } = "";
    public string? Ambito { get; set; }
    public string? Specialita { get; set; }
    public string? PosteApplication { get; set; }
    public string? Note { get; set; }
    public string? RisorsaGrade { get; set; }
    public string? Grade { get; set; }
    public string? Cdc { get; set; }
    public string? Practice { get; set; }
    public decimal? Adrc { get; set; }
    public decimal? Cor { get; set; }
    /// <summary>L'ADRC da cui il COR era stato calcolato prima che l'anagrafica aziendale cambiasse l'ADRC senza il COR. Serve solo a continuare a proporre l'aggiornamento del COR: finche' il COR e' ADRC x coefficiente (di questo valore o dell'ADRC attuale) e' un COR calcolato, non scritto a mano.</summary>
    public decimal? CorBasis { get; set; }
    public string? CorpId { get; set; }
    public string? Email { get; set; }
    public DateOnly? DataIngresso { get; set; }
    public DateOnly? DataUscita { get; set; }
    public decimal PercImpegno { get; set; } = 100;

    // Le colonne del file Excel del Team che l'app non ha come campi propri (Condivisione, Certificazioni, Serial Number, Sede, Telelavoro...): si salvano tutte, come testo, per intestazione.
    // Nel database e' un solo campo di testo (JSON); nell'API e' un elenco «intestazione -> valore».
    [Column("Extra")]
    [JsonIgnore]
    public string? ExtraJson { get; set; }

    [NotMapped]
    public Dictionary<string, string>? Extra
    {
        get
        {
            if (string.IsNullOrWhiteSpace(ExtraJson)) return null;
            try { return JsonSerializer.Deserialize<Dictionary<string, string>>(ExtraJson); } catch (JsonException) { return null; }
        }
        set => ExtraJson = value == null ? null : JsonSerializer.Serialize(value);
    }

    /// <summary>Il nome con cui la matricola aziendale (PERN) si salva in «Dati dettaglio Risorsa». NON e' il «Corp ID» (il codice di accesso, per esempio MSTEFANE): sono due cose diverse.</summary>
    public const string PernKey = "Matricola (PERN)";
    /// <summary>La matricola scritta nei dati di dettaglio della risorsa, se c'e'.</summary>
    public string? Pern => Extra != null && Extra.TryGetValue(PernKey, out var v) && !string.IsNullOrWhiteSpace(v) ? v.Trim() : null;

    // Pulisce l'elenco che arriva dall'esterno: niente intestazioni vuote o ripetute, lunghezze e numero limitati (non si salva un file qualunque). I valori vuoti restano: la colonna c'e' e si puo' compilare.
    public const int MaxExtraColumns = 150, MaxExtraKey = 80, MaxExtraValue = 500;
    public static Dictionary<string, string>? CleanExtra(IDictionary<string, string?>? source)
    {
        if (source == null) return null;
        var clean = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var (rawKey, rawValue) in source)
        {
            var key = (rawKey ?? "").Trim(); var value = (rawValue ?? "").Trim();
            if (key.Length == 0 || clean.ContainsKey(key)) continue;
            if (clean.Count >= MaxExtraColumns) break;
            clean[key.Length > MaxExtraKey ? key[..MaxExtraKey] : key] = value.Length > MaxExtraValue ? value[..MaxExtraValue] : value;
        }
        return clean;
    }
}
