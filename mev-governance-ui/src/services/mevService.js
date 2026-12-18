const API_BASE_URL = (window._env_ && window._env_.REACT_APP_API_URL) || process.env.REACT_APP_API_URL || "";

const authHeaders = () => ({
  "Content-Type": "application/json",
  "Authorization": `Bearer ${localStorage.getItem("jwt") || ""}`
});

// ── Refresh automatico JWT ────────────────────────────────────────────────────
// Tenta di rinnovare il JWT usando il refreshToken salvato in localStorage.
// Ritorna true se il rinnovo è riuscito, false altrimenti.
export const tryRefreshToken = async () => {
  const refreshToken = localStorage.getItem("refreshToken");
  if (!refreshToken) return false;
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        refreshToken,
        currentToken: localStorage.getItem("jwt") || null
      }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    localStorage.setItem("jwt", data.token);
    localStorage.setItem("refreshToken", data.refreshToken);
    if (Array.isArray(data.roles)) {
      localStorage.setItem("roles", JSON.stringify(data.roles));
      localStorage.setItem("role", data.role || "");
      localStorage.setItem("ambienteId", String(data.ambienteId || 0));
      window.dispatchEvent(new CustomEvent('mev-auth-context', { detail: data }));
    }
    return true;
  } catch {
    return false;
  }
};

// Wrapper fetch che tenta il refresh automatico se riceve 401.
// Se anche il refresh fallisce (es. backend in cold-start su Render),
// riprova fino a 3 volte con backoff prima di fare logout.
const fetchWithRefresh = async (url, options = {}) => {
  let res = await fetch(url, options);
  if (res.status === 401) {
    // Tenta il refresh con retry (backend Render free può essere in cold-start)
    let refreshed = false;
    for (let attempt = 0; attempt < 3 && !refreshed; attempt++) {
      if (attempt > 0) await new Promise(r => setTimeout(r, 3000 * attempt)); // 3s, 6s
      refreshed = await tryRefreshToken();
    }
    if (refreshed) {
      // Riprova con il nuovo JWT
      const newOptions = {
        ...options,
        headers: {
          ...(options.headers || {}),
          "Authorization": `Bearer ${localStorage.getItem("jwt") || ""}`,
        },
      };
      res = await fetch(url, newOptions);
    } else {
      // Refresh fallito dopo retry: sessione scaduta → notifica l'app per il logout
      window.dispatchEvent(new CustomEvent("auth:expired"));
    }
  }
  return res;
};

// History of the initiatives of the active environment (the server scopes everything to it).
export async function ledgerRequest(path, { method, body } = {}) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/ledger${path ? `/${path}` : ''}`, {
    method: method || (body ? 'POST' : 'GET'), headers: authHeaders(), ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    const error = new Error(details.message || (response.status === 404 ? 'Il backend non espone ancora lo storico delle iniziative: aggiorna il backend DEV.' : response.status === 403 ? 'Non hai i permessi per questa operazione.' : `Storico: errore ${response.status}`));
    error.status = response.status; throw error;
  }
  return response.json();
}

// Knowledge written in the past by AI assistants, imported as proposals to confirm (one note per request).
export async function historyImportRequest(path, { method, body } = {}) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/history-import/${path}`, {
    method: method || (body ? 'POST' : 'GET'), headers: authHeaders(), ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    const error = new Error(details.message || (response.status === 404 ? 'Il backend non espone ancora l’importazione dello storico AI: aggiorna il backend DEV.' : response.status === 403 ? 'Non hai i permessi per questa operazione.' : `Importazione: errore ${response.status}`));
    error.status = response.status; error.details = details; throw error;
  }
  return response.json();
}

// Documentary workspace of an initiative: folders, versions, search, questions answered from the documents.
// Uploads use multipart; downloads reuse the existing per-document endpoint.
export async function libraryRequest(path, { method, body, form, blob } = {}) {
  const headers = form ? { Authorization: `Bearer ${localStorage.getItem('jwt') || ''}` } : authHeaders();
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/library/${path}`, {
    method: method || (form || body ? 'POST' : 'GET'), headers, ...(form ? { body: form } : body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    const error = new Error(details.message || (response.status === 404 ? 'Il backend non espone ancora il workspace documentale: aggiorna il backend DEV.' : response.status === 403 ? 'Non hai i permessi per questa operazione.' : `Documenti: errore ${response.status}`));
    error.status = response.status; throw error;
  }
  return blob ? response.blob() : response.json();
}

// Rationale chat and confirmed knowledge of an initiative (scoped by the server to the active environment).
export async function rationaleRequest(path, body) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/rationale${path ? `/${path}` : ''}`, {
    method: body ? 'POST' : 'GET', headers: authHeaders(),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const details = response.ok ? null : await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(details.message || (response.status === 404 ? 'Il backend non espone ancora i razionali: aggiorna il backend DEV.' : `Razionali: errore ${response.status}`));
    error.status = response.status; error.saved = details.message_saved || null;
    throw error;
  }
  return response.json();
}

// The AI proposes the interventions of an initiative from the confirmed rationale and the chosen applications, tied to rows of the catalogue of the lot (checked again by the server).
export async function proposeInterventions(body) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/interventions/propose`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });
  const details = response.ok ? null : await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(details.message || (response.status === 404 ? 'Il backend non espone ancora la proposta di interventi: aggiorna il backend DEV.' : response.status === 403 ? 'Il tuo ruolo non può chiedere interventi all’AI.' : `Proposta di interventi: errore ${response.status}`));
    error.status = response.status; throw error;
  }
  return response.json();
}

// Presence, last worker and chat of the Sviluppo application (always scoped by the server to the active environment).
export async function developmentRequest(path, body) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/development/${path}`, {
    method: body ? 'POST' : 'GET', headers: authHeaders(),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    const error = new Error(details.message || (response.status === 404 ? 'Il backend non espone ancora la collaborazione in Sviluppo: aggiorna il backend DEV.' : `Collaborazione: errore ${response.status}`));
    error.status = response.status;
    throw error;
  }
  return response.json();
}

export async function workspaceRequest(path, body) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/workspaces/${path}`, {
    method: body ? 'POST' : 'GET', headers: authHeaders(),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    const error = new Error(details.message || `Workspace: errore ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

// Elimina tutte le revisioni condivise di un GOTO (l'«analisi condivisa»). Se una e' approvata solo un SuperAdmin puo': il motivo arriva nel messaggio.
export async function deleteWorkspace(code) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/workspaces/${encodeURIComponent(code)}`, { method: 'DELETE', headers: authHeaders() });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    const error = new Error(details.message || `Eliminazione dell’analisi non riuscita (errore ${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

export async function workspaceDocument(code, { file, id, remove = false } = {}) {
  const form = file ? new FormData() : null;
  if (file) form.append('file', file);
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/workspaces/${encodeURIComponent(code)}/documents${id ? `/${encodeURIComponent(id)}` : ''}`, {
    method: remove ? 'DELETE' : file ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${localStorage.getItem('jwt') || ''}` },
    ...(form ? { body: form } : {}),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw new Error(details.message || `Documenti: errore ${response.status}`);
  }
  return id && !remove ? response.blob() : response.json();
}

// Il modello Excel della Tabella di offerta e' salvato una volta per lotto (non per iniziativa); l'esportazione parte da quello.
const offerTemplateRequest = async (path, { method = 'GET', form, blob } = {}) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/offer-workbook/${path}`, {
    method, headers: { Authorization: `Bearer ${localStorage.getItem('jwt') || ''}` }, ...(form ? { body: form } : {}),
  });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).message || `Modello Excel: errore ${response.status}`);
  return blob ? response.blob() : response.json();
};
// «Voci di catalogo offerti»: i prezzi offerti dopo l'aggiudicazione, accanto al catalogo di gara del lotto (mai sopra).
const offeredCatalogRequest = async (path, { method = 'GET', form, blob, json } = {}) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/offered-catalog${path}`, {
    method, headers: { Authorization: `Bearer ${localStorage.getItem('jwt') || ''}`, ...(json ? { 'Content-Type': 'application/json' } : {}) }, ...(form ? { body: form } : json ? { body: JSON.stringify(json) } : {}),
  });
  if (!response.ok) { const body = await response.json().catch(() => ({})); const error = new Error(body.message || `Catalogo offerto: errore ${response.status}`); error.errors = body.errors || []; error.warnings = body.warnings || []; throw error; }
  return blob ? response.blob() : response.json();
};
const offeredForm = (file, contractId, lot) => { const form = new FormData(); form.append('file', file); form.append('contractId', contractId); form.append('lot', String(lot)); return form; };
const offeredQuery = (contractId, lot) => `?contractId=${encodeURIComponent(contractId)}&lot=${encodeURIComponent(lot)}`;
export const offeredCatalogLots = () => offeredCatalogRequest('/lots');
export const offeredCatalogTable = (contractId, lot) => offeredCatalogRequest(`/table${offeredQuery(contractId, lot)}`);
export const saveOfferedCatalogTable = (contractId, lot, stamp, rows) => offeredCatalogRequest('/table', { method: 'PUT', json: { contractId, lot: String(lot), stamp, rows } });
export const downloadOfferedCatalogTemplate = (contractId, lot) => offeredCatalogRequest(`/template${offeredQuery(contractId, lot)}`, { blob: true });
export const previewOfferedCatalog = (file, contractId, lot) => offeredCatalogRequest('/preview', { method: 'POST', form: offeredForm(file, contractId, lot) });
export const importOfferedCatalog = (file, contractId, lot) => offeredCatalogRequest('/import', { method: 'POST', form: offeredForm(file, contractId, lot) });
export const removeOfferedCatalog = (contractId, lot) => offeredCatalogRequest(offeredQuery(contractId, lot), { method: 'DELETE' });

export const offerTemplateStatus = lot => offerTemplateRequest(`template?lot=${encodeURIComponent(lot)}`);
export const uploadOfferTemplate = (file, lot) => { const form = new FormData(); form.append('file', file); form.append('lot', String(lot)); return offerTemplateRequest('template', { method: 'POST', form }); };
export const downloadOfferTemplate = (lot, version) => offerTemplateRequest(`template/file?lot=${encodeURIComponent(lot)}${version ? `&version=${version}` : ''}`, { blob: true });
export const restoreOfferTemplate = (lot, version) => offerTemplateRequest(`template/restore?lot=${encodeURIComponent(lot)}&version=${version}`, { method: 'POST' });

// Senza «template» il server parte dal modello salvato per il lotto; con un file lo usa solo per questa esportazione (non lo salva).
export async function exportOfferWorkbook(template, payload) {
  const body = new FormData(); if (template) body.append('template', template); body.append('payload', JSON.stringify(payload));
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/offer-workbook`, {
    method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('jwt') || ''}` }, body,
  });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).message || 'Esportazione Excel non riuscita');
  return response.blob();
}

export async function reviewOfferDetails(context) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/ai/review-offer-details`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify(context),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || 'Verifica AI del dettaglio non riuscita');
  return result;
}

export async function prepareActivityDevelopment(context) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/ai/activity-development`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify(context),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const messages = {
      404: 'Il backend non espone ancora la preparazione scheda AI. Aggiorna su Render il backend DEV al commit d1902b2 o successivo, poi riprova. La scheda corrente è conservata.',
      401: 'Sessione non autorizzata: accedi nuovamente prima di preparare la scheda.',
      403: 'Il ruolo corrente non è autorizzato a preparare la scheda AI.',
      413: 'Gli estratti sorgente superano il limite della richiesta. Riduci i file selezionati.',
    };
    throw new Error(messages[response.status] || result.message || `Preparazione scheda non riuscita (HTTP ${response.status}).`);
  }
  return result;
}

export async function generateActivityCode(context) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/ai/activity-code`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(context) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(response.status === 404 ? 'Aggiorna il backend DEV: generazione codice non ancora disponibile sul servizio.' : result.message || `Generazione codice fallita (HTTP ${response.status}).`);
  return result;
}

export const login = async (username, password) => {
  const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password })
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const getMevList = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/mev`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore nel recupero MEV");
  return response.json();
};

export async function updateMev(id, payload) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/mev/${id}`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(payload)
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore nel salvataggio");
  return response.json();
}

export async function createMev(payload) {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/mev`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload)
  });
  if (response.status === 401) throw new Error("401");
  if (response.status === 409) {
    const text = await response.text();
    throw new Error(text);
  }
  if (!response.ok) throw new Error("Errore nella creazione MEV");
  return response.json();
}

export async function getMevOptions() {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/mev/options`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore nel recupero opzioni");
  return response.json();
}

// «Esporta Excel» di MEV e MEV-CAP. Il file lo scrive il BACKEND (tabella con filtri, importi in euro, intestazioni fisse): la pagina manda solo quali righe ha davanti
// dopo i filtri; i dati si rileggono dal database, con gli stessi limiti di chi esporta. Se il backend non ha ancora questa funzione (404/405), si usa il vecchio file semplice.
const FILTER_NAMES = { goTo: 'GoTo', applicativo: 'Applicativo', descrizione: 'Descrizione', stato: 'Stato', annoCompetenza: 'Anno', pAnno: 'P Anno', pRelease: 'P Release', oda: 'ODA', rda: 'RDA',
  mandataria: 'Mandataria/Mandante', subco: 'Subco', importoExcel: 'Importo', pNote: 'P Note', noteCap: 'Note CAP', capgemini: 'Mandataria/Mandante', pmPoste: 'PM Poste', pmCap: 'PM CAP', releaseExcel: 'Release', tipoContratto: 'Tipo contratto' };
export const describeFilters = (filters = {}) => Object.entries(filters || {}).map(([key, value]) => {
  const values = Array.isArray(value) ? value : value === '' || value == null ? [] : [value];
  const shown = values.map(item => String(item)).filter(item => item !== '');
  return shown.length ? `${FILTER_NAMES[key] || key}: ${shown.join(' / ')}` : '';
}).filter(Boolean).join(' · ');

const saveBlob = (blob, name) => { const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
const fileNameFrom = (response, fallback) => { const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(response.headers?.get?.('Content-Disposition') || ''); try { return match ? decodeURIComponent(match[1]) : fallback; } catch { return fallback; } };

export const exportMev = async (rows, filters = {}, page = 'mev') => {
  const stamp = new Date(); const day = `${stamp.getFullYear()}${String(stamp.getMonth() + 1).padStart(2, '0')}${String(stamp.getDate()).padStart(2, '0')}`;
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/mev/export`, {
    method: 'POST', headers: authHeaders(),
    body: JSON.stringify({ page: page === 'mevcap' ? 'mevcap' : 'mev', ids: (rows || []).map(row => row.id).filter(id => id != null), filters: describeFilters(filters) }),
  });
  if (response.status === 401) throw new Error('401');
  if (response.status === 404 || response.status === 405) return exportMevBasic(rows, filters);   // backend non ancora aggiornato
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.message || `Esportazione non riuscita (${response.status})`); }
  saveBlob(await response.blob(), fileNameFrom(response, `Logistica ${page === 'mevcap' ? 'MEV-CAP' : 'MEV'} Governance ${day}.xlsx`));
};

// Il vecchio file, semplice (senza tabella ne' formati): solo come riserva.
export const exportMevBasic = async (rows, filters = {}) => {
  const XLSX = await import("xlsx");

  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;

  // Costruisce la parte del nome con i filtri attivi
  const filterLabels = {
    goTo:           filters.goTo,
    applicativo:    filters.applicativo,
    stato:          filters.stato,
    annoCompetenza: filters.annoCompetenza,
    pAnno:          filters.pAnno,
    pRelease:       filters.pRelease,
  };
  const filterPart = Object.values(filterLabels)
    .filter((v) => v && v !== "")
    .join(" - ");

  const fileName = filterPart
    ? `Logistica Mev Governance ${datePart} - ${filterPart}.xlsx`
    : `Logistica Mev Governance ${datePart}.xlsx`;

  const data = rows.map((r) => ({
    "ID":                r.excelId,
    "GoTo":              r.goTo,
    "Applicativo":       r.applicativo,
    "Descrizione":       r.descrizione,
    "Anno Competenza":   r.annoCompetenza,
    "Stato":             r.stato,
    "Importo Fornitura": r.importoExcel,
    "RDA":               r.rda ?? "",
    "Cap":               r.capgemini ?? "",
    "IET":               r.iet ?? "",
    "Subco":             r.subco ?? "",
    "Imp. Subco":        r.impSubco ?? "",
    "P Anno":            r.pAnno,
    "P Release":         r.pRelease,
    "P Importo":         r.pImporto,
    "P Note":            r.pNote ?? "",
  }));

  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "MEV");
  XLSX.writeFile(wb, fileName);
};

export const uploadExcel = async (file) => {
  const formData = new FormData();
  formData.append("file", file);
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/mev/upload`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${localStorage.getItem("jwt") || ""}`
    },
    body: formData
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const alignMevData = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/mev/align`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({})
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const getContratti = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/contratti`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore nel recupero contratti");
  return response.json();
};

export const getContrattiPubblico = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/contratti/pubblico`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore nel recupero contratti");
  return response.json();
};

export const getConsumoTow = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/contratti/consumo-tow`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore nel recupero ConsumoTOW");
  return response.json();
};

export const getConsumoTowPrezzi = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/contratti/consumo-tow/prezzi`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore nel recupero prezzi ConsumoTOW");
  return response.json();
};

export const recalcConsumoTow = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/contratti/recalc-consumo-tow`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const txt = await response.text().catch(() => "");
    throw new Error(txt || "Errore durante il ricalcolo");
  }
  return response.json();
};

export const getLastAlign = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/mev/last-align`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore recupero data allineamento");
  return response.json();
};

export const rollbackLastAlign = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/mev/last-align`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || "Errore annullamento allineamento");
  }
  return response.json();
};

export const alignContratti = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/contratti/align`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({})
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const changeMyPassword = async (oldPassword, newPassword) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/me/password`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify({ oldPassword, newPassword })
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    let msg = text;
    try { msg = JSON.parse(text)?.message || text; } catch {}
    throw new Error(msg);
  }
  return response.json();
};

export const saveMyAiKey = async (apiKey) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/me/aikey`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify({ apiKey })
  });
  if (!response.ok) {
    const text = await response.text();
    let msg = text;
    try { msg = JSON.parse(text)?.message || text; } catch {}
    throw new Error(msg);
  }
  return response.json();
};

export const setMyTheme = async (theme) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/me/theme`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify({ theme })
  });
  if (!response.ok) throw new Error("Errore aggiornamento tema");
  return response.json();
};

export const saveMyAiSettings = async ({ apiKey, endpoint, model, style, authMode }) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/me/aisettings`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify({ apiKey: apiKey ?? null, endpoint: endpoint ?? null, model: model ?? null, style: style ?? null, authMode: authMode ?? null })
  });
  if (!response.ok) {
    const text = await response.text();
    let msg = text;
    try { msg = JSON.parse(text)?.message || text; } catch {}
    throw new Error(msg);
  }
  return response.json();
};

export const getMyProfile = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/me`, {
    headers: authHeaders(),
  });
  if (!response.ok) return null;
  return response.json();
};

// ---- Admin: gestione utenti ----

export const logout = async () => {
  try {
    await fetch(`${API_BASE_URL}/api/auth/logout`, {
      method: "POST",
      headers: authHeaders()
    });
  } catch {
    // fire-and-forget: ignora errori di rete al logout
  }
};

export const getEditorLogins = async (since) => {
  const url = since
    ? `${API_BASE_URL}/api/auth/editor-logins?since=${encodeURIComponent(since)}`
    : `${API_BASE_URL}/api/auth/editor-logins`;
  const response = await fetchWithRefresh(url, { headers: authHeaders() });
  if (!response.ok) throw new Error("Errore recupero editor logins");
  return response.json();
};

export const getUsers = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users`, {
    headers: authHeaders()
  });
  if (!response.ok) throw new Error("Errore recupero utenti");
  return response.json();
};

export const createUser = async (payload) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const toggleUser = async (id) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users/${id}/toggle`, {
    method: "PUT",
    headers: authHeaders()
  });
  if (!response.ok) throw new Error("Errore toggle utente");
  return response.json();
};

export const toggleEmailUser = async (id) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users/${id}/toggleemail`, {
    method: "PUT",
    headers: authHeaders()
  });
  if (!response.ok) throw new Error("Errore toggle email utente");
  return response.json();
};

export const toggleAiKey = async (id) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users/${id}/toggleaikey`, {
    method: "PUT",
    headers: authHeaders()
  });
  if (!response.ok) throw new Error("Errore toggle API key utente");
  return response.json();
};

export const resetPassword = async (id, newPassword) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users/${id}/password`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify({ newPassword })
  });
  if (!response.ok) throw new Error("Errore reset password");
  return response.json();
};

export const getUserAccessLog = async (id) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users/${id}/access-log`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error(`Errore storico (${response.status})`);

  const logs = await response.json();
  return (logs || []).map((log, idx) => ({
    id: log.id || idx,
    loginAt: log.loginAt || log.login || log.accessTime || log.timestamp || null,
    logoutAt: log.logoutAt || log.logout || log.logoutTime || null,
  }));
};

export const deleteUser = async (id) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users/${id}`, {
    method: "DELETE",
    headers: authHeaders()
  });
  if (!response.ok) throw new Error("Errore eliminazione utente");
  return response.json();
};

export const resetAll = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/mev/reset-all`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

// Modifica dati anagrafici utente (username, fullName, email)
export const updateUser = async (id, data) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users/${id}`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(data)
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

// Imposta tema UI utente (solo SuperAdmin)
export const setUserTheme = async (id, theme) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users/${id}/theme`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify({ theme })
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const updateUserRole = async (id, role) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users/${id}/role`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify({ role })
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

// Imposta i ruoli aggiuntivi (extra) di un utente; il ruolo primario resta user.Role
export const setUserRoles = async (id, roles) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/users/${id}/roles`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify({ roles })
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

// ── Configuratore Iniziative ──────────────────────────────────────────────────
// Contratti e lotti (entity_type 'contract' / 'contract_lot' su PC_DataRecords)
export const getConfiguratoreContracts = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/contracts`, {
    headers: authHeaders()
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) throw new Error("Errore recupero contratti configuratore");
  return response.json();
};

export const getConfiguratoreContract = async (contractId) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/contracts/${encodeURIComponent(contractId)}`, {
    headers: authHeaders()
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) throw new Error("Errore recupero contratto configuratore");
  return response.json();
};

export const upsertConfiguratoreContract = async (payload) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/contracts`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload)
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const updateConfiguratoreLot = async (contractId, lotId, payload) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/contracts/${encodeURIComponent(contractId)}/lots/${encodeURIComponent(lotId)}`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(payload)
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const deleteConfiguratoreContract = async (contractId) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/contracts/${encodeURIComponent(contractId)}`, {
    method: "DELETE",
    headers: authHeaders()
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) throw new Error("Errore eliminazione contratto configuratore");
  return response.json();
};

// Moves what is useful from one Archivio contract into another and removes the first, in one step. The preview writes nothing.
export const mergeConfiguratoreContracts = async (fromContractId, toContractId, { preview = false } = {}) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/contracts/merge${preview ? '/preview' : ''}`, {
    method: "POST", headers: authHeaders(), body: JSON.stringify({ fromContractId, toContractId }),
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.message || (response.status === 404 ? "Il backend non espone ancora l’unione dei contratti: aggiorna il backend DEV." : `Unione contratti: errore ${response.status}`));
    error.status = response.status; error.details = body; throw error;
  }
  return body;
};

/**
 * Importa un contratto con parsing PDF/Excel lato backend.
 * @param {object} opts
 * @param {string} opts.contractId
 * @param {string} opts.name
 * @param {File|null} opts.rulesFile  — PDF capitolato (opzionale)
 * @param {Array<{lotId:string, name:string, tow5Share:number, catalogFile:File, priceFile:File}>} opts.lots
 */
export const importConfiguratoreContract = async ({ contractId, name, rulesFile, lots }) => {
  const form = new FormData();
  form.append("contractId", contractId);
  form.append("name", name);
  if (rulesFile) form.append("rulesFile", rulesFile);
  form.append("lotsJson", JSON.stringify(lots.map(l => ({
    lotId: l.lotId,
    name: l.name,
    tow5Share: l.tow5Share ?? 65,
  }))));
  lots.forEach(l => {
    if (l.catalogFile) form.append(`catalogFile_${l.lotId}`, l.catalogFile);
    if (l.priceFile) form.append(`priceFile_${l.lotId}`, l.priceFile);
  });

  // Non impostare Content-Type manualmente: il browser aggiunge il boundary corretto per FormData
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/contracts/import`, {
    method: "POST",
    headers: { Authorization: `Bearer ${localStorage.getItem("jwt") || ""}` },
    body: form,
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

/**
 * Carica/aggiorna i file PDF/Excel di un singolo lotto esistente.
 * Riusa l'endpoint /import passando solo quel lotto (sovrascrive il lotto nel DB senza toccare gli altri).
 */
export const uploadConfiguratoreContractLot = async ({ contractId, contractName, lotId, lotName, tow5Share, catalogFile, priceFile, rulesFile }) => {
  const form = new FormData();
  form.append("contractId", contractId);
  form.append("name", contractName);
  form.append("lotsJson", JSON.stringify([{ lotId, name: lotName, tow5Share: tow5Share ?? 65 }]));
  if (catalogFile) form.append(`catalogFile_${lotId}`, catalogFile);
  if (priceFile)   form.append(`priceFile_${lotId}`, priceFile);
  if (rulesFile)   form.append("rulesFile", rulesFile);

  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/contracts/import`, {
    method: "POST",
    headers: { Authorization: `Bearer ${localStorage.getItem("jwt") || ""}` },
    body: form,
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const getConfiguratoreRecords = async (params = {}) => {
  const qs = new URLSearchParams(params).toString();
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/records${qs ? `?${qs}` : ""}`, {
    headers: authHeaders()
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) throw new Error("Errore recupero records configuratore");
  const data = await response.json();
  // Il backend può restituire un array diretto o {records:[...]} — normalizziamo sempre
  const records = Array.isArray(data) ? data : (data.records || data.data || []);
  return { records };
};

export const upsertConfiguratoreRecord = async (payload) => {
  // Normalizza le chiavi in snake_case per il backend C# (che usa [JsonPropertyName])
  const body = {
    record_key:  payload.record_key  ?? payload.recordKey,
    entity_type: payload.entity_type ?? payload.entityType,
    contract_id: payload.contract_id ?? payload.contractId ?? null,
    lot_id:      payload.lot_id      ?? payload.lotId      ?? null,
    title:       payload.title       ?? null,
    payload:     payload.payload     ?? null,
  };
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/records`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(body)
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const deleteConfiguratoreRecord = async (id) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/records/${id}`, {
    method: "DELETE",
    headers: authHeaders()
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) throw new Error("Errore eliminazione record configuratore");
  return response.json();
};

// ── Applicativi condivisi (shared_applications) ──────────────────────────────
// Salva/recupera la lista applicativi in DB così tutti i Developer/Admin del
// contratto lavorano sullo stesso set (invece di localStorage locale).
// Per il contratto builtin "poste-tet-2025" gli applicativi sono condivisi tra
// tutti i lotti: si usa sempre lot_id="all" così non si perdono cambiando lotto.

const sharedAppsLotKey = (contractId, lot) =>
  contractId === "poste-tet-2025" ? "all" : String(lot);

export const getSharedApplications = async (contractId, lot) => {
  const lotKey = sharedAppsLotKey(contractId, lot);
  const params = new URLSearchParams({
    entity_type: "shared_applications",
    contract_id: String(contractId),
    lot_id: lotKey,
  });
  const response = await fetchWithRefresh(
    `${API_BASE_URL}/api/configuratore/records?${params}`,
    { headers: authHeaders() }
  );
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) return null;
  const data = await response.json();
  const records = Array.isArray(data) ? data : (data.records || data.data || []);
  if (!records.length) return null;
  const payload = records[0].payload || records[0].Payload || {};
  return Array.isArray(payload.applications) ? payload.applications : null;
};

export const putSharedApplications = async (contractId, lot, applications) => {
  const lotKey = sharedAppsLotKey(contractId, lot);
  return upsertConfiguratoreRecord({
    record_key:  `${contractId}|${lotKey}|shared_applications`,
    entity_type: "shared_applications",
    contract_id: String(contractId),
    lot_id:      lotKey,
    title:       `Applicativi condivisi — contratto ${contractId}`,
    payload:     { applications, updatedAt: new Date().toISOString() },
  });
};

// ── Gare (Risposte di Gara) — condivise tra tutti i Bid Manager dell'ambiente ─
// Ogni gara è un record separato con entity_type="gara" e record_key="gara|{id}"
// contract_id e lot_id sono null perché le gare sono trasversali all'ambiente.

// Analizza un PDF di capitolato/bando con AI e restituisce sintesi + sezioni.
// towFiles:     { 1: File, 2: File } — listini prezzi TOW per lotto (opzionali)
// catalogFiles: { 1: File, 2: File } — PDF catalogo per lotto (opzionali)
export const analizzaCapitolatoGara = async (file, towFiles = {}, catalogFiles = {}) => {
  const form = new FormData();
  form.append("file", file);
  // Allega i file TOW e Catalogo per ogni lotto
  Object.entries(towFiles).forEach(([lotNum, f]) => { if (f) form.append(`towFile_${lotNum}`, f); });
  Object.entries(catalogFiles).forEach(([lotNum, f]) => { if (f) form.append(`catalogFile_${lotNum}`, f); });
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/gare/analizza-capitolato`, {
    method: "POST",
    headers: { Authorization: `Bearer ${localStorage.getItem("jwt") || ""}` },
    body: form,
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) {
    const text = await response.text();
    let errMsg = text;
    try { const j = JSON.parse(text); errMsg = j.message || j.error || text; } catch {}
    throw new Error(errMsg);
  }
  return response.json();
};

// Genera proposte (tecnica/economica/piano) per un singolo lotto — JSON context, no PDF upload
export const analizzaProposteGara = async (context) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/gare/analizza-proposte`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(context),
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) {
    const text = await response.text();
    let errMsg = text;
    try { const j = JSON.parse(text); errMsg = j.message || j.error || text; } catch {}
    throw new Error(errMsg);
  }
  return response.json();
};

// Parsa un file Excel offerta (protetto da password) per un lotto specifico
export const analizzaOffertaExcel = async (file, lot, password) => {
  const form = new FormData();
  form.append("file", file);
  if (password) form.append("password", password);
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/gare/parse-offerta-excel?lot=${lot}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${localStorage.getItem("jwt") || ""}` },
    body: form,
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) {
    const text = await response.text();
    let errMsg = text;
    try { const j = JSON.parse(text); errMsg = j.message || j.error || text; } catch {}
    throw new Error(errMsg);
  }
  return response.json();
};

export const getGare = async () => {
  const params = new URLSearchParams({ entity_type: "gara" });
  const response = await fetchWithRefresh(
    `${API_BASE_URL}/api/configuratore/records?${params}`,
    { headers: authHeaders() }
  );
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) return [];
  const data = await response.json();
  const records = Array.isArray(data) ? data : (data.records || data.data || []);
  return records.map(r => {
    const p = r.payload || r.Payload || {};
    return { ...p, _recordId: r.Id || r.id };
  });
};

export const putGara = async (gara) => {
  return upsertConfiguratoreRecord({
    record_key:  `gara|${gara.id}`,
    entity_type: "gara",
    contract_id: null,
    lot_id:      null,
    title:       gara.nome || "Gara senza nome",
    payload:     { ...gara, updatedAt: new Date().toISOString() },
  });
};

export const deleteGara = async (recordId) => {
  return deleteConfiguratoreRecord(recordId);
};

// Importa una gara come contratto nell'Archivio Contrattuale.
// Mappa capitolato, TOW (dall'offerta Excel) e catalogo (dall'offerta catalogo) senza file upload.
// { garaId, contractId, contractName }
export const importaGaraComContratto = async ({ garaId, contractId, contractName }) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/gare/importa-come-contratto`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ garaId, contractId, contractName }),
  });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) {
    const text = await response.text();
    let errMsg = text;
    try { const j = JSON.parse(text); errMsg = j.message || j.error || text; } catch {}
    throw new Error(errMsg);
  }
  return response.json();
};

// ── Release schedule per contratto ──────────────────────────────────────────
export const getReleaseSchedules = async (contractId) => {
  const params = new URLSearchParams({ entity_type: "release_calendar", contract_id: contractId });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000); // 20s timeout
  try {
    const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/records?${params}`, {
      headers: authHeaders(),
      signal: controller.signal,
    });
    if (!response.ok) return { records: [] };
    const data = await response.json();
    const records = Array.isArray(data) ? data : (data.records || data.data || []);
    return { records };
  } catch {
    return { records: [] };
  } finally {
    clearTimeout(timer);
  }
};

export const upsertReleaseSchedule = async (contractId, release) => {
  return upsertConfiguratoreRecord({
    record_key:  `${contractId}|release|${(release.name || "").replace(/\s+/g, "-").toLowerCase() || Date.now()}`,
    entity_type: "release_calendar",
    contract_id: contractId,
    lot_id:      null,
    title:       release.name || "Release senza nome",
    payload:     release,
  });
};

export const deleteReleaseSchedule = async (id) => {
  return deleteConfiguratoreRecord(id);
};

export const renameReleaseSchedule = async (contractId, id, oldName, newName) => {
  return upsertConfiguratoreRecord({
    id,
    record_key:  `${contractId}|release|${(newName || "").replace(/\s+/g, "-").toLowerCase()}`,
    entity_type: "release_calendar",
    contract_id: contractId,
    lot_id:      null,
    title:       newName,
    payload:     { name: newName, createdAt: new Date().toISOString() },
  });
};

// ── Configuratore Iniziative — AI (secondo parere e sviluppo) ───────────────────
export const testAiConnection = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/ai/test`, {
    method: "GET", headers: authHeaders(),
  });
  const text = await response.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = { message: text }; }
  return { ok: response.ok, status: response.status, ...data };
};

export const listAiModels = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/ai/models`, {
    method: "GET", headers: authHeaders(),
  });
  const text = await response.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = { message: text }; }
  return { ok: response.ok, status: response.status, ...data };
};

export const analyzeInitiativeWithAi = async (context) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/ai/analyze`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(context)
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`Risposta non valida dal server (HTTP ${response.status}): ${text.slice(0, 200)}`); }
  if (!response.ok) throw new Error(data?.message || `Errore HTTP ${response.status}`);
  return data;
};

export const analyzeDevelopmentWithAi = async (context) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/ai/development`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(context)
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`Risposta non valida dal server (HTTP ${response.status}): ${text.slice(0, 200)}`); }
  if (!response.ok) throw new Error(data?.message || `Errore HTTP ${response.status}`);
  return data;
};

// New helper endpoints to support Configuratore POC
export const analyzeInitiativeWithAiFast = async (context) => {
  // convenience wrapper to same endpoint; kept for backward compatibility
  return analyzeInitiativeWithAi(context);
};


export const getUserAccessLogSafe = async (username) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/editor-logins`, {
    headers: authHeaders()
  });

  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore recupero storico accessi");

  const allLogs = await response.json();

  // Debug: raw logs available in allLogs (suppressed to avoid noisy console output)

  // ✅ filtro utente (robusto)
  const userLogs = allLogs.filter(l => {
    const user =
      l.username ||
      l.userName ||
      l.user ||
      l.email ||
      "";

    return user.toLowerCase() === username.toLowerCase();
  });

  // ✅ mapping diretto se hai login/logout
  return userLogs.map((log, idx) => ({
    id: log.id || idx,
    loginAt:
      log.loginAt ||
      log.login ||
      log.accessTime ||
      log.timestamp ||
      null,
    logoutAt:
      log.logoutAt ||
      log.logout ||
      log.logoutTime ||
      null
  }));
};

export const getDbConfig = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/settings/db-config`, {
    headers: authHeaders()
  });
  if (!response.ok) throw new Error("Errore lettura configurazione DB");
  return response.json();
};

export const setDbConfig = async (config) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/settings/db-config`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(config)
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const testDbConnection = async (config) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/settings/test-db`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(config)
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const restartBackend = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/settings/restart`, {
    method: "POST",
    headers: authHeaders()
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const getAppSettings = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/settings/app`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore recupero impostazioni");
  return response.json();
};

export const setAppSettings = async (data) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/settings/app`, {
    method: "PUT",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore salvataggio impostazioni");
  return response.json();
};

export const resetData = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/settings/reset-data`, {
    method: "POST",
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore durante il reset dei dati");
  return response.json();
};

// ── TOW Impatto: % impatto per contratto (condivise tra tutti gli utenti) ─────

export const getTowImpatto = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/settings/tow-impatto`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) { console.error("[TOW] HTTP", response.status); return {}; }
  const text = await response.text();
  // raw response logged during development; keep minimal output
  try { return JSON.parse(text); } catch(e) { return {}; }
};

export const setTowImpatto = async (data) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/settings/tow-impatto`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(data)
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore salvataggio impatto TOW");
  return response.json();
};

export const updateConsumoTow = async (id, data) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/contratti/consumo-tow/${id}`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(data)
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const createConsumoTow = async (towContratto, valoriUnitari, qta, isCatalogo = {}) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/contratti/consumo-tow`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ towContratto, valoriUnitari, qta, isCatalogo })
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

// Crea un contratto figlio (non-BASE): il backend calcola i valori unitari
// applicando la % di sconto ai valori del contratto BASE
export const createConsumoTowFiglio = async (towContratto, sconto, qta, isCatalogo = {}) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/contratti/consumo-tow/figlio`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ towContratto, sconto, qta, isCatalogo })
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const deleteConsumoTowContratto = async (nome) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/contratti/consumo-tow/contratto/${encodeURIComponent(nome)}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

// ── Ambienti ─────────────────────────────────────────────────────────────────

export const getMyAmbienti = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/my-ambienti`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore recupero ambienti");
  return response.json();
};

export const switchAmbiente = async (ambienteId) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/auth/switch-ambiente`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ ambienteId })
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json(); // { token, ambienteId }
};

// ── SuperAdmin: gestione ambienti ────────────────────────────────────────────

export const getAllAmbienti = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/ambienti`, {
    headers: authHeaders()
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) throw new Error("Errore recupero ambienti");
  return response.json();
};

export const createAmbiente = async (codiceContratto, descrizione) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/ambienti`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ codiceContratto, descrizione })
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const getAmbientiUtenti = async (ambienteId) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/ambienti/${ambienteId}/utenti`, {
    headers: authHeaders()
  });
  if (!response.ok) throw new Error("Errore recupero utenti ambiente");
  return response.json();
};

export const addUtenteAmbiente = async (ambienteId, userId, ruolo) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/ambienti/${ambienteId}/utenti`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(Array.isArray(ruolo) ? { userId, ruoli: ruolo } : { userId, ruolo })
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const removeUtenteAmbiente = async (ambienteId, userId) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/ambienti/${ambienteId}/utenti/${userId}`, {
    method: "DELETE",
    headers: authHeaders()
  });
  if (!response.ok) throw new Error("Errore rimozione utente da ambiente");
  return response.json();
};

export const updateUtenteAmbienteRuolo = async (ambienteId, userId, ruolo) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/ambienti/${ambienteId}/utenti/${userId}`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(Array.isArray(ruolo) ? { ruoli: ruolo } : { ruolo })
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json();
};

export const updateDescrizioneAmbiente = async (ambienteId, descrizione) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/ambienti/${ambienteId}/descrizione`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify({ descrizione })
  });
  if (response.status === 401) throw new Error("401");
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text);
  }
  return response.json(); // { id, codiceContratto, descrizione }
};

// ---- Contratti Budget e Righe Societarie (ConsumoTow) ----

export const getContrattiBudget = async () => {
  const response = await fetch(API_BASE_URL + '/api/contratti/budget', { headers: authHeaders() });
  if (response.status === 401) throw new Error('401');
  if (!response.ok) throw new Error('Errore nel recupero budget contratti');
  return response.json();
};

export const saveContrattoBudget = async (payload) => {
  const method = payload.id ? 'PUT' : 'POST';
  const url = payload.id ? API_BASE_URL + '/api/contratti/budget/' + payload.id : API_BASE_URL + '/api/contratti/budget';
  const response = await fetch(url, { method, headers: authHeaders(), body: JSON.stringify(payload) });
  if (response.status === 401) throw new Error('401');
  if (!response.ok) throw new Error('Errore nel salvataggio budget contratto');
  return response.json();
};

export const deleteContrattoBudget = async (id) => {
  const response = await fetch(API_BASE_URL + '/api/contratti/budget/' + id, { method: 'DELETE', headers: authHeaders() });
  if (response.status === 401) throw new Error('401');
  if (!response.ok) throw new Error('Errore eliminazione budget contratto');
};

export const getConsumoTowRighe = async () => {
  const response = await fetch(API_BASE_URL + '/api/contratti/consumo-tow-righe', { headers: authHeaders() });
  if (response.status === 401) throw new Error('401');
  if (!response.ok) throw new Error('Errore nel recupero righe ConsumoTOW');
  return response.json();
};

export const saveConsumoTowRiga = async (payload) => {
  const method = payload.id ? 'PUT' : 'POST';
  const url = payload.id ? API_BASE_URL + '/api/contratti/consumo-tow-righe/' + payload.id : API_BASE_URL + '/api/contratti/consumo-tow-righe';
  const response = await fetch(url, { method, headers: authHeaders(), body: JSON.stringify(payload) });
  if (response.status === 401) throw new Error('401');
  if (!response.ok) throw new Error('Errore nel salvataggio riga ConsumoTOW');
  return response.json();
};

export const deleteConsumoTowRiga = async (id) => {
  const response = await fetch(API_BASE_URL + '/api/contratti/consumo-tow-righe/' + id, { method: 'DELETE', headers: authHeaders() });
  if (response.status === 401) throw new Error('401');
  if (!response.ok) throw new Error('Errore eliminazione riga ConsumoTOW');
};

// ── RTI & SUBCO (righe ripartizione importi per società) ─────────────────────

export const getRtiSocieta = async () => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/rti-societa`, { headers: authHeaders() });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) throw new Error('Errore caricamento RTI');
  return r.json();
};

export const createRtiSocieta = async (dto) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/rti-societa`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify(dto),
  });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) throw new Error('Errore creazione riga RTI');
  return r.json();
};

export const updateRtiSocieta = async (id, dto) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/rti-societa/${id}`, {
    method: 'PUT', headers: authHeaders(), body: JSON.stringify(dto),
  });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) throw new Error('Errore aggiornamento riga RTI');
  return r.json();
};

export const deleteRtiSocieta = async (id) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/rti-societa/${id}`, {
    method: 'DELETE', headers: authHeaders(),
  });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) throw new Error('Errore eliminazione riga RTI');
};

export const bulkImportRtiSocieta = async (righe) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/rti-societa/bulk`, {
    method: 'POST', headers: authHeaders(), body: JSON.stringify(righe),
  });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) throw new Error('Errore import RTI');
  return r.json();
};

// ── Ordini di Consegna ────────────────────────────────────────────────────────
export const getOrdiniConsegna = async () => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/tools/ordini`, { headers: authHeaders() });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) throw new Error('Errore caricamento ordini');
  return r.json();
};

export const updateOrdineConsegna = async (id, data) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/tools/ordini/${id}`, {
    method: 'PUT',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) throw new Error('Errore aggiornamento ordine');
  return r.json();
};

// ── Reset MEV + ConsumoTow ────────────────────────────────────────────────────
export const resetMevAndConsumoTow = async () => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/mev/reset-all`, {
    method: 'DELETE', headers: authHeaders(),
  });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) {
    const msg = await r.text().catch(() => 'Errore sconosciuto');
    throw new Error(msg);
  }
  return r.json();
};

export const deleteMev = async (id) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/mev/${id}`, {
    method: 'DELETE', headers: authHeaders(),
  });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) {
    const msg = await r.text().catch(() => 'Errore sconosciuto');
    throw new Error(msg);
  }
  return r.json();
};

// ── Permessi Client ───────────────────────────────────────────────────────────

export const getClientPages = async (userId) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/client-permissions/pages/${userId}`, { headers: authHeaders() });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) throw new Error('Errore recupero pagine utente');
  return r.json();
};

export const setClientPages = async (userId, pageIds) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/client-permissions/pages/${userId}`, {
    method: 'PUT', headers: authHeaders(),
    body: JSON.stringify(pageIds),
  });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) throw new Error('Errore salvataggio pagine utente');
  return r.json();
};

export const getClientContratti = async (userId) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/client-permissions/contratti/${userId}`, { headers: authHeaders() });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) throw new Error('Errore recupero contratti utente');
  return r.json();
};

export const setClientContratti = async (userId, ambienteId, towContratti) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/client-permissions/contratti/${userId}`, {
    method: 'PUT', headers: authHeaders(),
    body: JSON.stringify({ ambienteId, towContratti }),
  });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) throw new Error('Errore salvataggio contratti utente');
  return r.json();
};

export const getMyPages = async () => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/client-permissions/my-pages`, { headers: authHeaders() });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) return [];
  return r.json();
};

export const getMyContratti = async () => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/client-permissions/my-contratti`, { headers: authHeaders() });
  if (r.status === 401) throw new Error('401');
  if (!r.ok) return [];
  return r.json();
};

// ── Report Avanzamenti ────────────────────────────────────────────────────────
export const getReleaseProgress = async (contractId, release) => {
  const qs = new URLSearchParams({ contractId, ...(release ? { release } : {}) }).toString();
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/release-progress?${qs}`, { headers: authHeaders() });
  if (r.status === 401 || r.status === 403) throw new Error(JSON.stringify({ status: r.status }));
  if (!r.ok) throw new Error("Errore lettura avanzamenti");
  return r.json();
};

export const putReleaseProgress = async (contractId, release, payload) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/release-progress`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify({ contractId, release, payload }),
  });
  if (r.status === 401 || r.status === 403) throw new Error(JSON.stringify({ status: r.status }));
  if (!r.ok) { const t = await r.text(); throw new Error(t); }
  return r.json();
};

export const deleteAllReleaseProgress = async (contractId, release) => {
  const qs = new URLSearchParams({ contractId, ...(release ? { release } : {}) }).toString();
  const r = await fetchWithRefresh(
    `${API_BASE_URL}/api/configuratore/release-progress?${qs}`,
    { method: "DELETE", headers: authHeaders() }
  );
  if (r.status === 401 || r.status === 403) throw new Error(JSON.stringify({ status: r.status }));
  if (!r.ok) { const t = await r.text(); throw new Error(t); }
  return r.json();
};

// ── App Role Permissions ─────────────────────────────────────────────────────

/**
 * Restituisce la matrice completa { appId, appLabel, role, canView, canEdit }.
 * Solo Admin/SuperAdmin la usano per modificarla.
 */
export const getAppRolePermissions = async () => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/app-role-permissions`, {
    headers: authHeaders(),
  });
  if (!r.ok) return [];
  return r.json();
};

/**
 * Salva l'intera matrice modificata.
 * @param {Array<{appId,role,canView,canEdit}>} perms
 */
export const putAppRolePermissions = async (perms) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/app-role-permissions`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(perms),
  });
  if (!r.ok) { const t = await r.text(); throw new Error(t); }
  // Il backend ritorna { saved: true } — parsing sicuro
  try { return await r.json(); } catch { return { saved: true }; }
};

/**
 * Restituisce i permessi dell'utente corrente: [{ appId, canView, canEdit }].
 * Chiamato al login per applicare le guard alle route.
 */
export const getMyAppPermissions = async () => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/app-role-permissions/my`, {
    headers: authHeaders(),
  });
  if (!r.ok) return [];
  return r.json();
};

// ── Team ─────────────────────────────────────────────────────────────────────
export const getTeam = async () => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team`, { headers: authHeaders() });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) throw new Error("Errore caricamento team");
  return r.json();
};

export const createTeamMember = async (payload) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team`, {
    method: "POST", headers: authHeaders(), body: JSON.stringify(payload),
  });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) throw new Error("Errore creazione membro");
  return r.json();
};

export const updateTeamMember = async (id, payload) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/${id}`, {
    method: "PUT", headers: authHeaders(), body: JSON.stringify(payload),
  });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) throw new Error("Errore aggiornamento membro");
  return r.json();
};

export const deleteTeamMember = async (id) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/${id}`, {
    method: "DELETE", headers: authHeaders(),
  });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) throw new Error("Errore eliminazione membro");
};

export const importTeam = async (rows) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/import`, {
    method: "POST", headers: authHeaders(), body: JSON.stringify(rows),
  });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) {
    const text = await r.text().catch(() => `HTTP ${r.status}`);
    throw new Error(`HTTP ${r.status}: ${text}`);
  }
  return r.json();
};

// Foglio «Costo Team»: risorse e giornate per mese. Non toglie nessuno; ritorna cosa e' stato creato, aggiornato e saltato.
export const importTeamCost = async (rows) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/import-cost`, {
    method: "POST", headers: authHeaders(), body: JSON.stringify({ rows }),
  });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) {
    const body = await r.json().catch(() => null);
    throw new Error(body?.message || `HTTP ${r.status}`);
  }
  return r.json();
};
// ── Anagrafica aziendale (file BCS): scegliere una persona per compilare la scheda di una risorsa. Solo Admin e SuperAdmin. ──
const staffCall = async (path, { method = "GET", body, fallback = "Operazione non riuscita" } = {}) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/staff${path}`, { method, headers: authHeaders(), body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) { const data = await r.json().catch(() => null); throw new Error(data?.message || `${fallback} (${r.status})`); }
  return r.status === 204 ? null : r.json();
};
export const getStaffStatus = () => staffCall("", { fallback: "Anagrafica non disponibile" });
export const searchStaff = (q, limit = 30) => staffCall(`/search?q=${encodeURIComponent(q)}&limit=${limit}`, { fallback: "Ricerca non riuscita" });
export const importStaff = (rows, fileName, fileDate, apply = false) => staffCall("/import", { method: "POST", body: { rows, fileName, fileDate: fileDate || null, apply: !!apply }, fallback: "Caricamento dell'anagrafica non riuscito" });
export const setStaffFactor = (factor) => staffCall("/factor", { method: "PUT", body: { factor }, fallback: "Coefficiente non salvato" });
export const compareStaff = () => staffCall("/compare", { fallback: "Confronto non riuscito" });
export const applyStaffChanges = (changes) => staffCall("/apply", { method: "POST", body: { changes }, fallback: "Aggiornamento non riuscito" });
// Le giornate di ogni risorsa per mese: [{ memberId, month: "2026-03", days }]
export const getTeamEfforts = async () => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/efforts`, { headers: authHeaders() });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) throw new Error("Errore caricamento giornate");
  return r.json();
};

// Links to a catalog contract that no longer exists (revisions and evaluations). Reading and repairing; the preview writes nothing.
export const getContractOrphans = async () => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/contracts/orphans`, { headers: authHeaders() });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.message || (response.status === 404 ? "Il backend non espone ancora il controllo dei collegamenti: aggiorna il backend DEV." : `Collegamenti contratti: errore ${response.status}`)); }
  return response.json();
};
export const repairContractLinks = async (toContractId, { preview = false } = {}) => {
  const response = await fetchWithRefresh(`${API_BASE_URL}/api/configuratore/contracts/repair${preview ? '/preview' : ''}`, { method: "POST", headers: authHeaders(), body: JSON.stringify({ toContractId }) });
  if (response.status === 401 || response.status === 403) throw new Error(JSON.stringify({ status: response.status }));
  const body = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(body.message || (response.status === 404 ? "Il backend non espone ancora la riparazione dei collegamenti: aggiorna il backend DEV." : `Riparazione collegamenti: errore ${response.status}`)); error.status = response.status; error.details = body; throw error; }
  return body;
};

// ── Team · Gestione Presenze ──────────────────────────────────────────────────
const absenceFail = async (response, fallback) => { const body = await response.json().catch(() => ({})); throw new Error(body.message || `${fallback} (${response.status})`); };
export const getAbsences = async (from, to) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/absences?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { headers: authHeaders() });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) await absenceFail(r, "Errore caricamento ferie");
  return r.json();
};
const absenceWrite = async (path, method, body, fallback) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/absences/${path}`, { method, headers: authHeaders(), body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) await absenceFail(r, fallback);
  return r.status === 204 ? null : r.json();
};
export const setAbsenceDay = (memberId, day, kind) => absenceWrite("day", "PUT", { memberId, day, kind: kind || null }, "Salvataggio non riuscito");
export const setAbsenceRange = (memberId, from, to, kind, overwriteExisting = false) => absenceWrite("range", "PUT", { memberId, from, to, kind: kind || null, overwriteExisting }, "Salvataggio non riuscito");
// Le X, M e P create dall'import «Costo Team» diventano giorni di lavoro (L, LM, LP). Senza «apply» mostra solo cosa cambierebbe.
export const convertImportedDays = (apply = false) => absenceWrite("convert-import", "POST", { apply: !!apply }, "Conversione non riuscita");
export const fillWorkDays = (from, to, apply = false) => absenceWrite("fill-work", "POST", { from, to, apply: !!apply }, "Inserimento dei giorni di lavoro non riuscito");
export const addTeamHoliday = (day, name) => absenceWrite("holidays", "POST", { day, name }, "Festività non salvata");
export const deleteTeamHoliday = (id) => absenceWrite(`holidays/${id}`, "DELETE", undefined, "Festività non eliminata");
const absenceForm = (file, extra = {}) => { const form = new FormData(); form.append("file", file); Object.entries(extra).forEach(([key, value]) => form.append(key, typeof value === "string" ? value : String(value))); return form; };
const absenceUpload = async (path, form, fallback) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/absences/${path}`, { method: "POST", headers: { Authorization: `Bearer ${localStorage.getItem("jwt") || ""}` }, body: form });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) await absenceFail(r, fallback);
  return r.json();
};
export const previewAbsenceImport = (file) => absenceUpload("import/preview", absenceForm(file), "File non letto");
export const applyAbsenceImport = (file, matches, { replace = false, addClosures = false } = {}) => absenceUpload("import/apply", absenceForm(file, { matches: JSON.stringify(matches), replace, addClosures }), "Importazione non riuscita");
export const downloadAbsencesExcel = async (from, to) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/absences/export?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { headers: authHeaders() });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) await absenceFail(r, "Esportazione non riuscita");
  saveBlob(await r.blob(), fileNameFrom(r, `Gestione Presenze ${from.slice(0, 7).replace("-", "")}-${to.slice(0, 7).replace("-", "")}.xlsx`));
};

// ── Team · accesso all'app per un membro (account + contratto in un passo) ───
const teamAccessFail = async (r, fallback) => { const body = await r.json().catch(() => ({})); const error = new Error(body.message || `${fallback} (${r.status})`); error.status = r.status; throw error; };
export const getTeamMemberAccess = async (id) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/${id}/access`, { headers: authHeaders() });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) await teamAccessFail(r, "Accesso non leggibile");
  return r.json();
};
export const grantTeamMemberAccess = async (id, { username, password, accountRole, contractRoles }) => {
  const r = await fetchWithRefresh(`${API_BASE_URL}/api/team/${id}/access`, { method: "POST", headers: authHeaders(), body: JSON.stringify({ username, password, accountRole, contractRoles }) });
  if (r.status === 401) throw new Error("401");
  if (!r.ok) await teamAccessFail(r, "Accesso non creato");
  return r.json();
};
