using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;
using MevGovernanceBackend.Controllers;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using System.Text;
using System.Text.Json;

var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    // Disabilita il file watcher dei file di configurazione (appsettings.json)
    // Necessario su Render e container Linux con inotify limitato (causa crash "Aborted core dumped")
    EnvironmentName = Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT") ?? "Production",
});
builder.Configuration.Sources
    .OfType<Microsoft.Extensions.Configuration.FileConfigurationSource>()
    .ToList()
    .ForEach(s => s.ReloadOnChange = false);

// ✅ DB — caricato da db-config.json se presente, altrimenti env var
string? DbConfigConnectionString = null;
bool DbConfigIsPostgres = false;

var dbConfigFile = "/data/db-config.json";
if (File.Exists(dbConfigFile))
{
    try
    {
        var json = File.ReadAllText(dbConfigFile);
        var cfg = JsonSerializer.Deserialize<DbConfigDto>(json);
        if (cfg != null)
        {
            if (cfg.Provider == "postgresql" && !string.IsNullOrEmpty(cfg.Host) && !string.IsNullOrEmpty(cfg.Database))
            {
                var port = cfg.Port ?? 5432;
                var ssl = cfg.SslMode switch {
                    "require" => "SSL Mode=Require;Trust Server Certificate=true",
                    "prefer"  => "SSL Mode=Prefer",
                    _         => "SSL Mode=Disable;Trust Server Certificate=true",
                };
                DbConfigConnectionString = $"Host={cfg.Host};Port={port};Database={cfg.Database};Username={cfg.Username};Password={cfg.Password};{ssl}";
                DbConfigIsPostgres = true;
            }
            else if (cfg.Provider == "sqlite")
            {
                DbConfigConnectionString = $"Data Source={cfg.SqlitePath ?? "/data/mev.db"}";
            }
        }
    }
    catch { /* fallback a env */ }
}

// ✅ CORS
var allowedOrigins = new List<string>
{
    "https://mev-governance-frontend.onrender.com",
    "https://mev-governance-frontend-dev.onrender.com",
    "http://localhost:3000",
    "http://localhost:3001",
    "http://localhost:8082",
    "http://192.168.1.144:3000",
    "http://192.168.1.144:3001",
};

// Permette di aggiungere origini aggiuntive via variabile d'ambiente
var extraOrigins = Environment.GetEnvironmentVariable("CORS_ORIGINS");
if (!string.IsNullOrEmpty(extraOrigins))
    allowedOrigins.AddRange(extraOrigins.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));

builder.Services.AddCors(options =>
{
    options.AddPolicy("FrontendPolicy", policy =>
    {
        policy.WithOrigins(allowedOrigins.ToArray())
        .AllowAnyHeader()
        .AllowAnyMethod();
    });
});

// ✅ DB
var databaseUrl = (Environment.GetEnvironmentVariable("DATABASE_DIRECT_URL")
               ?? Environment.GetEnvironmentVariable("DATABASE_URL"))
               ?.Trim();

// Schema PostgreSQL: "public" per prod (default), "dev" per sviluppo
var dbSchema = (Environment.GetEnvironmentVariable("DB_SCHEMA") ?? "public").Trim().ToLower();
// Rende lo schema disponibile come IConfiguration per il DbContext
builder.Configuration["DB_SCHEMA"] = dbSchema;
var isPostgres = false;
// Connection string attiva (formato Npgsql) esposta ai controller per query raw
string? activeConnStr = null;

if (DbConfigConnectionString != null && DbConfigIsPostgres)
{
    isPostgres = true;
    activeConnStr = DbConfigConnectionString;
    builder.Services.AddDbContext<AppDbContext>(options =>
        options.UseNpgsql(DbConfigConnectionString,
            npg => npg.MigrationsHistoryTable("__EFMigrationsHistory", dbSchema)));
}
else if (DbConfigConnectionString != null)
{
    builder.Services.AddDbContext<AppDbContext>(options =>
        options.UseSqlite(DbConfigConnectionString));
}
else if (!string.IsNullOrEmpty(databaseUrl))
{
    isPostgres = true;
    string connStr;
    if (databaseUrl.StartsWith("postgres://") || databaseUrl.StartsWith("postgresql://"))
        connStr = ParsePostgresUrl(databaseUrl, dbSchema);
    else
        connStr = databaseUrl;
    activeConnStr = connStr;

    builder.Services.AddDbContext<AppDbContext>(options =>
        options.UseNpgsql(connStr,
            npg => npg.MigrationsHistoryTable("__EFMigrationsHistory", dbSchema)));
}
else
{
    var dbPath = Environment.GetEnvironmentVariable("DATABASE_PATH") ?? "mev.db";
    builder.Services.AddDbContext<AppDbContext>(options =>
        options.UseSqlite($"Data Source={dbPath}"));
}

// Espone la connection string attiva via IConfiguration (usata dai controller per query raw)
builder.Configuration["DB_CONNECTION_STRING"] = activeConnStr;


// Parsing manuale della URL postgresql:// senza usare System.Uri
// (Uri.UserInfo può perdere la password in certi casi)
static string ParsePostgresUrl(string url, string schema = "public")
{
    // Rimuove il prefisso postgres:// o postgresql://
    var s = url;
    if (s.StartsWith("postgresql://")) s = s.Substring("postgresql://".Length);
    else if (s.StartsWith("postgres://"))  s = s.Substring("postgres://".Length);

    // Separa userinfo@host dalla parte host
    // formato: user:password@host:port/dbname
    var atIndex = s.LastIndexOf('@');
    var userInfo = s.Substring(0, atIndex);         // user:password
    var hostPart = s.Substring(atIndex + 1);        // host:port/dbname

    // Estrae user e password — usa LastIndexOf per sicurezza
    var colonIdx = userInfo.IndexOf(':');
    var user     = colonIdx >= 0 ? userInfo.Substring(0, colonIdx) : userInfo;
    var password = colonIdx >= 0 ? userInfo.Substring(colonIdx + 1) : "";

    // Estrae host, port e dbname
    var slashIdx = hostPart.IndexOf('/');
    var hostPort = slashIdx >= 0 ? hostPart.Substring(0, slashIdx) : hostPart;
    var dbName   = slashIdx >= 0 ? hostPart.Substring(slashIdx + 1) : "postgres";

    // Rimuove eventuali query string dal dbName
    var qIdx = dbName.IndexOf('?');
    if (qIdx >= 0) dbName = dbName.Substring(0, qIdx);

    var portIdx = hostPort.LastIndexOf(':');
    var host = portIdx >= 0 ? hostPort.Substring(0, portIdx) : hostPort;
    var port = portIdx >= 0 ? hostPort.Substring(portIdx + 1) : "5432";

    // SSL: abilitato per qualsiasi host Supabase (direct e pooler), disabilitato per locale
    var isSupabase = host.Contains(".supabase.co") || host.Contains(".supabase.com");
    var sslMode = isSupabase
        ? "SSL Mode=Require;Trust Server Certificate=true"
        : "SSL Mode=Disable";

    // Disabilita il pooling lato Npgsql per il Session Pooler di Supabase
    // (il pooler gestisce lui le connessioni; il Transaction Pooler non supporta prepared statements)
    var noPool = host.Contains("pooler") ? ";No Reset On Close=true;Maximum Pool Size=5" : "";

    // Search Path: forza sempre lo schema corretto (dev o public) per migration e query raw senza prefisso
    var searchPath = $";Search Path={schema},public";

    return $"Host={host};Port={port};Database={dbName};Username={user};Password={password};{sslMode}{noPool}{searchPath}";
}

// ✅ JWT — usa variabile d'ambiente JWT_KEY se disponibile (Railway)
var jwtKey     = Environment.GetEnvironmentVariable("JWT_KEY")      ?? builder.Configuration["Jwt:Key"]!;
var jwtIssuer  = Environment.GetEnvironmentVariable("JWT_ISSUER")   ?? builder.Configuration["Jwt:Issuer"]!;
var jwtAudience= Environment.GetEnvironmentVariable("JWT_AUDIENCE") ?? builder.Configuration["Jwt:Audience"]!;
Console.WriteLine($"[JWT] Issuer={jwtIssuer} Audience={jwtAudience}");

// Sovrascrive i valori in IConfiguration così AuthController li legge correttamente
builder.Configuration["Jwt:Key"]      = jwtKey;
builder.Configuration["Jwt:Issuer"]   = jwtIssuer;
builder.Configuration["Jwt:Audience"] = jwtAudience;

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.Events = new JwtBearerEvents {
            OnTokenValidated = context => {
                var db = context.HttpContext.RequestServices.GetRequiredService<MevGovernanceBackend.Data.AppDbContext>();
                var identity = context.Principal?.Identity as System.Security.Claims.ClaimsIdentity;
                if (identity == null || !int.TryParse(context.Principal?.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, out var userId)) { context.Fail("Utente non valido"); return Task.CompletedTask; }
                var user = db.Users.FirstOrDefault(u => u.Id == userId && u.IsActive);
                if (user == null) { context.Fail("Utente non attivo"); return Task.CompletedTask; }
                int.TryParse(context.Principal?.FindFirst("ambienteId")?.Value, out var ambienteId);
                foreach (var claim in identity.FindAll(identity.RoleClaimType).ToList()) identity.RemoveClaim(claim);
                foreach (var role in MevGovernanceBackend.Services.ContractRoles.ForUser(db, user, ambienteId)) identity.AddClaim(new System.Security.Claims.Claim(identity.RoleClaimType, role));
                return Task.CompletedTask;
            }
        };
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer           = true,
            ValidateAudience         = true,
            ValidateLifetime         = true,
            ClockSkew                = TimeSpan.FromMinutes(2), // tolleranza sfasamento clock
            ValidateIssuerSigningKey = true,
            ValidIssuer              = jwtIssuer,
            ValidAudience            = jwtAudience,
            IssuerSigningKey         = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey))
        };
    });

builder.Services.AddAuthorization(MevGovernanceBackend.Services.AuthPolicies.Register);
builder.Services.AddControllers(options => options.Filters.Add<MevGovernanceBackend.Services.ContractAccessFilter>());
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddSingleton<EmailService>();
builder.Services.AddHttpClient();
builder.Services.AddSingleton<MevGovernanceBackend.Services.AiService>();
builder.Services.AddScoped<MevGovernanceBackend.Services.IRationaleAssistant, MevGovernanceBackend.Services.AiRationaleAssistant>();
builder.Services.AddScoped<MevGovernanceBackend.Services.IInterventionAssistant, MevGovernanceBackend.Services.AiInterventionAssistant>();
builder.Services.AddScoped<MevGovernanceBackend.Services.IDocumentAssistant, MevGovernanceBackend.Services.AiDocumentAssistant>();
builder.Services.AddScoped<MevGovernanceBackend.Services.IKnowledgeExtractor, MevGovernanceBackend.Services.AiKnowledgeExtractor>();
builder.Services.AddSingleton<MevGovernanceBackend.Services.IOcrEngine, MevGovernanceBackend.Services.TesseractOcrEngine>();
builder.Services.AddHttpClient("ConfiguratoreAi", client =>
{
    client.Timeout = TimeSpan.FromSeconds(360);
});

var app = builder.Build();

app.UseCors("FrontendPolicy");

// ✅ CREA DB + SEED ADMIN
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    // Valida lo schema: accetta solo lettere, numeri e underscore (no SQL injection)
    var sch = System.Text.RegularExpressions.Regex.IsMatch(dbSchema, @"^[a-zA-Z0-9_]+$")
        ? dbSchema : "public";

    // Se siamo su PostgreSQL e lo schema non è "public", lo creiamo prima delle migration
    if (isPostgres && sch != "public")
    {
        try
        {
#pragma warning disable EF1002
            db.Database.ExecuteSqlRaw($"CREATE SCHEMA IF NOT EXISTS \"{sch}\";");
#pragma warning restore EF1002
            Console.WriteLine($"[SCHEMA] Schema '{sch}' pronto.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[SCHEMA ERROR] {ex.Message}"); }
    }

    // Pre-patch: crea TUTTE le tabelle con schema esplicito PRIMA di Migrate()
    // Le migration EF (sia SQL-raw che CreateTable) usano search_path implicito;
    // se il search_path non era corretto al momento del primo deploy le tabelle non esistono.
    if (isPostgres)
    {
        try
        {
#pragma warning disable EF1002
            // ATTENZIONE alle parentesi graffe in questo testo: C# (stringa $@) le legge una volta e Entity Framework (ExecuteSqlRaw) le rilegge come segnaposto {0}.
            // Una graffa letterale per il database si scrive QUATTRO volte per lato ({{{{ }}}}), come qui sotto per il valore JSON vuoto. Con {{ }} il blocco falliva
            // con "Input string was not in a correct format" e NESSUNA delle istruzioni successive veniva eseguita.
            db.Database.ExecuteSqlRaw($@"
                CREATE TABLE IF NOT EXISTS ""{sch}"".""Ambienti"" (
                    ""Id""              SERIAL PRIMARY KEY,
                    ""CodiceContratto"" TEXT NOT NULL DEFAULT '',
                    ""Descrizione""     TEXT NOT NULL DEFAULT '',
                    ""IsActive""        BOOLEAN NOT NULL DEFAULT true,
                    ""CreatedAt""       TIMESTAMPTZ NOT NULL DEFAULT now()
                );
                CREATE TABLE IF NOT EXISTS ""{sch}"".""UserAmbienti"" (
                    ""Id""         SERIAL PRIMARY KEY,
                    ""UserId""     INTEGER NOT NULL,
                    ""AmbienteId"" INTEGER NOT NULL,
                    ""Ruolo""      TEXT NOT NULL DEFAULT 'Editor'
                );
                CREATE TABLE IF NOT EXISTS ""{sch}"".""UserAccessLogs"" (
                    ""Id""       SERIAL PRIMARY KEY,
                    ""UserId""   INTEGER NOT NULL,
                    ""Username"" TEXT NOT NULL DEFAULT '',
                    ""FullName"" TEXT NOT NULL DEFAULT '',
                    ""Role""     TEXT NOT NULL DEFAULT '',
                    ""LoginAt""  TIMESTAMPTZ NOT NULL DEFAULT now(),
                    ""LogoutAt"" TIMESTAMPTZ NULL
                );
                CREATE TABLE IF NOT EXISTS ""{sch}"".""OrdiniConsegna"" (
                    ""Id""                 SERIAL PRIMARY KEY,
                    ""NumeroOrdine""       TEXT NOT NULL DEFAULT '',
                    ""Data""               TEXT NOT NULL DEFAULT '',
                    ""DataConsegna""       TEXT NOT NULL DEFAULT '',
                    ""RifContratto""       TEXT NOT NULL DEFAULT '',
                    ""Art""                TEXT NOT NULL DEFAULT '',
                    ""Codice""             TEXT NOT NULL DEFAULT '',
                    ""Descrizione""        TEXT NOT NULL DEFAULT '',
                    ""TipoAtt""            TEXT NOT NULL DEFAULT '',
                    ""Quantita""           TEXT NOT NULL DEFAULT '',
                    ""Um""                 TEXT NOT NULL DEFAULT '',
                    ""PrezzoNetto""        TEXT NOT NULL DEFAULT '',
                    ""Importo""            TEXT NOT NULL DEFAULT '',
                    ""NumeroRda""          TEXT NOT NULL DEFAULT '',
                    ""Iniziativa""         TEXT NOT NULL DEFAULT '',
                    ""Ap""                 TEXT NOT NULL DEFAULT '',
                    ""Contratto""          TEXT NOT NULL DEFAULT '',
                    ""NomePdf""            TEXT NOT NULL DEFAULT '',
                    ""ImportatoIl""        TIMESTAMPTZ NOT NULL DEFAULT now(),
                    ""ImportatoDA""        TEXT NOT NULL DEFAULT '',
                    ""MeseAvanzamento""    TEXT NOT NULL DEFAULT '',
                    ""QtaAvanzata""        TEXT NOT NULL DEFAULT '',
                    ""ImportoFatturabile"" TEXT NOT NULL DEFAULT '',
                    ""Subappalto""         TEXT NOT NULL DEFAULT '',
                    ""AmbienteId""         INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS ""{sch}"".""VerbaliAvanzamento"" (
                    ""Id""              SERIAL PRIMARY KEY,
                    ""NomePdf""         TEXT NOT NULL DEFAULT '',
                    ""MeseAvanzamento"" TEXT NOT NULL DEFAULT '',
                    ""RigheElaborate""  INTEGER NOT NULL DEFAULT 0,
                    ""RigheAggiornate"" INTEGER NOT NULL DEFAULT 0,
                    ""CaricatoIl""      TIMESTAMPTZ NOT NULL DEFAULT now(),
                    ""CaricatoDa""      TEXT NOT NULL DEFAULT '',
                    ""AmbienteId""      INTEGER NOT NULL DEFAULT 0,
                    ""DatiRigheJson""   TEXT NULL
                );
                CREATE TABLE IF NOT EXISTS ""{sch}"".""RtiSocietaRighe"" (
                    ""Id""               SERIAL PRIMARY KEY,
                    ""AmbienteId""       INTEGER NOT NULL DEFAULT 0,
                    ""Contratto""        TEXT NOT NULL DEFAULT '',
                    ""Ruolo""            TEXT NOT NULL DEFAULT '',
                    ""Societa""          TEXT NOT NULL DEFAULT '',
                    ""DataInizio""       TIMESTAMPTZ NULL,
                    ""DataApprovazione"" TIMESTAMPTZ NULL,
                    ""Percentuale""      NUMERIC NULL,
                    ""Importo""          NUMERIC NULL,
                    ""Consumato""        NUMERIC NULL,
                    ""Ordine""           INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS ""{sch}"".""UserPagePermissions"" (
                    ""Id""     SERIAL PRIMARY KEY,
                    ""UserId"" INTEGER NOT NULL,
                    ""PageId"" TEXT NOT NULL DEFAULT ''
                );
                CREATE TABLE IF NOT EXISTS ""{sch}"".""UserClientContratti"" (
                    ""Id""           SERIAL PRIMARY KEY,
                    ""UserId""       INTEGER NOT NULL,
                    ""AmbienteId""   INTEGER NOT NULL,
                    ""TowContratto"" TEXT NOT NULL DEFAULT ''
                );
                CREATE TABLE IF NOT EXISTS ""{sch}"".""UserRoles"" (
                    ""Id""     SERIAL PRIMARY KEY,
                    ""UserId"" INTEGER NOT NULL,
                    ""Role""   TEXT NOT NULL DEFAULT ''
                );
                CREATE TABLE IF NOT EXISTS ""{sch}"".""PC_DataRecords"" (
                    ""Id""         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    ""record_key"" TEXT NOT NULL UNIQUE,
                    ""entity_type"" TEXT NOT NULL,
                    ""contract_id"" TEXT NOT NULL DEFAULT '',
                    ""lot_id""      TEXT NOT NULL DEFAULT '',
                    ""title""       TEXT NOT NULL,
                    ""payload""     JSONB NOT NULL DEFAULT '{{{{}}}}'::jsonb,
                    ""created_at""  TIMESTAMPTZ NOT NULL DEFAULT now(),
                    ""updated_at""  TIMESTAMPTZ NOT NULL DEFAULT now()
                );
                CREATE INDEX IF NOT EXISTS ""idx_pc_entity_contract""
                    ON ""{sch}"".""PC_DataRecords"" (""entity_type"", ""contract_id"");
                CREATE INDEX IF NOT EXISTS ""idx_pc_updated""
                    ON ""{sch}"".""PC_DataRecords"" (""updated_at"" DESC);
                CREATE TABLE IF NOT EXISTS ""{sch}"".""TeamMembers"" (
                    ""Id""               SERIAL PRIMARY KEY,
                    ""AmbienteId""       INTEGER NOT NULL DEFAULT 0,
                    ""Risorsa""          TEXT NOT NULL DEFAULT '',
                    ""Ambito""           TEXT NULL,
                    ""Specialita""       TEXT NULL,
                    ""PosteApplication"" TEXT NULL,
                    ""Note""             TEXT NULL,
                    ""RisorsaGrade""     TEXT NULL,
                    ""Grade""            TEXT NULL,
                    ""Cdc""              TEXT NULL,
                    ""Practice""         TEXT NULL,
                    ""Adrc""             NUMERIC NULL,
                    ""Cor""              NUMERIC NULL,
                    ""CorpId""           TEXT NULL,
                    ""Email""            TEXT NULL,
                    ""DataIngresso""     DATE NULL,
                    ""DataUscita""       DATE NULL,
                    ""PercImpegno""      NUMERIC NOT NULL DEFAULT 100
                );
            ");
            // Gestione Presenze delle risorse: un giorno, un tipo (unico per risorsa e giorno); festivi aggiunti a quelli nazionali
            db.Database.ExecuteSqlRaw($@"
                CREATE TABLE IF NOT EXISTS ""{sch}"".""TeamAbsences"" (
                    ""Id""           SERIAL PRIMARY KEY,
                    ""AmbienteId""   INTEGER NOT NULL DEFAULT 0,
                    ""TeamMemberId"" INTEGER NOT NULL,
                    ""Day""          DATE NOT NULL,
                    ""Kind""         TEXT NOT NULL DEFAULT 'X',
                    ""UpdatedBy""    TEXT NULL,
                    ""UpdatedAt""    TIMESTAMP NOT NULL DEFAULT now()
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""ux_team_absence_day""
                    ON ""{sch}"".""TeamAbsences"" (""AmbienteId"", ""TeamMemberId"", ""Day"");
                CREATE INDEX IF NOT EXISTS ""idx_team_absence_range""
                    ON ""{sch}"".""TeamAbsences"" (""AmbienteId"", ""Day"");
                CREATE TABLE IF NOT EXISTS ""{sch}"".""TeamHolidays"" (
                    ""Id""         SERIAL PRIMARY KEY,
                    ""AmbienteId"" INTEGER NOT NULL DEFAULT 0,
                    ""Day""        DATE NOT NULL,
                    ""Name""       TEXT NOT NULL DEFAULT ''
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""ux_team_holiday_day""
                    ON ""{sch}"".""TeamHolidays"" (""AmbienteId"", ""Day"");
            ");
            // Giornate impegnate per risorsa e per mese (import del foglio «Costo Team»): una riga per risorsa e mese
            db.Database.ExecuteSqlRaw($@"
                CREATE TABLE IF NOT EXISTS ""{sch}"".""TeamEfforts"" (
                    ""Id""           SERIAL PRIMARY KEY,
                    ""AmbienteId""   INTEGER NOT NULL DEFAULT 0,
                    ""TeamMemberId"" INTEGER NOT NULL,
                    ""Month""        DATE NOT NULL,
                    ""Days""         NUMERIC NOT NULL DEFAULT 0
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""ux_team_effort_month""
                    ON ""{sch}"".""TeamEfforts"" (""AmbienteId"", ""TeamMemberId"", ""Month"");
                ALTER TABLE ""{sch}"".""TeamEfforts"" ADD COLUMN IF NOT EXISTS ""AppliedDays"" NUMERIC NULL;
                ALTER TABLE ""{sch}"".""TeamAbsences"" ADD COLUMN IF NOT EXISTS ""Source"" TEXT NULL;
            ");
            // Anagrafica aziendale (file BCS, pagina Staffing): le persone tra cui scegliere una risorsa, per contratto. Si riconoscono dalla matricola (PERN), non dal nome (ci sono omonimi).
            db.Database.ExecuteSqlRaw($@"
                CREATE TABLE IF NOT EXISTS ""{sch}"".""StaffEntries"" (
                    ""Id""         SERIAL PRIMARY KEY,
                    ""AmbienteId"" INTEGER NOT NULL DEFAULT 0,
                    ""Pern""       TEXT NOT NULL,
                    ""Name""       TEXT NOT NULL DEFAULT '',
                    ""NameKey""    TEXT NOT NULL DEFAULT '',
                    ""Squashed""   TEXT NOT NULL DEFAULT '',
                    ""Email""      TEXT NULL,
                    ""Grade""      TEXT NULL,
                    ""Cdc""        TEXT NULL,
                    ""Practice""   TEXT NULL,
                    ""Adrc""       NUMERIC NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""ux_staff_pern"" ON ""{sch}"".""StaffEntries"" (""AmbienteId"", ""Pern"");
                CREATE INDEX IF NOT EXISTS ""idx_staff_namekey"" ON ""{sch}"".""StaffEntries"" (""AmbienteId"", ""NameKey"");
                ALTER TABLE ""{sch}"".""StaffEntries"" ADD COLUMN IF NOT EXISTS ""Squashed"" TEXT NOT NULL DEFAULT '';
                CREATE TABLE IF NOT EXISTS ""{sch}"".""StaffDirectories"" (
                    ""Id""         SERIAL PRIMARY KEY,
                    ""AmbienteId"" INTEGER NOT NULL DEFAULT 0,
                    ""FileName""   TEXT NULL,
                    ""FileDate""   DATE NULL,
                    ""People""     INTEGER NOT NULL DEFAULT 0,
                    ""ImportedBy"" TEXT NULL,
                    ""ImportedAt"" TIMESTAMP NOT NULL DEFAULT now(),
                    ""CorFactor""  NUMERIC NOT NULL DEFAULT 1.5625
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""ux_staff_dir"" ON ""{sch}"".""StaffDirectories"" (""AmbienteId"");
            ");
            // Aggiunge le nuove colonne TeamMembers per tabelle già esistenti
            db.Database.ExecuteSqlRaw($@"
                ALTER TABLE ""{sch}"".""TeamMembers"" ADD COLUMN IF NOT EXISTS ""Adrc""         NUMERIC NULL;
                ALTER TABLE ""{sch}"".""TeamMembers"" ADD COLUMN IF NOT EXISTS ""Cor""          NUMERIC NULL;
                ALTER TABLE ""{sch}"".""TeamMembers"" ADD COLUMN IF NOT EXISTS ""CorBasis""    NUMERIC NULL;
                ALTER TABLE ""{sch}"".""TeamMembers"" ADD COLUMN IF NOT EXISTS ""DataIngresso"" DATE NULL;
                ALTER TABLE ""{sch}"".""TeamMembers"" ADD COLUMN IF NOT EXISTS ""DataUscita""   DATE NULL;
                ALTER TABLE ""{sch}"".""TeamMembers"" ADD COLUMN IF NOT EXISTS ""PercImpegno""  NUMERIC NOT NULL DEFAULT 100;
                ALTER TABLE ""{sch}"".""TeamMembers"" ADD COLUMN IF NOT EXISTS ""Extra""        TEXT NULL;
            ");
            // Converti Adrc/Cor da TEXT a NUMERIC se necessario (tabella creata manualmente)
            db.Database.ExecuteSqlRaw($@"
                DO $$
                BEGIN
                  IF EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_schema = '{sch}' AND table_name = 'TeamMembers'
                      AND column_name = 'Adrc' AND data_type = 'text'
                  ) THEN
                    ALTER TABLE ""{sch}"".""TeamMembers""
                      ALTER COLUMN ""Adrc"" TYPE NUMERIC USING NULLIF(TRIM(""Adrc""), '')::NUMERIC;
                  END IF;
                  IF EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_schema = '{sch}' AND table_name = 'TeamMembers'
                      AND column_name = 'Cor' AND data_type = 'text'
                  ) THEN
                    ALTER TABLE ""{sch}"".""TeamMembers""
                      ALTER COLUMN ""Cor"" TYPE NUMERIC USING NULLIF(TRIM(""Cor""), '')::NUMERIC;
                  END IF;
                END $$;
            ");
            // Aggiunge tutte le colonne MevItems/Users/altri che le migration AddColumn
            // potrebbero aver mancato se search_path era errato al primo deploy
            db.Database.ExecuteSqlRaw($@"
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Accantonato""              NUMERIC        NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Cm""                       TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""DocumentoOfferta""         TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""ImportoFornituraScontato""  NUMERIC        NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""InVita""                   TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Nel""                      TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""OffertaEuro""              NUMERIC        NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""PmCap""                    TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""PmPoste""                  TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Po""                       TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""PowerAppsId""              TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Recupero""                 TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""ResiduoFatturabile""       NUMERIC        NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""SubcoNome""                TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""TabellaOfferta""           TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Tbd""                      TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""TipoContratto""            TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Tow021""                   NUMERIC        NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Tow022""                   NUMERIC        NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Tow023""                   NUMERIC        NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Tow024""                   NUMERIC        NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Tow025""                   NUMERIC        NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Tow026""                   NUMERIC        NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""TowTotale""                NUMERIC        NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""XOrdine""                  TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""CapImporti""               TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""SubcoImporti""             TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""TowImpattoJson""           TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""IsManual""                 INTEGER        NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""ImportoBdo""               NUMERIC(18,2)  NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""AmbienteId""               INTEGER        NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Cap""                      TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Iet""                      TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""Subco""                    TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""NoteExcel""                TEXT           NULL;
                ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""FatturatoReleaseExcel""    TEXT           NULL;
                ALTER TABLE ""{sch}"".""Users""    ADD COLUMN IF NOT EXISTS ""SendEmail""                BOOLEAN        NOT NULL DEFAULT false;
                ALTER TABLE ""{sch}"".""Users""    ADD COLUMN IF NOT EXISTS ""LastLogin""                TIMESTAMPTZ    NULL;
                ALTER TABLE ""{sch}"".""Users""    ADD COLUMN IF NOT EXISTS ""LastLogout""               TIMESTAMPTZ    NULL;
                ALTER TABLE ""{sch}"".""Users""    ADD COLUMN IF NOT EXISTS ""RefreshToken""             TEXT           NULL;
                ALTER TABLE ""{sch}"".""Users""    ADD COLUMN IF NOT EXISTS ""RefreshTokenExpiry""       TIMESTAMPTZ    NULL;
                ALTER TABLE ""{sch}"".""Users""    ADD COLUMN IF NOT EXISTS ""AiApiKey""                 TEXT           NULL;
                ALTER TABLE ""{sch}"".""Users""    ADD COLUMN IF NOT EXISTS ""AiEndpoint""              TEXT           NULL;
                ALTER TABLE ""{sch}"".""Users""    ADD COLUMN IF NOT EXISTS ""AiModel""                 TEXT           NULL;
                ALTER TABLE ""{sch}"".""Users""    ADD COLUMN IF NOT EXISTS ""AiStyle""                 TEXT           NULL;
                ALTER TABLE ""{sch}"".""Users""    ADD COLUMN IF NOT EXISTS ""AiAuthMode""              TEXT           NULL;
                ALTER TABLE ""{sch}"".""Users""    ADD COLUMN IF NOT EXISTS ""Theme""                   TEXT           NULL DEFAULT 'light';
                ALTER TABLE ""{sch}"".""Contratti""          ADD COLUMN IF NOT EXISTS ""AmbienteId""     INTEGER        NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""BuoniConsegna""      ADD COLUMN IF NOT EXISTS ""AmbienteId""     INTEGER        NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""ConsumoTow""         ADD COLUMN IF NOT EXISTS ""AmbienteId""     INTEGER        NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""ConsumoTow""         ADD COLUMN IF NOT EXISTS ""TowApprovati""   NUMERIC(18,2)  NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""ConsumoTow""         ADD COLUMN IF NOT EXISTS ""TowImpegnati""   NUMERIC(18,2)  NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""ConsumoTow""         ADD COLUMN IF NOT EXISTS ""TowResidui""     NUMERIC(18,2)  NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""ConsumoTow""         ADD COLUMN IF NOT EXISTS ""Sconto""         NUMERIC        NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""ConsumoTow""         ADD COLUMN IF NOT EXISTS ""IsCatalogo""     BOOLEAN        NOT NULL DEFAULT false;
                ALTER TABLE ""{sch}"".""AppSettings""        ADD COLUMN IF NOT EXISTS ""LogoutMinutes""  INTEGER        NOT NULL DEFAULT 60;
                ALTER TABLE ""{sch}"".""AppSettings""        ADD COLUMN IF NOT EXISTS ""LastAlignBatchId"" TEXT          NULL;
                ALTER TABLE ""{sch}"".""MevItems""           ADD COLUMN IF NOT EXISTS ""LastAlignBatchId"" TEXT          NULL;
                ALTER TABLE ""{sch}"".""MevItems""           ADD COLUMN IF NOT EXISTS ""NoteCap""          TEXT          NULL;
                CREATE TABLE IF NOT EXISTS ""{sch}"".""UserRoles"" (
                    ""Id""     SERIAL PRIMARY KEY,
                    ""UserId"" INTEGER NOT NULL,
                    ""Role""   TEXT NOT NULL DEFAULT ''
                );
            ");
#pragma warning restore EF1002
            Console.WriteLine("[PRE-PATCH] Tutte le tabelle verificate.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PRE-PATCH ERROR] {ex.Message}"); }

        // Blocco separato: garantisce UserRoles anche se il blocco principale ha avuto errori
        try
        {
#pragma warning disable EF1002
            db.Database.ExecuteSqlRaw($@"
                CREATE TABLE IF NOT EXISTS ""{sch}"".""UserRoles"" (
                    ""Id""     SERIAL PRIMARY KEY,
                    ""UserId"" INTEGER NOT NULL,
                    ""Role""   TEXT NOT NULL DEFAULT ''
                );
            ");
#pragma warning restore EF1002
            Console.WriteLine("[PRE-PATCH] UserRoles verificata.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PRE-PATCH UserRoles ERROR] {ex.Message}"); }

        // Blocco separato: garantisce AppRolePermissions
        try
        {
#pragma warning disable EF1002
            db.Database.ExecuteSqlRaw($@"
                CREATE TABLE IF NOT EXISTS ""{sch}"".""AppRolePermissions"" (
                    ""Id""      SERIAL  PRIMARY KEY,
                    ""AppId""   TEXT    NOT NULL DEFAULT '',
                    ""Role""    TEXT    NOT NULL DEFAULT '',
                    ""CanView"" BOOLEAN NOT NULL DEFAULT TRUE,
                    ""CanEdit"" BOOLEAN NOT NULL DEFAULT TRUE
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""IX_AppRolePermissions_AppId_Role""
                    ON ""{sch}"".""AppRolePermissions"" (""AppId"", ""Role"");
            ");
#pragma warning restore EF1002
            Console.WriteLine("[PRE-PATCH] AppRolePermissions verificata.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PRE-PATCH AppRolePermissions ERROR] {ex.Message}"); }

        // Blocco separato: colonna Gender (genere per il saluto «Benvenuto/Benvenuta»; NULL = non indicato)
        try
        {
#pragma warning disable EF1002
            db.Database.ExecuteSqlRaw($@"ALTER TABLE ""{sch}"".""Users"" ADD COLUMN IF NOT EXISTS ""Gender"" VARCHAR(1) NULL;");
#pragma warning restore EF1002
            Console.WriteLine("[PRE-PATCH] Colonna Gender verificata.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PRE-PATCH Gender ERROR] {ex.Message}"); }

        // Blocco separato: colonna Theme (isolato per resistere a errori nel blocco principale)
        try
        {
#pragma warning disable EF1002
            db.Database.ExecuteSqlRaw($@"ALTER TABLE ""{sch}"".""Users"" ADD COLUMN IF NOT EXISTS ""Theme"" TEXT NULL DEFAULT 'light';");
#pragma warning restore EF1002
            Console.WriteLine("[PRE-PATCH] Colonna Theme verificata.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PRE-PATCH Theme ERROR] {ex.Message}"); }

        // Blocco separato: colonna AiKeyEnabled
        try
        {
#pragma warning disable EF1002
            db.Database.ExecuteSqlRaw($@"ALTER TABLE ""{sch}"".""Users"" ADD COLUMN IF NOT EXISTS ""AiKeyEnabled"" BOOLEAN NOT NULL DEFAULT false;");
#pragma warning restore EF1002
            Console.WriteLine("[PRE-PATCH] Colonna AiKeyEnabled verificata.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PRE-PATCH AiKeyEnabled ERROR] {ex.Message}"); }

        db.Database.ExecuteSqlRaw($@"
            CREATE TABLE IF NOT EXISTS ""{sch}"".""InitiativeConversations"" (
                ""Id"" UUID PRIMARY KEY, ""AmbienteId"" INTEGER NOT NULL,
                ""Goto"" TEXT NOT NULL, ""Revision"" INTEGER NOT NULL,
                ""Author"" TEXT NOT NULL, ""CreatedAt"" TIMESTAMPTZ NOT NULL,
                ""Question"" TEXT NOT NULL, ""Answer"" TEXT NOT NULL,
                ""Model"" TEXT NOT NULL, ""Context"" TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ""IX_InitiativeConversations_AmbienteId_Goto""
                ON ""{sch}"".""InitiativeConversations"" (""AmbienteId"", ""Goto"");");

        // Documents live in PostgreSQL, not on Render's ephemeral container disk.
        db.Database.ExecuteSqlRaw($@"
            CREATE TABLE IF NOT EXISTS ""{sch}"".""InitiativeDocuments"" (
                ""Id"" UUID PRIMARY KEY,
                ""AmbienteId"" INTEGER NOT NULL,
                ""Goto"" VARCHAR(120) NOT NULL,
                ""FileName"" TEXT NOT NULL,
                ""ContentType"" TEXT NOT NULL,
                ""Size"" BIGINT NOT NULL,
                ""Sha256"" TEXT NOT NULL,
                ""Author"" TEXT NOT NULL,
                ""CreatedAt"" TIMESTAMPTZ NOT NULL,
                ""Content"" BYTEA NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ""IX_InitiativeDocuments_AmbienteId_Goto""
                ON ""{sch}"".""InitiativeDocuments"" (""AmbienteId"", ""Goto"");
            ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""Extraction"" TEXT NULL;
            ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""RemovedAt"" TIMESTAMPTZ NULL;
            ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""RemovedBy"" TEXT NOT NULL DEFAULT '';");

        // Workspace documentale: folders, versions, search index and audit trail. Separate block so that a
        // failure never prevents the application from starting. Existing documents are backfilled.
        try
        {
            db.Database.ExecuteSqlRaw($@"
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""Category"" TEXT NOT NULL DEFAULT 'Allegati ricevuti';
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""GroupId"" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000';
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""Version"" INTEGER NOT NULL DEFAULT 1;
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""IsCurrent"" BOOLEAN NOT NULL DEFAULT TRUE;
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""AiEnabled"" BOOLEAN NOT NULL DEFAULT TRUE;
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""SearchText"" TEXT NULL;
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""IndexVersion"" INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""IndexedAt"" TIMESTAMPTZ NULL;
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""IndexStatus"" TEXT NOT NULL DEFAULT 'pending';
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""IndexedChars"" INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""OcrStatus"" TEXT NOT NULL DEFAULT 'none';
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""OcrLanguage"" TEXT NULL;
                ALTER TABLE ""{sch}"".""InitiativeDocuments"" ADD COLUMN IF NOT EXISTS ""OcrAt"" TIMESTAMPTZ NULL;
                UPDATE ""{sch}"".""InitiativeDocuments"" SET ""GroupId"" = ""Id"" WHERE ""GroupId"" = '00000000-0000-0000-0000-000000000000';
                CREATE UNIQUE INDEX IF NOT EXISTS ""IX_InitiativeDocuments_AmbienteId_GroupId_Version""
                    ON ""{sch}"".""InitiativeDocuments"" (""AmbienteId"", ""GroupId"", ""Version"");
                CREATE TABLE IF NOT EXISTS ""{sch}"".""InitiativeDocumentEvents"" (
                    ""Id"" BIGSERIAL PRIMARY KEY,
                    ""AmbienteId"" INTEGER NOT NULL,
                    ""Goto"" VARCHAR(120) NOT NULL,
                    ""GroupId"" UUID NOT NULL,
                    ""DocumentId"" UUID NOT NULL,
                    ""Version"" INTEGER NOT NULL,
                    ""Action"" VARCHAR(32) NOT NULL,
                    ""Detail"" TEXT NOT NULL DEFAULT '',
                    ""Actor"" TEXT NOT NULL DEFAULT '',
                    ""At"" TIMESTAMPTZ NOT NULL
                );
                CREATE INDEX IF NOT EXISTS ""IX_InitiativeDocumentEvents_AmbienteId_Goto_GroupId""
                    ON ""{sch}"".""InitiativeDocumentEvents"" (""AmbienteId"", ""Goto"", ""GroupId"");");
            Console.WriteLine("[PRE-PATCH] Workspace documentale verificato.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PRE-PATCH DocumentWorkspace ERROR] {ex.Message}"); }

        // Immutable initiative revisions, scoped to the configured database schema.
        db.Database.ExecuteSqlRaw($@"
            CREATE TABLE IF NOT EXISTS ""{sch}"".""InitiativeRevisions"" (
                ""Id"" BIGSERIAL PRIMARY KEY,
                ""AmbienteId"" INTEGER NOT NULL,
                ""Goto"" VARCHAR(120) NOT NULL,
                ""Version"" INTEGER NOT NULL,
                ""CreatedAt"" TIMESTAMPTZ NOT NULL,
                ""Author"" TEXT NOT NULL,
                ""Reason"" TEXT NOT NULL,
                ""Payload"" TEXT NOT NULL,
                UNIQUE (""AmbienteId"", ""Goto"", ""Version"")
            );");

        // Presence, last worker and chat of the Sviluppo application.
        db.Database.ExecuteSqlRaw($@"
            CREATE TABLE IF NOT EXISTS ""{sch}"".""DevelopmentPresences"" (
                ""Id"" BIGSERIAL PRIMARY KEY,
                ""AmbienteId"" INTEGER NOT NULL,
                ""Goto"" VARCHAR(120) NOT NULL,
                ""Username"" VARCHAR(120) NOT NULL,
                ""FullName"" TEXT NOT NULL DEFAULT '',
                ""LastSeenAt"" TIMESTAMPTZ NOT NULL,
                ""LastWorkedAt"" TIMESTAMPTZ NULL,
                UNIQUE (""AmbienteId"", ""Goto"", ""Username"")
            );
            CREATE TABLE IF NOT EXISTS ""{sch}"".""DevelopmentMessages"" (
                ""Id"" BIGSERIAL PRIMARY KEY,
                ""AmbienteId"" INTEGER NOT NULL,
                ""Goto"" VARCHAR(120) NOT NULL,
                ""Author"" VARCHAR(120) NOT NULL,
                ""AuthorFullName"" TEXT NOT NULL DEFAULT '',
                ""CreatedAt"" TIMESTAMPTZ NOT NULL,
                ""Text"" TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ""IX_DevelopmentMessages_AmbienteId_Goto_Id""
                ON ""{sch}"".""DevelopmentMessages"" (""AmbienteId"", ""Goto"", ""Id"");");

        // Rationale chat and knowledge base of the Configuratore (reused by the offer, Sviluppo and new initiatives).
        db.Database.ExecuteSqlRaw($@"
            CREATE TABLE IF NOT EXISTS ""{sch}"".""RationaleMessages"" (
                ""Id"" BIGSERIAL PRIMARY KEY,
                ""AmbienteId"" INTEGER NOT NULL,
                ""Goto"" VARCHAR(120) NOT NULL,
                ""Role"" VARCHAR(16) NOT NULL,
                ""Author"" VARCHAR(120) NOT NULL,
                ""AuthorFullName"" TEXT NOT NULL DEFAULT '',
                ""CreatedAt"" TIMESTAMPTZ NOT NULL,
                ""Text"" TEXT NOT NULL,
                ""Model"" TEXT NOT NULL DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS ""IX_RationaleMessages_AmbienteId_Goto_Id""
                ON ""{sch}"".""RationaleMessages"" (""AmbienteId"", ""Goto"", ""Id"");
            CREATE TABLE IF NOT EXISTS ""{sch}"".""RationaleEntries"" (
                ""Id"" BIGSERIAL PRIMARY KEY,
                ""AmbienteId"" INTEGER NOT NULL,
                ""Goto"" VARCHAR(120) NOT NULL,
                ""GotoLabel"" TEXT NOT NULL DEFAULT '',
                ""SystemKey"" TEXT NOT NULL DEFAULT '',
                ""Kind"" VARCHAR(16) NOT NULL,
                ""Text"" TEXT NOT NULL,
                ""InterventionId"" TEXT NULL,
                ""Status"" VARCHAR(16) NOT NULL,
                ""ByAi"" BOOLEAN NOT NULL DEFAULT FALSE,
                ""SourceMessageId"" BIGINT NULL,
                ""SourceEntryId"" BIGINT NULL,
                ""CreatedBy"" VARCHAR(120) NOT NULL,
                ""CreatedByFullName"" TEXT NOT NULL DEFAULT '',
                ""CreatedAt"" TIMESTAMPTZ NOT NULL,
                ""DecidedBy"" VARCHAR(120) NULL,
                ""DecidedByFullName"" TEXT NULL,
                ""DecidedAt"" TIMESTAMPTZ NULL
            );
            CREATE INDEX IF NOT EXISTS ""IX_RationaleEntries_AmbienteId_Goto""
                ON ""{sch}"".""RationaleEntries"" (""AmbienteId"", ""Goto"");");

        // Storico delle iniziative: record per identita' (GOTO + sistema + titolo), cronologia dei cambi, esecuzioni di import.
        try
        {
            db.Database.ExecuteSqlRaw($@"
                CREATE TABLE IF NOT EXISTS ""{sch}"".""LedgerInitiatives"" (
                    ""Id"" BIGSERIAL PRIMARY KEY,
                    ""AmbienteId"" INTEGER NOT NULL,
                    ""Key"" VARCHAR(300) NOT NULL,
                    ""Goto"" VARCHAR(60) NULL,
                    ""Title"" TEXT NOT NULL,
                    ""System"" VARCHAR(120) NOT NULL,
                    ""PmPoste"" VARCHAR(120) NULL,
                    ""Status"" VARCHAR(24) NOT NULL,
                    ""Release"" VARCHAR(60) NULL,
                    ""PlannedRelease"" VARCHAR(60) NULL,
                    ""CollaudoDate"" TIMESTAMPTZ NULL,
                    ""CollaudoText"" TEXT NULL,
                    ""Notes"" TEXT NULL,
                    ""Released"" TEXT NULL,
                    ""Missing"" TEXT NULL,
                    ""AmountsJson"" TEXT NULL,
                    ""Source"" TEXT NOT NULL DEFAULT 'file',
                    ""SourceFile"" TEXT NULL,
                    ""SourceDate"" TIMESTAMPTZ NULL,
                    ""CreatedAt"" TIMESTAMPTZ NOT NULL,
                    ""CreatedBy"" TEXT NOT NULL DEFAULT '',
                    ""UpdatedAt"" TIMESTAMPTZ NOT NULL,
                    ""UpdatedBy"" TEXT NOT NULL DEFAULT '',
                    ""Revision"" INTEGER NOT NULL DEFAULT 1,
                    ""Archived"" BOOLEAN NOT NULL DEFAULT FALSE
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""IX_LedgerInitiatives_AmbienteId_Key"" ON ""{sch}"".""LedgerInitiatives"" (""AmbienteId"", ""Key"");
                CREATE INDEX IF NOT EXISTS ""IX_LedgerInitiatives_AmbienteId_Status"" ON ""{sch}"".""LedgerInitiatives"" (""AmbienteId"", ""Status"");
                CREATE TABLE IF NOT EXISTS ""{sch}"".""LedgerEvents"" (
                    ""Id"" BIGSERIAL PRIMARY KEY,
                    ""AmbienteId"" INTEGER NOT NULL,
                    ""InitiativeId"" BIGINT NOT NULL,
                    ""Kind"" VARCHAR(24) NOT NULL,
                    ""Summary"" TEXT NOT NULL,
                    ""ChangesJson"" TEXT NULL,
                    ""Actor"" TEXT NOT NULL DEFAULT '',
                    ""ActorFullName"" TEXT NOT NULL DEFAULT '',
                    ""At"" TIMESTAMPTZ NOT NULL,
                    ""ImportId"" BIGINT NULL
                );
                CREATE INDEX IF NOT EXISTS ""IX_LedgerEvents_AmbienteId_InitiativeId_Id"" ON ""{sch}"".""LedgerEvents"" (""AmbienteId"", ""InitiativeId"", ""Id"");
                CREATE TABLE IF NOT EXISTS ""{sch}"".""LedgerImports"" (
                    ""Id"" BIGSERIAL PRIMARY KEY,
                    ""AmbienteId"" INTEGER NOT NULL,
                    ""FileName"" TEXT NOT NULL,
                    ""Sha256"" VARCHAR(64) NOT NULL,
                    ""SourceDate"" TIMESTAMPTZ NULL,
                    ""Rows"" INTEGER NOT NULL,
                    ""Created"" INTEGER NOT NULL,
                    ""Updated"" INTEGER NOT NULL,
                    ""Unchanged"" INTEGER NOT NULL,
                    ""Skipped"" INTEGER NOT NULL,
                    ""Actor"" TEXT NOT NULL DEFAULT '',
                    ""At"" TIMESTAMPTZ NOT NULL
                );
                CREATE INDEX IF NOT EXISTS ""IX_LedgerImports_AmbienteId_Id"" ON ""{sch}"".""LedgerImports"" (""AmbienteId"", ""Id"");");
            Console.WriteLine("[PRE-PATCH] Storico iniziative verificato.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PRE-PATCH Ledger ERROR] {ex.Message}"); }

        // Conoscenza storica importata dal lavoro svolto con assistenti AI: provenienza sulle voci e registro dei file gia' letti.
        try
        {
            db.Database.ExecuteSqlRaw($@"
                ALTER TABLE ""{sch}"".""RationaleEntries"" ADD COLUMN IF NOT EXISTS ""SourceFile""   TEXT NULL;
                ALTER TABLE ""{sch}"".""RationaleEntries"" ADD COLUMN IF NOT EXISTS ""SourceSha""    VARCHAR(64) NULL;
                ALTER TABLE ""{sch}"".""RationaleEntries"" ADD COLUMN IF NOT EXISTS ""SourceAuthor"" TEXT NULL;
                ALTER TABLE ""{sch}"".""RationaleEntries"" ADD COLUMN IF NOT EXISTS ""ImportedBy""   TEXT NULL;
                ALTER TABLE ""{sch}"".""RationaleEntries"" ADD COLUMN IF NOT EXISTS ""Shared""             BOOLEAN NOT NULL DEFAULT FALSE;
                ALTER TABLE ""{sch}"".""RationaleEntries"" ADD COLUMN IF NOT EXISTS ""SharedAt""           TIMESTAMPTZ NULL;
                ALTER TABLE ""{sch}"".""RationaleEntries"" ADD COLUMN IF NOT EXISTS ""SharedBy""           VARCHAR(120) NULL;
                ALTER TABLE ""{sch}"".""RationaleEntries"" ADD COLUMN IF NOT EXISTS ""SharedByFullName""   TEXT NULL;
                CREATE TABLE IF NOT EXISTS ""{sch}"".""KnowledgeImportFiles"" (
                    ""Id"" BIGSERIAL PRIMARY KEY,
                    ""AmbienteId"" INTEGER NOT NULL,
                    ""Sha256"" VARCHAR(64) NOT NULL,
                    ""FileName"" TEXT NOT NULL DEFAULT '',
                    ""SourcePath"" TEXT NOT NULL DEFAULT '',
                    ""SourceAuthor"" TEXT NOT NULL DEFAULT '',
                    ""System"" VARCHAR(120) NOT NULL DEFAULT '',
                    ""Goto"" VARCHAR(120) NOT NULL DEFAULT '',
                    ""Outcome"" VARCHAR(24) NOT NULL DEFAULT '',
                    ""Proposals"" INTEGER NOT NULL DEFAULT 0,
                    ""Truncated"" BOOLEAN NOT NULL DEFAULT FALSE,
                    ""Actor"" TEXT NOT NULL DEFAULT '',
                    ""ActorFullName"" TEXT NOT NULL DEFAULT '',
                    ""At"" TIMESTAMPTZ NOT NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""IX_KnowledgeImportFiles_AmbienteId_Sha256"" ON ""{sch}"".""KnowledgeImportFiles"" (""AmbienteId"", ""Sha256"");
                CREATE INDEX IF NOT EXISTS ""IX_KnowledgeImportFiles_AmbienteId_Id"" ON ""{sch}"".""KnowledgeImportFiles"" (""AmbienteId"", ""Id"");");
            Console.WriteLine("[PRE-PATCH] Conoscenza storica verificata.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PRE-PATCH Knowledge ERROR] {ex.Message}"); }

        // Modello Excel della Tabella di offerta: uno per lotto, indipendente dall'iniziativa, con versioni.
        try
        {
            db.Database.ExecuteSqlRaw($@"
                CREATE TABLE IF NOT EXISTS ""{sch}"".""OfferWorkbookTemplates"" (
                    ""Id"" BIGSERIAL PRIMARY KEY,
                    ""AmbienteId"" INTEGER NOT NULL,
                    ""Lot"" VARCHAR(16) NOT NULL,
                    ""Version"" INTEGER NOT NULL,
                    ""FileName"" TEXT NOT NULL DEFAULT '',
                    ""Size"" BIGINT NOT NULL DEFAULT 0,
                    ""Sha256"" VARCHAR(64) NOT NULL DEFAULT '',
                    ""UploadedBy"" VARCHAR(120) NOT NULL DEFAULT '',
                    ""UploadedByFullName"" TEXT NOT NULL DEFAULT '',
                    ""UploadedAt"" TIMESTAMPTZ NOT NULL,
                    ""Content"" BYTEA NOT NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""IX_OfferWorkbookTemplates_AmbienteId_Lot_Version"" ON ""{sch}"".""OfferWorkbookTemplates"" (""AmbienteId"", ""Lot"", ""Version"");");
            Console.WriteLine("[PRE-PATCH] Modello Tabella di offerta verificato.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PRE-PATCH OfferWorkbookTemplates ERROR] {ex.Message}"); }

        // Blocco separato: colonna ImpSubco - aggiunta isolata per resilienza
        try
        {
#pragma warning disable EF1002
            db.Database.ExecuteSqlRaw($@"ALTER TABLE ""{sch}"".""MevItems"" ADD COLUMN IF NOT EXISTS ""ImpSubco"" NUMERIC NULL;");
#pragma warning restore EF1002
            Console.WriteLine("[PRE-PATCH] Colonna ImpSubco verificata.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PRE-PATCH ImpSubco ERROR] {ex.Message}"); }
    }

    try
    {
        db.Database.Migrate(); // applica tutte le migration pendenti
        Console.WriteLine("[MIGRATE] Migration completata.");
    }
    catch (Exception ex)
    {
        Console.Error.WriteLine($"[MIGRATE ERROR] {ex.Message}");
    }

    // Patch post-migrate: solo conversioni di tipo (non ADD COLUMN — già tutte in pre-patch)
    if (isPostgres)
    {
        try
        {
#pragma warning disable EF1002
            // Converte IsCatalogo da integer a boolean se necessario (SQLite→Postgres mismatch)
            db.Database.ExecuteSqlRaw($@"
                DO $$
                BEGIN
                  IF EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_schema = '{sch}'
                      AND table_name   = 'ConsumoTow'
                      AND column_name  = 'IsCatalogo'
                      AND data_type    = 'integer'
                  ) THEN
                    ALTER TABLE ""{sch}"".""ConsumoTow"" ALTER COLUMN ""IsCatalogo"" DROP DEFAULT;
                    ALTER TABLE ""{sch}"".""ConsumoTow"" ALTER COLUMN ""IsCatalogo"" TYPE boolean USING (""IsCatalogo""::integer::boolean);
                    ALTER TABLE ""{sch}"".""ConsumoTow"" ALTER COLUMN ""IsCatalogo"" SET DEFAULT false;
                  END IF;
                END$$;
            ");
            // Converte Sconto da TEXT a numeric se necessario
            db.Database.ExecuteSqlRaw($@"
                DO $$
                BEGIN
                  IF EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_schema = '{sch}'
                      AND table_name   = 'ConsumoTow'
                      AND column_name  = 'Sconto'
                      AND data_type    = 'text'
                  ) THEN
                    ALTER TABLE ""{sch}"".""ConsumoTow"" ALTER COLUMN ""Sconto"" DROP DEFAULT;
                    ALTER TABLE ""{sch}"".""ConsumoTow"" ALTER COLUMN ""Sconto"" TYPE numeric USING (""Sconto""::numeric);
                    ALTER TABLE ""{sch}"".""ConsumoTow"" ALTER COLUMN ""Sconto"" SET DEFAULT 0;
                  END IF;
                END$$;
            ");
#pragma warning restore EF1002
            Console.WriteLine("[PATCH] Conversioni tipo ConsumoTow verificate.");
        }
        catch (Exception ex) { Console.Error.WriteLine($"[PATCH ERROR] {ex.Message}"); }

    // Patch PC_DataRecords: trigger aggiorna updated_at + indice su entity_type (best-effort)
    try
    {
#pragma warning disable EF1002
        db.Database.ExecuteSqlRaw($@"
            DROP TRIGGER IF EXISTS pc_set_updated_at ON ""{sch}"".""PC_DataRecords"";
            CREATE OR REPLACE FUNCTION {sch}.pc_set_updated_at()
            RETURNS TRIGGER AS $$ BEGIN NEW.""updated_at"" = now(); RETURN NEW; END; $$ LANGUAGE plpgsql;
            CREATE TRIGGER pc_set_updated_at
              BEFORE UPDATE ON ""{sch}"".""PC_DataRecords""
              FOR EACH ROW EXECUTE FUNCTION {sch}.pc_set_updated_at();
            CREATE INDEX IF NOT EXISTS idx_pc_records_entity_type ON ""{sch}"".""PC_DataRecords"" (""entity_type"");
            CREATE INDEX IF NOT EXISTS idx_pc_records_contract_id ON ""{sch}"".""PC_DataRecords"" (""contract_id"");
        ");
#pragma warning restore EF1002
        Console.WriteLine("[PATCH] Trigger PC_DataRecords verificato.");
    }
    catch (Exception ex) { Console.Error.WriteLine($"[PATCH PC Trigger ERROR] {ex.Message}"); }

    // Patch RtiSocietaRighe: aggiunge sequence per Id (se non già serial) e converte date in timestamptz
    try
    {
#pragma warning disable EF1002
        db.Database.ExecuteSqlRaw($@"
            -- Crea sequence per RtiSocietaRighe.Id se non esiste
            DO $$
            BEGIN
              IF NOT EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = '{sch}'
                  AND table_name   = 'RtiSocietaRighe'
                  AND column_name  = 'Id'
                  AND column_default LIKE 'nextval%'
              ) THEN
                CREATE SEQUENCE IF NOT EXISTS ""{sch}"".""RtiSocietaRighe_Id_seq"";
                SELECT setval('""{sch}"".""RtiSocietaRighe_Id_seq""', COALESCE((SELECT MAX(""Id"") FROM ""{sch}"".""RtiSocietaRighe""), 0) + 1, false);
                ALTER TABLE ""{sch}"".""RtiSocietaRighe"" ALTER COLUMN ""Id"" SET DEFAULT nextval('""{sch}"".""RtiSocietaRighe_Id_seq""');
              END IF;
            END$$;

            -- Converti DataInizio e DataApprovazione da TEXT/timestamp a timestamptz se necessario
            DO $$
            BEGIN
              IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = '{sch}'
                  AND table_name   = 'RtiSocietaRighe'
                  AND column_name  = 'DataInizio'
                  AND data_type IN ('text', 'timestamp without time zone')
              ) THEN
                ALTER TABLE ""{sch}"".""RtiSocietaRighe""
                  ALTER COLUMN ""DataInizio"" TYPE timestamptz USING ""DataInizio""::timestamptz,
                  ALTER COLUMN ""DataApprovazione"" TYPE timestamptz USING ""DataApprovazione""::timestamptz;
              END IF;
            END$$;

            -- Converti Percentuale, Importo, Consumato da TEXT a numeric se necessario
            DO $$
            BEGIN
              IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = '{sch}'
                  AND table_name   = 'RtiSocietaRighe'
                  AND column_name  = 'Importo'
                  AND data_type    = 'text'
              ) THEN
                ALTER TABLE ""{sch}"".""RtiSocietaRighe""
                  ALTER COLUMN ""Percentuale"" TYPE numeric USING NULLIF(""Percentuale"", '')::numeric,
                  ALTER COLUMN ""Importo""     TYPE numeric USING NULLIF(""Importo"", '')::numeric,
                  ALTER COLUMN ""Consumato""   TYPE numeric USING NULLIF(""Consumato"", '')::numeric;
              END IF;
            END$$;
        ");
#pragma warning restore EF1002
        Console.WriteLine("[PATCH] RtiSocietaRighe: Id serial e colonne tipo verificate.");
    }
    catch (Exception ex) { Console.Error.WriteLine($"[PATCH RTI ERROR] {ex.Message}"); }
    }

    // Seed admin — inserisce MSTEFANE se non esiste, aggiorna la password se esiste già
#pragma warning disable EF1002
    try
    {
        var adminPassword = Environment.GetEnvironmentVariable("ADMIN_PASSWORD") ?? "Admin2025!";
        var adminHash = BCrypt.Net.BCrypt.HashPassword(adminPassword);
        var saHash = BCrypt.Net.BCrypt.HashPassword("SA-Capgemini2026!");

        db.Database.ExecuteSqlRaw($@"
            -- Seed MSTEFANE (Admin)
            INSERT INTO ""{sch}"".""Users"" (""Username"",""FullName"",""Email"",""PasswordHash"",""Role"",""IsActive"",""SendEmail"")
            SELECT 'MSTEFANE','Mauro Stefanelli','mauro.stefanelli@capgemini.com',{{0}},'Admin',true,false
            WHERE NOT EXISTS (SELECT 1 FROM ""{sch}"".""Users"" WHERE ""Username""='MSTEFANE');
            UPDATE ""{sch}"".""Users"" SET ""PasswordHash""={{0}} WHERE ""Username""='MSTEFANE';

            -- Seed SuperAdmin (inserisce se non esiste, e corregge sempre il ruolo)
            INSERT INTO ""{sch}"".""Users"" (""Username"",""FullName"",""Email"",""PasswordHash"",""Role"",""IsActive"",""SendEmail"")
            SELECT 'SUPERADMIN','Super Amministratore','superadmin@mev-governance.local',{{1}},'SuperAdmin',true,false
            WHERE NOT EXISTS (SELECT 1 FROM ""{sch}"".""Users"" WHERE ""Username""='SUPERADMIN');
            UPDATE ""{sch}"".""Users"" SET ""Role""='SuperAdmin' WHERE ""Username""='SUPERADMIN';

            -- Seed Ambiente 4490015980
            INSERT INTO ""{sch}"".""Ambienti"" (""CodiceContratto"",""Descrizione"",""IsActive"",""CreatedAt"")
            SELECT '4490015980','Contratto principale',true,now()
            WHERE NOT EXISTS (SELECT 1 FROM ""{sch}"".""Ambienti"" WHERE ""CodiceContratto""='4490015980');

            -- Associa MSTEFANE all'ambiente come Admin (inserisce se non esiste)
            INSERT INTO ""{sch}"".""UserAmbienti"" (""UserId"",""AmbienteId"",""Ruolo"")
            SELECT u.""Id"", a.""Id"", 'Admin'
            FROM ""{sch}"".""Users"" u, ""{sch}"".""Ambienti"" a
            WHERE u.""Username""='MSTEFANE' AND a.""CodiceContratto""='4490015980'
            AND NOT EXISTS (
                SELECT 1 FROM ""{sch}"".""UserAmbienti"" ua
                WHERE ua.""UserId""=u.""Id"" AND ua.""AmbienteId""=a.""Id""
            );

            -- Le assegnazioni esistenti sono gestite dall'amministratore e non vengono sovrascritte al riavvio.
        ", adminHash, saHash);
        Console.WriteLine("[SEED] Utenti e Ambiente pronti.");
    }
    catch (Exception ex) { Console.Error.WriteLine($"[SEED ADMIN ERROR] {ex.Message}"); }
#pragma warning restore EF1002
}

app.UseSwagger();
app.UseSwaggerUI();

app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/", () => Results.Ok("MEV Backend is running....."));
app.MapGet("/version", () => Results.Ok(new { commit = "a973890", built = DateTime.UtcNow.ToString("o") }));
app.MapControllers();

app.Run();
