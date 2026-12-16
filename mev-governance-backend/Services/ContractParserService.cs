using UglyToad.PdfPig;
using UglyToad.PdfPig.Content;
using ClosedXML.Excel;
using System.Text.RegularExpressions;
using ExcelDataReader;

namespace MevGovernanceBackend.Services;

/// <summary>
/// Porta la logica di parseCatalogPdf / parseTowPriceFile dall'app standalone JS.
/// Stessa logica geometrica (coordinate x/y, zone proporzionali alla larghezza pagina).
/// </summary>
public static class ContractParserService
{
    // ─────────────────────────────────────────────────────────────────────────
    // CATALOGO PDF
    // Ogni voce di catalogo ha:
    //   id (numero a sx <7% larghezza), nome, ambito, descrizione,
    //   criteri (Semplice/Medio/Complesso), prezzi REALIZZAZIONE e MODIFICA (6 valori)
    // ─────────────────────────────────────────────────────────────────────────
    public static List<CatalogEntry> ParseCatalogPdf(Stream pdfStream, int lot)
    {
        var out_ = new List<CatalogEntry>();

        using var doc = PdfDocument.Open(pdfStream);
        foreach (var page in doc.GetPages())
        {
            var w = page.Width;
            var h = page.Height;

            var items = page.GetWords()
                .Select(wd => new PdfItem
                {
                    Text = wd.Text.Trim(),
                    X    = wd.BoundingBox.Left,
                    Y    = wd.BoundingBox.Bottom
                })
                .Where(x => !string.IsNullOrEmpty(x.Text))
                .ToList();

            // ── Identifica colonna degli ID ──────────────────────────────────
            // Cerca parole che siano numeri 2-5 cifre nella metà sinistra della pagina
            // (range allargato: < 15% larghezza invece del vecchio < 7%)
            var ids = items
                .Where(x => x.X / w < 0.15 && Regex.IsMatch(x.Text, @"^\d{2,5}$"))
                .OrderByDescending(x => x.Y)
                .ToList();

            if (ids.Count == 0) continue;

            // ── Calcola la X mediana degli ID per calibrare la soglia ────────
            double idXMedian = ids.Select(x => x.X).OrderBy(x => x).ElementAt(ids.Count / 2);
            double idXThreshold = idXMedian + (w * 0.06); // soglia destra per la colonna ID

            // Ri-filtra con soglia calibrata
            ids = items
                .Where(x => x.X <= idXThreshold && Regex.IsMatch(x.Text, @"^\d{2,5}$"))
                .OrderByDescending(x => x.Y)
                .ToList();

            if (ids.Count == 0) continue;

            for (int i = 0; i < ids.Count; i++)
            {
                var id = ids[i];
                double top = i == 0
                    ? id.Y + (id.Y - (ids.ElementAtOrDefault(1)?.Y ?? id.Y - 40)) / 2.0
                    : (ids[i - 1].Y + id.Y) / 2.0;
                double bottom = i == ids.Count - 1
                    ? 0
                    : (id.Y + ids[i + 1].Y) / 2.0;

                var row = items.Where(x => x.Y <= top && x.Y > bottom).ToList();

                // Prezzi: colonna > 60% larghezza (allargato da 70%)
                var prices = row
                    .Where(x => x.X / w > 0.60 && IsMoneyToken(x.Text))
                    .OrderBy(x => x.X)
                    .Select(x => ParseMoney(x.Text))
                    .Take(6)
                    .ToList();

                // Accetta anche con meno di 6 prezzi (non scartiamo righe utili)
                if (prices.Count == 0) continue;

                // Padding a 6 elementi
                while (prices.Count < 6) prices.Add(0);

                var name = ZoneText(row, w * 0.09, w * 0.30)
                    .Replace("Nome Driver", "", StringComparison.OrdinalIgnoreCase).Trim();
                if (string.IsNullOrEmpty(name))
                    name = ZoneText(row, idXThreshold, w * 0.45).Trim();

                var ambito = ZoneText(row, w * 0.04, w * 0.09)
                    .Replace("Ambito driver", "", StringComparison.OrdinalIgnoreCase).Trim();
                var descrizione = ZoneText(row, w * 0.30, w * 0.45)
                    .Replace("Descrizione Driver", "", StringComparison.OrdinalIgnoreCase).Trim();

                if (string.IsNullOrEmpty(name)) continue;

                out_.Add(new CatalogEntry
                {
                    Lotto       = lot,
                    Id          = int.TryParse(id.Text, out var idN) ? idN : 0,
                    Ambito      = ambito,
                    Nome        = name,
                    Descrizione = descrizione,
                    Criteri     = new CriteriEntry(),
                    Prezzi = new PrezziEntry
                    {
                        Realizzazione = new ComplexityPrices
                        {
                            Semplice  = prices[0],
                            Medio     = prices[1],
                            Complesso = prices[2],
                        },
                        Modifica = new ComplexityPrices
                        {
                            Semplice  = prices[3],
                            Medio     = prices[4],
                            Complesso = prices[5],
                        }
                    },
                    Pagina = page.Number
                });
            }
        }

        return out_;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // LISTINO TOW — Excel (.xlsx)  O  PDF
    // Output: { "TOW01.1": 12345.00, "TOW01.2": ... }
    // ─────────────────────────────────────────────────────────────────────────
    public static Dictionary<string, double> ParseTowPriceExcel(Stream xlsxStream, int lot)
    {
        var prices = new Dictionary<string, double>();
        using var wb = new XLWorkbook(xlsxStream);
        var ws = wb.Worksheets.First();

        foreach (var row in ws.RowsUsed())
        {
            var cells = row.CellsUsed().ToList();
            for (int i = 0; i < cells.Count; i++)
            {
                var cellText = cells[i].GetString();
                var m = Regex.Match(cellText, $@"TOW\s*0?{lot}\.(\d+)", RegexOptions.IgnoreCase);
                if (!m.Success) continue;
                // Cerca il primo valore numerico positivo nelle celle successive
                var value = cells.Skip(i + 1)
                    .Select(c =>
                    {
                        var v = c.GetValue<double?>();
                        return v;
                    })
                    .FirstOrDefault(n => n.HasValue && n.Value > 0);

                if (value.HasValue)
                    prices[$"TOW0{lot}.{m.Groups[1].Value}"] = value.Value;
            }
        }
        return prices;
    }

    public static Dictionary<string, double> ParseTowPricePdf(Stream pdfStream, int lot)
    {
        var prices = new Dictionary<string, double>();
        using var doc = PdfDocument.Open(pdfStream);
        foreach (var page in doc.GetPages())
        {
            var items = page.GetWords()
                .Select(wd => new PdfItem
                {
                    Text = wd.Text.Trim(),
                    X = wd.BoundingBox.Left,
                    Y = wd.BoundingBox.Bottom
                })
                .Where(x => !string.IsNullOrEmpty(x.Text))
                .ToList();

            // Raggruppa per riga (Y arrotondato a multipli di 3)
            var lines = items
                .GroupBy(x => (int)(Math.Round(x.Y / 3.0) * 3))
                .ToDictionary(g => g.Key, g => g.OrderBy(x => x.X).ToList());

            foreach (var (_, lineItems) in lines)
            {
                var txt = string.Join(" ", lineItems.Select(x => x.Text));
                var m = Regex.Match(txt, $@"TOW\s*0?{lot}\.(\d+)", RegexOptions.IgnoreCase);
                if (!m.Success) continue;

                // Cerca valori monetari con IsMoneyToken (gestisce €, formati con/senza sep. migliaia)
                var nums = new List<double>();
                foreach (var word in lineItems.Select(x => x.Text))
                {
                    if (IsMoneyToken(word))
                        nums.Add(ParseMoney(word));
                }

                if (nums.Count > 0)
                    prices[$"TOW0{lot}.{m.Groups[1].Value}"] = nums.Last();
            }
        }
        return prices;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // SERVIZI E PREZZI DEL LOTTO DAL CAPITOLATO / ACCORDO QUADRO (PDF)
    // Il documento ha due tabelle per lotto, entrambe con una riga per codice TOW:
    //   «Servizi oggetto dell'Accordo» (Ambito · Type-of-Work · Unità Misura · Qtà · Peso Effort %)
    //   «Prezzi»                        (Modalità · Descrizione · Type-of-Work · Unità Misura · Qtà · Prezzo Unitario · Prezzo Totale)
    // Le due si uniscono per codice TOW. Non tutti i contratti hanno le stesse colonne: si legge cio' che c'e' e si lascia vuoto cio' che manca.
    // Il PREZZO UNITARIO e' quello della colonna «Prezzo Unitario» (non il totale della riga).
    // ─────────────────────────────────────────────────────────────────────────
    public static List<TowService> ExtractTowServices(Stream pdfStream, int lot)
    {
        var bytes = ReadAllBytes(pdfStream);
        using var pdf = PdfDocument.Open(bytes);
        var all = new List<TowService>();
        foreach (var page in pdf.GetPages())
        {
            var words = page.GetWords().Select(w => new Wd { Text = w.Text.Trim(), L = w.BoundingBox.Left, R = w.BoundingBox.Right, Y = w.BoundingBox.Bottom }).Where(w => w.Text.Length > 0).ToList();
            all.AddRange(ExtractTowServicesFromWords(words, lot));
        }
        return MergeTowServices(all);
    }

    // Unisce le righe dello stesso codice TOW lette da tabelle e pagine diverse: ogni informazione si prende dalla tabella che la contiene.
    public static List<TowService> MergeTowServices(IEnumerable<TowService> parts)
    {
        var map = new Dictionary<string, TowService>(StringComparer.OrdinalIgnoreCase);
        foreach (var part in parts)
        {
            if (!map.TryGetValue(part.Id, out var sv)) { map[part.Id] = part; continue; }
            sv.Ambito ??= part.Ambito; sv.Modalita ??= part.Modalita; sv.Unita ??= part.Unita;
            if ((part.Descrizione?.Length ?? 0) > (sv.Descrizione?.Length ?? 0)) sv.Descrizione = part.Descrizione;
            sv.Quantita ??= part.Quantita; sv.PesoEffort ??= part.PesoEffort; sv.QuantitaOfferta ??= part.QuantitaOfferta; sv.PrezzoUnitario ??= part.PrezzoUnitario; sv.PrezzoTotale ??= part.PrezzoTotale;
        }
        return map.Values.OrderBy(sv => sv.Id, StringComparer.OrdinalIgnoreCase).ToList();
    }

    // La logica, sulle sole parole di una pagina (testo + posizione): cosi' si prova anche senza un PDF.
    public sealed class Wd { public string Text = ""; public double L, R, Y; public double C => (L + R) / 2; }

    public static List<TowService> ExtractTowServicesFromWords(List<Wd> words, int lot)
    {
        var codeRx = new Regex(@"^TOW\s*0?(?<lot>\d+)\.(?<n>\d+)$", RegexOptions.IgnoreCase);
        var moneyRx = new Regex(@"^(?:\d{1,3}(?:\.\d{3})+|\d{1,7}),\d{2}$");
        var intRx = new Regex(@"^\d{1,3}(?:\.\d{3})*$");
        var result = new List<TowService>();
        var headers = words.Where(w => w.Text.Equals("Type-of-Work", StringComparison.OrdinalIgnoreCase)).OrderByDescending(w => w.Y).ToList();
        for (int h = 0; h < headers.Count; h++)
        {
            var header = headers[h]; double nextHeaderY = h + 1 < headers.Count ? headers[h + 1].Y : -1;
            var codes = words.Where(w => codeRx.IsMatch(w.Text) && w.Y < header.Y - 4 && w.Y > nextHeaderY).OrderByDescending(w => w.Y).ToList();
            if (codes.Count == 0) continue;
            // L'intestazione di una tabella occupa piu' righe (sopra e sotto «Type-of-Work»): si riconosce dalle parole che la compongono
            var headWords = words.Where(w => w.Y <= header.Y + 16 && w.Y > codes[0].Y + 2 && w.Y >= header.Y - 40).ToList();
            Wd? Find(params string[] names) => headWords.Where(w => names.Any(n => w.Text.Equals(n, StringComparison.OrdinalIgnoreCase))).OrderByDescending(w => w.Y).ThenBy(w => w.L).FirstOrDefault();
            var qtyH = headWords.Where(w => w.Text.StartsWith("Qt", StringComparison.OrdinalIgnoreCase)).OrderByDescending(w => w.Y).FirstOrDefault();
            var unitH = Find("Unità", "Unit\u00e0"); var weightH = Find("Peso"); var unitPriceH = Find("Unitario");
            var ambitoH = Find("Ambito"); var descH = Find("Descrizione");
            var totalH = headWords.Where(w => w.Text.Equals("Totale", StringComparison.OrdinalIgnoreCase)).OrderByDescending(w => w.L).FirstOrDefault();
            bool needs = weightH != null, prices = unitPriceH != null; if (!needs && !prices) continue;
            // La parte alta della tabella finisce sotto l'ultima parola di intestazione
            var keyWords = headWords.Where(w => new[] { "Misura", "Effort", "%", "esclusa)", "(IVA", "Unitario", "Peso", "Ambito" }.Any(k => w.Text.Equals(k, StringComparison.OrdinalIgnoreCase)) && w.Y > codes[0].Y + 4);
            double bandTop = keyWords.Select(w => w.Y).DefaultIfEmpty(header.Y).Min() - 2;
            // Righe di totale (subtotali dentro la tabella e chiusura): non sono servizi e dividono i gruppi della colonna di sinistra
            double lastCodeY = codes[^1].Y;
            var stops = words.Where(w => (w.Text.Equals("Totale", StringComparison.OrdinalIgnoreCase) || w.Text.Equals("IMPORTO", StringComparison.OrdinalIgnoreCase)) && w.L > 100 && w.Y < codes[0].Y - 8 && w.Y > nextHeaderY).Select(w => w.Y).Distinct().OrderByDescending(y => y).ToList();
            double tableEnd = stops.Where(y => y < lastCodeY - 6).DefaultIfEmpty(Math.Max(nextHeaderY, lastCodeY - 60)).Max();
            bool OnStop(Wd w) => stops.Any(y => Math.Abs(w.Y - y) <= 4);
            int Segment(double y) => stops.Count(s => s > y + 4);
            var body = words.Where(w => w.Y <= bandTop && w.Y > tableEnd + 3 && !OnStop(w)).ToList();
            var codeL = codes.Min(c => c.L);
            var rows = codes.Select(c => new { Code = c, Words = new List<Wd>() }).ToList();
            foreach (var w in body)
            {
                if (codeRx.IsMatch(w.Text)) continue;
                var near = rows.OrderBy(r => Math.Abs(r.Code.Y - w.Y)).First(); near.Words.Add(w);
            }
            string Join(IEnumerable<Wd> ws) => string.Join(" ", ws.OrderByDescending(w => Math.Round(w.Y / 3)).ThenBy(w => w.L).Select(w => w.Text)).Trim();
            foreach (var row in rows)
            {
                var m = codeRx.Match(row.Code.Text);
                if (!int.TryParse(m.Groups["lot"].Value, out var lotOfRow) || lotOfRow != lot) continue;
                var sv = new TowService { Id = $"TOW{lot:00}.{m.Groups["n"].Value}" };
                double descLeft = codeL + 40, descRight = (unitH?.L ?? qtyH?.L ?? double.MaxValue) - 6;
                var desc = Join(row.Words.Where(w => w.C >= descLeft && w.C < descRight && !Regex.IsMatch(w.Text, @"^(€|N\.)$")));
                if (desc.Length > 0) sv.Descrizione = desc;
                // colonne di sinistra: stesso gruppo di righe (tra due totali)
                // le parole a sinistra della colonna dei codici che stanno nello stesso gruppo di righe (tra due totali), sopra o sotto il codice
                var group = words.Where(w => w.Y <= bandTop && w.Y > tableEnd - 40 && w.R <= codeL + 2 && !OnStop(w) && !codeRx.IsMatch(w.Text) && Segment(w.Y) == Segment(row.Code.Y)).ToList();
                if (needs && ambitoH != null) { var amb = Join(group.Where(w => w.C >= ambitoH.L)); if (amb.Length > 0) sv.Ambito = amb; }
                if (prices && descH != null) { var mod = Join(group.Where(w => w.C < descH.L)); if (mod.Length > 0) sv.Modalita = mod; }
                var unitWords = row.Words.Where(w => unitH != null && qtyH != null && w.C >= unitH.L - 10 && w.C < qtyH.L && !Regex.IsMatch(w.Text, @"^[\d.,%€]+$"));
                var unit = Join(unitWords); if (unit.Length > 0 && unit.Length < 24) sv.Unita = unit;
                if (needs && qtyH != null && weightH != null)
                {
                    var q = row.Words.Where(w => w.C >= qtyH.L && w.C < weightH.L - 4 && intRx.IsMatch(w.Text)).OrderBy(w => Math.Abs(w.Y - row.Code.Y)).FirstOrDefault();
                    if (q != null) sv.Quantita = double.Parse(q.Text.Replace(".", ""), System.Globalization.CultureInfo.InvariantCulture);
                    var pct = row.Words.Where(w => w.Text.EndsWith("%") && w.C >= weightH.L - 10).FirstOrDefault();
                    if (pct != null && decimal.TryParse(pct.Text.Replace("%", "").Trim(), System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.GetCultureInfo("it-IT"), out var pv)) sv.PesoEffort = (double)pv;
                }
                if (prices && unitPriceH != null)
                {
                    double totalX = totalH?.L ?? unitPriceH.L + 70; double split = (unitPriceH.L + totalX) / 2;
                    var money = row.Words.Where(w => moneyRx.IsMatch(w.Text.Replace("€", ""))).ToList();
                    var unitMoney = money.Where(w => w.C < split).OrderByDescending(w => w.C).FirstOrDefault();
                    var totalMoney = money.Where(w => w.C >= split).OrderByDescending(w => w.C).FirstOrDefault();
                    if (unitMoney != null) sv.PrezzoUnitario = ParseMoney(unitMoney.Text);
                    if (totalMoney != null) sv.PrezzoTotale = ParseMoney(totalMoney.Text);
                    if (qtyH != null) { var q = row.Words.Where(w => w.C >= qtyH.L - 6 && w.C < unitPriceH.L - 6 && intRx.IsMatch(w.Text)).OrderBy(w => Math.Abs(w.Y - row.Code.Y)).FirstOrDefault(); if (q != null) sv.QuantitaOfferta = double.Parse(q.Text.Replace(".", ""), System.Globalization.CultureInfo.InvariantCulture); }
                }
                result.Add(sv);
            }
        }
        return result;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Utility
    // ─────────────────────────────────────────────────────────────────────────
    private static string ZoneText(List<PdfItem> items, double minX, double maxX)
        => string.Join(" ", items
            .Where(x => x.X >= minX && x.X < maxX)
            .OrderByDescending(x => x.Y)
            .ThenBy(x => x.X)
            .Select(x => x.Text))
            .Replace("  ", " ").Trim();

    private static double ParseMoney(string s)
    {
        // Identico al JS originale: parseMoney = s => Number(s.replace(/\s/g,'').replace(/\./g,'').replace(',','.').replace(/[^0-9.-]/g,''))
        // Prima rimuovi separatori migliaia (punti), poi converti virgola decimale, poi rimuovi tutto il non-numerico
        var clean = Regex.Replace(s, @"\s", "")   // spazi
                         .Replace("€", "")         // simbolo euro attaccato
                         .Replace("£", "");         // altri simboli valuta

        // Formato italiano: 1.234,56 → prima rimuovi punti migliaia, poi converti virgola
        if (Regex.IsMatch(clean, @"^\d{1,3}(?:\.\d{3})+,\d{2}$"))
        {
            clean = clean.Replace(".", "").Replace(",", ".");
        }
        else if (Regex.IsMatch(clean, @"^\d{1,7},\d{2}$"))
        {
            // Formato senza separatori migliaia: 3607,00
            clean = clean.Replace(",", ".");
        }
        else
        {
            // Fallback: rimuovi tutto il non-numerico tranne punto e meno
            clean = Regex.Replace(clean.Replace(",", "."), @"[^0-9.\-]", "");
        }

        return double.TryParse(clean, System.Globalization.NumberStyles.Any,
            System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : 0;
    }

    // Controlla se una stringa rappresenta un valore monetario in formato italiano
    private static bool IsMoneyToken(string text)
    {
        // Rimuovi simbolo euro eventualmente attaccato
        var t = text.Replace("€", "").Replace("£", "").Trim();
        if (string.IsNullOrEmpty(t)) return false;
        // Con separatori migliaia: 1.234,56
        if (Regex.IsMatch(t, @"^\d{1,3}(?:\.\d{3})+,\d{2}$")) return true;
        // Senza separatori migliaia: 3607,00
        if (Regex.IsMatch(t, @"^\d{1,7},\d{2}$")) return true;
        return false;
    }

    private class PdfItem
    {
        public string Text { get; set; } = "";
        public double X { get; set; }
        public double Y { get; set; }
    }

    // ── Estrae righe TOW complete dal PDF (id, descrizione, quantità, importo) ──
    // Legge ogni riga che contiene un codice TOW (es. TOW01.1) e raccoglie
    // tutta la parte testuale come descrizione + i valori numerici come importo/quantità.
    // Debug: restituisce coordinate raw di ogni parola nelle pagine che contengono TOW
    public static object ExtractTowRawWords(Stream pdfStream)
    {
        var pages = new List<object>();
        using var doc = PdfDocument.Open(pdfStream);
        foreach (var page in doc.GetPages())
        {
            var words = page.GetWords()
                .Select(w => new { t = w.Text, x = Math.Round(w.BoundingBox.Left, 1), y = Math.Round(w.BoundingBox.Bottom, 1) })
                .ToList();
            var pageText = string.Join(" ", words.Select(w => w.t));
            if (!Regex.IsMatch(pageText, @"TOW\s*0?\d+\.\d+", RegexOptions.IgnoreCase)) continue;
            pages.Add(new { pageNum = page.Number, width = Math.Round(page.Width, 1), height = Math.Round(page.Height, 1), words });
        }
        return new { pages };
    }

    public static List<TowRow> ExtractTowRows(Stream pdfStream)
    {
        // Adattato da TowPdfExtractor (ChatGPT 2026-10-07).
        // Usa l'intestazione "Type-of-Work" come ancora geometrica — non dipende da coordinate fisse.
        var pdfBytes = ReadAllBytes(pdfStream);
        using var pdf = PdfDocument.Open(pdfBytes);
        var rows = new List<TowRow>();
        var codeRx = new Regex(@"^TOW(?<lot>\d+)\.(?<n>\d+)$", RegexOptions.IgnoreCase);

        foreach (var page in pdf.GetPages())
        {
            // PdfPig: Y=0 in basso. ChatGPT usa Y = height - top (Y=0 in alto). Usiamo bottom direttamente.
            var words = page.GetWords()
                .Select(w => new { w.Text, X = w.BoundingBox.Left, Y = w.BoundingBox.Bottom, Right = w.BoundingBox.Right })
                .Where(w => !string.IsNullOrWhiteSpace(w.Text))
                .ToList();

            // Trova intestazioni "Type-of-Work" — marcatore della tabella TOW
            var headers = words.Where(w => w.Text.Equals("Type-of-Work", StringComparison.OrdinalIgnoreCase)).ToList();
            if (headers.Count == 0) continue;

            foreach (var header in headers)
            {
                // Parole sulla stessa riga dell'intestazione (±6pt)
                var band = words.Where(w => Math.Abs(w.Y - header.Y) < 6).ToList();
                var amb    = band.FirstOrDefault(w => w.Text == "Ambito");
                var unit   = band.FirstOrDefault(w => w.Text == "Unità" || w.Text == "Unit\u00e0");
                var qty    = band.FirstOrDefault(w => w.Text.StartsWith("Qt", StringComparison.OrdinalIgnoreCase));
                var effort = band.FirstOrDefault(w => w.Text == "Peso");
                if (amb == null || unit == null || qty == null || effort == null) continue;

                // Codici TOW sotto questa intestazione, fino alla prossima intestazione o fine pagina
                var nextHeaderY = headers
                    .Where(w => w.Y < header.Y - 10)   // Y decrescente verso il basso in PdfPig
                    .Select(w => w.Y)
                    .DefaultIfEmpty(0)
                    .Max();
                var codes = words
                    .Where(w => codeRx.IsMatch(w.Text) && w.Y < header.Y - 5 && w.Y > nextHeaderY)
                    .OrderByDescending(w => w.Y)   // dall'alto verso il basso
                    .ToList();
                if (codes.Count == 0) continue;

                // Confini colonne ricavati dalle intestazioni
                double codeX  = codes.Min(w => w.X) - 2;
                double descX  = codes.Max(w => w.Right) + 4;
                double unitX  = (unit.X + unit.Right) / 2 - 24;
                double qtyX   = ((unit.X + unit.Right) / 2 + (qty.X + qty.Right) / 2) / 2;
                double effortX = ((qty.X + qty.Right) / 2 + (effort.X + effort.Right) / 2) / 2;

                // Limite inferiore tabella = riga "TOTALE" o fine pagina
                double tableBottom = words
                    .Where(w => w.Text == "TOTALE" && w.Y < codes[^1].Y - 5)
                    .Select(w => w.Y)
                    .DefaultIfEmpty(0)
                    .Max();

                // Separazione servizi a task / servizi a canone = prima riga "Totale" dentro la tabella
                double taskEnd = words
                    .Where(w => w.Text == "Totale" && w.Y < codes[0].Y - 2 && w.Y > codes[^1].Y)
                    .Select(w => w.Y)
                    .DefaultIfEmpty(codes[^1].Y + 2)
                    .Max();

                string Cell(double left, double right, double top, double bottom) =>
                    string.Join(" ", words
                        .Where(w => w.X >= left && w.X < right && w.Y <= top && w.Y >= bottom)
                        .OrderByDescending(w => w.Y).ThenBy(w => w.X)
                        .Select(w => w.Text));

                for (int i = 0; i < codes.Count; i++)
                {
                    var c = codes[i];
                    var match = codeRx.Match(c.Text);
                    double top    = c.Y + (i == 0 ? 12 : 6);
                    double bottom = i + 1 < codes.Count ? codes[i + 1].Y + 6 : tableBottom;
                    bool isCanone = c.Y < taskEnd;

                    var description = Cell(descX, unitX, top, bottom).Trim();
                    bool acatalogo  = Cell(unitX, page.Width, top, bottom).Contains("catalogo", StringComparison.OrdinalIgnoreCase);

                    double? quantita = null;
                    if (!acatalogo)
                    {
                        var qtyText = Cell(qtyX, effortX, top, bottom).Trim();
                        if (decimal.TryParse(qtyText, System.Globalization.NumberStyles.Number,
                            System.Globalization.CultureInfo.GetCultureInfo("it-IT"), out var qv))
                            quantita = (double)qv;
                        else if (double.TryParse(qtyText, System.Globalization.NumberStyles.Any,
                            System.Globalization.CultureInfo.InvariantCulture, out var qv2))
                            quantita = qv2;
                    }

                    double? pesoEffort = null;
                    if (!acatalogo)
                    {
                        var weightText = string.Join(" ", words
                            .Where(w => w.X >= effortX && w.Y <= top && w.Y >= bottom && w.Text.Contains("%"))
                            .OrderByDescending(w => w.Y).ThenBy(w => w.X)
                            .Select(w => w.Text));
                        var clean = weightText.Replace("%", "").Trim();
                        if (decimal.TryParse(clean, System.Globalization.NumberStyles.Number,
                            System.Globalization.CultureInfo.GetCultureInfo("it-IT"), out var pv))
                            pesoEffort = (double)pv;
                    }

                    if (!rows.Any(r => r.Id == c.Text))
                        rows.Add(new TowRow
                        {
                            Id          = c.Text.ToUpperInvariant(),
                            Descrizione = description,
                            Quantita    = quantita,
                            PesoEffort  = pesoEffort,
                            ACatalogo   = acatalogo,
                            Importo     = null,
                        });
                }
            }
        }

        return rows.OrderBy(r => r.Id).ToList();
    }

    private static byte[] ReadAllBytes(Stream s)
    {
        if (s is MemoryStream ms) return ms.ToArray();
        using var buf = new MemoryStream();
        s.CopyTo(buf);
        return buf.ToArray();
    }

    // ─────────────────────────────────────────────────────────────────────────
    // OFFERTA EXCEL (protetto da password)
    // Estrae da due fogli: "SCHEMA OFFERTA ECONOMICA" e "Schema Offerta Catalogo Lotto N"
    // Usa ExcelDataReader per aprire file xlsx protetti da password (ClosedXML non supporta).
    // ─────────────────────────────────────────────────────────────────────────
    public static OffertaExcelResult ParseOffertaExcel(Stream xlsxStream, int lot, string? password)
        => OffertaExcelParser.Parse(xlsxStream, lot, password);

    public static string ExtractFullText(Stream pdfStream, int maxChars = 80000)
    {
        var sb = new System.Text.StringBuilder();
        using var doc = PdfDocument.Open(pdfStream);
        foreach (var page in doc.GetPages())
        {
            foreach (var word in page.GetWords())
                sb.Append(word.Text).Append(' ');
            sb.AppendLine();
            if (sb.Length > maxChars) break;
        }
        return sb.ToString().Trim();
    }

    // ── Estrae solo le pagine rilevanti (TOW + prime pagine) per l'analisi AI ──
    // Restituisce testo compatto entro maxChars, privilegiando le pagine con TOW e lotti.
    public static string ExtractRelevantPages(Stream pdfStream, int maxChars = 12000)
    {
        var keywords = new[] {
            "tow", "transazion", "allegat", "requisit", "criterio", "criteri",
            "capitolato", "oggetto", "committente", "scadenza", "importo",
            "aggiudicazion", "offerta", "tecnica", "economica",
            "lotto", "lotto 1", "lotto 2", "lotto 3", "lotto i", "lotto ii",
            "oggetto del servizio", "descrizione del servizio", "servizi a task",
            "base d'asta", "base asta", "accordo quadro"
        };

        using var doc = PdfDocument.Open(pdfStream);
        var pages = doc.GetPages().ToList();
        var pageTexts = new List<(int num, string text, bool relevant)>();

        foreach (var page in pages)
        {
            var words = page.GetWords().Select(w => w.Text.Trim()).Where(t => !string.IsNullOrEmpty(t));
            var text = string.Join(" ", words);
            var lower = text.ToLowerInvariant();
            var relevant = keywords.Any(k => lower.Contains(k));
            pageTexts.Add((page.Number, text, relevant));
        }

        var sb = new System.Text.StringBuilder();

        // Prima: prime 5 pagine (intestazione, oggetto, committente, struttura lotti)
        foreach (var p in pageTexts.Take(5))
        {
            sb.Append($"[Pag.{p.num}] ").AppendLine(p.text);
            if (sb.Length >= maxChars) break;
        }

        // Poi: pagine rilevanti non già incluse
        foreach (var p in pageTexts.Skip(5).Where(p => p.relevant))
        {
            if (sb.Length >= maxChars) break;
            sb.Append($"[Pag.{p.num}] ").AppendLine(p.text);
        }

        var result = sb.ToString().Trim();
        // Comprimi spazi multipli
        result = Regex.Replace(result, @"\s{2,}", " ");
        if (result.Length > maxChars)
            result = result[..maxChars] + "\n[...troncato...]";
        return result;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// DTO output
// ─────────────────────────────────────────────────────────────────────────────
public class CatalogEntry
{
    public int Lotto { get; set; }
    public int Id { get; set; }
    public string Ambito { get; set; } = "";
    public string Nome { get; set; } = "";
    public string Descrizione { get; set; } = "";
    public CriteriEntry Criteri { get; set; } = new();
    public PrezziEntry Prezzi { get; set; } = new();
    public int Pagina { get; set; }
}

public class CriteriEntry
{
    public string Semplice { get; set; } = "";
    public string Medio { get; set; } = "";
    public string Complesso { get; set; } = "";
}

public class PrezziEntry
{
    public ComplexityPrices Realizzazione { get; set; } = new();
    public ComplexityPrices Modifica { get; set; } = new();
}

public class ComplexityPrices
{
    public double Semplice { get; set; }
    public double Medio { get; set; }
    public double Complesso { get; set; }
}

// Una riga di «Servizi oggetto dell'Accordo» + «Prezzi» per un codice TOW. Cio' che il documento non dice resta vuoto.
public class TowService
{
    public string  Id              { get; set; } = "";
    public string? Ambito          { get; set; }
    public string? Modalita        { get; set; }      // es. «Servizi a TASK», «Servizi a canone»
    public string? Descrizione     { get; set; }
    public string? Unita           { get; set; }      // es. «N. Tow», «N. Mesi»
    public double? Quantita        { get; set; }      // fabbisogno presunto (tabella «Servizi oggetto dell'Accordo»)
    public double? PesoEffort      { get; set; }      // % peso effort
    public double? QuantitaOfferta { get; set; }      // quantita' della tabella «Prezzi»
    public double? PrezzoUnitario  { get; set; }
    public double? PrezzoTotale    { get; set; }
}

public class TowRow
{
    public string Id          { get; set; } = "";
    public string Descrizione { get; set; } = "";
    public double? Quantita   { get; set; }
    public double? PesoEffort { get; set; }  // % peso effort (es. 32.26)
    public bool   ACatalogo   { get; set; }  // true se "A catalogo"
    public double? Importo    { get; set; }  // deprecato, sempre null
}

// ─── DTOs Offerta Excel ───────────────────────────────────────────────────────
public class OffertaExcelResult
{
    public int Lotto { get; set; }
    public string? Error { get; set; }
    public List<string>? FogliDisponibili { get; set; }
    public List<string> Avvisi { get; set; } = new();
    public List<ExcelSheetDiagnostic> Diagnostica { get; set; } = new();
    public OffertaEconomica? OffertaEconomica { get; set; }
    public List<RigaOffertaCatalogo>? OffertaCatalogo { get; set; }
}

public class OffertaEconomica
{
    public double? ImportoBaseGara { get; set; }
    public List<RigaOffertaEconomica> Righe { get; set; } = new();
}

public class RigaOffertaEconomica
{
    public string Ambito { get; set; } = "";
    public string TipoServizio { get; set; } = "";
    public string UnitaMisura { get; set; } = "";
    public bool ACatalogo { get; set; }
    public int RigaExcel { get; set; }
    public string Codice        { get; set; } = "";
    public string Descrizione   { get; set; } = "";
    public double? Quantita     { get; set; }
    public double? PrezzoUnitario { get; set; }
    public double? ImportoOfferto { get; set; }
    public string Regole        { get; set; } = "";
}

public class RigaOffertaCatalogo
{
    public bool IdGenerato { get; set; }
    public int RigaExcel { get; set; }
    public List<PrezzoOffertoConRegola> PrezziOffertoModifica { get; set; } = new();
    public string Id            { get; set; } = "";
    public string Ambito        { get; set; } = "";
    public string Nome          { get; set; } = "";
    public string Descrizione   { get; set; } = "";
    public double? PrezzoRealizzazioneSemplice  { get; set; }
    public double? PrezzoRealizzazioneMedio     { get; set; }
    public double? PrezzoRealizzazioneComplesso { get; set; }
    public double? PrezzoModificaSemplice       { get; set; }
    public double? PrezzoModificaMedio          { get; set; }
    public double? PrezzoModificaComplesso      { get; set; }
    public List<PrezzoOffertoConRegola> PrezziOfferto { get; set; } = new();
    public string Regole        { get; set; } = "";
}

public class PrezzoOffertoConRegola
{
    public string Fascia    { get; set; } = "";
    public double? Valore   { get; set; }
    public string Regola    { get; set; } = "";
}

public class ExcelSheetDiagnostic
{
    public string Foglio { get; set; } = "";
    public int RigaIntestazione { get; set; }
    public Dictionary<string, int> Colonne { get; set; } = new(); // Indici Excel: base 1
    public int RigheLette { get; set; }
    public int RigheIgnorate { get; set; }
    public bool IdGenerati { get; set; }
}
