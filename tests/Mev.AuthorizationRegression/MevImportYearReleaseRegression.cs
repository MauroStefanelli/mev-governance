using System.Reflection;
using System.Security.Claims;
using ClosedXML.Excel;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using MevGovernanceBackend.Controllers;
using MevGovernanceBackend.Data;
using MevGovernanceBackend.Models;
using MevGovernanceBackend.Services;

// Import del file Excel in MEV e MEV-CAP: «P Anno» e «P Release» (dati PMO) prendono «Anno» e «Release» dell'Excel, sulle righe nuove e su quelle gia' presenti.
// Si legge sia il file di Poste («Anno Competenza») sia quello esportato dall'app («Anno»).
public static class MevImportYearReleaseRegression
{
    public static async Task Run(AppDbContext db, Action<bool, string> check)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        var environmentRow = new Ambiente { CodiceContratto = "IMPORT-YR", IsActive = true }; db.Ambienti.Add(environmentRow); await db.SaveChangesAsync(); var env = environmentRow.Id;
        MevController Controller() => new(db, new EmailService(config, NullLogger<EmailService>.Instance), config) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(new[] {
            new Claim(ClaimTypes.Name, "anna"), new Claim(ClaimTypes.Role, "Admin"), new Claim("ambienteId", env.ToString()) }, "test")) } } };
        var import = typeof(MevController).GetMethod("ImportFromExcelFile", BindingFlags.NonPublic | BindingFlags.Instance) ?? throw new Exception("ImportFromExcelFile non trovato");
        IActionResult Run(string path) { var result = (IActionResult)import.Invoke(Controller(), new object?[] { path, env, null })!; db.ChangeTracker.Clear(); return result; }

        // un file con la forma del foglio «MEV»: una riga di intestazioni, poi le righe. yearHeader = «Anno Competenza» (Poste) oppure «Anno» (esportato dall'app)
        string Build(string yearHeader, params (string id, string goTo, object? year, string? release)[] rows)
        {
            var path = Path.Combine(Path.GetTempPath(), $"mev-import-{Guid.NewGuid():N}.xlsx"); using var book = new XLWorkbook(); var ws = book.AddWorksheet("MEV");
            var headers = new[] { "ID", "GoTo", "Applicativo", "Descrizione", yearHeader, "Release", "Stato", "Importo Fornitura" };
            for (var i = 0; i < headers.Length; i++) ws.Cell(1, i + 1).Value = headers[i];
            for (var r = 0; r < rows.Length; r++)
            {
                var (id, goTo, year, release) = rows[r]; var line = r + 2;
                ws.Cell(line, 1).Value = id; ws.Cell(line, 2).Value = goTo; ws.Cell(line, 3).Value = "BEP"; ws.Cell(line, 4).Value = "Descrizione " + id; ws.Cell(line, 7).Value = "Approvato"; ws.Cell(line, 8).Value = 1000;
                if (year != null) ws.Cell(line, 5).Value = XLCellValue.FromObject(year); if (release != null) ws.Cell(line, 6).Value = release;
            }
            book.SaveAs(path); return path;
        }
        MevItem Row(string id) => db.MevItems.AsNoTracking().Single(m => m.AmbienteId == env && m.ExcelId == id);
        var files = new List<string>();
        try
        {
            // ---- righe NUOVE, file di Poste ----
            var poste = Build("Anno Competenza", ("1", "G1", 2026, "R.26.05"), ("2", "G2", 2027, "R.27.01_EXTRA")); files.Add(poste);
            check(Run(poste) is OkObjectResult, "l'import del file di Poste riesce");
            check(Row("1").AnnoCompetenza == 2026 && Row("1").ReleaseExcel == "R.26.05" && Row("1").PAnno == 2026 && Row("1").PRelease == "R.26.05", "riga nuova: «P Anno» e «P Release» prendono «Anno Competenza» e «Release» dell'Excel");
            check(Row("2").PAnno == 2027 && Row("2").PRelease == "R.27.01_EXTRA", "una seconda riga ha i suoi valori, non quelli della prima");

            // ---- righe GIA' PRESENTI, cambiate a mano nella pagina: l'import le riporta all'Excel ----
            var edited = await db.MevItems.SingleAsync(m => m.AmbienteId == env && m.ExcelId == "1"); edited.PAnno = 2030; edited.PRelease = "R.30.99"; edited.PNote = "nota del PMO"; edited.PImporto = 555; await db.SaveChangesAsync(); db.ChangeTracker.Clear();
            var again = Build("Anno Competenza", ("1", "G1", 2026, "R.26.05"), ("2", "G2", 2027, "R.27.01_EXTRA")); files.Add(again);
            check(Run(again) is OkObjectResult && Row("1").PAnno == 2026 && Row("1").PRelease == "R.26.05", "riga esistente: «P Anno» e «P Release» modificati a mano tornano a «Anno» e «Release» dell'Excel");
            check(Row("1").PNote == "nota del PMO" && Row("1").PImporto == 555, "gli altri dati PMO («P Note», «P Importo») NON vengono toccati");

            // ---- l'Excel cambia: la riga segue ----
            var moved = Build("Anno Competenza", ("1", "G1", 2027, "R.27.03"), ("2", "G2", 2027, "R.27.01_EXTRA")); files.Add(moved); Run(moved);
            check(Row("1").AnnoCompetenza == 2027 && Row("1").PAnno == 2027 && Row("1").PRelease == "R.27.03", "se la release cambia nell'Excel, cambiano «Release» e «P Release» insieme");

            // ---- il file ESPORTATO dall'app: la colonna si chiama «Anno» ----
            var exported = Build("Anno", ("1", "G1", 2027, "R.27.03"), ("2", "G2", 2027, "R.27.01_EXTRA"), ("3", "G3", 2028, "R.28.02")); files.Add(exported); Run(exported);
            check(Row("3").AnnoCompetenza == 2028 && Row("3").PAnno == 2028 && Row("3").PRelease == "R.28.02", "il file esportato dall'app (colonna «Anno») si legge allo stesso modo");
            var exportedAgain = Build("Anno", ("1", "G1", 2027, "R.27.03"), ("2", "G2", 2027, "R.27.01_EXTRA"), ("3", "G3", 2029, "R.29.01")); files.Add(exportedAgain); Run(exportedAgain);
            check(Row("3").PAnno == 2029 && Row("3").PRelease == "R.29.01", "anche sulle righe esistenti, con la colonna «Anno»");

            var gone = Build("Anno Competenza", ("1", "G1", 2027, "R.27.03")); files.Add(gone); Run(gone);
            check(!db.MevItems.Any(m => m.AmbienteId == env && m.ExcelId == "2") && Row("1").PAnno == 2027, "(regola che c'era gia') una riga che non e' piu' nel file viene tolta; le altre restano");
            Run(Build("Anno Competenza", ("1", "G1", 2027, "R.27.03"), ("2", "G2", 2027, "R.27.01_EXTRA"), ("3", "G3", 2029, "R.29.01")));       // si rimettono le righe 2 e 3 per i controlli successivi

            // ---- celle vuote: come scelto, si sovrascrive sempre ----
            check(Row("1").PRelease == "R.27.03" && Row("1").PAnno == 2027, "prima dell'import con le celle vuote la riga ha un valore da perdere");
            var empty = Build("Anno Competenza", ("1", "G1", null, null), ("2", "G2", 2027, "R.27.01_EXTRA"), ("3", "G3", 2029, "R.29.01")); files.Add(empty); Run(empty);
            check(Row("1").PAnno == 0 && Row("1").PRelease == "" && Row("1").AnnoCompetenza == 0, "se nell'Excel «Anno» e «Release» sono vuoti, anche «P Anno» e «P Release» si svuotano (sempre sovrascrivere)");
            check(Row("2").PAnno == 2027 && Row("2").PRelease == "R.27.01_EXTRA", "le altre righe del file non sono toccate");

            // ---- un'altra riga di un altro contratto non si tocca ----
            var other = new Ambiente { CodiceContratto = "IMPORT-YR2", IsActive = true }; db.Ambienti.Add(other); await db.SaveChangesAsync();
            db.MevItems.Add(new MevItem { AmbienteId = other.Id, ExcelOrder = 1, ExcelId = "1", GoTo = "G1", Applicativo = "BEP", Descrizione = "altro", Stato = "Approvato", PAnno = 1999, PRelease = "R.99" }); await db.SaveChangesAsync();
            var third = Build("Anno Competenza", ("1", "G1", 2031, "R.31.01"), ("2", "G2", 2027, "R.27.01_EXTRA"), ("3", "G3", 2029, "R.29.01")); files.Add(third); Run(third);
            check(db.MevItems.AsNoTracking().Single(m => m.AmbienteId == other.Id && m.ExcelId == "1").PAnno == 1999, "l'import di un contratto non cambia «P Anno» di un altro contratto con lo stesso ID");
        }
        finally { foreach (var f in files) try { File.Delete(f); } catch { /* il file temporaneo non e' un problema */ } }
    }
}
