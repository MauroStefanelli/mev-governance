using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using MevGovernanceBackend.Models;

namespace MevGovernanceBackend.Data;

public class AppDbContext : DbContext
{
    private readonly string _schema;

    public AppDbContext(DbContextOptions<AppDbContext> options, IConfiguration configuration)
        : base(options)
    {
        _schema = configuration["DB_SCHEMA"] ?? "public";
    }

    public DbSet<MevItem> MevItems => Set<MevItem>();
    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<Contratto> Contratti => Set<Contratto>();
    public DbSet<BuonoConsegna> BuoniConsegna => Set<BuonoConsegna>();
    public DbSet<ConsumoTow> ConsumoTow => Set<ConsumoTow>();
    public DbSet<AppSettings> AppSettings => Set<AppSettings>();
    public DbSet<UserAccessLog> UserAccessLogs => Set<UserAccessLog>();
    public DbSet<OrdineConsegnaItem> OrdiniConsegna => Set<OrdineConsegnaItem>();
    public DbSet<VerbaleAvanzamento> VerbaliAvanzamento => Set<VerbaleAvanzamento>();
    public DbSet<Ambiente> Ambienti => Set<Ambiente>();
    public DbSet<UserAmbiente> UserAmbienti => Set<UserAmbiente>();
    public DbSet<RtiSocietaRiga> RtiSocietaRighe => Set<RtiSocietaRiga>();
    public DbSet<UserClientContratto> UserClientContratti => Set<UserClientContratto>();
    public DbSet<UserPagePermission> UserPagePermissions => Set<UserPagePermission>();
    public DbSet<UserRole> UserRoles => Set<UserRole>();
    public DbSet<AppRolePermission> AppRolePermissions => Set<AppRolePermission>();
    public DbSet<TeamMember> TeamMembers => Set<TeamMember>();
    public DbSet<TeamAbsence> TeamAbsences => Set<TeamAbsence>();
    public DbSet<TeamHoliday> TeamHolidays => Set<TeamHoliday>();
    public DbSet<TeamEffort> TeamEfforts => Set<TeamEffort>();
    public DbSet<StaffEntry> StaffEntries => Set<StaffEntry>();
    public DbSet<StaffDirectoryInfo> StaffDirectories => Set<StaffDirectoryInfo>();
    public DbSet<InitiativeRevision> InitiativeRevisions => Set<InitiativeRevision>();
    public DbSet<InitiativeDocument> InitiativeDocuments => Set<InitiativeDocument>();
    public DbSet<InitiativeDocumentEvent> InitiativeDocumentEvents => Set<InitiativeDocumentEvent>();
    public DbSet<InitiativeConversation> InitiativeConversations => Set<InitiativeConversation>();
    public DbSet<DevelopmentPresence> DevelopmentPresences => Set<DevelopmentPresence>();
    public DbSet<DevelopmentMessage> DevelopmentMessages => Set<DevelopmentMessage>();
    public DbSet<RationaleMessage> RationaleMessages => Set<RationaleMessage>();
    public DbSet<RationaleEntry> RationaleEntries => Set<RationaleEntry>();
    public DbSet<KnowledgeImportFile> KnowledgeImportFiles => Set<KnowledgeImportFile>();
    public DbSet<LedgerInitiative> LedgerInitiatives => Set<LedgerInitiative>();
    public DbSet<LedgerEvent> LedgerEvents => Set<LedgerEvent>();
    public DbSet<LedgerImport> LedgerImports => Set<LedgerImport>();
    public DbSet<OfferWorkbookTemplate> OfferWorkbookTemplates => Set<OfferWorkbookTemplate>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        if (_schema != "public")
            modelBuilder.HasDefaultSchema(_schema);

        modelBuilder.Entity<TeamAbsence>().HasIndex(a => new { a.AmbienteId, a.TeamMemberId, a.Day }).IsUnique();
        modelBuilder.Entity<TeamHoliday>().HasIndex(h => new { h.AmbienteId, h.Day }).IsUnique();
        modelBuilder.Entity<TeamEffort>().HasIndex(e => new { e.AmbienteId, e.TeamMemberId, e.Month }).IsUnique();
        base.OnModelCreating(modelBuilder);
    }
}
