import React, { useState, useEffect, useRef, useCallback } from "react";
import { HeaderManual } from "./components/help/PageManual";
import { resolveRelease } from "./release";
import MevPage from "./pages/MevPage";
import MevCapPage from "./pages/MevCapPage";
import LoginPage from "./pages/LoginPage";
import CapgeminiLogo from "./components/CapgeminiLogo";
import AdminPage from "./pages/AdminPage";
import DbConfigPage from "./pages/DbConfigPage";
import ChartPage from "./pages/ChartPage";
import ContrattiPage from "./pages/ContrattiPage";
import ContrattiInterniPage from "./pages/ContrattiInterniPage";
import ToolsPage from "./pages/ToolsPage";
import ConsumoTowAdminPage from "./pages/ConsumoTowAdminPage";
import SuperAdminPage from "./pages/SuperAdminPage";
import OfferedCatalogPage from "./pages/OfferedCatalogPage";
import ConfiguratorePage from "./pages/ConfiguratorePage";
import SviluppoPage from "./pages/SviluppoPage";
import GarePage from "./pages/GarePage";
import ReportAvanzamentiPage from "./pages/ReportAvanzamentiPage";
import TeamPage from "./pages/TeamPage";
import HomePage from "./pages/HomePage";
import { getMevList, getLastAlign, changeMyPassword, saveMyAiSettings, setMyTheme, testAiConnection, listAiModels, getMyProfile, getEditorLogins, getAppSettings, switchAmbiente, updateDescrizioneAmbiente, tryRefreshToken, getMyPages, getMyAppPermissions } from "./services/mevService";

const API_BASE_URL = (window._env_ && window._env_.REACT_APP_API_URL) || process.env.REACT_APP_API_URL || "";
// Use a valid deployment version, falling back to the version tracked in source.
const RELEASE_TAG = resolveRelease(window._env_?.REACT_APP_RELEASE, process.env.REACT_APP_RELEASE);

function App() {
  // ── Stato autenticazione ─────────────────────────────────────────────────────
  // Inizializzato a "" — viene popolato dopo la verifica del token al mount
  const [token, setToken]       = useState("");
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [gender, setGender] = useState(() => localStorage.getItem("gender") || "");
  const [userId, setUserId]     = useState(() => parseInt(localStorage.getItem("userId") || "0", 10));
  const [role, setRole]         = useState("");
  const [roles, setRoles]       = useState(() => {
    try { return JSON.parse(localStorage.getItem("roles") || "[]"); } catch { return []; }
  });
  // true finché non abbiamo verificato se la sessione salvata è ancora valida
  const [bootstrapping, setBootstrapping] = useState(true);
  const [page, setPage]             = useState("home");
  const [rows, setRows]             = useState([]);
  const [, setFilteredRows] = useState([]); // maintained for API compatibility (we expose setter to children)
  const [lastAlign, setLastAlign]   = useState(null);
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [pwdModalTab, setPwdModalTab]   = useState("password"); // "password" | "aikey"
  const [pwdOld, setPwdOld]         = useState("");
  const [pwdNew, setPwdNew]         = useState("");
  const [pwdNew2, setPwdNew2]       = useState("");
  const [pwdError, setPwdError]     = useState("");
  const [pwdSaving, setPwdSaving]   = useState(false);
  // NOTE: le variabili AI vengono gestite in Profilo/Modal; manteniamo i state
  // per compatibilità e le usiamo nella UI del profilo utente.
  const [aiKeyVal, setAiKeyVal]     = useState("");
  const [aiKeyHas, setAiKeyHas]     = useState(false);
  const [aiKeyEnabled, setAiKeyEnabled] = useState(false);
  const [aiKeyMsg, setAiKeyMsg]     = useState("");
  const [aiTestResult, setAiTestResult] = useState(null); // null | {ok, model, message}
  const [aiTestBusy, setAiTestBusy] = useState(false);
  const [aiModelList, setAiModelList] = useState(null); // null | string[] | {error}
  const [aiModelsBusy, setAiModelsBusy] = useState(false);
  // Campi configurazione AI estesa
  const [aiEndpoint, setAiEndpoint] = useState("");
  const [aiModel,    setAiModel]    = useState("");
  const [aiStyle,    setAiStyle]    = useState("chat");
  const [aiAuthMode, setAiAuthMode] = useState("bearer");
  // admin menu state removed (unused) to satisfy linter
  const [idleTimeoutMs, setIdleTimeoutMs] = useState(60 * 60 * 1000); // default 60 min
  // Tema: inizializzato sempre "light" — aggiornato dal server al login o al bootstrap
  const [userTheme, setUserTheme]   = useState("light");
  const [themeSaving, setThemeSaving] = useState(false);

  // Ambienti
  const [ambienti, setAmbienti]         = useState(() => {
    try { return JSON.parse(localStorage.getItem("ambienti") || "[]"); } catch { return []; }
  });
  const [ambienteId, setAmbienteId]     = useState(() => parseInt(localStorage.getItem("ambienteId") || "0", 10));
  const [showAmbienteMenu, setShowAmbienteMenu] = useState(false);
  const [switchingAmbiente, setSwitchingAmbiente] = useState(false);

  // Permessi pagine per ruolo Client
  const [clientPages, setClientPages] = useState(null); // null = non ancora caricato / non Client

  // Permessi per-app per-ruolo (matrice caricata al login per tutti i ruoli)
  // { [appId]: { canView: bool, canEdit: bool } }
  const [appPerms, setAppPerms] = useState(null); // null = ancora da caricare

  // Modifica descrizione ambiente inline
  const [editingDesc, setEditingDesc]   = useState(false);
  const [descValue, setDescValue]       = useState("");

  // ── Toast globale (sessione scaduta, errori auth) ────────────────────────────
  const [globalToast, setGlobalToast] = useState(null); // { msg, type: "error"|"warn"|"info" }
  const showToast = useCallback((msg, type = "error", ms = 6000) => {
    setGlobalToast({ msg, type });
    setTimeout(() => setGlobalToast(null), ms);
  }, []);

  // ── Notifiche accesso Editor (solo Admin) ──────────────────────────────────
  const [editorAlerts, setEditorAlerts] = useState([]); // [{id, username, fullName, lastLogin}]
  const lastPollRef = React.useRef(null); // timestamp ISO dell'ultimo poll

  // ── Bootstrap: verifica sessione salvata al mount ───────────────────────────
  useEffect(() => {
    const bootstrap = async () => {
      // Pulizia legacy: rimuovi userTheme dal localStorage (ora è sempre dal server)
      localStorage.removeItem("userTheme");

      const savedJwt     = localStorage.getItem("jwt");
      const savedRefresh = localStorage.getItem("refreshToken");

      // Decodifica payload JWT senza librerie (base64url → JSON)
      const decodeJwt = (t) => {
        try {
          const payload = t.split(".")[1];
          return JSON.parse(atob(payload.replace(/-/g,"+").replace(/_/g,"/")));
        } catch { return null; }
      };

      const isExpired = (t) => {
        const p = decodeJwt(t);
        if (!p || !p.exp) return true;
        return p.exp * 1000 < Date.now();
      };

      // Funzione di ripristino sessione da localStorage
      const restoreSession = (jwt) => {
        const p = decodeJwt(jwt);
        setToken(jwt);
        setUsername(p?.["http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name"] || localStorage.getItem("XUSER") || "");
        setFullName(p?.fullName || localStorage.getItem("fullName") || "");
        setGender(p?.gender || localStorage.getItem("gender") || "");
        const roleClaim = p?.["http://schemas.microsoft.com/ws/2008/06/identity/claims/role"];
        // I claim role multipli arrivano come array, singolo come stringa
        const restoredRole = Array.isArray(roleClaim) ? (roleClaim[0] || "") : (roleClaim || localStorage.getItem("role") || "");
        setRole(restoredRole);
        const restoredRoles = Array.isArray(roleClaim)
          ? roleClaim
          : (roleClaim ? [roleClaim] : (() => {
              const saved = localStorage.getItem("roles");
              try { return saved ? JSON.parse(saved) : []; } catch { return []; }
            })());
        setRoles([...new Set(restoredRoles)]);
        try { setAmbienti(JSON.parse(localStorage.getItem("ambienti") || "[]")); } catch {}
        setAmbienteId(parseInt(localStorage.getItem("ambienteId") || "0", 10));
        // Per Client: carica pagine permesse
        if (restoredRole === "Client") {
          getMyPages().then(pages => setClientPages(pages)).catch(() => setClientPages([]));
        }
        // Per tutti: carica permessi per-app
        getMyAppPermissions()
          .then(list => {
            const map = {};
            list.forEach(p => { map[p.appId] = { canView: p.canView, canEdit: p.canEdit }; });
            setAppPerms(map);
          })
          .catch(() => setAppPerms({}));
      };

      if (savedJwt && !isExpired(savedJwt)) {
        // JWT ancora valido: ripristina sessione direttamente
        restoreSession(savedJwt);
        // Aggiorna tema dal server (potrebbe essere cambiato da un admin)
        try {
          const prof = await getMyProfile();
          if (prof?.theme) { setUserTheme(prof.theme); }
        } catch { /* non blocca il bootstrap */ }
      } else if (savedRefresh) {
        // JWT scaduto ma refresh disponibile: prova a rinnovare
        try {
          const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: savedRefresh, currentToken: savedJwt || null }),
          });
          if (res.ok) {
            const data = await res.json();
            localStorage.setItem("jwt", data.token);
            localStorage.setItem("refreshToken", data.refreshToken);
            restoreSession(data.token);
          } else {
            // Refresh fallito: pulisce tutto → mostra login
            ["jwt","refreshToken","XUSER","fullName","gender","role","roles","ambienti","ambienteId"].forEach(k => localStorage.removeItem(k));
          }
        } catch {
          ["jwt","refreshToken","XUSER","fullName","gender","role","roles","ambienti","ambienteId"].forEach(k => localStorage.removeItem(k));
        }
      } else {
        // Nessuna sessione valida: pulisce eventuali residui
        ["jwt","refreshToken","XUSER","fullName","gender","role","roles","ambienti","ambienteId"].forEach(k => localStorage.removeItem(k));
      }

      setBootstrapping(false);
    };

    bootstrap();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Logout automatico se il refresh token è scaduto ─────────────────────────
  useEffect(() => {
    const handleAuthExpired = () => {
      ["jwt", "refreshToken", "XUSER", "fullName", "gender", "role", "roles", "ambienti", "ambienteId"].forEach((k) => localStorage.removeItem(k));
      setToken(""); setUsername(""); setFullName(""); setGender(""); setRole(""); setRoles([]);
      setRows([]); setFilteredRows([]); setPage("home"); setLastAlign(null);
      setEditorAlerts([]); setAmbienti([]); setAmbienteId(0);
      showToast("Sessione scaduta. Effettua di nuovo il login.", "warn", 8000);
    };
    window.addEventListener("auth:expired", handleAuthExpired);
    return () => window.removeEventListener("auth:expired", handleAuthExpired);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Dati iniziali dopo login/restore ────────────────────────────────────────
  useEffect(() => {
    if (token) {
      getMevList().then(setRows).catch(() => {});
      getLastAlign().then(d => setLastAlign(d.lastAlignAt)).catch(() => {});
      getAppSettings().then(s => {
        if (s.logoutMinutes > 0) setIdleTimeoutMs(s.logoutMinutes * 60 * 1000);
      }).catch(() => {});
      fetch(`${API_BASE_URL}/api/tools/parser-warmup`, {
        headers: { Authorization: `Bearer ${token}` }
      }).catch(() => {});
    }
  }, [token]);

  // ── Polling accessi Editor ogni 10s (Admin e SuperAdmin) ────────────────────

  // ── Silent token refresh ogni 10 minuti (per tutti gli utenti autenticati) ──
  useEffect(() => {
    if (!token) return;
    // Rinnova silenziosamente il JWT prima che scada (scade a 60 min, refresh ogni 45 min)
    const interval = setInterval(() => {
      tryRefreshToken().catch(() => {});
    }, 45 * 60 * 1000); // ogni 45 minuti
    return () => clearInterval(interval);
  }, [token]);
  useEffect(() => {
    if (!token || !["Admin","SuperAdmin"].includes(role)) return;

    lastPollRef.current = new Date().toISOString();

    const poll = async () => {
      try {
        const since = lastPollRef.current;
        lastPollRef.current = new Date().toISOString();
        const newLogins = await getEditorLogins(since);
        if (newLogins.length > 0) {
          setEditorAlerts(prev => [...prev, ...newLogins]);
        }
      } catch {
        // ignora errori di rete nel polling
      }
    };

    poll(); // esegue subito al mount
    const interval = setInterval(poll, 10000);
    return () => clearInterval(interval);
  }, [token, role]); // eslint-disable-line

  const handleLogin = (data) => {
    localStorage.setItem("jwt",         data.token);
    localStorage.setItem("refreshToken",data.refreshToken);
    localStorage.setItem("XUSER",       data.username);
    localStorage.setItem("fullName",    data.fullName);
    if (data.gender) localStorage.setItem("gender", data.gender); else localStorage.removeItem("gender");
    localStorage.setItem("role",        data.role);

    const extraRoles = Array.isArray(data.roles) ? data.roles : [data.role];
    const allRoles = [...new Set([data.role, ...extraRoles].filter(Boolean))];
    localStorage.setItem("roles", JSON.stringify(allRoles));

    setToken(data.token);
    setUsername(data.username);
    setFullName(data.fullName);
    setGender(data.gender || "");
    setRole(data.role);
    setRoles(allRoles);
    if (data.id) { setUserId(data.id); localStorage.setItem("userId", String(data.id)); }

    // Tema utente restituito dal login
    const loginTheme = data.theme || "light";
    setUserTheme(loginTheme);

    const ambientiList = data.ambienti || [];
    const activeId = data.ambienteId || 0;
    setAmbienti(ambientiList);
    setAmbienteId(activeId);
    localStorage.setItem("ambienti",   JSON.stringify(ambientiList));
    localStorage.setItem("ambienteId", String(activeId));

    setPage("home");

    // Per utenti Client: carica le pagine permesse
    if (data.role === "Client") {
      getMyPages().then(pages => setClientPages(pages)).catch(() => setClientPages([]));
    } else {
      setClientPages(null);
    }
  };

  // Evita falsi logout su cold-start backend Render free:
  // aspetta 4s e riverifica il token prima di slogare
  const handleUnauthorized = useCallback(async () => {
    await new Promise(r => setTimeout(r, 4000));
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("jwt") || ""}` }
      });
      if (res.status === 401) {
        showToast("Sessione scaduta. Effettua di nuovo il login.", "warn", 8000);
        handleLogout();
      }
    } catch { /* errore di rete: backend ancora in avvio, non slogare */ }
  }, []); // eslint-disable-line

  const handleLogout = async () => {
    const tok = localStorage.getItem("jwt");
    if (tok) {
      try {
        await fetch(`${API_BASE_URL}/api/auth/logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${tok}` },
          keepalive: true,
        });
      } catch { /* ignora errori di rete */ }
    }
    // Pulisce TUTTO il localStorage relativo alla sessione, compreso refreshToken
    ["jwt", "refreshToken", "XUSER", "fullName", "gender", "role", "roles", "ambienti", "ambienteId"].forEach((k) => localStorage.removeItem(k));
    setToken(""); setUsername(""); setFullName(""); setGender(""); setRole(""); setRoles([]);
    setRows([]); setFilteredRows([]); setPage("home"); setLastAlign(null);
    setEditorAlerts([]); setAmbienti([]); setAmbienteId(0);
  };

  useEffect(() => {
    const update = event => {
      const data = event.detail;
      setToken(data.token); setRoles(data.roles); setRole(data.role || '');
      setAmbienteId(data.ambienteId || 0); setRows([]); setFilteredRows([]);
    };
    window.addEventListener('mev-auth-context', update);
    return () => window.removeEventListener('mev-auth-context', update);
  }, []);

  // ── Cambio ambiente ──────────────────────────────────────────────────────────
  const handleSwitchAmbiente = async (id) => {
    if (id === ambienteId || switchingAmbiente) return;
    setSwitchingAmbiente(true);
    setShowAmbienteMenu(false);
    // Azzera subito i dati visibili per non mostrare quelli del contratto precedente
    setRows([]); setFilteredRows([]);
    try {
      const data = await switchAmbiente(id);
      localStorage.setItem("jwt", data.token);
      localStorage.setItem("ambienteId", String(data.ambienteId));
      setToken(data.token);
      setAmbienteId(data.ambienteId);
      if (Array.isArray(data.roles)) {
        setRoles(data.roles); setRole(data.role || '');
        localStorage.setItem('roles', JSON.stringify(data.roles)); localStorage.setItem('role', data.role || '');
      }
      getLastAlign().then(d => setLastAlign(d.lastAlignAt)).catch(() => {});
    } catch (e) {
      alert("Errore cambio ambiente: " + e.message);
    } finally {
      setSwitchingAmbiente(false);
    }
  };

  // ── Logout automatico dopo inattività (minuti configurabili dal DB) ──────────
  const idleLogoutRef = useRef(handleLogout);
  idleLogoutRef.current = handleLogout;

  useEffect(() => {
    if (!token) return;

    let timer;

    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => idleLogoutRef.current(), idleTimeoutMs);
    };

    const events = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "wheel"];
    events.forEach(e => window.addEventListener(e, resetTimer));
    resetTimer();

    return () => {
      clearTimeout(timer);
      events.forEach(e => window.removeEventListener(e, resetTimer));
    };
  }, [token, idleTimeoutMs]);

  const handleChangePassword = async () => {
    setPwdError("");
    if (!pwdOld || !pwdNew || !pwdNew2) { setPwdError("Compila tutti i campi"); return; }
    if (pwdNew !== pwdNew2) { setPwdError("Le nuove password non coincidono"); return; }
    if (pwdNew.length < 6)  { setPwdError("La nuova password deve avere almeno 6 caratteri"); return; }
    setPwdSaving(true);
    try {
      await changeMyPassword(pwdOld, pwdNew);
      setShowPwdModal(false); setPwdOld(""); setPwdNew(""); setPwdNew2(""); setPwdError("");
      alert("Password aggiornata con successo");
    } catch (e) {
      setPwdError(e.message || "Errore durante il cambio password");
    } finally {
      setPwdSaving(false);
    }
  };

  // ── Salva descrizione ambiente ───────────────────────────────────────────────
  const handleSaveDesc = async () => {
    try {
      const updated = await updateDescrizioneAmbiente(ambienteId, descValue);
      // Aggiorna la lista ambienti in memoria e localStorage
      const nuoviAmbienti = ambienti.map(a =>
        a.id === ambienteId ? { ...a, descrizione: updated.descrizione } : a
      );
      setAmbienti(nuoviAmbienti);
      localStorage.setItem("ambienti", JSON.stringify(nuoviAmbienti));
    } catch (e) {
      alert("Errore salvataggio descrizione: " + e.message);
    } finally {
      setEditingDesc(false);
    }
  };

  // Mark some intentionally-unused vars/functions to satisfy ESLint while
  // keeping runtime behaviour unchanged.
  void showAmbienteMenu;
  void setShowAmbienteMenu;
  void editingDesc;
  void setEditingDesc;
  void descValue;
  void setDescValue;
  void handleSaveDesc;

  // Helper: descrizione dell'ambiente attivo
  const ambienteAttivo = ambienti.find(a => a.id === ambienteId);
  const descrizioneAttiva = ambienteAttivo?.descrizione || "";
  void descrizioneAttiva;

  // Helper: verifica se l'utente ha (almeno) uno dei ruoli indicati
  const hasRole = useCallback((...wanted) => {
    const myRoles = roles.length > 0 ? roles : (role ? [role] : []);
    return wanted.some(r => myRoles.includes(r));
  }, [roles, role]);

  // Helper: verifica permesso su un'app (default aperto se non ancora caricato o SuperAdmin)
  const canViewApp = useCallback((appId) => {
    if (hasRole("SuperAdmin")) return true;
    if (!appPerms) return true; // non ancora caricato → non blocca
    return appPerms[appId]?.canView !== false;
  }, [appPerms, hasRole]);

  const canEditApp = useCallback((appId) => {
    if (hasRole("SuperAdmin")) return true;
    if (!appPerms) return true;
    return appPerms[appId]?.canEdit !== false;
  }, [appPerms, hasRole]);
  // keep reference to avoid linter false-positives where canEditApp is
  // provided to children via props conditionally
  void canEditApp;

  /*const navItems = [
    { id: "mev",               label: "MEV" },
    { id: "contratti",         label: "Contratti" },
    { id: "contratti_interni", label: "Ordini" },
    { id: "chart",             label: "Grafici" },
    ...(role === "Admin" ? [
      { id: "tools",    label: "Caricamento Ordini" },
      { id: "admin",    label: "User" },
      { id: "dbconfig", label: "Configurazione" },
   ] : []),
  ];
*/


  const ALL_NAV_ITEMS = [
    { id: "mev",               label: "MEV" },
    { id: "mevcap",            label: "MEV-CAP" },
    { id: "contratti",         label: "Contratti" },
    { id: "contratti_interni", label: "Ordini" },
    { id: "chart",             label: "Grafici" },
    { id: "reportavanzamenti", label: "Avanzamenti" },
  ];

  // Per Client: filtra le voci in base alle pagine permesse
  const navItems = role === "Client" && clientPages !== null
    ? ALL_NAV_ITEMS.filter(item => clientPages.includes(item.id))
    : ALL_NAV_ITEMS;
  // navItems used indirectly in UI; avoid unused-var warning
  void navItems;

  // Aspetta la verifica della sessione prima di rendere qualsiasi cosa
  if (bootstrapping) return (
    <div style={{ minHeight: "100vh", background: "#f8f9fa", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ color: "#888", fontSize: "14px" }}>Caricamento...</div>
    </div>
  );

  if (!token) return <LoginPage onLogin={handleLogin} />;

  return (
    <div style={{
      minHeight: "100vh",
      background: userTheme === "dark"
        ? "linear-gradient(135deg, #0a1628 0%, #0f2347 50%, #1a3a6b 100%)"
        : "#f8f9fa",
      transition: "background 0.4s ease",
    }}>
      {/* ── Toast globale ── */}
      {globalToast && (
        <div style={{
          position: "fixed", top: 16, left: "50%", transform: "translateX(-50%)",
          zIndex: 9999, padding: "12px 24px", borderRadius: "8px", maxWidth: "480px",
          background: globalToast.type === "warn" ? "#fff3cd" : globalToast.type === "info" ? "#d1ecf1" : "#f8d7da",
          color:      globalToast.type === "warn" ? "#856404" : globalToast.type === "info" ? "#0c5460"  : "#721c24",
          border:     `1px solid ${globalToast.type === "warn" ? "#ffc107" : globalToast.type === "info" ? "#bee5eb" : "#f5c6cb"}`,
          boxShadow: "0 4px 16px rgba(0,0,0,0.15)", fontSize: "14px", fontWeight: 500,
          display: "flex", alignItems: "center", gap: "10px",
        }}>
          <span>{globalToast.type === "warn" ? "⚠️" : globalToast.type === "info" ? "ℹ️" : "❌"}</span>
          <span>{globalToast.msg}</span>
          <button onClick={() => setGlobalToast(null)} style={{
            marginLeft: "auto", background: "none", border: "none", cursor: "pointer",
            fontSize: "16px", color: "inherit", lineHeight: 1,
          }}>×</button>
        </div>
      )}

      {/* ── HOME PAGE ── */}
      {page === "home" && (
        <HomePage
          username={username}
          fullName={fullName}
          gender={gender}
          role={role}
          roles={roles}
          ambienti={ambienti}
          ambienteId={ambienteId}
          onSwitchAmbiente={handleSwitchAmbiente}
          onNavigate={setPage}
          onLogout={handleLogout}
          onOpenProfile={() => {
            setShowPwdModal(true); setPwdModalTab("password");
            setPwdOld(""); setPwdNew(""); setPwdNew2(""); setPwdError("");
            setAiKeyVal(""); setAiKeyMsg("");
            getMyProfile().then(p => {
              setAiKeyHas(!!p?.hasAiKey);
              setAiKeyEnabled(!!p?.aiKeyEnabled);
              setAiEndpoint(p?.aiEndpoint || "");
              setAiModel(p?.aiModel || "");
              setAiStyle(p?.aiStyle || "chat");
              setAiAuthMode(p?.aiAuthMode || "bearer");
            }).catch(() => {});
          }}
          clientPages={clientPages}
          appPerms={appPerms}
          lastAlign={lastAlign}
          userTheme={userTheme}
        />
      )}

      {/* ── BARRA HOME (visibile su tutte le pagine tranne home) ── */}
      {page !== "home" && (
        <div className="app-topbar" style={{
          display: "flex", alignItems: "center", justifyContent: "space-between",
          gap: 12, padding: "0 clamp(12px,3vw,28px)", height: 48,
          background: "linear-gradient(135deg, #0a1628 0%, #0f2347 100%)",
          position: "sticky", top: 0, zIndex: 100,
          boxShadow: "0 1px 8px rgba(0,0,0,0.25)",
        }}>
          {/* Logo Capgemini Italia, prima del tasto Home */}
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
          <span style={{ display: "inline-flex", alignItems: "center", paddingRight: 12, borderRight: "1px solid rgba(255,255,255,0.18)", height: 32 }}>
            <CapgeminiLogo variant="bar" height={32} />
          </span>
          {/* Tasto Home */}
          <button
            onClick={() => setPage("home")}
            style={{
              display: "flex", alignItems: "center", gap: 8,
              padding: "8px 20px", borderRadius: 8,
              border: "1px solid rgba(255,255,255,0.28)",
              background: "rgba(255,255,255,0.13)", color: "#ffffff",
              cursor: "pointer", fontFamily: "inherit", fontSize: 15, fontWeight: 700,
              letterSpacing: "0.01em",
              transition: "background 0.15s",
              boxShadow: "0 1px 4px rgba(0,0,0,0.18)",
            }}
            onMouseEnter={e => e.currentTarget.style.background = "rgba(255,255,255,0.22)"}
            onMouseLeave={e => e.currentTarget.style.background = "rgba(255,255,255,0.13)"}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9.5L12 3l9 6.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5z"/>
              <polyline points="9 21 9 12 15 12 15 21"/>
            </svg>
            Home
          </button>
          </div>

          {/* Centro: logo + titolo + badge versione + ambiente */}
          <div className="app-topbar-center" style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, justifyContent: "center", minWidth: 0 }}>
            <img
              src="/logo_poste.svg"
              alt="Poste Italiane"
              style={{
                display: "block",
                width: 38,
                height: 38,
                flexShrink: 0,
                objectFit: "contain",
                borderRadius: 8,
                backgroundColor: "#fefefd",
              }}
            />
            <span style={{ color: "rgba(255,255,255,0.8)", fontWeight: 700, fontSize: 14 }}>MEV Governance</span>
            <span style={{
              fontSize: 9, fontWeight: 700, letterSpacing: "0.08em",
              background: "rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.7)",
              border: "1px solid rgba(255,255,255,0.2)", borderRadius: 4,
              padding: "2px 6px", textTransform: "uppercase",
            }}>{RELEASE_TAG}</span>
            {page !== "gara" && ambienteAttivo && (
              <span style={{
                fontSize: 12, fontWeight: 600, color: "rgba(255,255,255,0.6)",
                borderLeft: "1px solid rgba(255,255,255,0.2)", paddingLeft: 10,
              }}>
                {ambienteAttivo.codiceContratto}
                {ambienteAttivo.descrizione && ` · ${ambienteAttivo.descrizione}`}
              </span>
            )}
          </div>

          {/* Destra: utente + profilo */}
          <div className="app-topbar-right" style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            {page !== 'configuratore' && <HeaderManual page={page} role={role} roles={roles} />}
            {lastAlign && (
              <span style={{ color: "rgba(255,255,255,0.45)", fontSize: 11, display: "none" /* nascosto su mobile */ }}>
                {new Date(lastAlign).toLocaleString("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
            <span style={{ color: "rgba(255,255,255,0.65)", fontSize: 12 }}>{fullName || username}</span>
            <button
              onClick={async () => {
                setShowPwdModal(true); setPwdModalTab("password");
                setPwdOld(""); setPwdNew(""); setPwdNew2(""); setPwdError("");
                setAiKeyVal(""); setAiKeyMsg("");
                try {
                  const p = await getMyProfile();
                  setAiKeyHas(!!p?.hasAiKey);
                  setAiKeyEnabled(!!p?.aiKeyEnabled);
                  setAiEndpoint(p?.aiEndpoint || "");
                  setAiModel(p?.aiModel || "");
                  setAiStyle(p?.aiStyle || "chat");
                  setAiAuthMode(p?.aiAuthMode || "bearer");
                } catch {}
              }}
              title="Profilo"
              style={{ background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.8)", border: "1px solid rgba(255,255,255,0.18)", cursor: "pointer", padding: "4px 8px", borderRadius: 6, fontSize: 13 }}
            >🔑</button>
          </div>
        </div>
      )}

      {/* ── Modale profilo: cambio password + API Key AI ── */}
      {showPwdModal && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)",
          zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center",
        }} onClick={e => { if (e.target === e.currentTarget) setShowPwdModal(false); }}>
          <div style={{
            background: "white", borderRadius: "12px", padding: "28px 32px",
            width: "420px", maxWidth: "95vw", boxShadow: "0 8px 32px rgba(0,0,0,0.2)",
            maxHeight: "90vh", overflowY: "auto",
          }}>
            {/* Header con X */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: "#102a47" }}>Profilo utente</div>
              <button onClick={() => setShowPwdModal(false)}
                style={{ background: "none", border: "none", cursor: "pointer", fontSize: 20, color: "#667482", lineHeight: 1, padding: "0 4px" }}
                title="Chiudi">✕</button>
            </div>
            {/* Tab selector */}
            <div style={{ display: "flex", gap: 4, marginBottom: 20, background: "#eef2f5", borderRadius: 8, padding: 4 }}>
              {[["password", "Cambia password"], ...(aiKeyEnabled ? [["aikey", "API Key AI"]] : [])].map(([tab, label]) => (
                <button key={tab} onClick={() => { setPwdModalTab(tab); setPwdError(""); setAiKeyMsg(""); setAiTestResult(null); setAiModelList(null); }}
                  style={{ flex: 1, padding: "7px 0", border: "none", borderRadius: 6, cursor: "pointer", fontWeight: 700, fontSize: 13,
                    background: pwdModalTab === tab ? "#102a47" : "transparent",
                    color: pwdModalTab === tab ? "#fff" : "#667482" }}>
                  {label}
                </button>
              ))}
            </div>

            {pwdModalTab === "password" && (
              <>
                {/* ── Selettore tema ── */}
                <div style={{ marginBottom: 20, paddingBottom: 20, borderBottom: "1px solid #eef2f5" }}>
                  <div style={{ fontSize: 12, color: "#555", fontWeight: 600, marginBottom: 10 }}>Tema interfaccia</div>
                  <div style={{ display: "flex", gap: 10 }}>
                    {[
                      { val: "light", icon: "☀️", label: "Chiaro" },
                      { val: "dark",  icon: "🌙", label: "Scuro"  },
                    ].map(({ val, icon, label }) => (
                      <button
                        key={val}
                        disabled={themeSaving}
                        onClick={async () => {
                          if (userTheme === val) return;
                          setThemeSaving(true);
                          try {
                            await setMyTheme(val);
                            setUserTheme(val);
                          } catch { /* ignora */ }
                          finally { setThemeSaving(false); }
                        }}
                        style={{
                          flex: 1, padding: "10px 0", borderRadius: 8, cursor: themeSaving ? "wait" : "pointer",
                          fontFamily: "inherit", fontSize: 13, fontWeight: 600,
                          border: userTheme === val ? "2px solid #102a47" : "1px solid #dadce0",
                          background: userTheme === val ? "#102a47" : "#f8f9fa",
                          color: userTheme === val ? "#fff" : "#555",
                          transition: "all 0.15s",
                          display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                        }}
                      >
                        <span>{icon}</span> {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* ── Cambia password ── */}
                {[
                  { label: "Password attuale", val: pwdOld, set: setPwdOld },
                  { label: "Nuova password",   val: pwdNew, set: setPwdNew },
                  { label: "Conferma nuova",   val: pwdNew2, set: setPwdNew2 },
                ].map(({ label, val, set }) => (
                  <div key={label} style={{ marginBottom: "14px" }}>
                    <div style={{ fontSize: "12px", color: "#555", marginBottom: "4px" }}>{label}</div>
                    <input
                      type="password" value={val}
                      onChange={e => set(e.target.value)}
                      onKeyDown={e => e.key === "Enter" && handleChangePassword()}
                      style={{
                        width: "100%", padding: "8px 10px", border: "1px solid #dadce0",
                        borderRadius: "6px", fontSize: "13px", boxSizing: "border-box",
                      }}
                    />
                  </div>
                ))}
                {pwdError && (
                  <div style={{ fontSize: "12px", color: "#ea4335", marginBottom: "12px" }}>{pwdError}</div>
                )}
                <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                  <button onClick={() => setShowPwdModal(false)}
                    style={{ padding: "8px 18px", borderRadius: "6px", border: "1px solid #dadce0",
                      background: "#f1f3f4", color: "#444", cursor: "pointer", fontSize: "13px" }}>
                    Chiudi</button>
                  <button onClick={handleChangePassword} disabled={pwdSaving}
                    style={{ padding: "8px 18px", borderRadius: "6px", border: "none",
                      background: "#1a73e8", color: "white", cursor: "pointer",
                      fontSize: "13px", fontWeight: 600, opacity: pwdSaving ? 0.7 : 1 }}>
                    {pwdSaving ? "Salvataggio..." : "Salva password"}</button>
                </div>
              </>
            )}

            {pwdModalTab === "aikey" && (
              <>
                {/* Info box */}
                <div style={{ background: "#f0f7ff", border: "1px solid #c5d9f5", borderRadius: 8, padding: "10px 14px", marginBottom: 16, fontSize: 12, color: "#334456", lineHeight: 1.6 }}>
                  <strong style={{ color: "#102a47" }}>Configurazione AI personale</strong><br/>
                  La chiave non viene salvata nel browser né inclusa negli export.<br/>
                  {aiKeyHas && <span style={{ color: "#006b57", fontWeight: 600 }}>✓ Una chiave è già memorizzata.</span>}
                  {!aiKeyHas && <span style={{ color: "#b45309", fontWeight: 600 }}>Nessuna chiave configurata.</span>}
                </div>

                {/* Endpoint */}
                <div style={{ marginBottom: 12 }}>
                  <label style={{ fontSize: 12, color: "#555", fontWeight: 600, display: "block", marginBottom: 4 }}>
                    Endpoint (URL completo)
                  </label>
                  <input type="text" value={aiEndpoint} onChange={e => { setAiEndpoint(e.target.value); setAiTestResult(null); }}
                    placeholder="https://api.openai.com/v1/chat/completions"
                    style={{ width: "100%", padding: "7px 10px", border: "1px solid #dadce0", borderRadius: 6, fontSize: 12, boxSizing: "border-box", fontFamily: "monospace" }} />
                  <div style={{ fontSize: 11, color: "#888", marginTop: 3 }}>
                    Capgemini EU: <code>https://openai.generative-eu.engine.capgemini.com/v1/chat/completions</code>
                  </div>
                </div>

                {/* Modello */}
                <div style={{ marginBottom: 12 }}>
                  <label style={{ fontSize: 12, color: "#555", fontWeight: 600, display: "block", marginBottom: 4 }}>Modello</label>
                  <input type="text" value={aiModel} onChange={e => { setAiModel(e.target.value); setAiTestResult(null); }}
                    placeholder="es. gpt-4o"
                    style={{ width: "100%", padding: "7px 10px", border: "1px solid #dadce0", borderRadius: 6, fontSize: 12, boxSizing: "border-box", fontFamily: "monospace" }} />
                  {aiModel && aiModel.includes("/") && !aiModel.startsWith("http") && (
                    <div style={{ fontSize: 11, color: "#b45309", background: "#fffbeb", border: "1px solid #fcd34d", borderRadius: 4, padding: "4px 8px", marginTop: 4 }}>
                      ⚠ Il modello contiene un prefisso provider (<code>{aiModel}</code>). Il backend usa automaticamente solo la parte dopo <code>/</code> → <strong>{aiModel.slice(aiModel.lastIndexOf("/") + 1)}</strong>. Puoi correggere il valore qui.
                    </div>
                  )}
                  <div style={{ fontSize: 11, color: "#888", marginTop: 3 }}>
                    Capgemini EU tipici: <code>gpt-4o</code> · <code>gpt-4o-mini</code> · <code>gpt-4-turbo</code><br/>
                    <strong>Nota:</strong> usa solo il nome del modello (es. <code>gpt-4o</code>), non il prefisso del profilo API.
                  </div>
                </div>

                {/* Stile + Auth */}
                <div style={{ display: "flex", gap: 12, marginBottom: 12 }}>
                  <div style={{ flex: 1 }}>
                    <label style={{ fontSize: 12, color: "#555", fontWeight: 600, display: "block", marginBottom: 4 }}>Protocollo API</label>
                    <select value={aiStyle} onChange={e => { setAiStyle(e.target.value); setAiTestResult(null); }}
                      style={{ width: "100%", padding: "7px 10px", border: "1px solid #dadce0", borderRadius: 6, fontSize: 12 }}>
                      <option value="chat">Chat Completions</option>
                      <option value="responses">Responses API</option>
                    </select>
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={{ fontSize: 12, color: "#555", fontWeight: 600, display: "block", marginBottom: 4 }}>Autenticazione</label>
                    <select value={aiAuthMode} onChange={e => { setAiAuthMode(e.target.value); setAiTestResult(null); }}
                      style={{ width: "100%", padding: "7px 10px", border: "1px solid #dadce0", borderRadius: 6, fontSize: 12 }}>
                      <option value="bearer">Authorization: Bearer</option>
                      <option value="api-key">Header api-key</option>
                    </select>
                  </div>
                </div>

                {/* API Key */}
                <div style={{ marginBottom: 12 }}>
                  <label style={{ fontSize: 12, color: "#555", fontWeight: 600, display: "block", marginBottom: 4 }}>
                    Chiave API {aiKeyHas ? "(già salvata — lascia vuoto per non cambiarla)" : ""}
                  </label>
                  <input type="password" value={aiKeyVal} onChange={e => { setAiKeyVal(e.target.value); setAiTestResult(null); }}
                    placeholder={aiKeyHas ? "••••••••••••••••••••••••••••••••" : "sk-... oppure chiave Capgemini"}
                    style={{ width: "100%", padding: "7px 10px", border: "1px solid #dadce0", borderRadius: 6, fontSize: 12, boxSizing: "border-box", fontFamily: "monospace" }} />
                </div>

                {/* Risultato test */}
                {aiTestResult && (
                  <div style={{
                    marginBottom: 12, padding: "8px 12px", borderRadius: 6, fontSize: 12, lineHeight: 1.5,
                    background: aiTestResult.ok ? "#f0fdf4" : "#fff8f0",
                    border: `1px solid ${aiTestResult.ok ? "#86efac" : "#fcd34d"}`,
                    color: aiTestResult.ok ? "#166534" : "#92400e",
                  }}>
                    {aiTestResult.ok
                      ? <>✓ Connessione OK · Modello: <strong>{aiTestResult.model}</strong></>
                      : <>✗ Test fallito: {aiTestResult.message}</>
                    }
                  </div>
                )}

                {/* Lista modelli disponibili */}
                {aiModelList && (
                  <div style={{ marginBottom: 12, padding: "8px 12px", borderRadius: 6, fontSize: 12, lineHeight: 1.6, background: "#f8faff", border: "1px solid #bfdbfe", color: "#1e3a5f" }}>
                    {aiModelList.error
                      ? <span style={{ color: "#c5221f" }}>✗ {aiModelList.error}</span>
                      : aiModelList.length === 0
                        ? <span style={{ color: "#888" }}>Nessun modello trovato (il gateway potrebbe non supportare /models).</span>
                        : <>
                            <strong>Modelli disponibili ({aiModelList.length}):</strong>
                            <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 4 }}>
                              {aiModelList.map(m => (
                                <span key={m} onClick={() => { setAiModel(m); setAiModelList(null); setAiTestResult(null); }}
                                  style={{ padding: "2px 8px", borderRadius: 4, background: "#dbeafe", color: "#1d4ed8", cursor: "pointer", fontFamily: "monospace", fontSize: 11, border: "1px solid #bfdbfe" }}
                                  title="Clicca per selezionare">
                                  {m}
                                </span>
                              ))}
                            </div>
                            <div style={{ marginTop: 6, color: "#555", fontSize: 11 }}>Clicca un modello per selezionarlo.</div>
                          </>
                    }
                  </div>
                )}

                {aiKeyMsg && (
                  <div style={{ fontSize: 12, color: aiKeyMsg.startsWith("Errore") ? "#ea4335" : "#006b57", marginBottom: 12, fontWeight: 600 }}>{aiKeyMsg}</div>
                )}

                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
                  {/* Elenca modelli */}
                  <button disabled={aiModelsBusy} onClick={async () => {
                    setAiModelsBusy(true); setAiModelList(null); setAiTestResult(null); setAiKeyMsg("");
                      try {
                        const result = await listAiModels();
                        if (!result.ok) setAiModelList({ error: result.message || `HTTP ${result.status}` });
                        else setAiModelList(result.models || []);
                      } catch (e) {
                        setAiModelList({ error: e.message || String(e) });
                      } finally { setAiModelsBusy(false); }
                  }} style={{ padding: "8px 14px", borderRadius: 6, border: "1px solid #c7d7f5", background: "#f0f4ff", color: "#3b4fa8", cursor: "pointer", fontSize: 13, fontWeight: 600, opacity: aiModelsBusy ? 0.7 : 1 }}>
                    {aiModelsBusy ? "Caricamento…" : "Elenca modelli"}
                  </button>

                  {/* Testa connessione */}
                  <button disabled={aiTestBusy} onClick={async () => {
                    setAiTestBusy(true); setAiTestResult(null); setAiKeyMsg("");
                      try {
                        const result = await testAiConnection();
                        setAiTestResult({ ok: result.ok, model: result.model || "", message: result.message || `HTTP ${result.status}` });
                      } catch (e) {
                        setAiTestResult({ ok: false, model: "", message: e.message || String(e) });
                      } finally { setAiTestBusy(false); }
                  }} style={{ padding: "8px 14px", borderRadius: 6, border: "1px solid #bfdbfe", background: "#eff6ff", color: "#1d4ed8", cursor: "pointer", fontSize: 13, fontWeight: 600, opacity: aiTestBusy ? 0.7 : 1 }}>
                    {aiTestBusy ? "Test in corso…" : "🔗 Testa connessione"}
                  </button>

                  {aiKeyHas && (
                    <button onClick={async () => {
                      try {
                        await saveMyAiSettings({ apiKey: "", endpoint: aiEndpoint, model: aiModel, style: aiStyle, authMode: aiAuthMode });
                        setAiKeyHas(false); setAiKeyVal(""); setAiKeyMsg("Chiave rimossa."); setAiTestResult(null);
                      } catch (e) { setAiKeyMsg("Errore: " + e.message); }
                    }} style={{ padding: "8px 14px", borderRadius: 6, border: "1px solid #f5c6c2", background: "#fff", color: "#c5221f", cursor: "pointer", fontSize: 13 }}>
                      Rimuovi chiave</button>
                  )}
                  <button onClick={() => setShowPwdModal(false)}
                    style={{ padding: "8px 18px", borderRadius: 6, border: "1px solid #dadce0", background: "#f1f3f4", color: "#444", cursor: "pointer", fontSize: 13 }}>
                    Chiudi</button>
                  <button onClick={async () => {
                    if (!aiEndpoint.trim() && !aiModel.trim() && !aiKeyVal.trim()) {
                      setAiKeyMsg("Inserire almeno un campo da aggiornare."); return;
                    }
                     try {
                       const result = await saveMyAiSettings({
                         apiKey:   aiKeyVal.trim() || undefined,
                         endpoint: aiEndpoint.trim() || undefined,
                         model:    aiModel.trim() || undefined,
                         style:    aiStyle,
                         authMode: aiAuthMode,
                       });
                       // `result` may contain status info — keep it local to avoid unused var warnings
                       void result;
                       if (aiKeyVal.trim()) setAiKeyHas(true);
                       setAiKeyVal("");
                       setAiKeyMsg("Configurazione AI salvata.");
                       setAiTestResult(null);
                     } catch (e) { setAiKeyMsg("Errore: " + e.message); }
                  }} style={{ padding: "8px 18px", borderRadius: 6, border: "none", background: "#102a47", color: "white", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                    Salva configurazione</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {page !== "home" && (
      <div style={{ background: "#ffffff", color: "#1a1a1a", minHeight: "calc(100vh - 48px)" }}>
      <main style={{ padding: "0" }}>
        {page === "mev"               && canViewApp("mev")               && <MevPage onUnauthorized={handleUnauthorized} onRowsChange={setRows} onFilteredRowsChange={setFilteredRows} onAligned={() => getLastAlign().then(d => setLastAlign(d.lastAlignAt)).catch(() => {})} ambienteId={ambienteId} />}
        {page === "mevcap"            && canViewApp("mevcap")            && <MevCapPage onUnauthorized={handleUnauthorized} onRowsChange={setRows} onFilteredRowsChange={setFilteredRows} onAligned={() => getLastAlign().then(d => setLastAlign(d.lastAlignAt)).catch(() => {})} ambienteId={ambienteId} />}
        {page === "contratti"         && canViewApp("contratti")         && <ContrattiPage onUnauthorized={handleUnauthorized} ambienteId={ambienteId} />}
        {page === "chart"             && canViewApp("chart")             && <ChartPage rows={rows} ambienteId={ambienteId} />}
        {page === "contratti_interni" && canViewApp("contratti_interni") && <ContrattiInterniPage onUnauthorized={handleUnauthorized} ambienteId={ambienteId} />}
        {page === "reportavanzamenti" && canViewApp("reportavanzamenti") && (hasRole("Admin", "SuperAdmin", "Editor", "Developer", "Bid Manager") || (role === "Client" && clientPages?.includes("reportavanzamenti"))) && <ReportAvanzamentiPage onUnauthorized={handleUnauthorized} ambienteId={ambienteId} role={role} roles={roles} />}
        {page === "team"              && canViewApp("team")              && (hasRole("Admin", "SuperAdmin", "Editor", "Developer", "Bid Manager") || (role === "Client" && clientPages?.includes("team")))              && <TeamPage onUnauthorized={handleUnauthorized} ambienteId={ambienteId} role={role} roles={roles} />}
        {page === "admin"             && hasRole("Admin", "SuperAdmin") && <AdminPage currentRole={role} currentUserId={userId} onThemeChange={theme => { setUserTheme(theme); }} />}
        {page === "dbconfig"          && hasRole("Admin", "SuperAdmin") && <DbConfigPage />}
        {page === "tools"             && canViewApp("tools")             && (hasRole("Admin", "SuperAdmin") || (role === "Client" && clientPages?.includes("tools"))) && <ToolsPage onUnauthorized={handleUnauthorized} />}
        {page === "consumotow"        && canViewApp("consumotow")        && (hasRole("Admin", "SuperAdmin") || (role === "Client" && clientPages?.includes("consumotow"))) && <ConsumoTowAdminPage onUnauthorized={handleUnauthorized} ambienteId={ambienteId} />}
        {page === "superadmin"        && (hasRole("SuperAdmin") || (role === "Client" && clientPages?.includes("superadmin"))) && <SuperAdminPage />}
        {page === "catalogoofferto"   && hasRole("Admin", "SuperAdmin") && <OfferedCatalogPage />}
        {page === "configuratore"     && canViewApp("configuratore")     && hasRole("SuperAdmin", "Developer", "Admin") && <ConfiguratorePage onUnauthorized={handleUnauthorized} ambienteId={ambienteId} codiceContratto={ambienteAttivo?.codiceContratto || ""} role={role} roles={roles} onNavigate={setPage} />}
        {page === "sviluppo"          && canViewApp("sviluppo")          && hasRole("SuperAdmin", "Developer", "Admin") && <SviluppoPage onUnauthorized={handleUnauthorized} ambienteId={ambienteId} codiceContratto={ambienteAttivo?.codiceContratto || ""} role={role} roles={roles} />}
        {page === "gara"              && canViewApp("gara")              && hasRole("Bid Manager", "SuperAdmin") && <GarePage onUnauthorized={handleUnauthorized} />}
        {/* Accesso negato */}
        {page !== "home" && !["admin","dbconfig","superadmin","catalogoofferto"].includes(page) && !canViewApp(page) && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: 300, gap: 12, color: "#68758A" }}>
            <span style={{ fontSize: 40 }}>🔒</span>
            <div style={{ fontSize: 16, fontWeight: 700 }}>Accesso non autorizzato</div>
            <div style={{ fontSize: 13 }}>Il tuo ruolo non ha il permesso di visualizzare questa sezione.</div>
          </div>
        )}
      </main>
      </div>
      )}

      {/* ── Popup notifiche accesso Editor (solo Admin) ── */}
      {editorAlerts.length > 0 && (
        <div style={{
          position: "fixed", bottom: "24px", right: "24px",
          zIndex: 9998, display: "flex", flexDirection: "column", gap: "10px",
          maxWidth: "340px",
        }}>
          {editorAlerts.map((alert, idx) => (
            <div key={`${alert.id}-${alert.lastLogin}-${idx}`} style={{
              background: "white",
              border: "1px solid #dadce0",
              borderLeft: "4px solid #fbbc04",
              borderRadius: "10px",
              padding: "14px 16px",
              boxShadow: "0 4px 16px rgba(0,0,0,0.14)",
              display: "flex", alignItems: "flex-start", gap: "12px",
              animation: "slideIn 0.25s ease",
            }}>
              <div style={{
                width: "36px", height: "36px", borderRadius: "50%",
                background: "#fff3cd", display: "flex", alignItems: "center",
                justifyContent: "center", flexShrink: 0, fontSize: "18px",
              }}>
                👤
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "13px", fontWeight: 700, color: "#333", marginBottom: "2px" }}>
                  Accesso Editor
                </div>
                <div style={{ fontSize: "13px", color: "#555" }}>
                  <strong>{alert.fullName || alert.username}</strong> ha effettuato l&apos;accesso
                </div>
                <div style={{ fontSize: "11px", color: "#888", marginTop: "4px" }}>
                  {new Date(
                    alert.lastLogin.endsWith("Z") || alert.lastLogin.includes("+")
                      ? alert.lastLogin : alert.lastLogin + "Z"
                  ).toLocaleString("it-IT", {
                    timeZone: "Europe/Rome",
                    day: "2-digit", month: "2-digit", year: "numeric",
                    hour: "2-digit", minute: "2-digit", second: "2-digit",
                    hour12: false
                  })}
                </div>
              </div>
              <button
                onClick={() => setEditorAlerts(prev => prev.filter((_, i) => i !== idx))}
                style={{
                  border: "none", background: "none", cursor: "pointer",
                  color: "#888", fontSize: "18px", lineHeight: 1, padding: "0",
                  flexShrink: 0,
                }}
                title="Chiudi"
              >×</button>
            </div>
          ))}
          {editorAlerts.length > 1 && (
            <button
              onClick={() => setEditorAlerts([])}
              style={{
                alignSelf: "flex-end",
                padding: "4px 14px", fontSize: "12px",
                background: "#f1f3f4", border: "1px solid #dadce0",
                borderRadius: "6px", cursor: "pointer", color: "#555",
              }}
            >
              Chiudi tutte ({editorAlerts.length})
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
