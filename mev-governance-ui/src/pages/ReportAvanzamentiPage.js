import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { euro } from '../utils';
import * as XLSX from "xlsx";
import "./reportAvanzamenti.css";
import { getMevList, getReleaseSchedules, upsertReleaseSchedule, deleteReleaseSchedule, renameReleaseSchedule, getReleaseProgress, putReleaseProgress, getRtiSocieta, deleteAllReleaseProgress } from "../services/mevService";
import { resolveMandataryAndPartners } from "../utils/mevCompanies";
import HelpHint from "../configuratore/HelpHint";
import { findReleaseSheet, planAllReleases, sameRelease } from "./reportReleaseMatch";
import { buildIndex, resolveRow } from "./reportRowMatch";
import { HELP } from "../configuratore/helpTopics";
import FileGuide from "../components/FileGuide";

// ── Palette ──────────────────────────────────────────────────────────────────
const C = {
  bg:       "#F4F6FA",
  surface:  "#FFFFFF",
  border:   "#E3E8EF",
  accent:   "#4F46E5",
  accentLt: "#EEF2FF",
  success:  "#166534",
  successLt:"#DCFCE7",
  warn:     "#92400E",
  warnLt:   "#FEF3C7",
  danger:   "#991B1B",
  dangerLt: "#FEE2E2",
  muted:    "#64748B",
  text:     "#0F172A",
  head:     "#172554",
};

// fmtDate was declared but unused; remove to avoid lint warning

// ── Stato colori ─────────────────────────────────────────────────────────────
const statoStyle = (s) => {
  const k = (s || "").trim().toLowerCase();
  if (k === "approvato")   return { background: C.successLt, color: C.success, border: `1px solid #86EFAC` };
  if (k === "in corso")    return { background: C.accentLt,  color: C.accent,  border: `1px solid #93C5FD` };
  if (k === "sospeso")     return { background: C.warnLt,    color: C.warn,    border: `1px solid #FCD34D` };
  if (k === "annullato")   return { background: C.dangerLt,  color: C.danger,  border: `1px solid #FCA5A5` };
  return { background: "#F1F5F9", color: C.muted, border: `1px solid #CBD5E1` };
};

// ── Helpers ───────────────────────────────────────────────────────────────────
// Mandataria/Mandante di una riga: la «x» dell'Excel storico si traduce cercando per RUOLO nella tabella RTI & SUBCO (vedi utils/mevCompanies.js), non per numero di riga.
const resolveMandataria = (capVal, ietVal, rtiRows = []) => resolveMandataryAndPartners(capVal, ietVal, rtiRows);

// ── Campi editabili in tabella (sempre visibili) ──────────────────────────────
const EDITABLE_FIELDS = [
  { key: "requisito",           label: "Requisito",       type: "percent" },
  { key: "analisi",             label: "Analisi",         type: "percent" },
  { key: "progettazione",       label: "Progettazione",   type: "percent" },
  { key: "sviluppo",            label: "Sviluppo",        type: "percent" },
  { key: "dataAggiornamento",   label: "Data Aggiorn.",   type: "date"    },
  { key: "hld",                 label: "HLD",             type: "date"    },
  { key: "afu",                 label: "AFU",             type: "date"    },
  { key: "icd",                 label: "ICD",             type: "date"    },
  { key: "manualeUtente",       label: "Manuale Utente",  type: "date"    },
  { key: "rnManInst",           label: "RN/Man Inst",     type: "date"    },
  { key: "unitTest",            label: "Unit Test",       type: "date"    },
  { key: "note",                label: "Note",            type: "text"    },
];

// ── Campi nel popup dettaglio (al click riga) ─────────────────────────────────
const DETAIL_FIELDS = [
  { key: "drop1DeployCollaudo", label: "1° Drop Deploy Collaudo",  type: "date" },
  { key: "drop2DeployCollaudo", label: "2° Drop Deploy Collaudo",  type: "date" },
  { key: "drop3DeployCollaudo", label: "3° Drop Deploy Collaudo",  type: "date" },
  { key: "dataT0",              label: "Data T0",                  type: "date" },
  { key: "elapsedSviluppo",     label: "Elapsed Sviluppo",         type: "text" },
  { key: "deadlineDueDate",     label: "Deadline / Due Date",      type: "date" },
];

// ── Mapping colonne Excel → chiavi modello ────────────────────────────────────
const EXCEL_COL_MAP = {
  "requisito":                  { key: "requisito",            type: "percent" },
  // Analisi — tutti i possibili nomi colonna
  "analisi":                    { key: "analisi",              type: "percent" },
  "analisi progettazione":      { key: "analisi",              type: "percent" },
  "analisi\nprogettazione":     { key: "analisi",              type: "percent" },
  "analisi/progettazione":      { key: "analisi",              type: "percent" },
  // Progettazione separata
  "progettazione":              { key: "progettazione",        type: "percent" },
  "sviluppo":                   { key: "sviluppo",             type: "percent" },
  "data aggiornamento":         { key: "dataAggiornamento",    type: "date"    },
  "1° drop deploy collaudo":    { key: "drop1DeployCollaudo",  type: "date"    },
  "2° drop deploy collaudo":    { key: "drop2DeployCollaudo",  type: "date"    },
  "3° drop deploy collaudo":    { key: "drop3DeployCollaudo",  type: "date"    },
  "data t0":                    { key: "dataT0",               type: "date"    },
  "elapsed sviluppo":           { key: "elapsedSviluppo",      type: "text"    },
  "dead line due date":         { key: "deadlineDueDate",      type: "date"    },
  "deadline due date":          { key: "deadlineDueDate",      type: "date"    },
  "hld":                        { key: "hld",                  type: "date"    },
  "afu":                        { key: "afu",                  type: "date"    },
  "icd":                        { key: "icd",                  type: "date"    },
  "manuale utente":             { key: "manualeUtente",        type: "date"    },
  "rn/man inst":                { key: "rnManInst",            type: "date"    },
  "unit test":                  { key: "unitTest",             type: "date"    },
  "note":                       { key: "note",                 type: "text"    },
};

// Colonna ID_MEV — identifica le colonne che contengono l'ID diretto della MEV
const ID_MEV_HEADERS = new Set(["id_mev", "id mev", "idmev", "mev id", "mev_id"]);

// Converte serial Excel o stringa data in "YYYY-MM-DD" (o stringa vuota)
const excelDateToISO = (v) => {
  if (v == null || v === "") return "";
  // Già stringa ISO o formato IT gg/mm/aaaa
  if (typeof v === "string") {
    const s = v.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const itMatch = s.match(new RegExp('^(\\d{1,2})[\\/\\-](\\d{1,2})[\\/\\-](\\d{4})$'));
    if (itMatch) return `${itMatch[3]}-${itMatch[2].padStart(2,"0")}-${itMatch[1].padStart(2,"0")}`;
    return "";
  }
  // Numero seriale Excel
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v);
    if (!d) return "";
    return `${d.y}-${String(d.m).padStart(2,"0")}-${String(d.d).padStart(2,"0")}`;
  }
  return "";
};

// Normalizza header: lowercase, rimuove BOM/spazi laterali, collassa spazi interni
const normHeader = (h) =>
  String(h || "").replace(/^\uFEFF/, "").trim().toLowerCase().replace(/\s+/g, " ");

// Legge UN foglio del file e lo abbina alle righe MEV date (mevRows). Restituisce { matched, unmatched, sheetUsed }; solleva un errore se il foglio non ha la colonna GOTO o ID_MEV.
// Il match usa: ID_MEV → GoTo (esatto) → Titolo ≈ descrizione (fuzzy) → Sistemi ≈ applicativo (fuzzy)
const readProgressSheet = (wb, sheetName, mevRows) => {
        const ws = wb.Sheets[sheetName];
        const raw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
        if (raw.length < 2) return { matched: [], unmatched: [], ambiguous: [], sheetUsed: sheetName };

        // Trova riga header (prima delle prime 5 righe che contiene "goto" oppure "id_mev")
        let headerRowIdx = 0;
        for (let i = 0; i < Math.min(5, raw.length); i++) {
          if (raw[i].some(c => normHeader(c) === "goto" || ID_MEV_HEADERS.has(normHeader(c)))) { headerRowIdx = i; break; }
        }
        const headers = raw[headerRowIdx].map(normHeader);
        const idMevIdx   = headers.findIndex(h => ID_MEV_HEADERS.has(h));
        const gotoIdx    = headers.indexOf("goto");
        const titoloIdx  = headers.findIndex(h =>
          h === "titolo" || h === "titolo / descr." || h === "titolo/descr." ||
          h === "titolo descrizione" || h === "titolo/descrizione" || h === "titolo / descrizione"
        );
        const sistemiIdx = headers.findIndex(h =>
          h === "sistemi" || h === "sistema" ||
          h === "sistema / applicazione" || h === "sistemi/applicazione" ||
          h === "applicativo"
        );

        if (gotoIdx === -1 && idMevIdx === -1) {
          const error = new Error(`Colonna "GOTO" o "ID_MEV" non trovata nel foglio "${sheetName}".`); error.noKeyColumn = true; throw error;
        }

        // ── Indice di ricerca sul dataset MEV ────────────────────────────────
        // Lo stesso GoTo puo' stare su piu' Sistemi: la logica di abbinamento (reportRowMatch) guarda ID_MEV, poi GoTo (+ Sistema + titolo se e' ripetuto), poi il titolo, poi il Sistema.
        const index = buildIndex(mevRows);
        const resolveMevId = (idMevRaw, goToRaw, titoloRaw, sistemiRaw, used) => resolveRow(index, { idMev: idMevRaw, goTo: goToRaw, title: titoloRaw, system: sistemiRaw }, used);

        const matched = [];
        const unmatchedSet = new Set();
        const ambiguous = [];
        const usedMevIds = new Set(); // evita duplicati

        for (let i = headerRowIdx + 1; i < raw.length; i++) {
          const row = raw[i];
          const idMevRaw  = idMevIdx >= 0  ? String(row[idMevIdx]   || "").trim() : "";
          const goToRaw   = gotoIdx >= 0   ? String(row[gotoIdx]    || "").trim() : "";
          const titoloRaw = titoloIdx >= 0  ? String(row[titoloIdx]  || "").trim() : "";
          const sistemiRaw = sistemiIdx >= 0 ? String(row[sistemiIdx] || "").trim() : "";

          // Salta righe completamente vuote
          if (!idMevRaw && !goToRaw && !titoloRaw && !sistemiRaw) continue;

          // Salta (e interrompe) righe "TOTALE" — stesso comportamento del backend MEV
          const isTotale = (s) => s.toLowerCase().includes("totale");
          if (isTotale(idMevRaw) || isTotale(goToRaw) || isTotale(titoloRaw)) break;

          const resolved = resolveMevId(idMevRaw, goToRaw, titoloRaw, sistemiRaw, usedMevIds);

          // Lo stesso GoTo su piu' MEV e nessun dato per distinguerle: non si sceglie a caso, la riga si segnala
          if (resolved?.ambiguous) {
            const label = idMevRaw || goToRaw || titoloRaw;
            ambiguous.push({ label, goTo: goToRaw, system: sistemiRaw, reason: resolved.reason, candidates: resolved.ambiguous.map(id => mevRows.find(r => String(r.id) === id)).filter(Boolean).map(r => `${r.applicativo || "?"} (id ${r.id})`) });
            continue;
          }
          if (!resolved || usedMevIds.has(resolved.id)) {
            // Etichetta per "non trovato": preferisce ID_MEV, poi GoTo, poi titolo
            const label = idMevRaw || goToRaw || titoloRaw;
            if (label) unmatchedSet.add(label);
            continue;
          }
          usedMevIds.add(resolved.id);

          const fields = {};
          headers.forEach((h, idx) => {
            const mapping = EXCEL_COL_MAP[h];
            if (!mapping) return;
            const raw_val = row[idx];
            if (raw_val == null || raw_val === "") return;
            if (mapping.type === "percent") {
              let n = Number(raw_val);
              if (isNaN(n)) return;
              if (n > 0 && n <= 1) n = Math.round(n * 100); // 0.75 → 75
              fields[mapping.key] = Math.min(100, Math.max(0, Math.round(n)));
            } else if (mapping.type === "date") {
              const iso = excelDateToISO(raw_val);
              if (iso) fields[mapping.key] = iso;
            } else {
              fields[mapping.key] = String(raw_val).trim();
            }
          });

          matched.push({ mevId: resolved.id, idMev: idMevRaw, goTo: goToRaw || titoloRaw, method: resolved.method, fields });
        }

        return { matched, unmatched: [...unmatchedSet], ambiguous, sheetUsed: sheetName };
};

// «Tutte le release»: legge TUTTI i fogli del file che sono una release dell'app (R.26_05 per R.26.05, ...), uno per uno, e li abbina alle MEV di QUELLA release.
// I fogli che non corrispondono a nessuna release dell'app (copertine, «Riferimenti…», release che l'app non ha) si saltano e si elencano. Non scrive nulla: restituisce l'anteprima.
// Una MEV si cerca solo tra quelle della release del foglio: lo stesso GoTo in due release diverse non si confonde.
export const parseExcelAllReleases = (file, mevRows, releases) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(e.target.result, { type: "array", cellDates: false });
        const plan = planAllReleases(wb.SheetNames, releases);
        if (plan.sheets.length === 0) {
          reject(new Error(`Nel file non c'è nessun foglio che corrisponda a una release dell'app.\nRelease dell'app: ${(releases || []).join(", ") || "nessuna"}\nFogli del file: ${wb.SheetNames.join(", ")}`));
          return;
        }
        const releaseOfRow = r => [(r.releaseExcel || "").trim(), (r.pRelease || "").trim()];
        const perSheet = []; const matched = []; const unmatched = []; const ambiguous = []; const failed = [];
        const usedMevIds = new Set();
        for (const entry of plan.sheets) {
          const rowsOfRelease = mevRows.filter(r => releaseOfRow(r).some(name => name && sameRelease(name, entry.release)));
          try {
            const result = readProgressSheet(wb, entry.sheet, rowsOfRelease.length ? rowsOfRelease : []);
            const fresh = result.matched.filter(item => !usedMevIds.has(item.mevId)); fresh.forEach(item => usedMevIds.add(item.mevId));
            perSheet.push({ sheet: entry.sheet, release: entry.release, how: entry.how, matched: fresh.length, unmatched: result.unmatched.length, ambiguous: (result.ambiguous || []).length, rowsOfRelease: rowsOfRelease.length });
            (result.ambiguous || []).forEach(item => ambiguous.push({ ...item, sheet: entry.sheet }));
            matched.push(...fresh.map(item => ({ ...item, release: entry.release, sheet: entry.sheet })));
            result.unmatched.forEach(label => unmatched.push(`${label} (${entry.sheet})`));
          } catch (error) { failed.push({ sheet: entry.sheet, release: entry.release, reason: error.message }); }
        }
        resolve({ matched, unmatched, ambiguous, sheetUsed: perSheet.map(x => x.sheet).join(", "), sheetHow: "tutte", allReleases: true, perSheet, skipped: plan.skipped, failed });
      } catch (err) { reject(err); }
    };
    reader.onerror = () => reject(new Error("Errore lettura file."));
    reader.readAsArrayBuffer(file);
  });

// Legge file Excel, cerca il foglio della release (anche scritta con altri separatori: R.27.01 = R.27_01), restituisce { matched, unmatched, sheetUsed, sheetHow }
export const parseExcelToProgress = (file, mevRows, releaseName) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(e.target.result, { type: "array", cellDates: false });

        // Cerca lo sheet della release: nome identico, poi lo stesso nome con altri separatori (R.27_01 per R.27.01), poi un nome che la contiene
        const found = findReleaseSheet(wb.SheetNames, releaseName);
        const sheetName = found ? found.sheet : null;

        if (!sheetName) {
          const available = wb.SheetNames.join(", ");
          reject(new Error(
            `Foglio "${releaseName}" non trovato nel file.\nFogli disponibili: ${available}`
          ));
          return;
        }

        resolve({ ...readProgressSheet(wb, sheetName, mevRows), sheetHow: found.how });
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error("Errore lettura file."));
    reader.readAsArrayBuffer(file);
  });

// ── Componente cella editabile ────────────────────────────────────────────────
function EditCell({ value, type, onChange, saving, label }) {
  if (type === "percent") return (
    <input aria-label={label} type="number" min={0} max={100} step={1}
      value={value ?? ""}
      onChange={e => onChange(e.target.value === "" ? "" : Math.min(100, Math.max(0, Number(e.target.value))))}
      disabled={saving}
      style={{ width: 64, padding: "4px 6px", border: `1px solid ${C.border}`, borderRadius: 6,
        fontSize: 12, textAlign: "center", background: saving ? "#f8fafc" : "#fff", outline: "none" }} />
  );
  if (type === "date") return (
    <input aria-label={label} type="date"
      value={value ?? ""}
      onChange={e => onChange(e.target.value)}
      disabled={saving}
      style={{ width: 130, padding: "4px 6px", border: `1px solid ${C.border}`, borderRadius: 6,
        fontSize: 12, background: saving ? "#f8fafc" : "#fff", outline: "none" }} />
  );
  return (
    <textarea aria-label={label} value={value ?? ""} onChange={e => onChange(e.target.value)} disabled={saving} rows={2}
      style={{ width: 180, padding: "4px 6px", border: `1px solid ${C.border}`, borderRadius: 6,
        fontSize: 12, resize: "vertical", background: saving ? "#f8fafc" : "#fff", outline: "none" }} />
  );
}

// ── KPI card ──────────────────────────────────────────────────────────────────
function KpiCard({ label, value, sub, accent }) {
  return (
    <div className="ra-kpi" style={{ "--card-accent": accent || C.accent, background: C.surface, borderRadius: 14, padding: "18px 24px",
      border: `1px solid ${C.border}`, flex: "1 1 180px", minWidth: 0,
      boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: accent || C.accent,
        textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 800, color: C.text,
        fontVariantNumeric: "tabular-nums", letterSpacing: "-0.5px" }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

// ── Barra avanzamento ─────────────────────────────────────────────────────────
function ProgressBar({ value, color = C.accent }) {
  const pct = Math.min(100, Math.max(0, Number(value) || 0));
  return (
    <div className="ra-progress" role="progressbar" aria-label="Avanzamento" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div style={{ flex: 1, height: 6, background: "#E2E8F0", borderRadius: 99, overflow: "hidden" }}>
        <div className="ra-progress-fill" style={{ height: "100%", width: `${pct}%`, background: color, borderRadius: 99 }} />
      </div>
      <span style={{ fontSize: 11, color: C.muted, minWidth: 30, textAlign: "right" }}>{pct}%</span>
    </div>
  );
}

// ── Pagina principale ─────────────────────────────────────────────────────────
export default function ReportAvanzamentiPage({ onUnauthorized, ambienteId, role, roles }) {
  // Helper ruolo
  const isAdminOrSuper = (() => {
    const myRoles = (roles && roles.length > 0) ? roles : (role ? [role] : []);
    return myRoles.some(r => r === "Admin" || r === "SuperAdmin");
  })();

  const [mevRows, setMevRows]           = useState([]);
  const [releases, setReleases]         = useState([]); // array di stringhe (nomi)
  const [releaseRecords, setReleaseRecords] = useState([]); // array di { id, title } per rename/delete
  const LS_KEY = `reportAvanzamenti_release_${ambienteId || "default"}`;
  const [selectedRelease, setSelectedReleaseState] = useState(() => {
    try { return localStorage.getItem(LS_KEY) || ""; } catch { return ""; }
  });
  const setSelectedRelease = useCallback((val) => {
    setSelectedReleaseState(val);
    try { if (val) localStorage.setItem(LS_KEY, val); else localStorage.removeItem(LS_KEY); } catch {}
  }, [LS_KEY]);
  const [progressData, setProgressData] = useState({}); // { mevId: { ...campi } }
  const [dirty, setDirty]               = useState({});  // { mevId: true }
  const [saving, setSaving]             = useState({});   // { mevId: true }
  // savedOk removed: transient save indicator not used in UI. Keep setter noop.
  const setSavedOk = () => {};
  void setSavedOk;
  const [rtiRows, setRtiRows]           = useState([]);
  const [loading, setLoading]           = useState(true);
  const [loadingProg, setLoadingProg]   = useState(false);
  const [globalSaving, setGlobalSaving] = useState(false);
  const [msg, setMsg]                   = useState(null); // { type: "ok"|"err", text }
  // Import Excel
  const [importPreview, setImportPreview] = useState(null);
  const [importing, setImporting]         = useState(false);
  // Popup dettaglio riga
  const detailModalRef = useRef(null);
  const [detailRow, setDetailRow]         = useState(null); // { mevId, r } | null
  // Nuova release
  const [showNewRelease, setShowNewRelease] = useState(false);
  const [newReleaseName, setNewReleaseName] = useState("");
  const [savingRelease, setSavingRelease]   = useState(false);
  const newReleaseInputRef = useRef(null);
  // Rinomina release
  const [renameRelease, setRenameRelease]   = useState(null); // { id, oldName } | null
  const [renameValue, setRenameValue]       = useState("");
  const [savingRename, setSavingRename]     = useState(false);
  const renameInputRef = useRef(null);
  // Elimina release (il record dal calendario, non i dati progress)
  const [confirmDeleteRelease, setConfirmDeleteRelease] = useState(null); // { id, name } | null
  const [deletingRelease, setDeletingRelease]           = useState(false);
  // Elimina dati
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [deleting, setDeleting]                   = useState(false);

  useEffect(() => {
    if (!detailRow) return;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    detailModalRef.current?.focus();
    const handleKey = (event) => {
      if (event.key === "Escape") setDetailRow(null);
      if (event.key === "Tab") {
        const items = detailModalRef.current?.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled)');
        if (!items?.length) { event.preventDefault(); return; }
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === detailModalRef.current)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || document.activeElement === detailModalRef.current)) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => { document.body.style.overflow = overflow; document.removeEventListener("keydown", handleKey); previous?.focus(); };
  }, [detailRow]);

  // Le release_calendar sono salvate con contract_id = ambienteId (es. "1")
  const releaseContractId = ambienteId ? String(ambienteId) : "poste-tet-2025";
  // Il contractId per release_progress rimane "poste-tet-2025" (chiave archivio)
  const contractId = "poste-tet-2025";

  // Carica MEV + release + RTI al mount
  useEffect(() => {
    Promise.all([
      getMevList().catch(() => []),
      getReleaseSchedules(releaseContractId).catch(() => ({ records: [] })),
      getRtiSocieta().catch(() => []),
    ]).then(([mev, relData, rti]) => {
      setMevRows(mev || []);
      const recs = (relData.records || []).filter(r => r.title).sort((a, b) => (a.title || "").localeCompare(b.title || ""))
        .map(r => ({ id: r.Id || r.id, title: r.title })); // normalizza sempre a id minuscolo
      const rel = recs.map(r => r.title);
      setReleaseRecords(recs);
      setReleases(rel);
      setRtiRows(rti || []);
      // Ripristina l'ultima release visitata; se non è più disponibile usa __ALL__
      setSelectedReleaseState(prev => {
        if (!prev || prev === "") return "__ALL__";
        if (prev === "__ALL__") return "__ALL__";
        return rel.includes(prev) ? prev : "__ALL__";
      });
    }).catch(e => {
      if (e?.status === 401) onUnauthorized?.();
    }).finally(() => setLoading(false));
  }, [ambienteId, onUnauthorized, releaseContractId]);

  // Carica progressData quando cambia la release selezionata
  useEffect(() => {
    if (selectedRelease === "") { setProgressData({}); return; }
    setLoadingProg(true);
    if (selectedRelease === "__ALL__") {
      // Carica tutti i record progress e li fonde in un unico oggetto
      getReleaseProgress(contractId, "")
        .then(records => {
          const merged = {};
          (records || []).forEach(rec => {
            const rows = rec?.payload?.rows || rec?.Payload?.rows || {};
            Object.entries(rows).forEach(([mevId, fields]) => {
              // In caso di duplicato per lo stesso MEV, la release più recente vince
              merged[mevId] = { ...(merged[mevId] || {}), ...fields };
            });
          });
          setProgressData(merged);
          setDirty({});
        })
        .catch(e => { if (e?.status === 401) onUnauthorized?.(); })
        .finally(() => setLoadingProg(false));
    } else {
      getReleaseProgress(contractId, selectedRelease)
        .then(records => {
          const found = records?.[0];
          const payload = found?.payload || found?.Payload || {};
          setProgressData(payload.rows || {});
          setDirty({});
        })
        .catch(e => { if (e?.status === 401) onUnauthorized?.(); })
        .finally(() => setLoadingProg(false));
    }
  }, [selectedRelease, contractId, onUnauthorized, releaseContractId]);

  // Filtra righe MEV per la release selezionata
  // Esclude: stato "Eliminato"/vuoto; sistemi RECUPERO, Collaudo, Presidio
  const filteredRows = useMemo(() => {
    if (selectedRelease === "") return [];
    const STATI_ESCLUSI   = new Set(["eliminato"]);
    const SISTEMI_ESCLUSI = new Set(["recupero", "collaudo", "presidio"]);
    return mevRows.filter(r => {
      const stato    = (r.stato      || "").trim().toLowerCase();
      const sistema  = (r.applicativo|| "").trim().toLowerCase();
      if (!stato || STATI_ESCLUSI.has(stato))        return false;
      if (SISTEMI_ESCLUSI.has(sistema))              return false;
      if (selectedRelease === "__ALL__") return true;
      // La stessa release scritta in modo leggermente diverso (R.27.01 / R.27_01 / R 27.01) e' la stessa; R.27.01_EXTRA o R.27.10 no
      return sameRelease(r.releaseExcel, selectedRelease) || sameRelease(r.pRelease, selectedRelease);
    });
  }, [mevRows, selectedRelease]);

  // Mappa mevId → release di appartenenza (usata per salvare su __ALL__)
  const mevReleaseMap = useMemo(() => {
    const map = {};
    mevRows.forEach(r => {
      const written = (r.releaseExcel || r.pRelease || "").trim();
      // Se la release della MEV e' scritta in modo leggermente diverso (R.27_01) ma nel calendario esiste la stessa release (R.27.01), i dati si salvano sotto quella del calendario
      map[String(r.id)] = (releases || []).find(name => name === written) || (releases || []).find(name => sameRelease(name, written)) || written;
    });
    return map;
  }, [mevRows, releases]);

  // KPI
  const kpis = useMemo(() => ({
    total: filteredRows.length,
    approvati: filteredRows.filter(r => (r.stato || "").trim().toLowerCase() === "approvato").length,
    importo: filteredRows.reduce((s, r) => s + (Number(r.importoExcel) || 0), 0),
  }), [filteredRows]);

  // Update campo singolo
  const handleFieldChange = useCallback((mevId, field, value) => {
    setProgressData(prev => ({
      ...prev,
      [mevId]: { ...(prev[mevId] || {}), [field]: value }
    }));
    setDirty(prev => ({ ...prev, [mevId]: true }));
  }, []);

  // Salva riga singola
  const saveRow = useCallback(async (mevId) => {
    // Su __ALL__ determina la release di appartenenza dalla mappa
    const targetRelease = selectedRelease === "__ALL__" ? (mevReleaseMap[mevId] || "") : selectedRelease;
    if (!targetRelease) { setMsg({ type: "err", text: "Release non determinabile per la riga " + mevId }); return false; }
    setSaving(prev => ({ ...prev, [mevId]: true }));
    try {
      const allRows = { ...progressData, [mevId]: progressData[mevId] || {} };
      await putReleaseProgress(contractId, targetRelease, { rows: allRows });
      setDirty(prev => { const n = { ...prev }; delete n[mevId]; return n; });
      setSavedOk(prev => ({ ...prev, [mevId]: true }));
      setTimeout(() => setSavedOk(prev => { const n = { ...prev }; delete n[mevId]; return n; }), 2000);
      return true;
    } catch {
      setMsg({ type: "err", text: "Errore salvataggio riga " + mevId });
      return false;
    } finally {
      setSaving(prev => { const n = { ...prev }; delete n[mevId]; return n; });
    }
  }, [progressData, selectedRelease, mevReleaseMap, contractId]);

  // Elimina i dati di avanzamento di una singola riga (azzeramento campi + salvataggio)
  const deleteRow = useCallback(async (mevId) => {
    const targetRelease = selectedRelease === "__ALL__" ? (mevReleaseMap[mevId] || "") : selectedRelease;
    if (!targetRelease) return;
    setSaving(prev => ({ ...prev, [mevId]: true }));
    try {
      // Rimuovi i dati locali
      const next = { ...progressData };
      delete next[mevId];
      setProgressData(next);
      setDirty(prev => { const n = { ...prev }; delete n[mevId]; return n; });
      // Salva il record con payload vuoto (sovrascrive)
      await putReleaseProgress(contractId, targetRelease, { rows: next });
      setDetailRow(null);
    } catch (e) {
      setMsg({ type: "err", text: "Errore eliminazione riga: " + e.message });
    } finally {
      setSaving(prev => { const n = { ...prev }; delete n[mevId]; return n; });
    }
  }, [progressData, selectedRelease, mevReleaseMap, contractId]); // eslint-disable-line

  // Salva tutto
  const saveAll = useCallback(async () => {
    if (selectedRelease === "") return;
    setGlobalSaving(true);
    try {
      if (selectedRelease === "__ALL__") {
        // Raggruppa le righe dirty per release e salva ciascun gruppo
        const byRelease = {};
        Object.keys(dirty).forEach(mevId => {
          const rel = mevReleaseMap[mevId] || "";
          if (!rel) return;
          if (!byRelease[rel]) byRelease[rel] = {};
          byRelease[rel][mevId] = progressData[mevId] || {};
        });
        await Promise.all(Object.entries(byRelease).map(([rel, rows]) =>
          putReleaseProgress(contractId, rel, { rows })
        ));
      } else {
        await putReleaseProgress(contractId, selectedRelease, { rows: progressData });
      }
      setDirty({});
      setMsg({ type: "ok", text: "Tutti gli avanzamenti salvati." });
      setTimeout(() => setMsg(null), 3000);
    } catch {
      setMsg({ type: "err", text: "Errore salvataggio globale." });
    } finally {
      setGlobalSaving(false);
    }
  }, [progressData, dirty, selectedRelease, mevReleaseMap, contractId]);

  // Import Excel: parsing e anteprima
  // Su __ALL__ usa tutte le righe filtrate e passa una release descrittiva
  const handleImportFile = useCallback(async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (selectedRelease === "") return;
    setImporting(true);
    try {
      const releaseLabel = selectedRelease === "__ALL__" ? "Tutte le release" : selectedRelease;
      // Passa mevRows completo (non filteredRows): il match deve cercare su tutto il dataset,
      // indipendentemente da stato/applicativo/release della MEV
      // «Tutte le release»: ogni foglio del file e' una release dell'app. Una release sola: il foglio di quella release.
      const result = { ...(selectedRelease === "__ALL__" ? await parseExcelAllReleases(file, mevRows, releases) : await parseExcelToProgress(file, mevRows, releaseLabel)), releaseAsked: releaseLabel };
      // Auto-crea release rilevate dall'Excel che non esistono ancora in lista
      if (result?.detectedRelease && result.detectedRelease !== releaseLabel) {
        const detected = result.detectedRelease.trim();
        if (detected && !releases.includes(detected)) {
          // Crea silenziosamente senza cambiare la selezione corrente
          upsertReleaseSchedule(releaseContractId, { name: detected, createdAt: new Date().toISOString() })
            .then(() => setReleases(prev => prev.includes(detected) ? prev : [...prev, detected].sort()))
            .catch(() => {});
        }
      }
      setImportPreview(result);
    } catch (err) {
      setMsg({ type: "err", text: err.message || "File non valido." });
    } finally {
      setImporting(false);
    }
  }, [mevRows, selectedRelease, releases, releaseContractId]);

  // Applica i dati importati al progressData
  const applyImport = useCallback(() => {
    if (!importPreview) return;
    setProgressData(prev => {
      const next = { ...prev };
      importPreview.matched.forEach(({ mevId, fields }) => {
        next[mevId] = { ...(next[mevId] || {}), ...fields };
      });
      return next;
    });
    setDirty(prev => {
      const next = { ...prev };
      importPreview.matched.forEach(({ mevId }) => { next[mevId] = true; });
      return next;
    });
    setMsg({ type: "ok", text: `Importate ${importPreview.matched.length} righe. Ricorda di salvare.` });
    setTimeout(() => setMsg(null), 4000);
    setImportPreview(null);
  }, [importPreview]);

  const hasDirty = Object.keys(dirty).length > 0;

  // Elimina dati avanzamenti della release corrente (o tutti se __ALL__)
  const handleDeleteAll = useCallback(async () => {
    setDeleting(true);
    const targetRelease = selectedRelease === "__ALL__" ? null : selectedRelease;
    try {
      await deleteAllReleaseProgress(contractId, targetRelease);
      if (targetRelease) {
        // Rimuovi solo le righe della release cancellata da progressData
        setProgressData(prev => {
          const next = { ...prev };
          filteredRows.forEach(r => { delete next[String(r.id)]; });
          return next;
        });
        setDirty(prev => {
          const next = { ...prev };
          filteredRows.forEach(r => { delete next[String(r.id)]; });
          return next;
        });
      } else {
        setProgressData({});
        setDirty({});
        setReleases([]);
        setSelectedRelease("");
      }
      setMsg({ type: "ok", text: targetRelease
        ? `Dati avanzamenti della release "${targetRelease}" eliminati.`
        : "Tutti i dati avanzamenti sono stati eliminati." });
      setTimeout(() => setMsg(null), 4000);
    } catch (e) {
      setMsg({ type: "err", text: e.message || "Errore eliminazione." });
    } finally {
      setDeleting(false);
      setShowConfirmDelete(false);
    }
  }, [contractId, selectedRelease, filteredRows, setSelectedRelease]); // eslint-disable-line

  // Crea una nuova release nella lista
  const handleCreateRelease = useCallback(async (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (releases.includes(trimmed)) {
      setSelectedRelease(trimmed);
      setShowNewRelease(false);
      setNewReleaseName("");
      return;
    }
    setSavingRelease(true);
    try {
      await upsertReleaseSchedule(releaseContractId, { name: trimmed, createdAt: new Date().toISOString() });
      setReleases(prev => [...prev, trimmed].sort());
      setSelectedRelease(trimmed);
      setShowNewRelease(false);
      setNewReleaseName("");
    } catch {
      setMsg({ type: "err", text: "Errore creazione release." });
    } finally {
      setSavingRelease(false);
    }
  }, [releases, releaseContractId, setSelectedRelease]);

  // Rinomina release esistente
  const handleRenameRelease = useCallback(async () => {
    if (!renameRelease || !renameValue.trim()) return;
    const newName = renameValue.trim();
    if (newName === renameRelease.oldName) { setRenameRelease(null); setRenameValue(""); return; }
    setSavingRename(true);
    try {
      await renameReleaseSchedule(releaseContractId, renameRelease.id, renameRelease.oldName, newName);
      setReleaseRecords(prev => prev.map(r => r.id === renameRelease.id ? { ...r, title: newName } : r));
      setReleases(prev => prev.map(r => r === renameRelease.oldName ? newName : r).sort());
      if (selectedRelease === renameRelease.oldName) setSelectedRelease(newName);
      setRenameRelease(null);
      setRenameValue("");
    } catch {
      setMsg({ type: "err", text: "Errore rinomina release." });
    } finally {
      setSavingRename(false);
    }
  }, [renameRelease, renameValue, releaseContractId, selectedRelease, setSelectedRelease]); // eslint-disable-line

  // Elimina release dal calendario (non elimina i dati progress)
  const handleDeleteRelease = useCallback(async () => {
    if (!confirmDeleteRelease) return;
    setDeletingRelease(true);
    try {
      await deleteReleaseSchedule(confirmDeleteRelease.id);
      const newRecs = releaseRecords.filter(r => r.id !== confirmDeleteRelease.id);
      const newRel  = newRecs.map(r => r.title);
      setReleaseRecords(newRecs);
      setReleases(newRel);
      if (selectedRelease === confirmDeleteRelease.name) setSelectedRelease("__ALL__");
      setConfirmDeleteRelease(null);
    } catch {
      setMsg({ type: "err", text: "Errore eliminazione release." });
    } finally {
      setDeletingRelease(false);
    }
  }, [confirmDeleteRelease, releaseRecords, selectedRelease, setSelectedRelease]); // eslint-disable-line

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 300, color: C.muted, fontSize: 15 }}>
      Caricamento dati…
    </div>
  );

  return (
    <div className="ra-dashboard">

      {/* ── Intestazione ── */}
      <div className="ra-hero">
        <span className="ra-eyebrow">GOVERNANCE / RELEASE MANAGEMENT</span>
        <h1 style={{ margin: "0 0 4px", fontSize: 22, fontWeight: 800, color: C.head, letterSpacing: "-0.4px", display: "flex", alignItems: "center", gap: 6 }}>
          Report Avanzamenti Attività<HelpHint topic={HELP.report} label="Report Avanzamenti Attività" />
        </h1>
        <p style={{ margin: 0, color: C.muted, fontSize: 13 }}>
          Ogni release, una visione chiara. Monitora le attività e accompagna il lavoro fino al rilascio.
        </p>
      </div>

      {/* ── Selezione release + Salva tutto ── */}
      <div className="ra-toolbar" style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, background: C.surface,
          border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 16px",
          boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: C.muted }}>Release</span>
          {releases.length > 0 ? (
            <select
              value={selectedRelease}
              onChange={e => setSelectedRelease(e.target.value)}
              style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: "6px 12px",
                fontSize: 14, fontWeight: 700, color: C.accent, background: C.accentLt,
                cursor: "pointer", outline: "none", minWidth: 160 }}>
              <option value="__ALL__">— Tutte le release —</option>
              {releases.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          ) : (
            <input value={selectedRelease} onChange={e => setSelectedRelease(e.target.value)}
              placeholder="Es. R2025-04"
              style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: "6px 12px",
                fontSize: 14, outline: "none", minWidth: 160 }} />
          )}
          {loadingProg && <span style={{ fontSize: 11, color: C.muted }}>…</span>}
          {/* Pulsanti rinomina/elimina release (solo Admin/SuperAdmin, solo su release specifica) */}
          {isAdminOrSuper && selectedRelease && selectedRelease !== "__ALL__" && (() => {
            const rec = releaseRecords.find(r => r.title === selectedRelease);
            if (!rec) return null;
            return (
              <>
                <button type="button" title="Rinomina release"
                  onClick={() => { setRenameRelease({ id: rec.id, oldName: rec.title }); setRenameValue(rec.title); setTimeout(() => renameInputRef.current?.focus(), 50); }}
                  style={{ background: "transparent", border: "none", color: C.danger,
                    borderRadius: 7, padding: "5px 9px", fontSize: 13, cursor: "pointer", lineHeight: 1 }}
                  >✏️</button>
                <button type="button" title="Elimina release dal calendario"
                  onClick={() => setConfirmDeleteRelease({ id: rec.id, name: rec.title })}
                  style={{ background: "transparent", border: "none", color: C.danger,
                    borderRadius: 7, padding: "5px 9px", fontSize: 13, cursor: "pointer", lineHeight: 1 }}
                  >🗑</button>
              </>
            );
          })()}
          {/* Bottone nuova release */}
          {!showNewRelease && !renameRelease && (
            <button type="button" onClick={() => { setShowNewRelease(true); setTimeout(() => newReleaseInputRef.current?.focus(), 50); }}
              title="Crea nuova release"
              style={{ background: C.accentLt, border: `1px solid ${C.accent}`, color: C.accent,
                borderRadius: 8, padding: "5px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer",
                whiteSpace: "nowrap" }}>
              + Nuova
            </button>
          )}
        </div>

        {/* Form rinomina release inline */}
        {renameRelease && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, background: C.surface,
            border: "1px solid #FDE047", borderRadius: 12, padding: "8px 14px",
            boxShadow: "0 1px 4px rgba(234,179,8,0.2)" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "#854D0E" }}>Rinomina:</span>
            <input
              ref={renameInputRef}
              value={renameValue}
              onChange={e => setRenameValue(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") handleRenameRelease(); if (e.key === "Escape") { setRenameRelease(null); setRenameValue(""); } }}
              style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: "5px 10px",
                fontSize: 13, outline: "none", minWidth: 140 }} />
            <button type="button" onClick={handleRenameRelease}
              disabled={savingRename || !renameValue.trim()}
              style={{ background: "#EAB308", color: "#fff", border: "none", borderRadius: 8,
                padding: "5px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer",
                opacity: (savingRename || !renameValue.trim()) ? 0.6 : 1 }}>
              {savingRename ? "…" : "Salva"}
            </button>
            <button type="button" onClick={() => { setRenameRelease(null); setRenameValue(""); }}
              style={{ background: "none", border: "none", color: C.muted, fontSize: 18,
                cursor: "pointer", lineHeight: 1, padding: "0 4px" }}>✕</button>
          </div>
        )}

        {/* Form nuova release inline */}
        {showNewRelease && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, background: C.surface,
            border: `1px solid ${C.accent}`, borderRadius: 12, padding: "8px 14px",
            boxShadow: "0 1px 4px rgba(26,110,189,0.15)" }}>
            <input
              ref={newReleaseInputRef}
              value={newReleaseName}
              onChange={e => setNewReleaseName(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") handleCreateRelease(newReleaseName); if (e.key === "Escape") { setShowNewRelease(false); setNewReleaseName(""); } }}
              placeholder="Es. R2025-07"
              style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: "5px 10px",
                fontSize: 13, outline: "none", minWidth: 140 }} />
            <button type="button" onClick={() => handleCreateRelease(newReleaseName)}
              disabled={savingRelease || !newReleaseName.trim()}
              style={{ background: C.accent, color: "#fff", border: "none", borderRadius: 8,
                padding: "5px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer",
                opacity: (savingRelease || !newReleaseName.trim()) ? 0.6 : 1 }}>
              {savingRelease ? "…" : "Crea"}
            </button>
            <button type="button" onClick={() => { setShowNewRelease(false); setNewReleaseName(""); }}
              style={{ background: "none", border: "none", color: C.muted, fontSize: 18,
                cursor: "pointer", lineHeight: 1, padding: "0 4px" }}>✕</button>
          </div>
        )}

        {hasDirty && (
          <button onClick={saveAll} disabled={globalSaving}
            style={{ padding: "10px 22px", background: C.accent, color: "#fff", border: "none",
              borderRadius: 10, fontWeight: 700, fontSize: 14, cursor: "pointer",
              boxShadow: "0 2px 8px rgba(26,110,189,0.25)", opacity: globalSaving ? 0.7 : 1 }}>
            {globalSaving ? "Salvataggio…" : `Salva tutto (${Object.keys(dirty).length} modif.)`}
          </button>
        )}

        {/* ── Importa da Excel ── */}
        {selectedRelease !== "" && (
          <>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8,
              padding: "10px 18px", background: "#F0FDF4", border: `1px solid #86EFAC`,
              borderRadius: 10, fontWeight: 700, fontSize: 13, color: C.success,
              cursor: importing ? "wait" : "pointer", opacity: importing ? 0.7 : 1,
              boxShadow: "0 1px 4px rgba(0,0,0,0.05)", whiteSpace: "nowrap" }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
              </svg>
              {importing ? "Lettura…" : "Importa da Excel"}
              <input type="file" accept=".xlsx,.xls,.xlsm" style={{ display: "none" }}
                onChange={handleImportFile} />
            </label>
            <FileGuide guide="report" />
          </>
        )}

        {msg && (
          <div style={{ padding: "8px 16px", borderRadius: 8, fontSize: 13, fontWeight: 600,
            background: msg.type === "ok" ? C.successLt : C.dangerLt,
            color: msg.type === "ok" ? C.success : C.danger,
            border: `1px solid ${msg.type === "ok" ? "#86EFAC" : "#FCA5A5"}` }}>
            {msg.text}
          </div>
        )}

        {/* ── Elimina dati — solo Admin/SuperAdmin ── */}
        {isAdminOrSuper && (
          <button onClick={() => setShowConfirmDelete(true)}
            style={{ padding: "10px 18px", background: "transparent", color: C.danger,
              border: "none",  fontWeight: 700, fontSize: 13,
              cursor: "pointer", marginLeft: "auto", whiteSpace: "nowrap" }}>
            🗑 Elimina dati
          </button>
        )}
      </div>

      {/* ── KPI bar — visibile solo con release selezionata ── */}
      {selectedRelease !== "" && (
      <div style={{ display: "flex", gap: 16, marginBottom: 28, flexWrap: "wrap" }}>
        <KpiCard label="GoTo in release" value={kpis.total} sub="attività filtrate" accent={C.accent} />
        <KpiCard label="Approvati" value={kpis.approvati}
          sub={`${kpis.total ? Math.round(kpis.approvati / kpis.total * 100) : 0}% del totale`}
          accent={C.success} />
        <KpiCard label="Importo Fornitura" value={euro.format(kpis.importo)}
          sub="righe filtrate" accent="#7C3AED" />
      </div>
      )}

      {/* ── Tabella ── */}
      {selectedRelease === "" ? (
        <div style={{ background: C.surface, borderRadius: 14, border: `1px solid ${C.border}`,
          padding: "60px 24px", textAlign: "center", color: C.muted }}>
          <div style={{ fontSize: 32, marginBottom: 12 }}>📋</div>
          <div style={{ fontSize: 15, fontWeight: 600 }}>Seleziona una release</div>
          <div style={{ fontSize: 13, marginTop: 6 }}>Scegli una release dal menu a tendina per visualizzare le attività.</div>
        </div>
      ) : filteredRows.length === 0 ? (
        <div style={{ background: C.surface, borderRadius: 14, border: `1px solid ${C.border}`,
          padding: "60px 24px", textAlign: "center", color: C.muted }}>
          <div style={{ fontSize: 32, marginBottom: 12 }}>📋</div>
          <div style={{ fontSize: 15, fontWeight: 600 }}>Nessuna attività per questa release</div>
            <div style={{ fontSize: 13, marginTop: 6 }}>Le righe con stato &quot;Eliminato&quot; o vuoto sono escluse. Verifica i dati MEV.</div>
        </div>
      ) : (
        <div className="ra-table" style={{ overflowX: "auto", borderRadius: 14,
          boxShadow: "0 2px 12px rgba(0,0,0,0.07)", border: `1px solid ${C.border}` }}>
            <div className="ra-table-heading"><div><span className="ra-eyebrow">PANORAMICA OPERATIVA</span><h2>Attività della release <span>{filteredRows.length}</span></h2></div><p>Seleziona un&apos;attività per aprire il dettaglio →</p></div>
            {selectedRelease !== "__ALL__" && (
              <p data-testid="release-source" style={{ margin: "0 0 10px", padding: "0 4px", fontSize: 12, color: C.muted }}>
                Le attività sono le MEV che hanno questa release nella colonna «Release» o «P Release» (scritta anche R.27_01 o R 27.01 conta come la stessa): compaiono appena la release esiste, anche prima di importare l’avanzamento dall’Excel. Eliminare o ricreare una release non cambia le MEV né i loro valori di avanzamento: per cancellare i valori usa «Elimina dati».
              </p>
            )}
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, background: C.surface }}>
            <thead>
              <tr style={{ background: C.head, color: "#fff", position: "sticky", top: 0, zIndex: 5 }}>
                {/* Colonne MEV read-only */}
                {[
                   ["GoTo",               "80px"],
                   ["Titolo / Descr.",     "220px"],
                   ["Sistemi",            "110px"],
                   ["PM Poste",           "110px"],
                   ["PM CAP",             "110px"],
                   ["Stato",               "90px"],
                   ["Importo",             "110px"],
                   ["Mandataria/Mandante","160px"],
                 ].map(([lbl, w]) => (
                   <th key={lbl} style={{ padding: "12px 14px", textAlign: lbl === "Importo" ? "right" : "left", whiteSpace: "nowrap",
                     fontSize: 11, fontWeight: 700, letterSpacing: "0.4px", minWidth: w, borderRight: `1px solid rgba(255,255,255,0.1)` }}>
                     {lbl}
                   </th>
                 ))}
                {/* Separatore */}
                <th style={{ padding: "12px 6px", background: "#152C4A", minWidth: 4, borderRight: "2px solid #4A90C4" }}></th>
                {/* Colonne avanzamento (read-only summary) */}
                {EDITABLE_FIELDS.filter(f => f.type === "percent").map(f => (
                  <th key={f.key} style={{ padding: "12px 10px", textAlign: "left", whiteSpace: "nowrap",
                    fontSize: 11, fontWeight: 700, letterSpacing: "0.4px", minWidth: "90px",
                    background: "#1E4976", borderRight: `1px solid rgba(255,255,255,0.1)` }}>
                    {f.label} <span style={{ fontWeight: 400, opacity: 0.7 }}>%</span>
                  </th>
                ))}
                <th style={{ padding: "12px 10px", background: "#1E4976", minWidth: 110, whiteSpace: "nowrap" }}>Data Aggiorn.</th>
                <th style={{ padding: "12px 10px", background: "#1E4976", minWidth: 60 }}></th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r, idx) => {
                const mevId    = String(r.id);
                const prog     = progressData[mevId] || {};
                const isDirty  = !!dirty[mevId];
                const mandataria = resolveMandataria(r.capgemini, r.iet, rtiRows).join(", ") || "—";
                const bg = isDirty ? "#FFFBEB" : idx % 2 === 0 ? C.surface : "#F8FAFC";
                const PERCENT_COLORS = {
                  requisito: "#7C3AED", analisi: "#4F46E5", progettazione: "#0891B2", sviluppo: "#166534",
                };
                return (
                  <tr key={mevId} tabIndex={0} aria-label={`Apri dettaglio ${r.goTo || r.descrizione || mevId}`}
                    onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setDetailRow({ mevId, r }); } }}
                    onClick={() => setDetailRow({ mevId, r })}
                    style={{ background: bg, transition: "background .15s", borderBottom: `1px solid ${C.border}`, cursor: "pointer" }}
                    onMouseEnter={e => e.currentTarget.style.background = "#EFF6FF"}
                    onMouseLeave={e => e.currentTarget.style.background = bg}>
                    <td style={{ padding: "12px 14px", fontWeight: 700, color: C.accent, whiteSpace: "nowrap" }}>{r.goTo || "—"}</td>
                    <td style={{ padding: "12px 14px", maxWidth: 220 }}>
                      <div style={{ fontWeight: 600, color: C.text, lineHeight: 1.4,
                        overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                        {r.descrizione || r.goTo || "—"}
                      </div>
                    </td>
                    <td style={{ padding: "12px 14px", color: C.muted, whiteSpace: "nowrap" }}>{r.applicativo || "—"}</td>
                    <td style={{ padding: "12px 14px", whiteSpace: "nowrap" }}>{r.pmPoste || "—"}</td>
                    <td style={{ padding: "12px 14px", whiteSpace: "nowrap" }}>{r.pmCap || "—"}</td>
                    <td style={{ padding: "12px 14px" }}>
                      {r.stato ? (
                        <span style={{ ...statoStyle(r.stato), borderRadius: 20, padding: "3px 10px", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>
                          {r.stato}
                        </span>
                      ) : <span style={{ color: C.muted }}>—</span>}
                    </td>
                    <td style={{ padding: "12px 14px", fontWeight: 600, whiteSpace: "nowrap", textAlign: "right",
                      color: r.importoExcel ? C.text : C.muted }}>
                      {r.importoExcel ? euro.format(r.importoExcel) : "—"}
                    </td>
                    <td style={{ padding: "12px 14px", maxWidth: 160, color: C.muted, fontSize: 11 }}>{mandataria}</td>
                    {/* Separatore */}
                    <td style={{ padding: 0, borderRight: "2px solid #4A90C4", background: "#EBF4FF" }}></td>
                    {/* Avanzamento % — sola lettura con progress bar */}
                    {EDITABLE_FIELDS.filter(f => f.type === "percent").map(f => (
                      <td key={f.key} style={{ padding: "8px 10px", verticalAlign: "middle", minWidth: 90 }}>
                        <ProgressBar value={prog[f.key]} color={PERCENT_COLORS[f.key] || C.accent} />
                      </td>
                    ))}
                    <td style={{ padding: "8px 14px", color: C.muted, fontSize: 11, whiteSpace: "nowrap" }}>
                      {prog.dataAggiornamento || "—"}
                    </td>
                    <td style={{ padding: "8px 10px", textAlign: "center" }}>
                      {isDirty && <span style={{ fontSize: 10, background: "#FEF3C7", color: "#92400E", borderRadius: 4, padding: "2px 6px", fontWeight: 700 }}>●</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Legenda avanzamento ── */}
      {filteredRows.length > 0 && (
        <div style={{ marginTop: 20, display: "flex", gap: 24, flexWrap: "wrap", fontSize: 11, color: C.muted }}>
          <span><span style={{ color: "#7C3AED", fontWeight: 700 }}>■</span> Requisito</span>
          <span><span style={{ color: C.accent, fontWeight: 700 }}>■</span> Analisi</span>
          <span><span style={{ color: "#0891B2", fontWeight: 700 }}>■</span> Progettazione</span>
          <span><span style={{ color: C.success, fontWeight: 700 }}>■</span> Sviluppo</span>
          <span style={{ marginLeft: "auto" }}>
            {hasDirty ? `${Object.keys(dirty).length} righe con modifiche non salvate` : "Tutti i dati sono sincronizzati"}
          </span>
        </div>
      )}

      {/* ── Modal dettaglio riga (modifica + elimina) ── */}
      {detailRow && (() => {
        const { mevId, r } = detailRow;
        const prog     = progressData[mevId] || {};
        const isSaving = !!saving[mevId];
        const isDirty  = !!dirty[mevId];
        const ALL_FIELDS = [...EDITABLE_FIELDS, ...DETAIL_FIELDS];
        return (
          <div className="ra-overlay" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000,
            display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
            onClick={() => setDetailRow(null)}>
            <div className="ra-detail-modal" role="dialog" aria-modal="true" aria-labelledby="ra-detail-title" tabIndex={-1} ref={detailModalRef} style={{ background: C.surface, borderRadius: 18, boxShadow: "0 8px 40px rgba(0,0,0,0.22)",
              width: "100%", maxWidth: 600, maxHeight: "90vh", overflowY: "auto", padding: "28px 28px 24px" }}
              onClick={e => e.stopPropagation()}>

              {/* Intestazione */}
              <div style={{ marginBottom: 20, borderBottom: `1px solid ${C.border}`, paddingBottom: 16 }}>
                <div style={{ fontSize: 11, color: C.muted, fontWeight: 700,
                  textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: 4 }}>
                  Avanzamento attività
                </div>
                <div id="ra-detail-title" style={{ fontSize: 20, fontWeight: 800, color: C.head }}>
                  {r.goTo} — {r.descrizione || ""}
                </div>
                <div style={{ fontSize: 12, color: C.muted, marginTop: 4, display: "flex", gap: 16 }}>
                  <span>{r.applicativo || ""}</span>
                  {r.stato && <span style={{ ...statoStyle(r.stato), borderRadius: 20, padding: "2px 10px", fontSize: 11, fontWeight: 700 }}>{r.stato}</span>}
                  {r.importoExcel && <span style={{ fontWeight: 600, color: C.text }}>{euro.format(r.importoExcel)}</span>}
                </div>
              </div>

              <section className="ra-section ra-mev-section">
                <div className="ra-section-title"><div><span className="ra-eyebrow">01 / ANAGRAFICA</span><h3>Dati MEV</h3></div><span className="ra-section-badge">Sola lettura</span></div>
                <dl className="ra-mev-grid">
                  {[["GoTo", r.goTo], ["Sistema", r.applicativo], ["PM Poste", r.pmPoste], ["PM CAP", r.pmCap], ["Importo fornitura", r.importoExcel != null ? euro.format(r.importoExcel) : null], ["Mandataria / Mandante", resolveMandataria(r.capgemini, r.iet, rtiRows).join(", ")]].map(([label, value]) => (
                    <div key={label}><dt>{label}</dt><dd>{value || "—"}</dd></div>
                  ))}
                </dl>
              </section>
              {[
                { title: "Avanzamento attività", subtitle: "02 / COMPLETAMENTO", fields: ALL_FIELDS.filter(f => f.type === "percent") },
                { title: "Documenti e aggiornamenti", subtitle: "03 / DOCUMENTAZIONE", fields: EDITABLE_FIELDS.filter(f => f.type !== "percent") },
                { title: "Pianificazione e rilasci", subtitle: "04 / MILESTONE", fields: DETAIL_FIELDS },
              ].map(section => (
                <section className="ra-section ra-edit-section" key={section.title}>
                  <div className="ra-section-title"><div><span className="ra-eyebrow">{section.subtitle}</span><h3>{section.title}</h3></div><span className="ra-section-badge">{isAdminOrSuper ? "Modificabile" : "Sola lettura"}</span></div>
                  <div className="ra-field-grid">
                    {section.fields.map(f => (
                      <div className={`ra-field ${f.type === "text" ? "ra-field-wide" : ""}`} key={f.key}>
                        <label>{f.label}
                          {isAdminOrSuper
                            ? <EditCell label={f.label} value={prog[f.key]} type={f.type} onChange={v => handleFieldChange(mevId, f.key, v)} saving={isSaving} />
                            : <div className="ra-read-value">{prog[f.key] != null && prog[f.key] !== "" ? `${prog[f.key]}${f.type === "percent" ? "%" : ""}` : "—"}</div>}
                        </label>
                        {f.type === "percent" && <ProgressBar value={prog[f.key]} color={f.key === "sviluppo" ? "#059669" : f.key === "progettazione" ? "#0891B2" : C.accent} />}
                      </div>
                    ))}
                  </div>
                </section>
              ))}

              {msg?.type === "err" && <p role="alert" className="ra-error">{msg.text}</p>}
              {/* Azioni */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 24, paddingTop: 16, borderTop: `1px solid ${C.border}` }}>
                {isAdminOrSuper
                  ? <button onClick={() => deleteRow(mevId)} disabled={isSaving}
                      style={{ padding: "9px 18px", background: "transparent", color: C.danger,
                        border: "none", borderRadius: 8, fontWeight: 700, fontSize: 13,
                        cursor: isSaving ? "wait" : "pointer", opacity: isSaving ? 0.6 : 1 }}>
                      🗑 Elimina dati riga
                    </button>
                  : <div />
                }
                <div style={{ display: "flex", gap: 10 }}>
                  <button onClick={() => setDetailRow(null)}
                    style={{ padding: "9px 20px", background: "#F1F5F9", color: C.muted,
                      border: "none", borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
                    Chiudi
                  </button>
                  {isAdminOrSuper && (
                    <button onClick={async () => { if (await saveRow(mevId)) setDetailRow(null); }}
                      disabled={!isDirty || isSaving}
                      style={{ padding: "9px 22px", background: isDirty ? C.accent : "#E2E8F0",
                        color: isDirty ? "#fff" : C.muted, border: "none", borderRadius: 8,
                        fontWeight: 700, fontSize: 13, cursor: isDirty ? "pointer" : "default",
                        opacity: isSaving ? 0.6 : 1 }}>
                      {isSaving ? "Salvataggio…" : "Salva"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Modal preview import ── */}
      {importPreview && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
          onClick={() => setImportPreview(null)}>
          <div style={{ background: C.surface, borderRadius: 18, boxShadow: "0 8px 40px rgba(0,0,0,0.22)",
            width: "100%", maxWidth: 560, maxHeight: "80vh", overflowY: "auto", padding: "28px 28px 24px" }}
            onClick={e => e.stopPropagation()}>

            <h2 style={{ margin: "0 0 6px", fontSize: 17, fontWeight: 800, color: C.head }}>
              Anteprima Import Excel
            </h2>
            <p style={{ margin: "0 0 20px", fontSize: 13, color: C.muted }}>
              {importPreview.allReleases ? "Fogli letti" : "Foglio letto"}: <strong style={{ color: C.accent }}>{importPreview.sheetUsed}</strong> · Controlla i dati prima di applicarli. Le modifiche non vengono salvate automaticamente.
            </p>
            {importPreview.allReleases && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.4px" }}>Foglio per foglio</div>
                <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden", fontSize: 12 }}>
                  {importPreview.perSheet.map(item => (
                    <div key={item.sheet} data-testid="sheet-line" style={{ display: "flex", gap: 10, padding: "7px 12px", borderBottom: `1px solid ${C.border}`, background: C.surface, alignItems: "baseline", flexWrap: "wrap" }}>
                      <strong style={{ minWidth: 150, color: C.accent }}>{item.sheet}</strong>
                      <span style={{ color: C.muted }}>{item.how === "equivalente" ? `per la release «${item.release}»` : "release dell’app"}</span>
                      <span style={{ marginLeft: "auto", color: C.success, fontWeight: 700 }}>{item.matched} {item.matched === 1 ? "riga" : "righe"}</span>
                      {item.unmatched > 0 && <span style={{ color: C.warn, fontWeight: 600 }}>{item.unmatched} non {item.unmatched === 1 ? "trovata" : "trovate"}</span>}
                    </div>
                  ))}
                </div>
                {importPreview.failed.length > 0 && (
                  <p role="alert" style={{ margin: "10px 0 0", padding: "8px 12px", fontSize: 12.5, borderRadius: 8, background: "#fdecec", border: "1px solid #f3b7b7", color: "#9b1c1c" }}>
                    Non ho potuto leggere {importPreview.failed.length === 1 ? "questo foglio" : "questi fogli"}: {importPreview.failed.map(item => `«${item.sheet}» (${item.reason})`).join("; ")}.
                  </p>
                )}
                {importPreview.skipped.length > 0 && (
                  <p role="note" style={{ margin: "10px 0 0", padding: "8px 12px", fontSize: 12.5, borderRadius: 8, background: "#fff7e6", border: "1px solid #f0d9a0", color: "#7a4b00" }}>
                    Non importati, perché non sono una release che l’app conosce: {importPreview.skipped.map(name => `«${name}»`).join(", ")}. Se uno di questi è una release vera, creala con «+ Nuova» (con lo stesso nome) e importa di nuovo.
                  </p>
                )}
              </div>
            )}
            {importPreview.sheetHow && importPreview.sheetHow !== "identico" && importPreview.sheetHow !== "tutte" && importPreview.releaseAsked && (
              <p role="note" style={{ margin: "-10px 0 16px", padding: "8px 12px", fontSize: 12.5, borderRadius: 8, background: "#fff7e6", border: "1px solid #f0d9a0", color: "#7a4b00" }}>
                Il foglio del file si chiama «{importPreview.sheetUsed}» e la release scelta è «{importPreview.releaseAsked}»: li ho considerati la stessa release perché cambia solo la scrittura (punti, trattini o maiuscole). Se non è giusto, annulla e scegli un altro file.
              </p>
            )}

            {/* Riepilogo */}
            <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 120, background: C.successLt, border: `1px solid #86EFAC`,
                borderRadius: 10, padding: "12px 16px" }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: C.success }}>{importPreview.matched.length}</div>
                <div style={{ fontSize: 11, color: C.success, fontWeight: 600, marginTop: 2 }}>Righe abbinate</div>
              </div>
              {importPreview.ambiguous?.length > 0 && (
                <div style={{ flex: 1, minWidth: 120, background: "#FDECEC", border: "1px solid #F3B7B7", borderRadius: 10, padding: "12px 16px" }}>
                  <div style={{ fontSize: 22, fontWeight: 800, color: "#9B1C1C" }}>{importPreview.ambiguous.length}</div>
                  <div style={{ fontSize: 11, color: "#9B1C1C", fontWeight: 600, marginTop: 2 }}>Righe ambigue</div>
                </div>
              )}
              {importPreview.unmatched.length > 0 && (
                <div style={{ flex: 1, minWidth: 120, background: C.warnLt, border: `1px solid #FCD34D`,
                  borderRadius: 10, padding: "12px 16px" }}>
                  <div style={{ fontSize: 22, fontWeight: 800, color: C.warn }}>{importPreview.unmatched.length}</div>
                  <div style={{ fontSize: 11, color: C.warn, fontWeight: 600, marginTop: 2 }}>ID / GoTo non trovati</div>
                </div>
              )}
            </div>

            {/* Lista matched (prime 10) */}
            {importPreview.matched.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 6,
                  textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  Righe da importare {importPreview.matched.length > 10 ? `(prime 10 di ${importPreview.matched.length})` : ""}
                </div>
                <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
                  {importPreview.matched.slice(0, 10).map(({ mevId, idMev, goTo, method, fields, release }) => (
                    <div key={mevId} style={{ display: "flex", alignItems: "flex-start", gap: 8,
                      padding: "8px 12px", borderBottom: `1px solid ${C.border}`,
                      background: C.surface, fontSize: 12 }}>
                      {/* ID MEV */}
                      <span style={{ fontWeight: 700, color: "#16a34a", minWidth: 42, fontSize: 11, flexShrink: 0 }}>
                        #{idMev || mevId}
                      </span>
                      {importPreview.allReleases && <span style={{ fontSize: 10, color: C.muted, minWidth: 64, flexShrink: 0, alignSelf: "center" }}>{release}</span>}
                      {/* GoTo */}
                      {goTo && (
                        <span style={{ fontWeight: 600, color: C.accent, minWidth: 70, fontSize: 11, flexShrink: 0 }}>
                          {goTo}
                        </span>
                      )}
                      {/* Badge metodo */}
                      <span style={{ fontSize: 10, color: "#fff", background:
                        method === "id_mev" ? "#16a34a" :
                        method === "goto" ? C.accent :
                        method?.startsWith("titolo") ? "#7C3AED" : "#0891b2",
                        borderRadius: 4, padding: "1px 6px", whiteSpace: "nowrap", alignSelf: "center", flexShrink: 0 }}>
                        {method === "id_mev" ? "ID MEV" : method === "goto" ? "GoTo" : method?.startsWith("titolo") ? "Titolo" : "Sistemi"}
                      </span>
                      {/* Campi importati */}
                      <span style={{ color: C.muted, fontSize: 11, lineHeight: 1.5 }}>
                        {Object.entries(fields).map(([k, v]) => {
                          const f = EDITABLE_FIELDS.find(ef => ef.key === k);
                          return `${f ? f.label : k}: ${v}`;
                        }).join(" · ")}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Righe ambigue: lo stesso GoTo su piu' Sistemi e nessun dato per scegliere */}
            {importPreview.ambiguous?.length > 0 && (
              <div style={{ marginBottom: 16 }} role="alert">
                <div style={{ fontSize: 12, fontWeight: 700, color: "#9B1C1C", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  Righe che non so a quale MEV assegnare (non vengono importate)
                </div>
                <div style={{ background: "#FDECEC", border: "1px solid #F3B7B7", borderRadius: 8, padding: "10px 14px", fontSize: 12, color: "#7A1C1C", lineHeight: 1.7 }}>
                  {importPreview.ambiguous.slice(0, 12).map((item, i) => (
                    <div key={i} data-testid="ambiguous-line">
                      <strong>{item.label}{item.sheet ? ` (${item.sheet})` : ""}</strong>
                      {item.system ? ` · sistema «${item.system}» nel file` : " · nel file non c’è il sistema"}
                      {" — "}{item.reason === "sistema-non-trovato" ? "nessuna MEV con quel GoTo ha quel sistema" : item.reason === "titolo-ripetuto" ? "più MEV con lo stesso titolo" : "lo stesso GoTo è su più MEV"}: {item.candidates.join(", ")}
                    </div>
                  ))}
                  {importPreview.ambiguous.length > 12 && <div>… e altre {importPreview.ambiguous.length - 12}</div>}
                  <div style={{ marginTop: 6, color: "#5d718a" }}>Per importarle aggiungi al file la colonna «ID_MEV» (o «Sistemi» con il nome del sistema, come in app) su queste righe.</div>
                </div>
              </div>
            )}

            {/* Lista unmatched */}
            {importPreview.unmatched.length > 0 && (
              <div style={{ marginBottom: 20 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: C.warn, marginBottom: 6,
                  textTransform: "uppercase", letterSpacing: "0.4px" }}>
                 GoTo / ID non trovati nel dataset MEV (verranno ignorati)
                </div>
                <div style={{ background: C.warnLt, border: `1px solid #FCD34D`, borderRadius: 8,
                  padding: "10px 14px", fontSize: 12, color: C.warn, lineHeight: 1.8 }}>
                  {importPreview.unmatched.slice(0, 20).join(", ")}
                  {importPreview.unmatched.length > 20 && ` … e altri ${importPreview.unmatched.length - 20}`}
                </div>
              </div>
            )}

            {/* Azioni */}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button onClick={() => setImportPreview(null)}
                style={{ padding: "10px 20px", background: "#F1F5F9", color: C.muted,
                  border: "none", borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
                Annulla
              </button>
              <button onClick={applyImport} disabled={importPreview.matched.length === 0}
                style={{ padding: "10px 24px", background: importPreview.matched.length > 0 ? C.success : "#E2E8F0",
                  color: importPreview.matched.length > 0 ? "#fff" : C.muted,
                  border: "none", borderRadius: 8, fontWeight: 700, fontSize: 13,
                  cursor: importPreview.matched.length > 0 ? "pointer" : "default" }}>
                Applica {importPreview.matched.length} righe
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal conferma Elimina dati ── */}
      {showConfirmDelete && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 1000,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
          onClick={() => !deleting && setShowConfirmDelete(false)}>
          <div style={{ background: "#fff", borderRadius: 16, padding: "28px 32px", maxWidth: 440, width: "100%",
            boxShadow: "0 8px 40px rgba(0,0,0,0.2)" }}
            onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 32, marginBottom: 12, textAlign: "center" }}>⚠️</div>
            <h3 style={{ margin: "0 0 10px", fontSize: 17, fontWeight: 800, color: C.danger, textAlign: "center" }}>
              {selectedRelease === "__ALL__"
                ? "Elimina tutti i dati avanzamenti"
                : `Elimina dati release "${selectedRelease}"`}
            </h3>
            <p style={{ margin: "0 0 24px", fontSize: 13, color: C.muted, textAlign: "center", lineHeight: 1.6 }}>
              {selectedRelease === "__ALL__"
                ? <>Questa operazione elimina <strong>tutti</strong> i dati di avanzamento per <strong>tutte le release</strong>.</>
                : <>Questa operazione elimina i dati di avanzamento importati per la release <strong>{selectedRelease}</strong>.</>}
              <br />L&apos;azione è <strong>irreversibile</strong>.
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
              <button onClick={() => setShowConfirmDelete(false)} disabled={deleting}
                style={{ padding: "10px 24px", background: "#F1F5F9", color: C.muted,
                  border: "none", borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
                Annulla
              </button>
              <button onClick={handleDeleteAll} disabled={deleting}
                style={{ padding: "10px 24px", background: C.danger, color: "#fff",
                  border: "none", borderRadius: 8, fontWeight: 700, fontSize: 13,
                  cursor: deleting ? "wait" : "pointer", opacity: deleting ? 0.7 : 1 }}>
                {deleting ? "Eliminazione…" : "Sì, elimina tutto"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal conferma Elimina release dal calendario ── */}
      {confirmDeleteRelease && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 1001,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
          onClick={() => !deletingRelease && setConfirmDeleteRelease(null)}>
          <div style={{ background: "#fff", borderRadius: 16, padding: "28px 32px", maxWidth: 420, width: "100%",
            boxShadow: "0 8px 40px rgba(0,0,0,0.2)" }}
            onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 32, marginBottom: 12, textAlign: "center" }}>🗑</div>
            <h3 style={{ margin: "0 0 10px", fontSize: 17, fontWeight: 800, color: C.danger, textAlign: "center" }}>
              Elimina release dal calendario
            </h3>
            <p style={{ margin: "0 0 24px", fontSize: 13, color: C.muted, textAlign: "center", lineHeight: 1.6 }}>
              La release <strong>{confirmDeleteRelease.name}</strong> verrà rimossa dal calendario.<br />
              I dati di avanzamento associati <strong>non</strong> vengono eliminati.
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
              <button onClick={() => setConfirmDeleteRelease(null)} disabled={deletingRelease}
                style={{ padding: "10px 24px", background: "#F1F5F9", color: C.muted,
                  border: "none", borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
                Annulla
              </button>
              <button onClick={handleDeleteRelease} disabled={deletingRelease}
                style={{ padding: "10px 24px", background: C.danger, color: "#fff",
                  border: "none", borderRadius: 8, fontWeight: 700, fontSize: 13,
                  cursor: deletingRelease ? "wait" : "pointer", opacity: deletingRelease ? 0.7 : 1 }}>
                {deletingRelease ? "Eliminazione…" : "Sì, elimina"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
