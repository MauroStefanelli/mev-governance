using MevGovernanceBackend.Services;
using MevGovernanceBackend.Controllers;
using System.Text.Json;

// «Servizi oggetto dell'Accordo» e «Prezzi» del capitolato / accordo quadro: una riga per codice TOW, con il prezzo UNITARIO.
// I dati delle pagine sono le parole vere (testo e posizione) del PDF «AQ Servizi integrati di notifica - RTI CAPGEMINI - LOTTO 2», pagine 3 e 4: il file non e' nel repository.
public static class TowServicesRegression
{
    static ContractParserService.Wd W(string text, double l, double r, double y) => new() { Text = text, L = l, R = r, Y = y };
    static List<ContractParserService.Wd> Page3() => new() {
            W("Unità", 450.6, 490.6, 790.4),
            W("Peso", 520.4, 556.4, 790.4),
            W("Ambito", 88.2, 135.8, 784.6),
            W("Type-of-Work", 275.4, 349, 784.6),
            W("Qtà", 488.1, 521.1, 784.6),
            W("Misura", 447.3, 493.9, 778.6),
            W("Effort", 511.8, 555.3, 778.6),
            W("%", 537.6, 560.6, 778.6),
            W("Supporto", 209.4, 261.5, 762.7),
            W("alla", 244.8, 277.3, 762.7),
            W("raccolta", 260, 308, 762.7),
            W("e", 290.7, 314.2, 762.7),
            W("alla", 296.9, 329.5, 762.7),
            W("formalizzazione", 312.2, 389.5, 762.7),
            W("dei", 372.2, 404.3, 762.7),
            W("requisiti,", 385.5, 438.6, 762.7),
            W("TOW02.1", 166.2, 221.5, 756.7),
            W("N.", 447.6, 477.6, 756.7),
            W("Tow", 458.6, 492.2, 756.7),
            W("400", 489.1, 521.7, 756.7),
            W("21,56%", 521.1, 564.9, 756.7),
            W("analisi,", 209.4, 256.5, 750.7),
            W("disegno", 237.5, 284.5, 750.7),
            W("e", 267.7, 291.2, 750.7),
            W("progettazione", 273.9, 342.4, 750.7),
            W("di", 325.1, 353.2, 750.7),
            W("dettaglio", 334.4, 384.9, 750.7),
            W("Realizzazione", 209.4, 279.4, 735.3),
            W("della", 262.1, 299.2, 735.3),
            W("soluzione,", 281.9, 339.9, 735.3),
            W("gestione", 320.8, 370.5, 735.3),
            W("della", 353.1, 390.2, 735.3),
            W("Release", 372.9, 420.3, 735.3),
            W("e", 403, 426.5, 735.3),
            W("Change", 409.2, 456.3, 735.3),
            W("Sviluppo", 80.8, 132.4, 725.9),
            W("Software", 115.6, 167.6, 725.9),
            W("e", 150.3, 173.8, 725.9),
            W("TOW02.2", 166.2, 221.5, 723.5),
            W("Management,", 209.4, 280, 723.5),
            W("supporto", 261, 311.5, 723.5),
            W("alla", 294.7, 327.2, 723.5),
            W("certificazione", 309.9, 378.3, 723.5),
            W("del", 361, 393, 723.5),
            W("software,", 374.3, 428.8, 723.5),
            W("al", 409.8, 437.3, 723.5),
            W("N.", 447.6, 477.6, 723.5),
            W("Tow", 458.6, 492.2, 723.5),
            W("600", 489.1, 521.7, 723.5),
            W("45,05%", 521.1, 564.9, 723.5),
            W("Manutenzioni", 92.5, 163.7, 714),
            W("rilascio", 209.4, 254.9, 711.6),
            W("in", 238.2, 264.3, 711.6),
            W("esercizio,", 247.6, 303, 711.6),
            W("post", 283.9, 320, 711.6),
            W("Avvio", 301.2, 342.7, 711.6),
            W("e", 326, 349.5, 711.6),
            W("Formazione", 332.1, 394.7, 711.6),
            W("Evolutive", 100, 154.6, 702.1),
            W("Test,", 209.4, 248.4, 696.1),
            W("collaudo", 229.5, 279.5, 696.1),
            W("funzionale,", 262.8, 324.2, 696.1),
            W("collaudo", 305.2, 355, 696.1),
            W("utente", 338.3, 379.8, 696.1),
            W("e", 362.5, 386.1, 696.1),
            W("supporto", 369, 419.4, 696.1),
            W("al", 402.7, 430.2, 696.1),
            W("Straordinarie", 81, 147.6, 690.2),
            W("ad", 130.3, 157.8, 690.2),
            W("hoc", 141, 173.6, 690.2),
            W("TOW02.3", 166.2, 221.5, 690.2),
            W("N.", 447.6, 477.6, 690.2),
            W("Tow", 458.6, 492.2, 690.2),
            W("800", 489.1, 521.7, 690.2),
            W("24,64%", 521.1, 564.9, 690.2),
            W("Lotto", 47, 86.6, 686.7),
            W("collaudo", 209.4, 259.5, 684.2),
            W("integrato", 242.8, 293.7, 684.2),
            W("e", 276.9, 300.5, 684.2),
            W("di", 283.2, 311.2, 684.2),
            W("performance", 292.4, 357.3, 684.2),
            W("(TASK)", 102.7, 152.8, 678.3),
            W("2", 55.3, 78.3, 674.7),
            W("Supporto", 209.4, 261.5, 668.9),
            W("post", 244.7, 280.8, 668.9),
            W("Avvio", 262.1, 303.5, 668.9),
            W("e", 286.8, 310.3, 668.9),
            W("Formazione", 293, 355.4, 668.9),
            W("per", 338.1, 370.1, 668.9),
            W("progetti", 351.9, 401, 668.9),
            W("ad", 382.2, 409.6, 668.9),
            W("elevata", 392.9, 437.9, 668.9),
            W("TOW02.4", 166.2, 221.5, 662.9),
            W("N.", 447.6, 477.6, 662.9),
            W("Tow", 458.6, 492.2, 662.9),
            W("50", 493.7, 521.7, 662.9),
            W("1,93%", 525.6, 564.9, 662.9),
            W("complessità", 209.4, 271.5, 657),
            W("Totale", 166.2, 209.8, 641.5),
            W("Servizi", 193.1, 240.1, 641.5),
            W("a", 221.7, 244.8, 641.5),
            W("task", 228.6, 262.5, 641.5),
            W("-", 246.9, 269.9, 641.5),
            W("Lotto", 252.2, 291.6, 641.5),
            W("2", 275.3, 298.3, 641.5),
            W("1.450", 482.4, 521.2, 641.5),
            W("93,18%", 519.6, 563, 641.5),
            W("TOW02.5", 166.2, 221.5, 626.1),
            W("N.", 456.9, 487, 626.1),
            W("Application", 209.4, 271, 620.1),
            W("Operation", 254.3, 309.2, 620.1),
            W("piattaforma", 292.4, 353.4, 620.1),
            W("MWDM", 336.1, 382.6, 620.1),
            W("30", 493.7, 521.7, 620.1),
            W("6,82%", 525.6, 564.9, 620.1),
            W("Manutenzione,", 77.5, 152.6, 618.5),
            W("servizi", 133.6, 178.6, 618.5),
            W("Canone", 166.2, 213.4, 614.3),
            W("Mesi", 452.2, 491.2, 614.3),
            W("a", 98.7, 122.2, 606.6),
            W("supporto", 104.9, 155.5, 606.6),
            W("mesi)", 42.6, 96.6, 297.3),
            W("sono", 72.3, 120.3, 297.3),
            W("riportati", 97.9, 164.6, 297.3),
            W("nelle", 139.6, 188.9, 297.3),
            W("seguenti", 166, 233.9, 297.3),
            W("Tabelle:", 208.9, 276.2, 297.3),
            W("Prezzo", 440.7, 485.1, 280.7),
            W("Modalità", 49.6, 103.1, 274.7),
            W("Prezzo", 504.3, 548.7, 274.7),
            W("Unità", 371.8, 411.9, 268.7),
            W("Unitario", 437.4, 488.4, 268.7),
            W("di", 63.2, 91.3, 262.8),
            W("Descrizione", 94.8, 158.3, 262.8),
            W("Type-of-Work", 224.3, 297.9, 262.8),
            W("Qtà", 407.4, 440.3, 262.8),
            W("Totale", 505.1, 548.7, 262.8),
            W("Misura", 368.6, 415.1, 256.8),
            W("(IVA", 444.2, 480.2, 256.8),
            W("erogazione", 46.3, 106.9, 251),
            W("(IVA", 492.1, 528.1, 251),
            W("esclusa)", 513.3, 562.8, 251),
            W("esclusa)", 439.2, 488.6, 245),
            W("Supporto", 191.9, 244, 229.6),
            W("alla", 227.3, 259.8, 229.6),
            W("raccolta", 242.5, 290.5, 229.6),
            W("e", 273.2, 296.7, 229.6),
            W("alla", 279.4, 311.9, 229.6),
            W("formalizzazione", 294.6, 372, 229.6),
            W("TOW02.1", 147.5, 202.8, 217.6),
            W("dei", 191.9, 223.9, 217.6),
            W("requisiti,", 205.2, 258.2, 217.6),
            W("analisi,", 239.2, 286.1, 217.6),
            W("disegno", 267.2, 314.1, 217.6),
            W("e", 297.4, 320.9, 217.6),
            W("progettazione", 303.8, 372.3, 217.6),
            W("400", 407.8, 440.5, 217.6),
            W("€", 435.8, 440.8, 217.5),
            W("4.059,00", 443.1, 478.4, 217.5),
            W("€", 488.7, 493.8, 217.5),
            W("1.623.600,00", 496, 549.1, 217.5),
            W("di", 191.9, 220, 205.7),
            W("dettaglio", 201.2, 251.7, 205.7),
            W("Realizzazione", 191.9, 261.8, 190.4),
            W("della", 244.6, 281.6, 190.4),
            W("soluzione,", 264.3, 322.4, 190.4),
            W("gestione", 303.3, 352.9, 190.4),
            W("della", 335.5, 372.6, 190.4),
            W("Release", 191.9, 239.3, 178.5),
            W("e", 222, 245.5, 178.5),
            W("Change", 228.2, 275.4, 178.5),
            W("Management,", 258.2, 328.7, 178.5),
            W("supporto", 309.7, 360.1, 178.5),
            W("alla", 343.4, 375.9, 178.5),
            W("TOW02.2", 147.5, 202.8, 172.5),
            W("600", 407.8, 440.5, 172.5),
            W("€", 435.9, 441, 172.3),
            W("5.654,00", 443.2, 478.5, 172.3),
            W("€", 488.7, 493.8, 172.3),
            W("3.392.400,00", 496, 549.1, 172.3),
            W("certificazione", 191.9, 260.4, 166.6),
            W("del", 243.1, 275.1, 166.6),
            W("software,", 256.4, 310.9, 166.6),
            W("al", 291.9, 319.4, 166.6),
            W("rilascio", 300.6, 346, 166.6),
            W("in", 329.3, 355.3, 166.6),
            W("Servizi", 51.1, 97.7, 164.8),
            W("a", 78.9, 102.5, 164.8),
            W("LOTTO", 98.9, 145.5, 158.8),
            W("2", 130.7, 154.2, 158.8),
            W("Iniziative", 365.6, 419.2, 158.8),
            W("esercizio,", 191.9, 247.3, 154.6),
            W("post", 228.4, 264.5, 154.6),
            W("Avvio", 245.7, 287.1, 154.6),
            W("e", 270.4, 294, 154.6),
            W("Formazione", 276.7, 339.2, 154.6),
            W("TASK", 55.3, 95.9, 152.9),
            W("Test,", 191.9, 230.9, 139.2),
            W("collaudo", 211.9, 261.9, 139.2),
            W("funzionale,", 245.2, 306.7, 139.2),
            W("collaudo", 287.7, 337.5, 139.2),
            W("utente", 320.8, 362.3, 139.2),
            W("e", 345, 368.5, 139.2),
            W("TOW02.3", 147.5, 202.8, 127.3),
            W("supporto", 191.9, 242.5, 127.3),
            W("al", 225.7, 253.2, 127.3),
            W("collaudo", 234.5, 284.4, 127.3),
            W("integrato", 267.7, 318.6, 127.3),
            W("e", 301.9, 325.5, 127.3),
            W("di", 308.1, 336, 127.3),
            W("800", 407.8, 440.5, 127.3),
            W("€", 435.9, 441, 127.2),
            W("2.319,00", 443.2, 478.5, 127.2),
            W("€", 488.7, 493.8, 127.2),
            W("1.855.200,00", 496, 549.1, 127.2),
            W("performance", 191.9, 256.9, 115.5),
            W("Supporto", 191.9, 244, 100),
            W("post", 227.1, 263.3, 100),
            W("Avvio", 244.5, 285.9, 100),
            W("e", 269.2, 292.8, 100),
            W("Formazione", 275.5, 337.9, 100),
            W("per", 320.6, 352.6, 100),
            W("gare", 334.3, 369.4, 100),
            W("e", 352.1, 375.6, 100),
            W("TOW02.4", 147.5, 202.8, 94.1),
            W("50", 410.1, 438.2, 94.1),
            W("€", 435.9, 441, 94),
            W("2.907,00", 443.2, 478.5, 94),
            W("€", 496.3, 501.3, 94),
            W("145.350,00", 503.6, 549.1, 94),
            W("progetti", 191.9, 241, 88.1),
            W("ad", 222.2, 249.7, 88.1),
            W("elevata", 233, 278, 88.1),
            W("complessità", 260.7, 322.6, 88.1),
            W("IMPORTO", 286.7, 346.7, 72.7),
            W("TOTALE", 332.9, 387.4, 72.7),
            W("OFFERTO", 372.6, 432.3, 72.7),
            W("Servizi", 418.5, 465.5, 72.7),
            W("a", 447.2, 470.2, 72.7),
            W("TASK", 454, 494.6, 72.7),
            W("7.016.550,000", 497.4, 567.6, 72.7),
            W("Pagina", 483.8, 525.8, 24.5),
            W("3", 511.1, 532.5, 24.5),
            W("di", 517.8, 543.6, 24.5),
            W("35", 526.2, 552, 24.5)
    };
    static List<ContractParserService.Wd> Page4() => new() {
            W("Prezzo", 440.7, 485.1, 790.4),
            W("Modalità", 49.6, 103.1, 784.6),
            W("Prezzo", 504.3, 548.7, 784.6),
            W("Unità", 371.8, 411.9, 778.6),
            W("Unitario", 437.4, 488.4, 778.6),
            W("di", 63.2, 91.3, 772.6),
            W("Descrizione", 94.8, 158.3, 772.6),
            W("Type-of-Work", 224.3, 297.9, 772.6),
            W("Qtà", 407.4, 440.3, 772.6),
            W("Totale", 505.1, 548.7, 772.6),
            W("Misura", 368.6, 415.1, 766.7),
            W("(IVA", 444.2, 480.2, 766.7),
            W("erogazione", 46.3, 106.9, 760.7),
            W("(IVA", 492.1, 528.1, 760.7),
            W("esclusa)", 513.3, 562.8, 760.7),
            W("esclusa)", 439.2, 488.6, 754.8),
            W("€", 452.2, 457.3, 738.1),
            W("Servizi", 51.1, 97.7, 737.3),
            W("a", 78.9, 102.5, 737.3),
            W("LOTTO", 94.8, 141.4, 731.3),
            W("2", 126.6, 150.1, 731.3),
            W("TOW02.5", 147.5, 202.8, 731.3),
            W("Application", 191.9, 253.4, 731.3),
            W("Operation", 236.7, 291.7, 731.3),
            W("piattaforma", 274.9, 335.8, 731.3),
            W("MWDM", 318.5, 365.1, 731.3),
            W("Canoni", 369.6, 416.7, 731.3),
            W("30", 410.1, 438.2, 731.3),
            W("€", 496.3, 501.3, 731.1),
            W("513.540,00", 503.6, 549.1, 731.1),
            W("canone", 54.4, 99.5, 725.3),
            W("17.118,00", 433.4, 473.8, 724.1),
            W("IMPORTO", 281.7, 341.7, 707.7),
            W("TOTALE", 327.9, 382.4, 707.7),
            W("OFFERTO", 367.6, 427.2, 707.7),
            W("Servizi", 413.4, 460.4, 707.7),
            W("a", 442.2, 465.2, 707.7),
            W("Canone", 449, 497.4, 707.7),
            W("€", 501.8, 506.3, 707.7),
            W("513.540,00", 508.6, 549.1, 707.7),
            W("IMPORTO", 349, 409, 692.4),
            W("TOTALE", 395.2, 449.7, 692.4),
            W("OFFERTO", 434.9, 494.6, 692.4),
            W("€", 490.5, 495, 692.4),
            W("7.530.090,000", 497.4, 549.1, 692.4)
    };
    static List<TowService> Read(List<ContractParserService.Wd> words, int lot) => ContractParserService.MergeTowServices(ContractParserService.ExtractTowServicesFromWords(words, lot));
    static TowService Find(List<TowService> list, string id) => list.Single(s => s.Id == id);
    static List<ContractParserService.Wd> Shift(List<ContractParserService.Wd> words, double dx, double dy) => words.Select(w => W(w.Text, w.L + dx, w.R + dx, w.Y + dy)).ToList();

    public static int Run()
    {
        int checks = 0; void Check(bool ok, string message) { if (!ok) throw new Exception("TowServices: " + message); checks++; }

        // ---- «Servizi oggetto dell'Accordo» (pagina 3, prima tabella) + «Prezzi» (pagina 3 e 4) ----
        var page3 = Read(Page3(), 2); var page4 = Read(Page4(), 2);
        var merged = ContractParserService.MergeTowServices(page3.Concat(page4));
        Check(page3.Count == 5 && page4.Count == 1, "la pagina 3 ha i cinque TOW (fabbisogni e prezzi uniti per codice); la 4 solo il canone");
        Check(merged.Select(s => s.Id).SequenceEqual(new[] { "TOW02.1", "TOW02.2", "TOW02.3", "TOW02.4", "TOW02.5" }), "i cinque servizi del Lotto 2, nell'ordine dei codici (TOW02.1 compreso: prima non c'era il prezzo)");
        var t1 = Find(merged, "TOW02.1");
        Check(t1.Quantita == 400 && t1.PesoEffort == 21.56 && t1.Unita == "N. Tow" && t1.Ambito!.Contains("Sviluppo Software") && t1.Descrizione == "Supporto alla raccolta e alla formalizzazione dei requisiti, analisi, disegno e progettazione di dettaglio", "TOW02.1: quantita', peso, unita', ambito e descrizione completa");
        Check(t1.PrezzoUnitario == 4059 && t1.PrezzoTotale == 1623600 && t1.QuantitaOfferta == 400 && t1.Modalita == "Servizi a TASK", "TOW02.1: prezzo UNITARIO 4.059,00 (non il totale 1.623.600,00), totale, quantita' offerta e modalita'");
        Check(Find(merged, "TOW02.2").PrezzoUnitario == 5654 && Find(merged, "TOW02.3").PrezzoUnitario == 2319 && Find(merged, "TOW02.4").PrezzoUnitario == 2907, "i prezzi unitari dei TOW a task");
        Check(Find(merged, "TOW02.2").PesoEffort == 45.05 && Find(merged, "TOW02.3").Quantita == 800 && Find(merged, "TOW02.4").Quantita == 50 && Find(merged, "TOW02.4").PesoEffort == 1.93, "quantita' e pesi dei TOW a task (anche con un numero a due cifre)");
        Check(Find(merged, "TOW02.2").Descrizione!.StartsWith("Realizzazione della soluzione, gestione della Release e Change Management") && Find(merged, "TOW02.2").Descrizione!.EndsWith("post Avvio e Formazione"), "la descrizione su piu' righe e' intera e in ordine");
        Check(Find(merged, "TOW02.3").Descrizione == "Test, collaudo funzionale, collaudo utente e supporto al collaudo integrato e di performance", "descrizione su tre righe");
        var canone = Find(merged, "TOW02.5");
        Check(canone.PrezzoUnitario == 17118 && canone.PrezzoTotale == 513540 && canone.Quantita == 30 && canone.QuantitaOfferta == 30 && canone.Unita == "N. Mesi" && canone.Modalita == "Servizi a canone" && canone.PesoEffort == 6.82, "TOW02.5 a canone: 17.118,00 al mese (il prezzo sta su due righe: «€» sopra, valore sotto), 30 mesi, peso 6,82%");
        Check(canone.Descrizione == "Application Operation piattaforma MWDM", "descrizione del canone");
        Check(!merged.Any(s => s.Descrizione?.Contains("Totale") == true || s.Descrizione?.Contains("IMPORTO") == true), "le righe «Totale Servizi a task», «IMPORTO TOTALE OFFERTO» non sono servizi");
        Check(merged.Sum(s => s.PrezzoTotale ?? 0) == 7530090, "la somma dei prezzi totali e' l'importo totale offerto del documento (7.530.090,00)");
        Check(merged.Sum(s => s.PesoEffort ?? 0) is > 99.99 and < 100.01, "i pesi sommano 100%");

        // ---- un'altra pagina, un altro lotto: si legge solo il lotto richiesto ----
        Check(Read(Page3(), 1).Count == 0 && Read(Page3(), 3).Count == 0, "nessun servizio se il lotto non c'e' nel documento (il Lotto 1 non prende i TOW02)");
        Check(ContractParserService.MergeTowServices(Read(Page3(), 2).Concat(Read(Page3(), 1))).Count == 5, "i TOW di altri lotti non si mischiano");

        // ---- non tutti i contratti sono uguali ----
        // senza la tabella dei fabbisogni (solo «Prezzi») i prezzi si leggono lo stesso, e peso/ambito restano vuoti
        var onlyPrices = Read(Page3().Where(w => w.Y < 300).ToList(), 2);
        Check(onlyPrices.Count == 4 && onlyPrices.All(s => s.PrezzoUnitario > 0 && s.PesoEffort == null && s.Ambito == null), "con la sola tabella dei prezzi: prezzi unitari letti, peso e ambito vuoti (nessun valore inventato)");
        // senza la tabella dei prezzi (solo fabbisogni): quantita' e pesi, nessun prezzo
        var onlyNeeds = Read(Page3().Where(w => w.Y > 580).ToList(), 2);
        Check(onlyNeeds.Count >= 4 && onlyNeeds.All(s => s.PrezzoUnitario == null) && Find(onlyNeeds, "TOW02.1").Quantita == 400, "con la sola tabella dei fabbisogni: quantita' e peso letti, prezzo vuoto");
        // la stessa pagina spostata a destra e in basso (margini diversi, altro formato) si legge uguale
        var moved = Read(Shift(Page3(), 18, -40), 2);
        Check(Find(moved, "TOW02.1").PrezzoUnitario == 4059 && Find(moved, "TOW02.2").Quantita == 600 && Find(moved, "TOW02.3").PesoEffort == 24.64, "layout spostato: stessi valori");
        // numeri a quattro cifre con il punto delle migliaia e quantita' grandi
        var big = Page3().Select(w => w.Text == "4.059,00" ? W("14.059,00", w.L - 6, w.R, w.Y) : w).ToList();
        Check(Find(Read(big, 2), "TOW02.1").PrezzoUnitario == 14059, "prezzo con migliaia: 14.059,00");
        // un importo scritto a sinistra della colonna dei prezzi unitari (per esempio dentro la descrizione) non e' il prezzo unitario
        var noisy = Page4().Concat(new[] { W("1.234,00", 300, 340, 731) }).ToList();
        Check(Read(noisy, 2).Single().PrezzoUnitario == 17118, "il prezzo unitario e' quello nella colonna «Prezzo Unitario», anche se c'e' un altro importo piu' a sinistra");
        // tabella con la riga dei totali di mezzo (subtotale a task) e codici sotto: i totali non diventano servizi e non spostano le righe
        Check(Read(Page3(), 2).Count == 5 && Read(Page3(), 2).All(sv => !sv.Id.Contains("Totale")), "i subtotali dentro la tabella non cambiano i servizi");
        // pagina senza tabelle TOW
        Check(Read(new() { W("Pagina", 40, 70, 700), W("normale", 75, 120, 700) }, 2).Count == 0, "una pagina senza tabelle non da' servizi (e non si rompe)");
        Check(Read(new(), 2).Count == 0, "pagina vuota");

        // ---- unione: ogni dato dalla tabella che lo contiene, e nessun dato perso ----
        var a = new TowService { Id = "TOW02.1", Quantita = 400, PesoEffort = 21.56, Ambito = "A", Descrizione = "breve" };
        var b = new TowService { Id = "TOW02.1", PrezzoUnitario = 4059, PrezzoTotale = 1623600, Descrizione = "una descrizione piu' lunga" };
        var m = ContractParserService.MergeTowServices(new[] { a, b }).Single();
        Check(m.PesoEffort == 21.56 && m.PrezzoTotale == 1623600, "l'unione tiene anche il peso (da una tabella) e il totale (dall'altra)");
        Check(m.Quantita == 400 && m.PrezzoUnitario == 4059 && m.Ambito == "A" && m.Descrizione == "una descrizione piu' lunga", "l'unione tiene i dati di entrambe e la descrizione piu' completa");
        Check(ContractParserService.MergeTowServices(new[] { new TowService { Id = "TOW02.1" }, new TowService { Id = "tow02.1", Quantita = 5 } }).Single().Quantita == 5, "i codici si confrontano senza badare alle maiuscole");

        // ---- come li vede l'app ----
        var view = ConfiguratoreController.TowServiceView(canone);
        Check((double)view["prezzoUnitario"]! == 17118 && (string)view["modalita"]! == "Servizi a canone" && (string)view["id"]! == "TOW02.5" && view.ContainsKey("pesoEffort"), "la vista ha i nomi dell'app e i valori");
        var empty = ConfiguratoreController.TowServiceView(new TowService { Id = "TOW02.9" });
        Check(empty.Count == 1 && empty.ContainsKey("id"), "un servizio senza dati ha solo il codice (niente chiavi vuote)");
        Check(JsonSerializer.Serialize(view).Contains("\"prezzoUnitario\":17118"), "si salva come JSON nel lotto");

        // ---- sul PDF vero, se c'e' (variabile TOW_PDF_TEST): stessi risultati ----
        var real = Environment.GetEnvironmentVariable("TOW_PDF_TEST");
        if (!string.IsNullOrEmpty(real) && File.Exists(real))
        {
            using var s = File.OpenRead(real); var fromFile = ContractParserService.ExtractTowServices(s, 2);
            Check(fromFile.Count == 5 && Find(fromFile, "TOW02.1").PrezzoUnitario == 4059 && Find(fromFile, "TOW02.5").PrezzoUnitario == 17118 && fromFile.Sum(x => x.PrezzoTotale ?? 0) == 7530090, "PDF VERO: cinque servizi, prezzi unitari e totale 7.530.090,00");
            using var s2 = File.OpenRead(real); var oldPrices = ContractParserService.ParseTowPricePdf(s2, 2);
            Check(!oldPrices.ContainsKey("TOW02.1") && oldPrices["TOW02.2"] == 3392400, "(il vecchio lettore sbagliava: perdeva TOW02.1 e dava il totale 3.392.400,00 al posto del prezzo unitario 5.654,00)");
        }
        return checks;
    }
}
