import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Filtro a selezione multipla di una colonna (stesso comportamento dei filtri di MEV): tasto nella riga dei filtri, elenco con ricerca, «Seleziona tutti» e «Deseleziona tutti».
export default function ColumnFilter({ options, selected, onChange, placeholder, formatOption, ariaLabel }) {
  const [open, setOpen]     = useState(false);
  const [search, setSearch] = useState("");
  const [pos, setPos]       = useState({ top: 0, left: 0, width: 0 });
  const triggerRef          = useRef(null);
  const dropRef             = useRef(null);

  // Chiudi se click fuori da trigger o dropdown
  useEffect(() => {
    if (!open) return;
    const handler = (e) => {
      if (
        triggerRef.current && !triggerRef.current.contains(e.target) &&
        dropRef.current    && !dropRef.current.contains(e.target)
      ) { setOpen(false); setSearch(""); }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const updatePosition = e => {
      if (e.target instanceof Node && dropRef.current?.contains(e.target)) return;
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPos({ top: rect.bottom, left: Math.max(8, Math.min(rect.left, window.innerWidth - 328)), width: Math.min(320, Math.max(rect.width, 220)) });
    };
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => { window.removeEventListener("scroll", updatePosition, true); window.removeEventListener("resize", updatePosition); };
  }, [open]);

  const handleToggle = () => {
    if (!open && triggerRef.current) {
      const r = triggerRef.current.getBoundingClientRect();
      setPos({ top: r.bottom, left: Math.max(8, Math.min(r.left, window.innerWidth - 328)), width: Math.min(320, Math.max(r.width, 220)) });
    }
    setOpen(v => { if (v) setSearch(""); return !v; });
  };

  const toggle = (val) => {
    if (selected.includes(val)) onChange(selected.filter(v => v !== val));
    else onChange([...selected, val]);
  };

  const filtered = search.trim()
    ? options.filter(o => String(formatOption ? formatOption(o) : o).toLowerCase().includes(search.trim().toLowerCase()))
    : options;

  const label = selected.length === 0
    ? placeholder
    : selected.length === 1
      ? String(formatOption ? formatOption(selected[0]) : selected[0])
      : `${selected.length} selezionati`;

  const dropdown = open && createPortal(
    <div ref={dropRef} role="dialog" aria-label="Seleziona valori filtro" onKeyDown={e => { if (e.key === "Escape") { setOpen(false); triggerRef.current?.querySelector('[role="button"]')?.focus(); } }} style={{
      position: "fixed",
      top: pos.top + 2,
      left: pos.left,
      zIndex: 99999,
      background: "white",
      border: "1px solid #dadce0",
      borderRadius: "4px",
      minWidth: pos.width,
      maxWidth: 320,
      boxShadow: "0 4px 12px rgba(0,0,0,0.18)",
      display: "flex",
      flexDirection: "column",
    }}>
      {/* Ricerca */}
      <div style={{ padding: "6px 8px", borderBottom: "1px solid #f0f0f0" }}>
        <input
          aria-label="Cerca valori filtro"
          autoFocus
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          onMouseDown={e => e.stopPropagation()}
          placeholder="Cerca..."
          style={{
            width: "100%", boxSizing: "border-box",
            padding: "4px 8px", fontSize: "12px",
            border: "1px solid #dadce0", borderRadius: "3px",
          }}
        />
      </div>
      {/* Seleziona / Deseleziona tutti */}
      <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #e8e8e8", background: "#fafafa" }}>
        <button type="button"
          onMouseDown={e => e.preventDefault()}
          onClick={() => onChange(filtered.map(o => String(o)))}
          style={{ border: 0, background: "transparent", padding: "6px 10px", color: "#176b2b", cursor: "pointer", fontSize: "11px", fontWeight: 600 }}
        >✓ Seleziona tutti</button>
        <button type="button"
          onMouseDown={e => e.preventDefault()}
          onClick={() => onChange([])}
          style={{ border: 0, background: "transparent", padding: "6px 10px", color: "#b42318", cursor: "pointer", fontSize: "11px", fontWeight: 600 }}
        >✕ Deseleziona tutti</button>
      </div>
      {/* Lista opzioni */}
      <div style={{ maxHeight: "240px", overflowY: "auto" }}>
        {filtered.length === 0 && (
          <div style={{ padding: "10px", fontSize: "12px", color: "#526174", textAlign: "center" }}>Nessun risultato</div>
        )}
        {filtered.map(opt => (
          <label key={opt} style={{ display: "flex", alignItems: "center", gap: "6px", padding: "6px 10px", fontSize: "12px", cursor: "pointer" }}
            onMouseEnter={e => e.currentTarget.style.background = "#f8f9fa"}
            onMouseLeave={e => e.currentTarget.style.background = "white"}
          >
            <input type="checkbox" checked={selected.includes(String(opt))} onChange={() => toggle(String(opt))} style={{ cursor: "pointer", margin: 0 }} />
            <span>{formatOption ? formatOption(opt) : opt}</span>
          </label>
        ))}
      </div>
    </div>,
    document.body
  );

  return (
    <div ref={triggerRef} style={{ position: "relative", width: "100%" }}>
      <div role="button" tabIndex={0} aria-haspopup="dialog" aria-expanded={open} aria-label={`Filtra ${ariaLabel || "colonna"}: ${label}`}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleToggle(); } }}
        onClick={handleToggle}
        style={{
          padding: "3px 4px", border: "1px solid #dadce0", borderRadius: "4px",
          fontSize: "11px", background: "white", cursor: "pointer",
          color: selected.length ? "#1a73e8" : "#333",
          fontWeight: selected.length ? 600 : 400,
          whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
          userSelect: "none",
        }}
      >
        {label} ▾
      </div>
      {dropdown}
    </div>
  );
}
