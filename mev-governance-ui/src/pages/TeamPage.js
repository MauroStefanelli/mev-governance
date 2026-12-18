import React, { useEffect, useState, useCallback } from "react";
import { fmtItIT } from '../utils';
import * as XLSX from "xlsx";
import { readTeamTable, readWorkbook, listTables, TEAM_TABLE } from "../team/teamImport";
import { readCostSheet, detectKind, COST_SHEET } from "../team/teamCostImport";
import ColumnFilter from "../team/ColumnFilter";
import { TABLE_COLUMNS, FILTER_COLUMNS, cellText, filterRows, hasFilters, optionsFor, nextSort, sortRows, downloadTeamExcel } from "../team/teamTable";
import { EffortSummary, MemberEfforts } from "../team/EffortSummary";
import AbsencesPanel from "../team/AbsencesPanel";
import TeamAccessSection from "../team/TeamAccessSection";
import { getTeam, createTeamMember, updateTeamMember, deleteTeamMember, importTeam, importTeamCost, getTeamEfforts, getStaffStatus } from "../services/mevService";
import HelpHint from "../configuratore/HelpHint";
import { HELP } from "../configuratore/helpTopics";
import { FileGuides } from "../components/FileGuide";
import StaffPicker from "../team/StaffPicker";
import StaffDirectoryDialog from "../team/StaffDirectoryDialog";

// ── Helpers ────────────────────────────────────────────────────────────────────
const fmtEuro = (v) => {
  const n = Number(v);
  if (v === null || v === undefined || v === "") return "—";
  return `€ ${fmtItIT(n, 2)}`;
};
const fmtDate = (v) => {
  if (!v) return "";
  try { return new Date(v).toLocaleDateString("it-IT"); } catch { return v; }
};
const parseDate = (v) => {
  if (!v) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (/^\d{5,}$/.test(s)) {
    const d = XLSX.SSF.parse_date_code(Number(s));
    if (d) return `${d.y}-${String(d.m).padStart(2,"0")}-${String(d.d).padStart(2,"0")}`;
  }
  const it = s.match(new RegExp('^(\\d{1,2})[\\/\\-](\\d{1,2})[\\/\\-](\\d{4})$'));
  if (it) return `${it[3]}-${it[2].padStart(2,"0")}-${it[1].padStart(2,"0")}`;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
};
const isAttiva = (r) => {
  if (!r.dataUscita) return true;
  const today = new Date(); today.setHours(0,0,0,0);
  return new Date(r.dataUscita) >= today;
};
const costoEffettivo = (r) => (Number(r.cor) || 0) * (Number(r.percImpegno) || 100) / 100;

// «FAGOTTI MARCO» -> «Fagotti Marco»; «D'ANGELO SERENA» -> «D'Angelo Serena»; «DE VIVO ALFONSO» -> «De Vivo Alfonso». Il file BCS scrive i nomi tutti in maiuscolo, il Team in minuscolo con l'iniziale.
export const PERN_KEY = "Matricola (PERN)";
export const titleCase = (value) => String(value || "").toLowerCase().replace(/(^|[\s'\u2019-])(\p{L})/gu, (all, sep, ch) => sep + ch.toUpperCase());

// ── Dati colonne ───────────────────────────────────────────────────────────────
const EMPTY_FORM = {
  risorsa: "", ambito: "", specialita: "", posteApplication: "",
  note: "", risorsaGrade: "", grade: "", cdc: "", practice: "",
  adrc: "", cor: "", percImpegno: 100, corpId: "", email: "",
  dataIngresso: "", dataUscita: "",
};
// Tutti i campi per il modale di edit/creazione
const ALL_FORM_COLS = [
  { key: "risorsa",          label: "Risorsa",           required: true },
  { key: "ambito",           label: "Ambito" },
  { key: "specialita",       label: "Specialità" },
  { key: "posteApplication", label: "Poste Application" },
  { key: "risorsaGrade",     label: "Risorse GRADE" },
  { key: "grade",            label: "GRADE" },
  { key: "cdc",              label: "CDC" },
  { key: "practice",         label: "Practice" },
  { key: "adrc",             label: "ADRC (€)",          euro: true },
  { key: "cor",              label: "COR (€)",           euro: true },
  { key: "percImpegno",      label: "% Impegno",         perc: true },
  { key: "corpId",           label: "Corp ID" },
  { key: "email",            label: "E-mail",            mail: true },
  { key: "dataIngresso",     label: "Data Ingresso",     date: true },
  { key: "dataUscita",       label: "Data Uscita",       date: true },
  { key: "note",             label: "Note" },
];


// ── Sotto-componenti UI ────────────────────────────────────────────────────────
const KpiCard = ({ label, value, sub, color, bg, icon }) => (
  <div style={{
    background: bg, borderRadius: "14px", padding: "18px 24px",
    minWidth: "210px", flex: "1", maxWidth: "280px",
    boxShadow: "0 2px 8px rgba(0,0,0,0.07)",
    display: "flex", alignItems: "center", gap: "16px",
  }}>
    <div style={{ fontSize: "28px", opacity: 0.85 }}>{icon}</div>
    <div>
      <div style={{ fontSize: "11px", fontWeight: 700, color, textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: "4px" }}>{label}</div>
      <div style={{ fontSize: "24px", fontWeight: 800, color, lineHeight: 1 }}>{value}</div>
      {sub && <div style={{ fontSize: "11px", color, opacity: 0.7, marginTop: "3px" }}>{sub}</div>}
    </div>
  </div>
);

function Badge({ children, color = "#6b7280", bg = "#f3f4f6" }) {
  return (
    <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: "10px", fontSize: "11px", fontWeight: 600, color, background: bg, whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

// ── Dati dettaglio Risorsa: le colonne del file Excel che l'app non ha come campi (Condivisione, Certificazioni, Serial Number, Sede, Telelavoro...). Tutte modificabili e salvate con la scheda. ──
function DetailData({ extra, onChange }) {
  const entries = Object.entries(extra && typeof extra === "object" ? extra : {});
  if (!entries.length) return null;
  return (
    <section aria-labelledby="detail-title" style={{ marginTop: "18px", border: "1px solid #e5e7eb", borderRadius: "10px", padding: "12px 14px", background: "#fafafa" }}>
      <h4 id="detail-title" style={{ margin: "0 0 10px", fontSize: "12px", fontWeight: 800, color: "#475569", textTransform: "uppercase", letterSpacing: "0.5px" }}>Dati dettaglio Risorsa ({entries.length})</h4>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 12px" }}>
        {entries.map(([key, value], index) => {
          const id = `detail-${index}`;
          return (
            <div key={key} style={{ width: "calc(33% - 9px)", minWidth: "160px" }}>
              <label htmlFor={id} style={{ display: "block", fontSize: "10px", fontWeight: 700, color: "#6b7280", marginBottom: "4px", textTransform: "uppercase", letterSpacing: "0.5px", overflowWrap: "anywhere" }}>{key}</label>
              <input id={id} value={value ?? ""} maxLength={500} onChange={e => onChange(key, e.target.value)} style={inputSt()} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ── Modale add/edit ────────────────────────────────────────────────────────────
function MemberModal({ initial, onClose, onSave, onDelete, canGrantAccess, onUnauthorized, onCreatedAndOpen, efforts, staffLoaded, onOpenDirectory }) {
  const [form, setForm] = useState(() => initial ? {
    ...EMPTY_FORM, ...initial,
    adrc: initial.adrc != null ? String(Number(initial.adrc).toFixed(2)).replace(".", ",") : "",
    cor:  initial.cor  != null ? String(Number(initial.cor).toFixed(2)).replace(".", ",")  : "",
    percImpegno: initial.percImpegno ?? 100,
    dataIngresso: initial.dataIngresso ? String(initial.dataIngresso).slice(0,10) : "",
    dataUscita:   initial.dataUscita   ? String(initial.dataUscita).slice(0,10)   : "",
  } : { ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));
  // Una persona scelta dall'anagrafica aziendale compila GRADE, CDC, Practice, ADRC e COR (e il nome e l'e-mail se la scheda li ha vuoti). La matricola (PERN) si salva in «Dati dettaglio Risorsa», NON nel Corp ID: il Corp ID e' il codice di accesso (per esempio MSTEFANE) e il file BCS non lo contiene. Tutto resta modificabile prima di salvare.
  const [picked, setPicked] = useState(null);
  const money = v => (v != null ? String(Number(v).toFixed(2)).replace(".", ",") : "");
  const pickPerson = (p) => {
    setForm(f => ({ ...f, risorsa: f.risorsa.trim() ? f.risorsa : titleCase(p.name), grade: p.grade || f.grade, risorsaGrade: p.grade ? `${p.name} (${p.grade})` : f.risorsaGrade, cdc: p.cdc || f.cdc, practice: p.practice || f.practice,
      adrc: p.adrc != null ? money(p.adrc) : f.adrc, cor: p.cor != null ? money(p.cor) : f.cor, email: f.email?.trim() ? f.email : (p.email ? p.email.toLowerCase() : f.email), extra: { ...(f.extra || {}), [PERN_KEY]: String(p.pern) } }));
    setPicked(p);
  };

  const handleSave = async () => {
    if (!form.risorsa.trim()) { alert("Risorsa obbligatoria"); return; }
    setSaving(true);
    const payload = {
      ...form,
      adrc: form.adrc !== "" && form.adrc !== null ? Number(String(form.adrc).replace(",",".")) : null,
      cor:  form.cor  !== "" && form.cor  !== null ? Number(String(form.cor).replace(",","."))  : null,
      percImpegno: Number(form.percImpegno) || 100,
      dataIngresso: form.dataIngresso || null,
      dataUscita:   form.dataUscita   || null,
    };
    try {
      const saved = await onSave(payload);
      // Un membro NUOVO: la scheda resta aperta sul membro appena creato, cosi' si puo' subito dargli l'accesso all'app
      if (!initial && canGrantAccess && saved?.id) { onCreatedAndOpen?.(saved); return; }
      onClose();
    }
    catch (e) { alert(`Errore: ${e.message}`); }
    finally { setSaving(false); }
  };

  const Field = ({ col }) => (
    <div style={{ width: col.key === "note" ? "100%" : "calc(33% - 9px)", minWidth: "140px", marginBottom: "2px" }}>
      <label style={{ display: "block", fontSize: "10px", fontWeight: 700, color: "#6b7280", marginBottom: "4px", textTransform: "uppercase", letterSpacing: "0.5px" }}>
        {col.label}{col.required && <span style={{ color: "#ef4444" }}> *</span>}
      </label>
      {col.key === "note" ? (
        <textarea value={form[col.key] ?? ""} onChange={e => set(col.key, e.target.value)} rows={2}
          style={inputSt()} />
      ) : col.date ? (
        <input type="date" value={form[col.key] ?? ""} onChange={e => set(col.key, e.target.value)} style={inputSt()} />
      ) : col.euro ? (
        <div style={{ display: "flex", alignItems: "center", border: "1px solid #e5e7eb", borderRadius: "8px", overflow: "hidden", background: "#fafafa" }}>
          <input type="text" inputMode="decimal" value={form[col.key] ?? ""} onChange={e => set(col.key, e.target.value)}
            placeholder="0.00"
            style={{ flex: 1, padding: "8px 10px", border: "none", fontSize: "13px", textAlign: "right", background: "transparent", outline: "none" }} />
          <span style={{ padding: "0 10px", color: "#9ca3af", fontSize: "13px", fontWeight: 600 }}>€</span>
        </div>
      ) : col.perc ? (
        <div style={{ display: "flex", alignItems: "center", border: "1px solid #e5e7eb", borderRadius: "8px", overflow: "hidden", background: "#fafafa" }}>
          <input type="text" inputMode="decimal" value={form[col.key] ?? 100} onChange={e => set(col.key, e.target.value)}
            placeholder="100"
            style={{ flex: 1, padding: "8px 10px", border: "none", fontSize: "13px", textAlign: "right", background: "transparent", outline: "none" }} />
          <span style={{ padding: "0 10px", color: "#9ca3af", fontSize: "13px", fontWeight: 600 }}>%</span>
        </div>
      ) : (
        <input value={form[col.key] ?? ""} onChange={e => set(col.key, e.target.value)} style={inputSt()} />
      )}
    </div>
  );

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(2px)" }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ background: "#fff", borderRadius: "16px", padding: "28px 32px", width: "min(760px, 96vw)", maxHeight: "92vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "18px", fontWeight: 800, color: "#0f172a" }}>{initial ? "Modifica membro" : "Nuovo membro"}</h3>
            <p style={{ margin: "2px 0 0", fontSize: "13px", color: "#94a3b8" }}>{initial ? "Aggiorna i dati della risorsa" : "Aggiungi una nuova risorsa al team"}</p>
          </div>
          <button onClick={onClose} aria-label="Chiudi" title="Chiudi" style={{ background: "#f1f5f9", border: "none", borderRadius: "8px", width: "32px", height: "32px", fontSize: "18px", cursor: "pointer", color: "#64748b", display: "flex", alignItems: "center", justifyContent: "center" }}>×</button>
        </div>
        {canGrantAccess && <StaffPicker loaded={staffLoaded} onPick={pickPerson} onUnauthorized={onUnauthorized} onOpenDirectory={onOpenDirectory} />}
        {picked && <p role="status" style={{ margin: "-6px 0 12px", fontSize: "12px", color: "#166534", background: "#e6f6ec", border: "1px solid #b7e0c6", borderRadius: "8px", padding: "6px 10px" }}>Compilato da <b>{picked.name}</b> (matricola {picked.pern}): controlla i valori e salva.</p>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
          {ALL_FORM_COLS.map(col => <Field key={col.key} col={col} />)}
        </div>
        {initial && <MemberEfforts member={initial} efforts={efforts} />}
        <DetailData extra={form.extra} onChange={(key, value) => setForm(p => ({ ...p, extra: { ...(p.extra || {}), [key]: value } }))} />
        {canGrantAccess && <TeamAccessSection member={initial ? { id: initial.id, email: initial.email } : null} onUnauthorized={onUnauthorized} />}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", marginTop: "24px", paddingTop: "20px", borderTop: "1px solid #f1f5f9" }}>
          <div>
            {initial && onDelete && (
              <button onClick={() => onDelete(initial)} style={{ padding: "9px 18px", borderRadius: "8px", border: "none", background: "#fee2e2", fontSize: "13px", fontWeight: 700, cursor: "pointer", color: "#dc2626" }}>
                🗑 Elimina
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: "10px" }}>
            <button onClick={onClose} style={{ padding: "9px 20px", borderRadius: "8px", border: "1px solid #e2e8f0", background: "#fff", fontSize: "13px", fontWeight: 600, cursor: "pointer", color: "#64748b" }}>Annulla</button>
            <button onClick={handleSave} disabled={saving} style={{ padding: "9px 24px", borderRadius: "8px", border: "none", background: saving ? "#93c5fd" : "#2563eb", fontSize: "13px", fontWeight: 700, cursor: "pointer", color: "white" }}>
              {saving ? "Salvataggio…" : "Salva"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const inputSt = () => ({ width: "100%", padding: "8px 10px", border: "1px solid #e5e7eb", borderRadius: "8px", fontSize: "13px", boxSizing: "border-box", background: "#fafafa", outline: "none" });

// ── Tabella risorse: attivi e destaffati insieme; intestazioni ordinabili e filtri a selezione su sei colonne ──
function TeamTable({ rows, allRows, sort, filters, onSort, onFilter, onEdit, isActive }) {
  const filterable = new Set(FILTER_COLUMNS.map(c => c.key));
  const sortMark = (key) => (sort?.key === key ? (sort.dir === "asc" ? " ▲" : " ▼") : "");
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "auto" }} aria-label="Risorse del team">
        <thead>
          <tr>
            <th style={thSt()}>#</th>
            {TABLE_COLUMNS.map(c => (
              <th key={c.key} style={{ ...thSt(), minWidth: c.minW }} aria-sort={sort?.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : (filterable.has(c.key) ? "none" : undefined)}>
                {filterable.has(c.key)
                  ? <button type="button" onClick={() => onSort(c.key)} title={`Ordina per ${c.label}`} style={{ all: "unset", cursor: "pointer", font: "inherit", textTransform: "inherit", letterSpacing: "inherit", color: sort?.key === c.key ? "#1d4ed8" : "inherit" }}>{c.label}{sortMark(c.key)}</button>
                  : c.label}
              </th>
            ))}
          </tr>
          <tr>
            <th style={{ ...thSt(), top: 33, padding: "4px 6px" }} />
            {TABLE_COLUMNS.map(c => (
              <th key={c.key} style={{ ...thSt(), top: 33, padding: "4px 6px", background: "#fff", textTransform: "none", fontWeight: 400 }}>
                {filterable.has(c.key) && <ColumnFilter ariaLabel={c.label} placeholder="Tutti" options={optionsFor(allRows, filters, c.key)} selected={filters[c.key] || []} onChange={values => onFilter(c.key, values)} />}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={TABLE_COLUMNS.length + 1} style={{ textAlign: "center", padding: "40px", color: "#94a3b8", fontSize: "14px" }}>Nessuna risorsa</td></tr>}
          {rows.map((r, idx) => {
            const active = isActive(r);
            return (
              <tr key={r.id}
                onClick={() => onEdit(r)}
                aria-label={active ? undefined : `${r.risorsa} (destaffato)`}
                style={{ opacity: active ? 1 : 0.65, background: idx % 2 === 0 ? "#fff" : "#f8fafc", cursor: "pointer" }}
                onMouseEnter={e => e.currentTarget.style.background = "#eff6ff"}
                onMouseLeave={e => e.currentTarget.style.background = idx % 2 === 0 ? "#fff" : "#f8fafc"}>
                <td style={{ ...tdSt(), color: "#cbd5e1", fontSize: "11px", textAlign: "center" }}>{idx + 1}</td>
                {TABLE_COLUMNS.map(c => (
                  <td key={c.key} style={{ ...tdSt(), overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {c.euro
                      ? <span style={{ fontWeight: 600, color: "#0ea5e9" }}>{fmtEuro(r[c.key])}</span>
                      : c.perc
                        ? <Badge color={Number(r[c.key]) < 100 ? "#d97706" : "#16a34a"} bg={Number(r[c.key]) < 100 ? "#fef3c7" : "#dcfce7"}>{Number(r[c.key]) || 100}%</Badge>
                        : c.type === "date"
                          ? <span style={{ color: "#64748b", fontSize: "12px" }}>{fmtDate(r[c.key])}</span>
                          : <span>{r[c.key] ?? ""}</span>}
                    {c.key === "risorsa" && !active && <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 700, color: "#64748b", background: "#f1f5f9", borderRadius: 6, padding: "1px 6px" }}>destaffato</span>}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const thSt = () => ({ padding: "10px 10px", textAlign: "left", fontWeight: 700, fontSize: "11px", color: "#64748b", whiteSpace: "nowrap", borderBottom: "2px solid #e2e8f0", background: "#f8fafc", position: "sticky", top: 0, zIndex: 2, textTransform: "uppercase", letterSpacing: "0.4px" });
const tdSt = () => ({ padding: "9px 10px", fontSize: "13px", color: "#1e293b", borderBottom: "1px solid #f1f5f9", verticalAlign: "middle" });

// ── Pagina principale ──────────────────────────────────────────────────────────
export default function TeamPage({ onUnauthorized, ambienteId, role, roles }) {
  // Admin e SuperAdmin: anagrafica «Risorse» (costi, grade, e-mail...), creazione degli accessi, gestione dei membri. Gli altri vedono soltanto «Gestione Presenze». Il server ricontrolla tutto.
  // Stesso criterio di App.js e della Home: contano i ruoli del contratto attivo (se non ci sono, il ruolo dell'account)
  const myRoles = Array.isArray(roles) && roles.length > 0 ? roles : (role ? [role] : []);
  const isTeamAdmin = myRoles.some(r => r === "Admin" || r === "SuperAdmin");
  const [rows, setRows]               = useState([]);
  const [loading, setLoading]         = useState(true);
  const [search, setSearch]           = useState("");
  const [modal, setModal]             = useState(null);
  // L'anagrafica aziendale (file BCS): c'e' un elenco caricato? Solo Admin e SuperAdmin la vedono. «staffOpen» apre la finestra per caricarla o aggiornare le risorse.
  const [staff, setStaff]             = useState({ loaded: false, people: 0 });
  const [staffOpen, setStaffOpen]     = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [importing, setImporting]     = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [importNotes, setImportNotes] = useState([]);     // avvisi dell'ultimo import (celle in errore, righe saltate...)
  const [efforts, setEfforts] = useState([]);             // giornate per risorsa e mese (dal foglio «Costo Team»)
  // Le risorse destaffate (con una «Data Uscita» già passata) si mostrano o si nascondono con il tasto nella barra; la scelta resta per la prossima volta
  const [showDestaffati, setShowDestaffatiState] = useState(() => localStorage.getItem("team_showDestaffati") === "1");
  const setShowDestaffati = (fn) => setShowDestaffatiState(prev => { const next = typeof fn === "function" ? fn(prev) : fn; localStorage.setItem("team_showDestaffati", next ? "1" : "0"); return next; });
  // «Risorse» (anagrafica con costi, grade, CDC, e-mail) e' solo di Admin e SuperAdmin; gli altri vedono soltanto «Gestione Presenze»
  const [tab, setTabState] = useState(() => isTeamAdmin ? "anagrafica" : "ferie");
  const activeTab = isTeamAdmin ? tab : "ferie";
  const setTab = setTabState;
  const [giorniAnno, setGiorniAnnoState] = useState(() => {
    const saved = localStorage.getItem("team_giorniAnno");
    return saved ? Number(saved) : 232;
  });
  const setGiorniAnno = (v) => { setGiorniAnnoState(v); localStorage.setItem("team_giorniAnno", v); };

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);       // «quiet»: aggiorna le risorse senza far sparire la pagina (il calendario resta com'e')
    try { setRows(await getTeam()); }
    catch (e) { if (e.message === "401") onUnauthorized?.(); }
    finally { if (!quiet) setLoading(false); }
  }, [ambienteId]); // eslint-disable-line
  // Le giornate per mese: solo Admin e SuperAdmin le ricevono. Un errore qui non blocca la pagina.
  const loadEfforts = useCallback(async () => {
    if (!isTeamAdmin) { setEfforts([]); return; }
    try { setEfforts(await getTeamEfforts()); } catch (e) { if (e.message === "401") onUnauthorized?.(); setEfforts([]); }
  }, [ambienteId, isTeamAdmin]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadEfforts(); }, [loadEfforts]);
  const loadStaff = useCallback(async () => {
    if (!isTeamAdmin) { setStaff({ loaded: false, people: 0 }); return; }
    try { setStaff(await getStaffStatus()); } catch (e) { if (e.message === "401") onUnauthorized?.(); setStaff({ loaded: false, people: 0 }); }
  }, [ambienteId, isTeamAdmin]); // eslint-disable-line
  useEffect(() => { loadStaff(); }, [loadStaff]);

  // ── Filtro e split ─────────────────────────────────────────────────────────
  const q = search.trim().toLowerCase();
  const filtered = rows.filter(r => !q || TABLE_COLUMNS.some(c => cellText(r, c.key).toLowerCase().includes(q)));
  const attivi      = filtered.filter(isAttiva);
  const destaffati  = filtered.filter(r => !isAttiva(r));
  // Una sola tabella: gli attivi sempre, i destaffati solo dopo «Mostra destaffati». I filtri a selezione e l'ordinamento valgono su quello che c'e' nella tabella.
  const [filters, setFilters] = useState({});
  const [sort, setSort] = useState(null);
  const inTable = showDestaffati ? filtered : attivi;
  const visibleRows = sortRows(filterRows(inTable, filters), sort);
  const setFilter = (key, values) => setFilters(prev => ({ ...prev, [key]: values }));
  const resetFilters = () => { setFilters({}); setSort(null); };

  // ── KPI (solo attivi nella ricerca corrente) ───────────────────────────────
  const costoGiorno = attivi.reduce((s, r) => s + costoEffettivo(r), 0);
  const costoMese   = costoGiorno * 20;
  const costoAnno   = costoGiorno * (Number(giorniAnno) || 232);

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleSave = async (form) => {
    if (modal.mode === "create") {
      const created = await createTeamMember(form);
      setRows(prev => [...prev, created].sort((a, b) => a.risorsa.localeCompare(b.risorsa)));
      return created;
    }
    const updated = await updateTeamMember(modal.row.id, form);
    setRows(prev => prev.map(r => r.id === modal.row.id ? updated : r));
  };

  const handleDelete = async (row) => {
    try { await deleteTeamMember(row.id); setRows(prev => prev.filter(r => r.id !== row.id)); }
    catch (e) { alert(`Errore: ${e.message}`); }
    setConfirmDelete(null);
  };

  // Import: si legge SOLO la tabella Excel «TEAM_LAVORO» e se ne importano tutte le colonne (le non note all'app restano in «Altri dati» della scheda).
  const handleExport = () => {
    try { downloadTeamExcel(visibleRows, { filters, search, includeDestaffati: showDestaffati, efforts }); }
    catch (e) { alert(`Errore export: ${e.message}`); }
  };

  // Anagrafica: la tabella TEAM_LAVORO sostituisce l'elenco delle risorse
  const importAnagrafica = async (wb) => {
    const result = readTeamTable(wb, parseDate);
    if (result.error) { alert(result.error); return; }
    if (!result.rows.length) { alert(`La tabella «${TEAM_TABLE}» non ha nessuna riga con il nome della risorsa.`); return; }
    if (result.badDates.length) {
      const list = result.badDates.slice(0, 8).map(d => `• ${d.name}: «${d.header}» = «${d.text}»`).join("\n");
      if (!window.confirm(`Alcune date non sono leggibili e resteranno vuote (se è una «Data Uscita», la risorsa risulterà attiva):\n${list}${result.badDates.length > 8 ? `\n…e altre ${result.badDates.length - 8}` : ""}\n\nImporto comunque?`)) return;
    }
    const saved = await importTeam(result.rows);
    setImportResult(`Importati ${saved.imported} membri dalla tabella ${result.table.name} (${result.columns} colonne${result.skipped ? `, ${result.skipped} righe senza nome ignorate` : ""})`);
    await load();
  };

  // Costo del team: il foglio «Costo Team» aggiorna risorse (ambito, grade, COR) e giornate per mese, senza togliere nessuno
  const importCost = async (wb) => {
    const result = readCostSheet(wb);
    if (result.error) { alert(result.error); return; }
    const saved = await importTeamCost(result.rows);
    const notes = [...(result.warnings || []), ...(saved.warnings || [])];
    setImportResult(`Costo Team: ${saved.created} nuove risorse, ${saved.updated} aggiornate, ${saved.effortsAdded + saved.effortsUpdated} mesi di giornate salvati (${result.months[0].slice(0, 7)} → ${result.months.at(-1).slice(0, 7)}), ${result.blocks.length} ambiti${saved.entryDatesSet > 0 ? ` · ${saved.entryDatesSet} Data Ingresso ${saved.entryDatesSet === 1 ? "ricavata" : "ricavate"} dal primo giorno di lavoro` : ""}${notes.length ? ` · ${notes.length} avvisi` : ""}`);
    if (notes.length) { setImportNotes(notes); }
    await load(); await loadEfforts();
  };

  const handleImport = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    e.target.value = ""; setImporting(true); setImportResult(null); setImportNotes([]);
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const wb = readWorkbook(ev.target.result);
        // Un solo tasto: dal contenuto del file capisce se e' l'anagrafica («TEAM_LAVORO») o il costo del team («Costo Team»)
        const { kind } = detectKind(wb, listTables, TEAM_TABLE);
        if (kind === "none") {
          const found = listTables(wb).map(t => t.name).filter(Boolean);
          alert(`Questo file non è uno dei due che so importare.\n\n• Anagrafica: nel file non c'è la tabella «${TEAM_TABLE}» (serve una tabella Excel con quel nome${found.length ? `; le tabelle presenti sono: ${found.join(", ")}` : "; il file non contiene nessuna tabella Excel"}).\n• Costo del team: serve un foglio chiamato «${COST_SHEET}».\n\nFogli presenti: ${(wb.SheetNames || []).join(", ") || "nessuno"}.`);
          return;
        }
        if (kind === "both" && !window.confirm(`Il file contiene sia la tabella ${TEAM_TABLE} sia il foglio «${COST_SHEET}».\n\nOK = importa il costo del team (aggiorna senza togliere nessuno)\nAnnulla = importa l'anagrafica ${TEAM_TABLE} (sostituisce l'elenco)`)) { await importAnagrafica(wb); return; }
        if (kind === "team") { await importAnagrafica(wb); return; }
        await importCost(wb);
      } catch (err) { alert(`Errore importazione: ${err.message}`); }
      finally { setImporting(false); }
    };
    reader.readAsArrayBuffer(file);
  };

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "300px", flexDirection: "column", gap: "12px" }}>
      <div style={{ width: "36px", height: "36px", border: "3px solid #e2e8f0", borderTop: "3px solid #2563eb", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
      <span style={{ color: "#94a3b8", fontSize: "14px" }}>Caricamento team…</span>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );

  return (
    <div style={{ padding: "24px 28px", maxWidth: "1700px", margin: "0 auto", fontFamily: "system-ui, -apple-system, sans-serif" }}>

      {/* ── Page header ── */}
      <div style={{ marginBottom: "24px" }}>
        <h1 style={{ margin: 0, fontSize: "26px", fontWeight: 800, color: "#0f172a", letterSpacing: "-0.5px", display: "flex", alignItems: "center", gap: 8 }}>{isTeamAdmin ? "Gestione Team" : "Gestione Presenze"}<HelpHint topic={isTeamAdmin ? HELP.team : HELP.teamMember} label={isTeamAdmin ? "Gestione Team" : "Gestione Presenze"} /></h1>
        {isTeamAdmin
          ? <p style={{ margin: "4px 0 0", fontSize: "14px", color: "#94a3b8" }}>{rows.length} risorse totali · {attivi.length} attive · {destaffati.length} destaffate</p>
          : <p style={{ margin: "4px 0 0", fontSize: "14px", color: "#94a3b8" }}>Il calendario delle presenze del team.</p>}
      </div>

      {isTeamAdmin && <div className="abs-tabs" role="tablist" aria-label="Sezioni del Team">
        <button type="button" role="tab" id="team-tab-anagrafica" aria-selected={tab === "anagrafica"} aria-controls="team-panel-anagrafica" className="abs-tab" onClick={() => setTab("anagrafica")}>Risorse</button>
        <button type="button" role="tab" id="team-tab-ferie" aria-selected={tab === "ferie"} aria-controls="team-panel-ferie" className="abs-tab" onClick={() => setTab("ferie")}>Gestione Presenze</button>
      </div>}
      {activeTab === "ferie" && <div role="tabpanel" id="team-panel-ferie" aria-labelledby={isTeamAdmin ? "team-tab-ferie" : undefined} aria-label={isTeamAdmin ? undefined : "Gestione Presenze"}>
        <AbsencesPanel ambienteId={ambienteId} members={rows.filter(isAttiva)} onUnauthorized={onUnauthorized} onMembersChanged={() => load(true)} />
      </div>}
      {isTeamAdmin && <div role="tabpanel" id="team-panel-anagrafica" aria-labelledby="team-tab-anagrafica" hidden={activeTab !== "anagrafica"}>

      {/* ── KPI ── */}
      <div style={{ display: "flex", gap: "16px", marginBottom: "28px", flexWrap: "wrap" }}>
        <KpiCard label="Costo al giorno" value={fmtEuro(costoGiorno)} sub={`${attivi.length} risorse attive${q ? " (filtrate)" : ""}`} color="#2563eb" bg="linear-gradient(135deg,#eff6ff,#dbeafe)" icon="💼" />
        <KpiCard label="Costo al mese" value={fmtEuro(costoMese)} sub="× 20 giorni lavorativi" color="#059669" bg="linear-gradient(135deg,#ecfdf5,#d1fae5)" icon="📅" />
        <div style={{ background: "linear-gradient(135deg,#fff7ed,#fed7aa)", borderRadius: "14px", padding: "18px 24px", minWidth: "210px", flex: "1", maxWidth: "280px", boxShadow: "0 2px 8px rgba(0,0,0,0.07)", display: "flex", alignItems: "center", gap: "16px" }}>
          <div style={{ fontSize: "28px", opacity: 0.85 }}>📆</div>
          <div>
            <div style={{ fontSize: "11px", fontWeight: 700, color: "#c2410c", textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: "4px" }}>Costo anno</div>
            <div style={{ fontSize: "24px", fontWeight: 800, color: "#ea580c", lineHeight: 1 }}>{fmtEuro(costoAnno)}</div>
            <div style={{ fontSize: "11px", color: "#c2410c", opacity: 0.85, marginTop: "4px", display: "flex", alignItems: "center", gap: "4px" }}>
              ×
              <input
                type="text" inputMode="numeric"
                value={giorniAnno}
                onChange={e => setGiorniAnno(e.target.value.replace(/[^0-9]/g, ""))}
                style={{ width: "36px", padding: "1px 4px", border: "1px solid #fdba74", borderRadius: "4px", fontSize: "11px", fontWeight: 700, color: "#c2410c", background: "rgba(255,255,255,0.6)", textAlign: "center", outline: "none" }}
              />
              gg lavorativi/anno
            </div>
          </div>
        </div>
        <KpiCard label="Risorse attive" value={attivi.length} sub={`${destaffati.length} destaffate`} color="#7c3aed" bg="linear-gradient(135deg,#f5f3ff,#ede9fe)" icon="👥" />
      </div>

      {/* ── Toolbar ── */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", marginBottom: "20px" }}>
        <div style={{ position: "relative" }}>
          <span style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "#94a3b8", fontSize: "14px" }}>🔍</span>
          <input type="text" placeholder="Cerca risorsa, ambito, specialità…" value={search} onChange={e => setSearch(e.target.value)}
            style={{ paddingLeft: "36px", paddingRight: "12px", paddingTop: "9px", paddingBottom: "9px", border: "1px solid #e2e8f0", borderRadius: "10px", fontSize: "13px", width: "280px", background: "#f8fafc", outline: "none" }} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <button type="button" onClick={() => setShowDestaffati(p => !p)} aria-pressed={showDestaffati}
            title={showDestaffati ? "Nasconde la tabella delle risorse con una Data Uscita già passata" : "Mostra la tabella delle risorse con una Data Uscita già passata"}
            style={{ padding: "9px 16px", display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", border: showDestaffati ? "1px solid #94a3b8" : "1px solid #e2e8f0", borderRadius: "10px", fontSize: "13px", fontWeight: 600, color: "#374151", background: showDestaffati ? "#e2e8f0" : "#f8fafc" }}>
            {showDestaffati ? "🙈 Nascondi destaffati" : "👁 Mostra destaffati"} ({destaffati.length})
          </button>
          {importResult && <span style={{ fontSize: "12px", color: "#16a34a", fontWeight: 700, background: "#dcfce7", padding: "4px 10px", borderRadius: "6px" }}>{importResult}</span>}
          <button type="button" onClick={handleExport} disabled={visibleRows.length === 0}
            title="Scarica in Excel le righe che vedi nella tabella (con i filtri, la ricerca e i destaffati come sono ora)"
            style={{ padding: "9px 16px", display: "inline-flex", alignItems: "center", gap: "6px", cursor: visibleRows.length ? "pointer" : "not-allowed", border: "1px solid #e2e8f0", borderRadius: "10px", fontSize: "13px", fontWeight: 600, color: "#374151", background: "#f8fafc", opacity: visibleRows.length ? 1 : 0.5 }}>
            ↓ Esporta Excel
          </button>
          <label style={{ padding: "9px 16px", display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", border: "1px solid #e2e8f0", borderRadius: "10px", fontSize: "13px", fontWeight: 600, color: "#374151", background: "#f8fafc" }}>
            {importing ? "⏳ Importazione…" : "📥 Importa Excel"}
            <input type="file" accept=".xlsx,.xls" onChange={handleImport} style={{ display: "none" }} disabled={importing} />
          </label>
          <FileGuides guides={[["teamResources", "File delle risorse"], ["teamCost", "File Costo Team"]]} />
          <button type="button" onClick={() => setStaffOpen(true)} title="Il file BCS con le persone dell'azienda: da qui scegli una risorsa e GRADE, CDC, Practice, ADRC e COR si compilano da soli"
            style={{ padding: "9px 16px", display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", border: "1px solid #bfdbfe", borderRadius: "10px", fontSize: "13px", fontWeight: 600, background: staff.loaded ? "#eff6ff" : "#fff", color: "#1e3a8a" }}>
            🗂 Anagrafica aziendale{staff.loaded ? ` (${new Intl.NumberFormat("it-IT").format(staff.people)})` : ""}
          </button>
          <button onClick={() => setModal({ mode: "create" })}
            style={{ padding: "9px 20px", borderRadius: "10px", border: "none", background: "#2563eb", fontSize: "13px", fontWeight: 700, cursor: "pointer", color: "white", boxShadow: "0 2px 8px rgba(37,99,235,0.3)" }}>
            + Nuovo membro
          </button>
        </div>
      </div>

      {importNotes.length > 0 && (
        <div role="alert" style={{ background: "#fffbeb", border: "1px solid #fcd34d", borderRadius: 12, padding: "12px 16px", marginBottom: 16, fontSize: 13, color: "#92400e" }}>
          <strong>Avvisi dell&apos;importazione ({importNotes.length})</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{importNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          <button type="button" onClick={() => setImportNotes([])} style={{ marginTop: 8, padding: "4px 12px", borderRadius: 8, border: "1px solid #fcd34d", background: "#fff", cursor: "pointer", fontSize: 12 }}>Chiudi gli avvisi</button>
        </div>
      )}

      {/* ── Tabella unica: attivi e (dopo «Mostra destaffati») destaffati ── */}
      <div style={{ background: "#fff", borderRadius: "16px", border: "1px solid #e2e8f0", overflow: "hidden", boxShadow: "0 2px 12px rgba(0,0,0,0.05)", marginBottom: "24px" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid #f1f5f9", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: "#22c55e", display: "inline-block" }} />
            <span style={{ fontWeight: 700, fontSize: "15px", color: "#0f172a" }}>{showDestaffati ? "Team (attivo e destaffato)" : "Team Attivo"}</span>
            <Badge color="#16a34a" bg="#dcfce7">{visibleRows.length}</Badge>
            {(hasFilters(filters) || sort) && <span style={{ fontSize: 12, color: "#64748b" }}>di {inTable.length}</span>}
          </div>
          {(hasFilters(filters) || sort) && <button type="button" onClick={resetFilters} style={{ padding: "5px 12px", borderRadius: 8, border: "1px solid #e2e8f0", background: "#f8fafc", fontSize: 12, fontWeight: 600, cursor: "pointer", color: "#374151" }}>Reset filtri e ordine</button>}
        </div>
        <TeamTable rows={visibleRows} allRows={inTable} sort={sort} filters={filters} onSort={key => setSort(prev => nextSort(prev, key))} onFilter={setFilter} onEdit={r => setModal({ mode: "edit", row: r })} isActive={isAttiva} />
      </div>

      <EffortSummary members={visibleRows} efforts={efforts} />

      {/* ── Modale ── */}
      </div>}

      {isTeamAdmin && staffOpen && <StaffDirectoryDialog onClose={() => { setStaffOpen(false); loadStaff(); }} onChanged={() => { load(); }} onUnauthorized={onUnauthorized} />}
      {isTeamAdmin && modal && <MemberModal key={modal.mode + (modal.row?.id ?? "new")} initial={modal.mode === "edit" ? modal.row : null} onClose={() => setModal(null)} onSave={handleSave} canGrantAccess={isTeamAdmin} staffLoaded={staff.loaded} onOpenDirectory={() => { setModal(null); setStaffOpen(true); }} onUnauthorized={onUnauthorized} efforts={efforts} onCreatedAndOpen={created => setModal({ mode: "edit", row: created })} onDelete={modal.mode === "edit" ? (r) => { setModal(null); setConfirmDelete(r); } : null} />}

      {/* ── Conferma eliminazione ── */}
      {confirmDelete && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(2px)" }}>
          <div style={{ background: "#fff", borderRadius: "16px", padding: "28px 32px", width: "min(420px, 92vw)", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}>
            <div style={{ fontSize: "32px", marginBottom: "12px" }}>🗑️</div>
            <h3 style={{ margin: "0 0 8px", fontSize: "18px", fontWeight: 800, color: "#0f172a" }}>Elimina risorsa</h3>
            <p style={{ margin: "0 0 24px", color: "#64748b", fontSize: "14px" }}>
              Stai eliminando <strong>{confirmDelete.risorsa}</strong>. L&apos;operazione non è reversibile.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button onClick={() => setConfirmDelete(null)} style={{ padding: "9px 20px", borderRadius: "8px", border: "1px solid #e2e8f0", background: "#fff", fontSize: "13px", fontWeight: 600, cursor: "pointer", color: "#64748b" }}>Annulla</button>
              <button onClick={() => handleDelete(confirmDelete)} style={{ padding: "9px 20px", borderRadius: "8px", border: "none", background: "#dc2626", fontSize: "13px", fontWeight: 700, cursor: "pointer", color: "white" }}>Elimina</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
