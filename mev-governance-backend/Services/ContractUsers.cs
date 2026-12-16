using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;

namespace MevGovernanceBackend.Services;

// Chi puo' vedere e gestire quali utenti in «Gestione Utenti e Funzioni».
//  - SuperAdmin: tutti gli utenti, di tutti i contratti.
//  - Admin: solo gli utenti associati al SUO contratto (quello attivo nel token), e mai i SuperAdmin.
// Le regole sono qui, cosi' l'elenco e ogni azione (modifica, elimina, ruoli, password...) usano lo stesso criterio.
public static class ContractUsers
{
    /// <summary>L'utente e' un SuperAdmin (ruolo dell'account o ruolo aggiuntivo).</summary>
    public static bool IsSuperAdmin(AppDbContext db, int userId) =>
        db.Users.Any(u => u.Id == userId && u.Role == "SuperAdmin") || db.UserRoles.Any(r => r.UserId == userId && r.Role == "SuperAdmin");

    /// <summary>Gli utenti che chi guarda puo' vedere e gestire. SuperAdmin: tutti. Admin: quelli del contratto attivo, senza i SuperAdmin. Senza contratto attivo: nessuno.</summary>
    public static IQueryable<AppUser> Visible(AppDbContext db, bool viewerIsSuperAdmin, int ambienteId)
    {
        if (viewerIsSuperAdmin) return db.Users;
        if (ambienteId <= 0) return db.Users.Where(_ => false);
        var members = db.UserAmbienti.Where(x => x.AmbienteId == ambienteId).Select(x => x.UserId);
        var superAdmins = db.UserRoles.Where(r => r.Role == "SuperAdmin").Select(r => r.UserId);
        return db.Users.Where(u => members.Contains(u.Id) && u.Role != "SuperAdmin" && !superAdmins.Contains(u.Id));
    }

    /// <summary>Puo' chi guarda gestire questo utente? (Un utente che non e' visibile non esiste, per lui.)</summary>
    public static bool CanManage(AppDbContext db, bool viewerIsSuperAdmin, int ambienteId, int targetId) => Visible(db, viewerIsSuperAdmin, ambienteId).Any(u => u.Id == targetId);

    /// <summary>I ruoli in ordine di potere: il primo e' quello che si mostra come «ruolo» (non il primo salvato per caso).</summary>
    static readonly string[] Power = { "SuperAdmin", "Admin", "Developer", "Editor", "Bid Manager", "Client" };
    public static string[] ByPower(IEnumerable<string> roles) => roles.Distinct().OrderBy(r => { var i = Array.IndexOf(Power, r); return i < 0 ? Power.Length : i; }).ToArray();
    public static string TopRole(IEnumerable<string> roles) => ByPower(roles).FirstOrDefault() ?? "";
}
