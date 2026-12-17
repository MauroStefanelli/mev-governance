import React, { useEffect, useId, useRef, useState } from 'react';

// Un menu di strumenti: un pulsante che apre un elenco di azioni. Si usa con mouse, tocco e tastiera:
//  * Invio, Spazio o freccia in giu' aprono; le frecce spostano; Home e Fine vanno al primo e all'ultimo; Esc chiude e riporta il fuoco sul pulsante;
//  * un clic fuori chiude; Tab chiude (il fuoco prosegue);
//  * le azioni disattivate si vedono ma si saltano.
// items: [{ id, label, hint, onSelect, disabled, busyLabel }]
export default function ToolMenu({ label, icon, items, className = '' }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null); const trigger = useRef(null); const refs = useRef([]);
  const menuId = useId();
  const enabled = () => items.map((item, i) => (item.disabled ? -1 : i)).filter(i => i >= 0);
  const focusAt = i => { const node = refs.current[i]; if (node) node.focus(); };
  const close = (back = true) => { setOpen(false); if (back) trigger.current?.focus(); };

  useEffect(() => {
    if (!open) return undefined;
    const outside = e => { if (root.current && !root.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', outside); document.addEventListener('touchstart', outside);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('touchstart', outside); };
  }, [open]);

  const openWith = which => { setOpen(true); const list = enabled(); if (!list.length) return; setTimeout(() => focusAt(which === 'last' ? list[list.length - 1] : list[0]), 0); };
  const onTrigger = e => {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (open) focusAt(enabled()[0]); else openWith('first'); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); openWith('last'); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); close(); }
  };
  const onItem = (e, i) => {
    const list = enabled(); const at = list.indexOf(i);
    if (e.key === 'ArrowDown') { e.preventDefault(); focusAt(list[(at + 1) % list.length]); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusAt(list[(at - 1 + list.length) % list.length]); }
    else if (e.key === 'Home') { e.preventDefault(); focusAt(list[0]); }
    else if (e.key === 'End') { e.preventDefault(); focusAt(list[list.length - 1]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') setOpen(false);
  };
  const choose = item => { if (item.disabled) return; close(false); item.onSelect(); };
  const anyBusy = items.some(item => item.busy);

  return <div className={`abs-menu ${className}`} ref={root}>
    <button ref={trigger} type="button" className={`abs-btn abs-menu-btn${open ? ' is-open' : ''}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => (open ? close(false) : setOpen(true))} onKeyDown={onTrigger}>
      {icon && <span aria-hidden="true" className="abs-menu-icon">{icon}</span>}{anyBusy ? 'Preparo…' : label}<span aria-hidden="true" className="abs-menu-caret">▾</span>
    </button>
    {open && <ul id={menuId} role="menu" aria-label={label} className="abs-menu-list">
      {items.map((item, i) => <li key={item.id} role="none">
        <button ref={node => { refs.current[i] = node; }} type="button" role="menuitem" className="abs-menu-item" disabled={!!item.disabled} aria-disabled={!!item.disabled} onClick={() => choose(item)} onKeyDown={e => onItem(e, i)} tabIndex={-1}>
          <span className="abs-menu-label">{item.busy ? (item.busyLabel || 'Preparo…') : item.label}</span>{item.hint && <small>{item.hint}</small>}
        </button>
      </li>)}
    </ul>}
  </div>;
}
