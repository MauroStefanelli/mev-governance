using ClosedXML.Excel;

namespace MevGovernanceBackend.Services;

/// <summary>L'Excel di Gestione Presenze da condividere con il cliente: «Riepilogo» (una riga per risorsa, un mese per colonna) e un foglio per mese.</summary>
public static class AbsenceWorkbookExport
{
    static readonly XLColor Header = XLColor.FromHtml("#1F3864"), Weekend = XLColor.FromHtml("#E7E6E6"), Holiday = XLColor.FromHtml("#FFC000"), Border = XLColor.FromHtml("#BFBFBF");

    public static string SheetName(AbsenceMonth month) => $"{AbsenceReport.MonthName(month.Month)[..3]} {month.Year}";
    static string Number(decimal value) => value == Math.Floor(value) ? value.ToString("0") : value.ToString("0.0");

    public static byte[] Build(IReadOnlyList<AbsenceMonth> months, DateTime generatedAt, string? contract, string? subject)
    {
        using var workbook = new XLWorkbook();
        Summary(workbook.AddWorksheet("Riepilogo"), months, generatedAt, contract, subject);
        foreach (var month in months) MonthSheet(workbook.AddWorksheet(SheetName(month)), month, generatedAt, contract);
        using var stream = new MemoryStream(); workbook.SaveAs(stream); return stream.ToArray();
    }

    static void Title(IXLWorksheet sheet, string title, string? contract, string? subject, DateTime generatedAt, int columns)
    {
        sheet.Cell(1, 1).Value = title; sheet.Cell(1, 1).Style.Font.Bold = true; sheet.Cell(1, 1).Style.Font.FontSize = 14;
        sheet.Cell(2, 1).Value = string.Join(" · ", new[] { string.IsNullOrWhiteSpace(contract) ? null : $"Contratto {contract}", subject, $"Aggiornato al {generatedAt:dd/MM/yyyy}" }.Where(x => !string.IsNullOrWhiteSpace(x)));
        sheet.Cell(2, 1).Style.Font.FontColor = XLColor.FromHtml("#595959");
        _ = columns;
    }

    static void Summary(IXLWorksheet sheet, IReadOnlyList<AbsenceMonth> months, DateTime generatedAt, string? contract, string? subject)
    {
        Title(sheet, "Gestione Presenze · Riepilogo", contract, subject, generatedAt, months.Count + 3);
        const int top = 4; sheet.Cell(top, 1).Value = "Ambito"; sheet.Cell(top, 2).Value = "Risorsa";
        for (var i = 0; i < months.Count; i++) sheet.Cell(top, 3 + i).Value = SheetName(months[i]);
        var totalColumn = 3 + months.Count; sheet.Cell(top, totalColumn).Value = "Totale giorni di assenza";
        var members = months.SelectMany(m => m.Rows).GroupBy(r => r.MemberId).Select(g => g.First()).OrderBy(r => r.Ambito == null ? 1 : 0).ThenBy(r => r.Ambito ?? "", StringComparer.OrdinalIgnoreCase).ThenBy(r => r.Name, StringComparer.OrdinalIgnoreCase).ToList();
        var line = top;
        foreach (var member in members)
        {
            line++; sheet.Cell(line, 1).Value = member.Ambito ?? ""; sheet.Cell(line, 2).Value = member.Name; decimal total = 0;
            for (var i = 0; i < months.Count; i++)
            {
                var row = months[i].Rows.FirstOrDefault(r => r.MemberId == member.MemberId); var value = row?.Totals.Assenze ?? 0; total += value;
                var cell = sheet.Cell(line, 3 + i); if (row != null) { cell.Value = (double)value; cell.Style.NumberFormat.Format = "0.0;-0.0;\"–\""; } else cell.Value = "";
            }
            sheet.Cell(line, totalColumn).Value = (double)total; sheet.Cell(line, totalColumn).Style.NumberFormat.Format = "0.0;-0.0;\"–\""; sheet.Cell(line, totalColumn).Style.Font.Bold = true;
        }
        var range = sheet.Range(top, 1, Math.Max(line, top), totalColumn);
        range.Style.Border.OutsideBorder = XLBorderStyleValues.Thin; range.Style.Border.InsideBorder = XLBorderStyleValues.Thin; range.Style.Border.OutsideBorderColor = Border; range.Style.Border.InsideBorderColor = Border;
        var head = sheet.Range(top, 1, top, totalColumn); head.Style.Fill.BackgroundColor = Header; head.Style.Font.FontColor = XLColor.White; head.Style.Font.Bold = true; head.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center; head.Style.Alignment.WrapText = true;
        sheet.Range(top, 3, Math.Max(line, top), totalColumn).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
        sheet.Column(1).Width = 30; sheet.Column(2).Width = 32; for (var i = 0; i < months.Count; i++) sheet.Column(3 + i).Width = 11; sheet.Column(totalColumn).Width = 16;
        Legend(sheet, line + 2, 2);
        sheet.SheetView.FreezeRows(top); sheet.SheetView.FreezeColumns(2);
        sheet.PageSetup.PageOrientation = XLPageOrientation.Landscape; sheet.PageSetup.FitToPages(1, 0);
    }

    static void Legend(IXLWorksheet sheet, int row, int column)
    {
        sheet.Cell(row, column).Value = "Legenda"; sheet.Cell(row, column).Style.Font.Bold = true;
        var line = row;
        foreach (var kind in AbsenceCalendar.Kinds)
        {
            line++; var swatch = sheet.Cell(line, column - 1 < 1 ? column : column - 1); swatch.Value = kind.Code; swatch.Style.Fill.BackgroundColor = XLColor.FromHtml("#" + kind.Color); swatch.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center; swatch.Style.Font.Bold = true;
            sheet.Cell(line, column).Value = $"{kind.Label}{(kind.Weight == 0.5m ? " (mezza giornata)" : "")}";
        }
        line++; var f = sheet.Cell(line, column - 1 < 1 ? column : column - 1); f.Value = "F"; f.Style.Fill.BackgroundColor = Holiday; f.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center; f.Style.Font.Bold = true; sheet.Cell(line, column).Value = "Festività";
        line++; var w = sheet.Cell(line, column - 1 < 1 ? column : column - 1); w.Style.Fill.BackgroundColor = Weekend; sheet.Cell(line, column).Value = "Sabato e domenica";
    }

    static void MonthSheet(IXLWorksheet sheet, AbsenceMonth month, DateTime generatedAt, string? contract)
    {
        Title(sheet, $"Gestione Presenze · {month.Label}", contract, $"{month.WorkingDays} giorni lavorativi", generatedAt, month.Days.Count + 6);
        const int top = 4; const int firstDay = 3;
        sheet.Cell(top, 1).Value = "Ambito"; sheet.Cell(top, 2).Value = "Risorsa";
        foreach (var day in month.Days) { var column = firstDay + day.Day - 1; sheet.Cell(top, column).Value = day.Day; sheet.Cell(top + 1, column).Value = day.Weekday; }
        var after = firstDay + month.Days.Count; string[] totals = { "Ferie e permessi", "Recuperi", "Patrono", "Totale assenze", "Giorni disponibili" };
        for (var i = 0; i < totals.Length; i++) { sheet.Cell(top, after + i).Value = totals[i]; sheet.Range(top, after + i, top + 1, after + i).Merge(); }
        sheet.Range(top, 1, top + 1, 1).Merge(); sheet.Range(top, 2, top + 1, 2).Merge();
        var line = top + 1;
        foreach (var row in month.Rows)
        {
            line++; sheet.Cell(line, 1).Value = row.Ambito ?? ""; sheet.Cell(line, 2).Value = row.Name;
            foreach (var day in month.Days)
            {
                var cell = sheet.Cell(line, firstDay + day.Day - 1); cell.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
                if (row.Cells.TryGetValue(day.Day, out var code)) { cell.Value = code; cell.Style.Fill.BackgroundColor = XLColor.FromHtml("#" + AbsenceCalendar.Find(code)!.Color); cell.Style.Font.Bold = true; }
                else if (day.Holiday != null) { cell.Value = "F"; cell.Style.Fill.BackgroundColor = Holiday; }
                else if (day.Weekend) cell.Style.Fill.BackgroundColor = Weekend;
            }
            var t = row.Totals; double[] values = { (double)t.Ferie, (double)t.Recuperi, (double)t.Patrono, (double)t.Assenze, (double)t.Available };
            for (var i = 0; i < values.Length; i++) { var cell = sheet.Cell(line, after + i); cell.Value = values[i]; cell.Style.NumberFormat.Format = "0.0;-0.0;\"–\""; cell.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center; if (i >= 3) cell.Style.Font.Bold = true; }
        }
        var last = Math.Max(line, top + 1); var all = sheet.Range(top, 1, last, after + totals.Length - 1);
        all.Style.Border.OutsideBorder = XLBorderStyleValues.Thin; all.Style.Border.InsideBorder = XLBorderStyleValues.Thin; all.Style.Border.OutsideBorderColor = Border; all.Style.Border.InsideBorderColor = Border;
        var head = sheet.Range(top, 1, top + 1, after + totals.Length - 1); head.Style.Fill.BackgroundColor = Header; head.Style.Font.FontColor = XLColor.White; head.Style.Font.Bold = true; head.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center; head.Style.Alignment.Vertical = XLAlignmentVerticalValues.Center; head.Style.Alignment.WrapText = true;
        foreach (var day in month.Days.Where(d => d.Holiday != null || d.Weekend)) { var column = firstDay + day.Day - 1; var cells = sheet.Range(top, column, top + 1, column); cells.Style.Fill.BackgroundColor = day.Holiday != null ? Holiday : XLColor.FromHtml("#7F7F7F"); cells.Style.Font.FontColor = day.Holiday != null ? XLColor.Black : XLColor.White; }
        sheet.Column(1).Width = 28; sheet.Column(2).Width = 30;
        for (var i = 0; i < month.Days.Count; i++) sheet.Column(firstDay + i).Width = 4.2;
        for (var i = 0; i < totals.Length; i++) sheet.Column(after + i).Width = 12; sheet.Row(top).Height = 30;
        var holidays = month.Days.Where(d => d.Holiday != null).Select(d => $"{d.Day}: {d.Holiday}").ToList();
        if (holidays.Count > 0) { sheet.Cell(last + 2, 2).Value = "Festività del mese: " + string.Join(" · ", holidays); sheet.Cell(last + 2, 2).Style.Font.Italic = true; }
        Legend(sheet, last + (holidays.Count > 0 ? 4 : 3), 2);
        sheet.SheetView.FreezeRows(top + 1); sheet.SheetView.FreezeColumns(2);
        sheet.PageSetup.PageOrientation = XLPageOrientation.Landscape; sheet.PageSetup.PaperSize = XLPaperSize.A4Paper; sheet.PageSetup.FitToPages(1, 0);
    }
}
