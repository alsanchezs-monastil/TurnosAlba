(function () {
      "use strict";

      const PENDING_QUEUE_KEY = "turnos_alba_pending_queue_v1";
      const PIN_SESSION_KEY = "turnos_alba_pin_session";
      let settingsYear = new Date().getFullYear();
      let exceptionNextClick = false;
      let pendingConfirmCallback = null;

      function getPendingQueue() {
        try { return JSON.parse(localStorage.getItem(PENDING_QUEUE_KEY) || "[]"); } catch (e) { return []; }
      }
      function setPendingQueue(q) {
        localStorage.setItem(PENDING_QUEUE_KEY, JSON.stringify(q));
      }
      function getActivePinHeader() {
        const sPin = sessionStorage.getItem(PIN_SESSION_KEY);
        if (sPin) return sPin;
        return isLucia() ? (state.settings.luciaPinCode || "1234") : (state.settings.pinCode || "0000");
      }
      function openConfirmModal(title, text, onAccept) {
        document.getElementById("confirmModalTitle").textContent = title;
        document.getElementById("confirmModalText").textContent = text;
        pendingConfirmCallback = onAccept;
        document.getElementById("confirmModal").classList.remove("hidden");
      }
      function updateExceptionButtonsUI() {
        const calBtn = document.getElementById("calExceptionBtn");
        if (calBtn) {
          calBtn.textContent = exceptionNextClick ? "Excepción: ON (próximo toque)" : "Excepción: OFF";
          calBtn.classList.toggle("btn-primary", exceptionNextClick);
        }
        const cfgBtn = document.getElementById("toggleExceptionBtn");
        if (cfgBtn) {
          cfgBtn.textContent = exceptionNextClick ? "Excepción ACTIVADA (próximo toque)" : "Activar excepción puntual";
        }
      }
      function getExpectedHabitShift(dateKey, brushCode) {
        const [y, m, d] = dateKey.split("-").map(Number);
        const dow = new Date(y, m - 1, d).getDay();
        if (dow === 0 || dow === 6) return null; // Fines de semana sin regla habitual
        if (brushCode === "AM" || brushCode === "AT") {
          return dow === 2 ? "AT" : "AM"; // Martes -> A.T., L/X/J/V -> A.M.
        }
        if (brushCode === "LM" || brushCode === "LT") {
          return dow === 2 ? "LT" : "LM"; // Martes -> L.T., L/X/J/V -> L.M.
        }
        return null;
      }

      function applyHabitRuleAndSetShift(dateKey, brushCode) {
        const existing = state.shifts[dateKey];
        let chosenCode = brushCode;
        let wasAutoCorrected = false;
        const expectedHabit = getExpectedHabitShift(dateKey, brushCode);
        const habitMode = state.settings.habitMode || "enforce";

        if (expectedHabit && expectedHabit !== chosenCode) {
          const expectedMeta = getShiftMeta(expectedHabit);
          const expectedShort = expectedMeta ? expectedMeta.code : expectedHabit;
          if (habitMode === "enforce" && !exceptionNextClick) {
            chosenCode = expectedHabit;
            wasAutoCorrected = true;
            if (state.shiftExceptions) delete state.shiftExceptions[dateKey];
            if (existing === chosenCode) {
              showToast(`Ya tiene el turno habitual (${expectedShort}). Pulsa "Excepción" para cambiarlo.`);
              return false;
            }
            showToast(`Puesto turno habitual (${expectedShort}). Pulsa "Excepción" para forzar cambio.`);
          } else {
            if (!state.shiftExceptions) state.shiftExceptions = {};
            state.shiftExceptions[dateKey] = true;
            showToast(`Excepción marcada: lo habitual este día es ${expectedShort}`);
            exceptionNextClick = false;
            updateExceptionButtonsUI();
          }
        } else if (state.shiftExceptions && state.shiftExceptions[dateKey]) {
          delete state.shiftExceptions[dateKey];
        }

        if (!wasAutoCorrected && existing === chosenCode) {
          delete state.shifts[dateKey];
          if (state.shiftExceptions) delete state.shiftExceptions[dateKey];
        } else {
          state.shifts[dateKey] = chosenCode;
        }
        commitStateChange();
        return true;
      }
      // REGISTRO DE SERVICE WORKER PARA INSTALACIÓN PWA
      if ("serviceWorker" in navigator) {
        window.addEventListener("load", () => {
          navigator.serviceWorker.register("/sw.js").catch(() => {});
        });
      }

      let deferredInstallPrompt = null;
      window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        const hBtn = document.getElementById("installHeaderBtn");
        const sBtn = document.getElementById("installSettingsBtn");
        if (hBtn) hBtn.classList.remove("hidden");
        if (sBtn) sBtn.classList.remove("hidden");
      });

      window.addEventListener("appinstalled", () => {
        deferredInstallPrompt = null;
        const hBtn = document.getElementById("installHeaderBtn");
        const sBtn = document.getElementById("installSettingsBtn");
        if (hBtn) hBtn.classList.add("hidden");
        if (sBtn) sBtn.classList.add("hidden");
        showToast("Aplicación instalada correctamente");
      });

      async function triggerPwaInstall() {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          deferredInstallPrompt = null;
        }
      }

      document.getElementById("installHeaderBtn").addEventListener("click", triggerPwaInstall);
      document.getElementById("installSettingsBtn").addEventListener("click", triggerPwaInstall);

      const MONTHS_ES = [
        "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
        "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
      ];
      const MONTHS_SHORT = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

      const DEFAULT_COLORS = {
        AM:  "#4ea685",   // Alba Mañana - Verde salvia fresco
        AT:  "#2f7a78",   // Alba Tarde - Verde eucalipto profundo
        LM:  "#e59a4c",   // Lucía Mañana - Melocotón dorado cálido
        LT:  "#cf6a4c",   // Lucía Tarde - Terracota coral suave
        F:   "#dc5b6c",   // Festivo - Frambuesa pastel
        VA:  "#3b82d6",   // Vacaciones Alba - Azul cielo intenso
        LDA: "#8a63d2",   // LD Alba - Violeta lavanda
        VL:  "#56b2d4",   // Vacaciones Lucía - Celeste aguamarina claro
        LDL: "#c06ba8"    // LD Lucía - Malva orquídea suave
      };

      const DEFAULT_STATE = {
        updatedAt: Date.now(),
        settings: {
          person1Name: "Alba",
          person2Name: "Lucía",
          targetPct: 75,
          shiftHours: 7,
          includeLeaveInHours: false,
          habitMode: "enforce",
          pinEnabled: true,
          pinCode: "0000",
          luciaPinCode: "1234",
          luciaMustChangePin: true,
          colors: { ...DEFAULT_COLORS },
          annualHours: {
            2025: { targetP1: 1150, carryoverP1: 0, targetP2: 383, carryoverP2: 0 },
            2026: { targetP1: 1150, carryoverP1: 0, targetP2: 383, carryoverP2: 0 },
            2027: { targetP1: 1150, carryoverP1: 0, targetP2: 383, carryoverP2: 0 }
          },
          quotas: {
            2025: { vacP1: 23, ldP1: 6, vacP2: 23, ldP2: 6 },
            2026: { vacP1: 23, ldP1: 6, vacP2: 23, ldP2: 6 },
            2027: { vacP1: 23, ldP1: 6, vacP2: 23, ldP2: 6 }
          }
        },
        shifts: {},
        shiftExceptions: {}
      };

      const STORAGE_KEY = "turnos_alba_state_v1";
      const UNLOCK_SESSION_KEY = "turnos_alba_unlocked_session";
      const ROLE_SESSION_KEY = "turnos_alba_role_session";

      function migrateAndNormalizeState(rawObj) {
        const base = structuredClone(DEFAULT_STATE);
        if (!rawObj || typeof rawObj !== "object") return base;

        const merged = {
          ...base,
          ...rawObj,
          settings: {
            ...base.settings,
            ...(rawObj.settings || {}),
            colors: {
              ...DEFAULT_COLORS,
              ...((rawObj.settings && rawObj.settings.colors) || {})
            },
            annualHours: {
              ...base.settings.annualHours,
              ...((rawObj.settings && rawObj.settings.annualHours) || {})
            },
            quotas: {
              ...base.settings.quotas,
              ...((rawObj.settings && rawObj.settings.quotas) || {})
            }
          },
          shifts: { ...(rawObj.shifts || {}) }
        };

        // Migrar colores antiguos V / LD si existieran
        if (rawObj.settings && rawObj.settings.colors) {
          if (rawObj.settings.colors.V && !rawObj.settings.colors.VA) {
            merged.settings.colors.VA = rawObj.settings.colors.V;
          }
          if (rawObj.settings.colors.LD && !rawObj.settings.colors.LDA) {
            merged.settings.colors.LDA = rawObj.settings.colors.LD;
          }
        }

        // Migrar cupos antiguos { vac, ld } al nuevo formato separado { vacP1, ldP1, vacP2, ldP2 }
        Object.keys(merged.settings.quotas).forEach((yr) => {
          const q = merged.settings.quotas[yr];
          if (q && typeof q === "object") {
            if (q.vacP1 === undefined) q.vacP1 = q.vac ?? 23;
            if (q.ldP1 === undefined) q.ldP1 = q.ld ?? 6;
            if (q.vacP2 === undefined) q.vacP2 = 23;
            if (q.ldP2 === undefined) q.ldP2 = 6;
          }
        });

        // Migrar códigos antiguos V, LD, CV, CLD a Alba (VA, LDA, CVA, CLDA)
        const legacyMap = { V: "VA", LD: "LDA", CV: "CVA", CLD: "CLDA" };
        Object.keys(merged.shifts).forEach((dateKey) => {
          const val = merged.shifts[dateKey];
          if (legacyMap[val]) {
            merged.shifts[dateKey] = legacyMap[val];
          }
        });

        if (!merged.settings.habitMode) merged.settings.habitMode = "enforce";
        if (!merged.shiftExceptions) merged.shiftExceptions = {};
        if (!merged.settings.luciaPinCode) merged.settings.luciaPinCode = "1234";
        if (merged.settings.luciaMustChangePin === undefined) {
          merged.settings.luciaMustChangePin = merged.settings.luciaPinCode === "1234";
        }
        return merged;
      }

      function loadLocalState() {
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (!raw) return structuredClone(DEFAULT_STATE);
          return migrateAndNormalizeState(JSON.parse(raw));
        } catch (e) {
          return structuredClone(DEFAULT_STATE);
        }
      }

      let state = loadLocalState();
      const now = new Date();
      let currentYear = now.getFullYear();
      let currentMonth = now.getMonth();
      let recuentoYear = now.getFullYear();
      let recuentoMode = "anual";
      let recuentoMonth = now.getMonth();
      let activeBrush = "AM";
      let openLeaveDrawer = null; // "VA" | "LDA" | "VL" | "LDL" | null
      let pinBuffer = "";
      let activeRole = sessionStorage.getItem(ROLE_SESSION_KEY) || "alba";

      function isLucia() {
        return activeRole === "lucia";
      }

      function isLuciaEditableShift(code) {
        return code === "LM" || code === "LT" || code === "VL" || code === "LDL" || code === "CVL" || code === "CLDL";
      }

      function applyRoleUI() {
        const p1 = state.settings.person1Name || "Alba";
        const p2 = state.settings.person2Name || "Lucía";
        const badge = document.getElementById("roleBadge");
        if (badge) {
          badge.textContent = isLucia() ? p2 : p1;
          badge.className = "role-badge" + (isLucia() ? " lucia" : "");
        }
        const ajustesTab = document.querySelector('.nav-tab[data-tab="ajustes"]');
        if (ajustesTab) ajustesTab.classList.toggle("hidden", isLucia());
        const autoFillBtn = document.getElementById("autoFillBtn");
        const clearMonthBtn = document.getElementById("clearMonthBtn");
        if (autoFillBtn) autoFillBtn.classList.toggle("hidden", isLucia());
        if (clearMonthBtn) clearMonthBtn.classList.toggle("hidden", isLucia());
        const calExcBtn = document.getElementById("calExceptionBtn");
        if (calExcBtn) calExcBtn.classList.remove("hidden");
        if (isLucia() && !document.getElementById("tab-ajustes").classList.contains("hidden")) {
          switchTab("calendario");
        }
      }

      function saveLocalState() {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      }

      function showToast(msg) {
        const el = document.getElementById("toast");
        el.textContent = msg;
        el.classList.add("show");
        clearTimeout(el._timer);
        el._timer = setTimeout(() => el.classList.remove("show"), 2300);
      }

      // SINCRONIZACIÓN NETLIFY BLOBS
      function setSyncStatus(status, label) {
        const btn = document.getElementById("syncBtn");
        const txt = document.getElementById("syncText");
        btn.className = "sync-pill " + status;
        txt.textContent = label;
      }

      async function pullFromCloud(silent = false) {
        setSyncStatus("syncing", "Sincronizando...");
        try {
          const res = await fetch("/api/state", {
            method: "GET",
            headers: {
              "x-app-pin": getActivePinHeader()
            }
          });
          if (res.status === 401) {
            setSyncStatus("", "Sesión caducada");
            if (!silent) showToast("PIN no autorizado en servidor");
            return;
          }
          if (!res.ok) throw new Error("Offline");
          const data = await res.json();
          if (data && data.ok) {
            if (data.state && (!state.updatedAt || Number(data.state.updatedAt) > Number(state.updatedAt))) {
              state = migrateAndNormalizeState(data.state);
              saveLocalState();
              renderAll();
              if (!silent) showToast("Cuadrante actualizado desde la nube");
            } else if (!data.state && Object.keys(state.shifts).length > 0) {
              await pushToCloud(true);
            }
            setSyncStatus("synced", "Netlify Sync");
            return;
          }
          throw new Error("No cloud");
        } catch (e) {
          setSyncStatus("", "Local");
        }
      }

      let pushDebounce = null;
      function schedulePushToCloud() {
        clearTimeout(pushDebounce);
        pushDebounce = setTimeout(() => pushToCloud(true), 450);
      }

      async function pushToCloud(silent = false, extraPayload = null) {
        setSyncStatus("syncing", "Guardando...");
        try {
          const bodyObj = extraPayload ? { ...state, ...extraPayload } : state;
          const res = await fetch("/api/state", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-app-pin": getActivePinHeader()
            },
            body: JSON.stringify(bodyObj)
          });
          let data = null;
          try { data = await res.json(); } catch (_) {}
          if (res.status === 400 || res.status === 401) {
            setSyncStatus("", res.status === 401 ? "PIN no válido" : "Revisar");
            return { ok: false, status: res.status, error: data?.error || "Operación rechazada por el servidor" };
          }
          if (!res.ok) throw new Error("No cloud");
          if (data && data.ok) {
            if (data.merged && data.state) {
              state = migrateAndNormalizeState(data.state);
              saveLocalState();
              renderAll();
            }
            setSyncStatus("synced", "Netlify Sync");
            if (!silent) showToast("Sincronizado con Netlify Blobs");
            return { ok: true, status: 200 };
          }
          throw new Error("Sync error");
        } catch (e) {
          const q = getPendingQueue();
          q.push({ updatedAt: state.updatedAt, at: Date.now() });
          setPendingQueue(q.slice(-20));
          setSyncStatus("", "Pendiente sync");
          if (!silent) showToast("Guardado local; se sincronizará al volver la conexión");
          return { ok: false, status: 0, offline: true };
        }
      }

      function commitStateChange() {
        state.updatedAt = Date.now();
        saveLocalState();
        renderAll();
        schedulePushToCloud();
      }

      // UTILIDADES DE COLOR Y ESTILO DE TURNOS
      function hexToRgba(hex, alpha) {
        const clean = hex.replace("#", "");
        const num = parseInt(clean, 16);
        const r = (num >> 16) & 255;
        const g = (num >> 8) & 255;
        const b = num & 255;
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
      }

      function darkenHex(hex, factor = 0.62) {
        const clean = hex.replace("#", "");
        const num = parseInt(clean, 16);
        const r = Math.round(((num >> 16) & 255) * factor);
        const g = Math.round(((num >> 8) & 255) * factor);
        const b = Math.round((num & 255) * factor);
        return `rgb(${r}, ${g}, ${b})`;
      }

      function getShiftMeta(code) {
        const p1 = state.settings.person1Name || "Alba";
        const p2 = state.settings.person2Name || "Lucía";
        const c = state.settings.colors;

        const map = {
          AM:   { code: "A.M.", label: `${p1} · Mañana`, short: "Mañana", color: c.AM, striped: false },
          AT:   { code: "A.T.", label: `${p1} · Tarde`, short: "Tarde", color: c.AT, striped: false },
          LM:   { code: "L.M.", label: `${p2} · Mañana`, short: "Mañana", color: c.LM, striped: false },
          LT:   { code: "L.T.", label: `${p2} · Tarde`, short: "Tarde", color: c.LT, striped: false },
          F:    { code: "F.",   label: "Festivo", short: "No laborable", color: c.F, striped: false },

          VA:   { code: "V.A.", label: `Vacaciones ${p1}`, short: `Cupo ${p1}`, color: c.VA, striped: false },
          LDA:  { code: "LD.A", label: `LD ${p1}`, short: `Cupo ${p1}`, color: c.LDA, striped: false },
          CVA:  { code: "C.VA", label: `Cierre · Vac. ${p1}`, short: `Cierre (${p1})`, color: c.VA, striped: true },
          CLDA: { code: "C.LA", label: `Cierre · LD ${p1}`, short: `Cierre (${p1})`, color: c.LDA, striped: true },

          VL:   { code: "V.L.", label: `Vacaciones ${p2}`, short: `Cupo ${p2}`, color: c.VL, striped: false },
          LDL:  { code: "LD.L", label: `LD ${p2}`, short: `Cupo ${p2}`, color: c.LDL, striped: false },
          CVL:  { code: "C.VL", label: `Cierre · Vac. ${p2}`, short: `Cierre (${p2})`, color: c.VL, striped: true },
          CLDL: { code: "C.LL", label: `Cierre · LD ${p2}`, short: `Cierre (${p2})`, color: c.LDL, striped: true },

          ERASE:{ code: "✕",    label: "Borrar día", short: "Quitar turno", color: "#9c9183", striped: false }
        };
        return map[code] || null;
      }

      function getCellVisualStyle(code) {
        const meta = getShiftMeta(code);
        if (!meta) return "";
        const baseBg = hexToRgba(meta.color, 0.24);
        const borderCol = hexToRgba(meta.color, 0.58);
        const textCol = darkenHex(meta.color, 0.54);

        if (meta.striped) {
          const stripeCol = hexToRgba(meta.color, 0.42);
          return `background: repeating-linear-gradient(-45deg, ${baseBg}, ${baseBg} 6px, ${stripeCol} 6px, ${stripeCol} 12px); border-color: ${borderCol}; color: ${textCol};`;
        }
        return `background: ${baseBg}; border-color: ${borderCol}; color: ${textCol};`;
      }

      // FORMATOS DE FECHA Y NÚMEROS
      function pad2(n) {
        return String(n).padStart(2, "0");
      }

      function toDateKey(y, m, d) {
        return `${y}-${pad2(m + 1)}-${pad2(d)}`;
      }

      function getTodayKey() {
        const t = new Date();
        return toDateKey(t.getFullYear(), t.getMonth(), t.getDate());
      }

      function formatDisplayDate(dateKey) {
        const [y, m, d] = dateKey.split("-").map(Number);
        return `${d} ${MONTHS_SHORT[m - 1]}`;
      }

      function fmtNum(val) {
        const rounded = Math.round(val * 10) / 10;
        return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(".", ",");
      }

      function fmtSignedHours(val) {
        const rounded = Math.round(val * 10) / 10;
        if (Math.abs(rounded) < 0.05) return "0 h";
        const sign = rounded > 0 ? "+" : "";
        return `${sign}${fmtNum(rounded)} h`;
      }

      function getYearQuotas(year) {
        const q = (state.settings.quotas && state.settings.quotas[year]) || {};
        return {
          vacP1: Number(q.vacP1 ?? 23),
          ldP1: Number(q.ldP1 ?? 6),
          vacP2: Number(q.vacP2 ?? 23),
          ldP2: Number(q.ldP2 ?? 6)
        };
      }

      function getYearAnnualHoursConfig(year) {
        const pct1 = Number(state.settings.targetPct) || 75;
        const pct2 = Math.max(0, 100 - pct1);
        const defaultBase = 1533;
        const cfg = (state.settings.annualHours && state.settings.annualHours[year]) || {};
        return {
          targetP1: Number(cfg.targetP1 ?? Math.round((defaultBase * pct1) / 100)),
          carryoverP1: Number(cfg.carryoverP1 ?? 0),
          targetP2: Number(cfg.targetP2 ?? Math.round((defaultBase * pct2) / 100)),
          carryoverP2: Number(cfg.carryoverP2 ?? 0)
        };
      }

      // CÁLCULO DE ESTADÍSTICAS MENSUALES Y ANUALES
      function computeMonthStats(year, month) {
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const hoursPerShift = Number(state.settings.shiftHours) || 7;
        const targetRatio = (Number(state.settings.targetPct) || 75) / 100;

        let am = 0, at = 0, lm = 0, lt = 0, festivos = 0;
        let vacP1 = 0, ldP1 = 0, vacP2 = 0, ldP2 = 0;

        for (let d = 1; d <= daysInMonth; d++) {
          const key = toDateKey(year, month, d);
          const s = state.shifts[key];
          if (!s) continue;
          if (s === "AM") am++;
          else if (s === "AT") at++;
          else if (s === "LM") lm++;
          else if (s === "LT") lt++;
          else if (s === "F") festivos++;
          else if (s === "VA" || s === "CVA") vacP1++;
          else if (s === "LDA" || s === "CLDA") ldP1++;
          else if (s === "VL" || s === "CVL") vacP2++;
          else if (s === "LDL" || s === "CLDL") ldP2++;
        }

        const albaShifts = am + at;
        const luciaShifts = lm + lt;
        const effectiveWorkdays = albaShifts + luciaShifts;
        const albaPct = effectiveWorkdays > 0 ? (albaShifts / effectiveWorkdays) * 100 : 0;
        const expectedAlbaShifts = effectiveWorkdays * targetRatio;
        const deviationShifts = albaShifts - expectedAlbaShifts;

        return {
          year,
          month,
          am,
          at,
          lm,
          lt,
          albaShifts,
          luciaShifts,
          albaHours: albaShifts * hoursPerShift,
          luciaHours: luciaShifts * hoursPerShift,
          totalHours: (albaShifts + luciaShifts) * hoursPerShift,
          effectiveWorkdays,
          albaPct,
          expectedAlbaShifts,
          deviationShifts,
          festivos,
          vacP1,
          ldP1,
          vacP2,
          ldP2
        };
      }

      function computeYearStats(year) {
        const months = [];
        for (let m = 0; m < 12; m++) {
          months.push(computeMonthStats(year, m));
        }

        const totals = months.reduce((acc, m) => {
          acc.am += m.am;
          acc.at += m.at;
          acc.lm += m.lm;
          acc.lt += m.lt;
          acc.albaShifts += m.albaShifts;
          acc.luciaShifts += m.luciaShifts;
          acc.albaHours += m.albaHours;
          acc.luciaHours += m.luciaHours;
          acc.totalHours += m.totalHours;
          acc.effectiveWorkdays += m.effectiveWorkdays;
          acc.festivos += m.festivos;
          acc.vacP1 += m.vacP1;
          acc.ldP1 += m.ldP1;
          acc.vacP2 += m.vacP2;
          acc.ldP2 += m.ldP2;
          return acc;
        }, {
          am: 0, at: 0, lm: 0, lt: 0,
          albaShifts: 0, luciaShifts: 0,
          albaHours: 0, luciaHours: 0, totalHours: 0,
          effectiveWorkdays: 0, festivos: 0,
          vacP1: 0, ldP1: 0, vacP2: 0, ldP2: 0
        });

        const targetRatio = (Number(state.settings.targetPct) || 75) / 100;
        totals.albaPct = totals.effectiveWorkdays > 0 ? (totals.albaShifts / totals.effectiveWorkdays) * 100 : 0;
        totals.expectedAlbaShifts = totals.effectiveWorkdays * targetRatio;
        totals.deviationShifts = totals.albaShifts - totals.expectedAlbaShifts;

        // Listados exactos de Vacaciones y LD por persona
        const todayKey = getTodayKey();
        const vacP1Disf = [], vacP1Prev = [];
        const ldP1Disf = [], ldP1Prev = [];
        const vacP2Disf = [], vacP2Prev = [];
        const ldP2Disf = [], ldP2Prev = [];

        const prefix = `${year}-`;
        Object.keys(state.shifts).sort().forEach((key) => {
          if (!key.startsWith(prefix)) return;
          const s = state.shifts[key];
          if (s === "VA" || s === "CVA") {
            const item = { dateKey: key, isCierre: s === "CVA" };
            (key <= todayKey ? vacP1Disf : vacP1Prev).push(item);
          } else if (s === "LDA" || s === "CLDA") {
            const item = { dateKey: key, isCierre: s === "CLDA" };
            (key <= todayKey ? ldP1Disf : ldP1Prev).push(item);
          } else if (s === "VL" || s === "CVL") {
            const item = { dateKey: key, isCierre: s === "CVL" };
            (key <= todayKey ? vacP2Disf : vacP2Prev).push(item);
          } else if (s === "LDL" || s === "CLDL") {
            const item = { dateKey: key, isCierre: s === "CLDL" };
            (key <= todayKey ? ldP2Disf : ldP2Prev).push(item);
          }
        });

        const quotas = getYearQuotas(year);
        const hoursCfg = getYearAnnualHoursConfig(year);
        const hoursPerShift = Number(state.settings.shiftHours) || 7;
        const includeLeave = Boolean(state.settings.includeLeaveInHours);

        const leaveHoursP1 = (totals.vacP1 + totals.ldP1) * hoursPerShift;
        const leaveHoursP2 = (totals.vacP2 + totals.ldP2) * hoursPerShift;

        const computableP1 = totals.albaHours + (includeLeave ? leaveHoursP1 : 0);
        const computableP2 = totals.luciaHours + (includeLeave ? leaveHoursP2 : 0);
        const computableTotal = computableP1 + computableP2;

        const requiredP1 = hoursCfg.targetP1 + hoursCfg.carryoverP1;
        const requiredP2 = hoursCfg.targetP2 + hoursCfg.carryoverP2;
        const requiredTotal = requiredP1 + requiredP2;

        return {
          year,
          months,
          totals,
          hoursTracking: {
            includeLeave,
            p1: {
              worked: totals.albaHours,
              computable: computableP1,
              baseTarget: hoursCfg.targetP1,
              carryover: hoursCfg.carryoverP1,
              required: requiredP1,
              remaining: requiredP1 - computableP1
            },
            p2: {
              worked: totals.luciaHours,
              computable: computableP2,
              baseTarget: hoursCfg.targetP2,
              carryover: hoursCfg.carryoverP2,
              required: requiredP2,
              remaining: requiredP2 - computableP2
            },
            total: {
              worked: totals.totalHours,
              computable: computableTotal,
              baseTarget: hoursCfg.targetP1 + hoursCfg.targetP2,
              carryover: hoursCfg.carryoverP1 + hoursCfg.carryoverP2,
              required: requiredTotal,
              remaining: requiredTotal - computableTotal
            }
          },
          vacP1: {
            quota: quotas.vacP1,
            disfrutados: vacP1Disf,
            previstos: vacP1Prev,
            pendientes: quotas.vacP1 - vacP1Disf.length - vacP1Prev.length
          },
          ldP1: {
            quota: quotas.ldP1,
            disfrutados: ldP1Disf,
            previstos: ldP1Prev,
            pendientes: quotas.ldP1 - ldP1Disf.length - ldP1Prev.length
          },
          vacP2: {
            quota: quotas.vacP2,
            disfrutados: vacP2Disf,
            previstos: vacP2Prev,
            pendientes: quotas.vacP2 - vacP2Disf.length - vacP2Prev.length
          },
          ldP2: {
            quota: quotas.ldP2,
            disfrutados: ldP2Disf,
            previstos: ldP2Prev,
            pendientes: quotas.ldP2 - ldP2Disf.length - ldP2Prev.length
          }
        };
      }

      function formatDeviation(dev) {
        if (Math.abs(dev) < 0.05) return "Cuadrado exacto (0 turnos)";
        const sign = dev > 0 ? "+" : "";
        const val = Number.isInteger(dev) ? dev : dev.toFixed(1).replace(".", ",");
        return `${sign}${val} turnos respecto al ${state.settings.targetPct}%`;
      }

      function formatDeviationShort(dev) {
        if (Math.abs(dev) < 0.05) return "0";
        const sign = dev > 0 ? "+" : "";
        return `${sign}${Number.isInteger(dev) ? dev : dev.toFixed(1).replace(".", ",")}`;
      }

      // RENDER CABECERA
      function renderHeader() {
        const p1 = state.settings.person1Name || "Alba";
        const p2 = state.settings.person2Name || "Lucía";
        const pct1 = Number(state.settings.targetPct) || 75;
        const pct2 = Math.max(0, 100 - pct1);
        const appTitle = `Turnos ${p1} - Gestión`;
        document.title = appTitle;
        document.getElementById("headerTitle").textContent = appTitle;
        document.getElementById("pinScreenTitle").textContent = appTitle;
        document.getElementById("headerSubtitle").textContent = isLucia()
          ? `Vista de ${p2} · Calendario compartido y tus recuentos`
          : (pct2 > 0 ? `${p1} (${pct1}%) · ${p2} (${pct2}%)` : `${p1} (${pct1}%)`);
        applyRoleUI();
      }

      // RENDER CALENDARIO + PINCELES + RESUMEN MENSUAL
      function renderCalendar() {
        document.getElementById("currentMonthLabel").textContent = `${MONTHS_ES[currentMonth]} ${currentYear}`;
        const grid = document.getElementById("calendarGrid");
        grid.innerHTML = "";

        const firstDay = new Date(currentYear, currentMonth, 1);
        const startOffset = (firstDay.getDay() + 6) % 7;
        const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
        const todayKey = getTodayKey();

        for (let i = 0; i < startOffset; i++) {
          const empty = document.createElement("div");
          empty.className = "day-cell empty";
          grid.appendChild(empty);
        }

        for (let d = 1; d <= daysInMonth; d++) {
          const dateKey = toDateKey(currentYear, currentMonth, d);
          const dayOfWeek = new Date(currentYear, currentMonth, d).getDay();
          const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
          const shiftCode = state.shifts[dateKey];
          const meta = shiftCode ? getShiftMeta(shiftCode) : null;

          const cell = document.createElement("button");
          cell.type = "button";
          cell.className = "day-cell" +
            (isWeekend ? " weekend" : "") +
            (shiftCode ? " has-shift" : "") +
            (dateKey === todayKey ? " today" : "");

          if (shiftCode) {
            cell.setAttribute("style", getCellVisualStyle(shiftCode));
          }

          const numSpan = document.createElement("span");
          numSpan.className = "day-num";
          numSpan.textContent = d;

          const codeSpan = document.createElement("span");
          codeSpan.className = "day-code";
          codeSpan.textContent = meta ? meta.code : "";

          cell.appendChild(numSpan);
          cell.appendChild(codeSpan);
          if (state.shiftExceptions && state.shiftExceptions[dateKey]) {
            const dot = document.createElement("span");
            dot.className = "day-exception-dot";
            dot.title = "Turno distinto al habitual (excepción)";
            cell.appendChild(dot);
          }

          cell.addEventListener("click", () => {
            if (isSwiping) return;
            const existing = state.shifts[dateKey];
            if (isLucia()) {
              if (activeBrush === "ERASE") {
                if (!existing) return;
                if (!isLuciaEditableShift(existing)) {
                  showToast("Solo puedes quitar tus propios días");
                  return;
                }
                delete state.shifts[dateKey];
                if (state.shiftExceptions) delete state.shiftExceptions[dateKey];
                commitStateChange();
                return;
              }
              if (!isLuciaEditableShift(activeBrush)) {
                showToast("Solo puedes añadir o modificar tus propios días");
                return;
              }
              if (existing && !isLuciaEditableShift(existing)) {
                showToast("No puedes modificar los días de Alba");
                return;
              }
              applyHabitRuleAndSetShift(dateKey, activeBrush);
              return;
            }
            if (activeBrush === "ERASE") {
              if (state.shifts[dateKey]) {
                delete state.shifts[dateKey];
                if (state.shiftExceptions) delete state.shiftExceptions[dateKey];
                commitStateChange();
              }
            } else {
              applyHabitRuleAndSetShift(dateKey, activeBrush);
            }
          });

          grid.appendChild(cell);
        }

        renderBrushes();
        renderMonthlySummaryCard();
      }

      function renderBrushes() {
        const p1 = state.settings.person1Name || "Alba";
        const p2 = state.settings.person2Name || "Lucía";
        const container = document.getElementById("brushesContainer");
        container.innerHTML = "";

        if (isLucia() && !isLuciaEditableShift(activeBrush) && activeBrush !== "ERASE") {
          activeBrush = "LM";
        }

        const activeMeta = getShiftMeta(activeBrush);
        if (activeMeta) {
          document.getElementById("activeBrushLabel").textContent = `${activeMeta.label} (${activeMeta.code})`;
        }

        const groups = isLucia()
          ? [
              { title: `Tus turnos (${p2}) y borrar`, codes: ["LM", "LT", "ERASE"] },
              { title: `Tus vacaciones, LD y cierres · ${p2}`, codes: ["VL", "LDL", "CVL", "CLDL"] }
            ]
          : [
              { title: "Turnos de trabajo y festivos", codes: ["AM", "AT", "LM", "LT", "F", "ERASE"] },
              { title: `Vacaciones, LD y Cierres · ${p1}`, codes: ["VA", "LDA", "CVA", "CLDA"] },
              { title: `Vacaciones, LD y Cierres · ${p2}`, codes: ["VL", "LDL", "CVL", "CLDL"] }
            ];

        groups.forEach((grp) => {
          const lbl = document.createElement("div");
          lbl.className = "brush-section-label";
          lbl.textContent = grp.title;
          container.appendChild(lbl);

          const grid = document.createElement("div");
          grid.className = "brushes-grid";

          grp.codes.forEach((code) => {
            const meta = getShiftMeta(code);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "brush-btn" + (activeBrush === code ? " active" : "");

            if (code === "ERASE") {
              btn.setAttribute("style", "background: #efe8dc; color: #5b5247;");
            } else {
              btn.setAttribute("style", getCellVisualStyle(code));
            }

            btn.innerHTML = `
              <span class="brush-code-pill">${meta.code}</span>
              <span class="brush-info">
                <span class="brush-name">${meta.label}</span>
                <span class="brush-sub">${meta.short}</span>
              </span>
            `;

            btn.addEventListener("click", () => {
              activeBrush = code;
              renderBrushes();
            });

            grid.appendChild(btn);
          });

          container.appendChild(grid);
        });
      }

      function renderMonthlySummaryCard() {
        const stats = computeMonthStats(currentYear, currentMonth);
        const yearStats = computeYearStats(currentYear);
        const p1 = state.settings.person1Name || "Alba";
        const p2 = state.settings.person2Name || "Lucía";
        const targetPct = Number(state.settings.targetPct) || 75;
        const pctDisplay = stats.albaPct.toFixed(1).replace(".", ",");
        const barWidth = Math.min(100, Math.max(0, stats.albaPct));
        const isClose = Math.abs(stats.deviationShifts) <= 0.5;

        const card = document.getElementById("monthlySummaryCard");
        if (isLucia()) {
          card.innerHTML = `
            <div class="card-title-row">
              <h2 class="card-title">📋 Tu resumen de ${MONTHS_ES[currentMonth]} ${currentYear}</h2>
              <span class="role-badge lucia">Vista ${p2}</span>
            </div>
            <div class="stats-grid">
              <div class="stat-box">
                <div class="stat-box-header"><span>Tus turnos (${p2})</span><span>${fmtNum(stats.luciaHours)} h</span></div>
                <div class="stat-main-val">${stats.luciaShifts} turnos</div>
                <div class="stat-detail">${stats.lm} Mañanas · ${stats.lt} Tardes</div>
              </div>
              <div class="stat-box">
                <div class="stat-box-header"><span>Tus ausencias</span><span>${stats.vacP2}V / ${stats.ldP2}LD</span></div>
                <div class="stat-main-val">${stats.vacP2 + stats.ldP2} días</div>
                <div class="stat-detail">Pendientes: ${yearStats.vacP2.pendientes}V · ${yearStats.ldP2.pendientes}LD</div>
              </div>
              <div class="stat-box">
                <div class="stat-box-header"><span>Calendario</span><span>Solo lectura de ${p1}</span></div>
                <div class="stat-main-val">${stats.festivos} Festivos</div>
                <div class="stat-detail">Puedes ver el calendario completo de ${p1}</div>
              </div>
            </div>
          `;
          return;
        }
        card.innerHTML = `
          <div class="card-title-row">
            <h2 class="card-title">📋 Resumen de ${MONTHS_ES[currentMonth]} ${currentYear}</h2>
            <span class="dev-badge ${isClose ? "" : "warn"}">${formatDeviation(stats.deviationShifts)}</span>
          </div>

          <div class="progress-wrap">
            <div class="progress-labels">
              <div>
                <span class="big-pct">${pctDisplay}%</span>
                <span style="font-size: 12px; color: var(--text-muted); font-weight: 700;"> trabajado por ${p1} (${stats.albaShifts} de ${stats.effectiveWorkdays} días laborables efectivos)</span>
              </div>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width: ${barWidth}%;"></div>
              <div class="target-marker" style="left: ${targetPct}%;">
                <span class="target-tag">Obj. ${targetPct}%</span>
              </div>
            </div>
          </div>

          <div class="stats-grid">
            <div class="stat-box">
              <div class="stat-box-header">
                <span>${p1} (${targetPct}%)</span>
                <span>${fmtNum(stats.albaHours)} h</span>
              </div>
              <div class="stat-main-val">${stats.albaShifts} turnos</div>
              <div class="stat-detail">${stats.am} Mañanas · ${stats.at} Tardes · ${stats.vacP1}V / ${stats.ldP1}LD</div>
            </div>

            <div class="stat-box">
              <div class="stat-box-header">
                <span>${p2} (${Math.max(0, 100 - targetPct)}%)</span>
                <span>${fmtNum(stats.luciaHours)} h</span>
              </div>
              <div class="stat-main-val">${stats.luciaShifts} turnos</div>
              <div class="stat-detail">${stats.lm} Mañanas · ${stats.lt} Tardes · ${stats.vacP2}V / ${stats.ldP2}LD</div>
            </div>

            <div class="stat-box">
              <div class="stat-box-header">
                <span>Servicio y Cupos Restantes</span>
                <span>Total: ${fmtNum(stats.totalHours)} h</span>
              </div>
              <div class="stat-main-val">${stats.festivos} Festivos</div>
              <div class="stat-detail">Pend. ${p1}: ${yearStats.vacP1.pendientes}V · ${yearStats.ldP1.pendientes}LD | ${p2}: ${yearStats.vacP2.pendientes}V · ${yearStats.ldP2.pendientes}LD</div>
            </div>
          </div>
        `;
      }

      // RENDER RECUENTO
      function renderRecuento() {
        document.getElementById("recuentoYearLabel").textContent = recuentoYear;
        document.getElementById("viewAnualBtn").classList.toggle("active", recuentoMode === "anual");
        document.getElementById("viewMensualBtn").classList.toggle("active", recuentoMode === "mensual");

        const yStats = computeYearStats(recuentoYear);
        const c = state.settings.colors;
        const p1 = state.settings.person1Name || "Alba";
        const p2 = state.settings.person2Name || "Lucía";

        // 4 Tarjetas desplegables de Vacaciones y LD (Alba y Lucía)
        const leaveContainer = document.getElementById("leaveCardsContainer");
        leaveContainer.innerHTML = "";

        const leaveConfigs = isLucia()
          ? [
              { key: "VL", title: `Vacaciones ${p2}`, color: c.VL, data: yStats.vacP2 },
              { key: "LDL", title: `Libre Disposición ${p2}`, color: c.LDL, data: yStats.ldP2 }
            ]
          : [
              { key: "VA", title: `Vacaciones ${p1}`, color: c.VA, data: yStats.vacP1 },
              { key: "LDA", title: `Libre Disposición ${p1}`, color: c.LDA, data: yStats.ldP1 },
              { key: "VL", title: `Vacaciones ${p2}`, color: c.VL, data: yStats.vacP2 },
              { key: "LDL", title: `Libre Disposición ${p2}`, color: c.LDL, data: yStats.ldP2 }
            ];

        leaveConfigs.forEach((item) => {
          const isOpen = openLeaveDrawer === item.key;
          const card = document.createElement("div");
          card.className = "leave-card";

          const previstosHtml = item.data.previstos.length
            ? item.data.previstos.map(d => `<span class="date-chip previsto" data-jump="${d.dateKey}">${formatDisplayDate(d.dateKey)}${d.isCierre ? " · Cierre" : ""}</span>`).join("")
            : `<span style="font-size: 11.5px; color: var(--text-soft);">Ninguno previsto</span>`;

          const disfrutadosHtml = item.data.disfrutados.length
            ? item.data.disfrutados.map(d => `<span class="date-chip" data-jump="${d.dateKey}">${formatDisplayDate(d.dateKey)}${d.isCierre ? " · Cierre" : ""}</span>`).join("")
            : `<span style="font-size: 11.5px; color: var(--text-soft);">Ninguno disfrutado aún</span>`;

          card.innerHTML = `
            <div class="leave-card-top">
              <div class="leave-title">
                <span class="leave-dot" style="background: ${item.color};"></span>
                <span>${item.title}</span>
              </div>
              <span style="font-size: 11px; font-weight: 700; color: var(--text-muted);">
                Cupo: ${item.data.quota} · ${isOpen ? "▲ Ocultar" : "▼ Fechas"}
              </span>
            </div>
            <div class="leave-metrics">
              <div class="leave-metric-pill">
                <span class="leave-metric-num" style="color: #2f7a5b;">${item.data.pendientes}</span>
                <span class="leave-metric-lbl">Pendientes</span>
              </div>
              <div class="leave-metric-pill">
                <span class="leave-metric-num" style="color: #2a6696;">${item.data.previstos.length}</span>
                <span class="leave-metric-lbl">Previstos</span>
              </div>
              <div class="leave-metric-pill">
                <span class="leave-metric-num">${item.data.disfrutados.length}</span>
                <span class="leave-metric-lbl">Disfrutados</span>
              </div>
            </div>
            ${isOpen ? `
              <div class="leave-dropdown">
                <div style="font-size: 11.5px; font-weight: 800; color: #2a6696;">📅 Previstos (fechas futuras):</div>
                <div class="date-chips">${previstosHtml}</div>
                <div style="font-size: 11.5px; font-weight: 800; color: var(--text-muted);">✅ Disfrutados (hasta hoy):</div>
                <div class="date-chips" style="margin-bottom: 0;">${disfrutadosHtml}</div>
              </div>
            ` : ""}
          `;

          card.addEventListener("click", (e) => {
            const jumpChip = e.target.closest("[data-jump]");
            if (jumpChip) {
              e.stopPropagation();
              const [jy, jm] = jumpChip.getAttribute("data-jump").split("-").map(Number);
              currentYear = jy;
              currentMonth = jm - 1;
              switchTab("calendario");
              return;
            }
            if (e.target.closest(".leave-dropdown")) return;
            openLeaveDrawer = isOpen ? null : item.key;
            renderRecuento();
          });

          leaveContainer.appendChild(card);
        });

        const content = document.getElementById("recuentoContent");
        const targetPct = Number(state.settings.targetPct) || 75;

        if (recuentoMode === "anual") {
          const t = yStats.totals;
          const ht = yStats.hoursTracking;
          if (isLucia()) {
            const rowsLuciaHtml = yStats.months.map((m) => {
              const isCurrent = m.year === now.getFullYear() && m.month === now.getMonth();
              return `
                <tr class="${isCurrent ? "current-month-row" : ""}" data-open-month="${m.month}">
                  <td><strong>${MONTHS_ES[m.month]}</strong></td>
                  <td>${m.lm}</td>
                  <td>${m.lt}</td>
                  <td>${m.luciaShifts}</td>
                  <td>${fmtNum(m.luciaHours)} h</td>
                  <td>${m.vacP2}V / ${m.ldP2}LD</td>
                </tr>
              `;
            }).join("");
            content.innerHTML = `
              <div class="card">
                <div class="card-title-row">
                  <h2 class="card-title">⏱️ Tus horas anuales (${p2} · ${recuentoYear})</h2>
                  <span class="role-badge lucia">Solo tus datos</span>
                </div>
                <div class="stats-grid" style="margin-top: 0;">
                  <div class="stat-box">
                    <div class="stat-box-header"><span>Horas computables</span><span>Obj: ${fmtNum(ht.p2.required)} h</span></div>
                    <div class="stat-main-val">${fmtNum(ht.p2.computable)} h</div>
                    <div class="stat-detail">Base ${fmtNum(ht.p2.baseTarget)} h ${ht.p2.carryover !== 0 ? `(${fmtSignedHours(ht.p2.carryover)} ant.)` : ""}</div>
                  </div>
                  <div class="stat-box">
                    <div class="stat-box-header"><span>Turnos realizados</span><span>${t.lm}M · ${t.lt}T</span></div>
                    <div class="stat-main-val">${t.luciaShifts} turnos</div>
                    <div class="stat-detail">Horas trabajadas: ${fmtNum(t.luciaHours)} h</div>
                  </div>
                  <div class="stat-box">
                    <div class="stat-box-header"><span>Restante objetivo</span><span>${recuentoYear}</span></div>
                    <div class="stat-main-val">${fmtNum(Math.max(0, ht.p2.remaining))} h</div>
                    <div class="stat-detail">${ht.p2.remaining <= 0 ? "Objetivo completado" : "Pendientes de cubrir"}</div>
                  </div>
                </div>
              </div>
              <div class="card">
                <div class="card-title-row">
                  <h2 class="card-title">🗓️ Tu desglose por meses (${recuentoYear})</h2>
                </div>
                <div class="table-scroll">
                  <table class="summary-table">
                    <thead>
                      <tr><th>Mes</th><th>Mañanas</th><th>Tardes</th><th>Turnos</th><th>Horas</th><th>V / LD</th></tr>
                    </thead>
                    <tbody>${rowsLuciaHtml}</tbody>
                    <tfoot>
                      <tr>
                        <td>Total</td><td>${t.lm}</td><td>${t.lt}</td><td>${t.luciaShifts}</td><td>${fmtNum(t.luciaHours)} h</td><td>${t.vacP2}V / ${t.ldP2}LD</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            `;
            content.querySelectorAll("[data-open-month]").forEach((tr) => {
              tr.addEventListener("click", () => {
                recuentoMonth = Number(tr.getAttribute("data-open-month"));
                recuentoMode = "mensual";
                renderRecuento();
              });
            });
            return;
          }
          
          const pctStr = t.albaPct.toFixed(1).replace(".", ",");
          const barW = Math.min(100, Math.max(0, t.albaPct));
          const isClose = Math.abs(t.deviationShifts) <= 0.5;

          const formatRemText = (rem) => {
            if (Math.abs(rem) < 0.05) return "Objetivo anual completado exacto";
            if (rem > 0) return `Faltan ${fmtNum(rem)} h para completar objetivo`;
            return `Exceso de +${fmtNum(Math.abs(rem))} h sobre objetivo`;
          };

          const regClarification = ht.includeLeave
            ? `ℹ️ Criterio activo: horas brutas (suma Vacaciones y LD como horas de turno al objetivo de ${fmtNum(ht.total.baseTarget)} h; editable en Ajustes).`
            : `ℹ️ Criterio regulación (Estatuto Marco): cómputo sobre horas efectivas trabajadas (V y LD ya descontados del objetivo anual; editable en Ajustes).`;

          const rowsHtml = yStats.months.map((m) => {
            const isCurrent = m.year === now.getFullYear() && m.month === now.getMonth();
            const mPct = m.effectiveWorkdays > 0 ? m.albaPct.toFixed(1).replace(".", ",") + "%" : "—";
            const devTxt = m.effectiveWorkdays > 0 ? formatDeviationShort(m.deviationShifts) : "—";

            const badges = [];
            if (m.vacP1 > 0) badges.push(`<span class="tag-v" title="Vacaciones ${p1}">${p1[0]}:${m.vacP1}V</span>`);
            if (m.ldP1 > 0) badges.push(`<span class="tag-ld" title="LD ${p1}">${p1[0]}:${m.ldP1}LD</span>`);
            if (m.vacP2 > 0) badges.push(`<span class="tag-v" title="Vacaciones ${p2}">${p2[0]}:${m.vacP2}V</span>`);
            if (m.ldP2 > 0) badges.push(`<span class="tag-ld" title="LD ${p2}">${p2[0]}:${m.ldP2}LD</span>`);
            const vldCell = badges.length
              ? `<span class="vld-inline">${badges.join("")}</span>`
              : `<span style="color: var(--text-soft);">—</span>`;

            return `
              <tr class="${isCurrent ? "current-month-row" : ""}" data-open-month="${m.month}">
                <td><strong>${MONTHS_ES[m.month]}</strong></td>
                <td>${m.effectiveWorkdays}</td>
                <td>${m.albaShifts} <span style="color: var(--text-muted); font-size: 11px;">(${fmtNum(m.albaHours)}h)</span></td>
                <td>${m.luciaShifts} <span style="color: var(--text-muted); font-size: 11px;">(${fmtNum(m.luciaHours)}h)</span></td>
                <td><strong>${mPct}</strong></td>
                <td>${devTxt}</td>
                <td>${fmtNum(m.totalHours)}h</td>
                <td>${vldCell}</td>
              </tr>
            `;
          }).join("");

          const totalBadges = [];
          if (t.vacP1 > 0) totalBadges.push(`<span class="tag-v">${p1[0]}:${t.vacP1}V</span>`);
          if (t.ldP1 > 0) totalBadges.push(`<span class="tag-ld">${p1[0]}:${t.ldP1}LD</span>`);
          if (t.vacP2 > 0) totalBadges.push(`<span class="tag-v">${p2[0]}:${t.vacP2}V</span>`);
          if (t.ldP2 > 0) totalBadges.push(`<span class="tag-ld">${p2[0]}:${t.ldP2}LD</span>`);
          const totalVldCell = totalBadges.length
            ? `<span class="vld-inline">${totalBadges.join("")}</span>`
            : "—";

          content.innerHTML = `
            <!-- CONTROL DE HORAS ANUALES Y ARRASTRE -->
            <div class="card">
              <div class="card-title-row">
                <h2 class="card-title">⏱️ Control de Horas Anuales (${recuentoYear})</h2>
                <span style="font-size: 11.5px; font-weight: 700; color: var(--text-muted);">Objetivo base + saldo año anterior</span>
              </div>

              <div class="stats-grid" style="margin-top: 0;">
                <div class="stat-box">
                  <div class="stat-box-header">
                    <span>Horas ${p1}</span>
                    <span>Obj: ${fmtNum(ht.p1.required)} h</span>
                  </div>
                  <div class="stat-main-val">${fmtNum(ht.p1.computable)} h</div>
                  <div class="stat-detail">
                    Base ${fmtNum(ht.p1.baseTarget)} h ${ht.p1.carryover !== 0 ? `(${fmtSignedHours(ht.p1.carryover)} ant.)` : ""}
                  </div>
                  <div class="stat-detail" style="font-weight: 700; color: #2b654d; margin-top: 4px;">
                    ${formatRemText(ht.p1.remaining)}
                  </div>
                </div>

                <div class="stat-box">
                  <div class="stat-box-header">
                    <span>Horas ${p2}</span>
                    <span>Obj: ${fmtNum(ht.p2.required)} h</span>
                  </div>
                  <div class="stat-main-val">${fmtNum(ht.p2.computable)} h</div>
                  <div class="stat-detail">
                    Base ${fmtNum(ht.p2.baseTarget)} h ${ht.p2.carryover !== 0 ? `(${fmtSignedHours(ht.p2.carryover)} ant.)` : ""}
                  </div>
                  <div class="stat-detail" style="font-weight: 700; color: #96571c; margin-top: 4px;">
                    ${formatRemText(ht.p2.remaining)}
                  </div>
                </div>

                <div class="stat-box">
                  <div class="stat-box-header">
                    <span>Horas Totales</span>
                    <span>Obj: ${fmtNum(ht.total.required)} h</span>
                  </div>
                  <div class="stat-main-val">${fmtNum(ht.total.computable)} h</div>
                  <div class="stat-detail">
                    ${p1} (${fmtNum(ht.p1.computable)}h) + ${p2} (${fmtNum(ht.p2.computable)}h)
                  </div>
                  <div class="stat-detail" style="font-weight: 700; color: var(--text-main); margin-top: 4px;">
                    ${formatRemText(ht.total.remaining)}
                  </div>
                </div>
              </div>

              <div class="reg-note-pill">${regClarification}</div>
            </div>

            <!-- REPARTO PORCENTUAL ANUAL -->
            <div class="card">
              <div class="card-title-row">
                <h2 class="card-title">📈 Reparto Anual de Turnos (${recuentoYear})</h2>
                <span class="dev-badge ${isClose ? "" : "warn"}">${formatDeviation(t.deviationShifts)}</span>
              </div>

              <div class="progress-wrap">
                <div class="progress-labels">
                  <div>
                    <span class="big-pct">${pctStr}%</span>
                    <span style="font-size: 12px; color: var(--text-muted); font-weight: 700;"> anual ${p1} (${t.albaShifts} de ${t.effectiveWorkdays} días laborables efectivos)</span>
                  </div>
                </div>
                <div class="progress-track">
                  <div class="progress-fill" style="width: ${barW}%;"></div>
                  <div class="target-marker" style="left: ${targetPct}%;">
                    <span class="target-tag">Obj. ${targetPct}%</span>
                  </div>
                </div>
              </div>

              <div class="stats-grid">
                <div class="stat-box">
                  <div class="stat-box-header"><span>${p1} (Turnos)</span><span>${fmtNum(t.albaHours)} h</span></div>
                  <div class="stat-main-val">${t.albaShifts} turnos</div>
                  <div class="stat-detail">${t.am} Mañanas · ${t.at} Tardes</div>
                </div>
                <div class="stat-box">
                  <div class="stat-box-header"><span>${p2} (Turnos)</span><span>${fmtNum(t.luciaHours)} h</span></div>
                  <div class="stat-main-val">${t.luciaShifts} turnos</div>
                  <div class="stat-detail">${t.lm} Mañanas · ${t.lt} Tardes</div>
                </div>
                <div class="stat-box">
                  <div class="stat-box-header"><span>Total Servicio</span><span>${t.festivos} Festivos</span></div>
                  <div class="stat-main-val">${fmtNum(t.totalHours)} horas</div>
                  <div class="stat-detail">${t.effectiveWorkdays} jornadas cubiertas</div>
                </div>
              </div>
            </div>

            <!-- TABLA DESGLOSE POR MESES -->
            <div class="card">
              <div class="card-title-row">
                <h2 class="card-title">🗓️ Desglose por meses (${recuentoYear})</h2>
                <span style="font-size: 11px; color: var(--text-muted);">Toca un mes para verlo en detalle</span>
              </div>
              <div class="table-scroll">
                <table class="summary-table">
                  <thead>
                    <tr>
                      <th>Mes</th>
                      <th>Lab. ef.</th>
                      <th>${p1}</th>
                      <th>${p2}</th>
                      <th>% ${p1}</th>
                      <th>Desv.</th>
                      <th>Total h</th>
                      <th>V / LD</th>
                    </tr>
                  </thead>
                  <tbody>${rowsHtml}</tbody>
                  <tfoot>
                    <tr>
                      <td>Total anual</td>
                      <td>${t.effectiveWorkdays}</td>
                      <td>${t.albaShifts} (${fmtNum(t.albaHours)}h)</td>
                      <td>${t.luciaShifts} (${fmtNum(t.luciaHours)}h)</td>
                      <td>${t.effectiveWorkdays > 0 ? pctStr + "%" : "—"}</td>
                      <td>${t.effectiveWorkdays > 0 ? formatDeviationShort(t.deviationShifts) : "—"}</td>
                      <td>${fmtNum(t.totalHours)}h</td>
                      <td>${totalVldCell}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          `;

          content.querySelectorAll("[data-open-month]").forEach((tr) => {
            tr.addEventListener("click", () => {
              recuentoMonth = Number(tr.getAttribute("data-open-month"));
              recuentoMode = "mensual";
              renderRecuento();
            });
          });
        } else {
          // VISIÓN MENSUAL
          const m = yStats.months[recuentoMonth];
          if (isLucia()) {
            const monthPillsHtml = MONTHS_SHORT.map((lbl, idx) => `
              <button type="button" class="month-pill ${idx === recuentoMonth ? "active" : ""}" data-pick-month="${idx}">${lbl}</button>
            `).join("");
            content.innerHTML = `
              <div class="card">
                <div class="month-pills-grid">${monthPillsHtml}</div>
                <div class="card-title-row">
                  <h2 class="card-title">📅 Tu detalle de ${MONTHS_ES[recuentoMonth]} ${recuentoYear}</h2>
                  <button class="btn" id="jumpToCalMonthBtn">Ir al calendario →</button>
                </div>
                <div class="stats-grid">
                  <div class="stat-box">
                    <div class="stat-box-header"><span>${p2}</span><span>${fmtNum(m.luciaHours)} horas</span></div>
                    <div class="stat-main-val">${m.luciaShifts} turnos</div>
                    <div class="stat-detail">${m.lm} Mañanas · ${m.lt} Tardes</div>
                  </div>
                  <div class="stat-box">
                    <div class="stat-box-header"><span>Tus ausencias</span><span>${m.vacP2}V / ${m.ldP2}LD</span></div>
                    <div class="stat-main-val">${m.vacP2 + m.ldP2} días</div>
                    <div class="stat-detail">En ${MONTHS_ES[recuentoMonth]}</div>
                  </div>
                  <div class="stat-box">
                    <div class="stat-box-header"><span>Festivos</span><span>Mes</span></div>
                    <div class="stat-main-val">${m.festivos} Festivos</div>
                    <div class="stat-detail">Calendario compartido</div>
                  </div>
                </div>
              </div>
            `;
            content.querySelectorAll("[data-pick-month]").forEach((btn) => {
              btn.addEventListener("click", () => {
                recuentoMonth = Number(btn.getAttribute("data-pick-month"));
                renderRecuento();
              });
            });
            document.getElementById("jumpToCalMonthBtn").addEventListener("click", () => {
              currentYear = recuentoYear;
              currentMonth = recuentoMonth;
              switchTab("calendario");
            });
            return;
          }
          const pctStr = m.albaPct.toFixed(1).replace(".", ",");
          const barW = Math.min(100, Math.max(0, m.albaPct));
          const isClose = Math.abs(m.deviationShifts) <= 0.5;

          const monthPillsHtml = MONTHS_SHORT.map((lbl, idx) => `
            <button type="button" class="month-pill ${idx === recuentoMonth ? "active" : ""}" data-pick-month="${idx}">${lbl}</button>
          `).join("");

          content.innerHTML = `
            <div class="card">
              <div class="month-pills-grid">${monthPillsHtml}</div>

              <div class="card-title-row">
                <h2 class="card-title">📅 Detalle de ${MONTHS_ES[recuentoMonth]} ${recuentoYear}</h2>
                <button class="btn" id="jumpToCalMonthBtn">Ir al calendario →</button>
              </div>

              <div style="margin-bottom: 10px;">
                <span class="dev-badge ${isClose ? "" : "warn"}">${formatDeviation(m.deviationShifts)}</span>
              </div>

              <div class="progress-wrap">
                <div class="progress-labels">
                  <div>
                    <span class="big-pct">${pctStr}%</span>
                    <span style="font-size: 12px; color: var(--text-muted); font-weight: 700;"> trabajado por ${p1} (${m.albaShifts} de ${m.effectiveWorkdays} días laborables)</span>
                  </div>
                </div>
                <div class="progress-track">
                  <div class="progress-fill" style="width: ${barW}%;"></div>
                  <div class="target-marker" style="left: ${targetPct}%;">
                    <span class="target-tag">Obj. ${targetPct}%</span>
                  </div>
                </div>
              </div>

              <div class="stats-grid">
                <div class="stat-box">
                  <div class="stat-box-header"><span>${p1}</span><span>${fmtNum(m.albaHours)} horas</span></div>
                  <div class="stat-main-val">${m.albaShifts} turnos</div>
                  <div class="stat-detail">${m.am} Mañanas · ${m.at} Tardes · ${m.vacP1}V / ${m.ldP1}LD</div>
                </div>
                <div class="stat-box">
                  <div class="stat-box-header"><span>${p2}</span><span>${fmtNum(m.luciaHours)} horas</span></div>
                  <div class="stat-main-val">${m.luciaShifts} turnos</div>
                  <div class="stat-detail">${m.lm} Mañanas · ${m.lt} Tardes · ${m.vacP2}V / ${m.ldP2}LD</div>
                </div>
                <div class="stat-box">
                  <div class="stat-box-header"><span>Servicio del Mes</span><span>${m.festivos} Festivos</span></div>
                  <div class="stat-main-val">${fmtNum(m.totalHours)} horas</div>
                  <div class="stat-detail">Ausencias no computan en el ${targetPct}%</div>
                </div>
              </div>
            </div>
          `;

          content.querySelectorAll("[data-pick-month]").forEach((btn) => {
            btn.addEventListener("click", () => {
              recuentoMonth = Number(btn.getAttribute("data-pick-month"));
              renderRecuento();
            });
          });

          document.getElementById("jumpToCalMonthBtn").addEventListener("click", () => {
            currentYear = recuentoYear;
            currentMonth = recuentoMonth;
            switchTab("calendario");
          });
        }
      }

      // RENDER AJUSTES
      function renderAjustes() {
        const p1 = state.settings.person1Name || "Alba";
        const p2 = state.settings.person2Name || "Lucía";

        document.getElementById("cfgPerson1Name").value = p1;
        document.getElementById("cfgPerson2Name").value = p2;
        document.getElementById("cfgTargetPct").value = state.settings.targetPct ?? 75;
        document.getElementById("cfgShiftHours").value = state.settings.shiftHours ?? 7;

        // Jornada anual y saldo año anterior
        const yearSel = document.getElementById("cfgYearSelect");
        if (yearSel) yearSel.value = String(settingsYear);
        document.getElementById("lblTargetHoursP1").textContent = `Horas totales anuales ${p1} (objetivo)`;
        document.getElementById("lblCarryoverP1").textContent = `Horas arrastradas año anterior ${p1}`;
        document.getElementById("lblTargetHoursP2").textContent = `Horas totales anuales ${p2} (objetivo)`;
        document.getElementById("lblCarryoverP2").textContent = `Horas arrastradas año anterior ${p2}`;

        const hCfg = getYearAnnualHoursConfig(settingsYear);
        document.getElementById("cfgTargetHoursP1").value = hCfg.targetP1;
        document.getElementById("cfgCarryoverP1").value = hCfg.carryoverP1;
        document.getElementById("cfgTargetHoursP2").value = hCfg.targetP2;
        document.getElementById("cfgCarryoverP2").value = hCfg.carryoverP2;
        document.getElementById("cfgIncludeLeaveInHours").value = String(Boolean(state.settings.includeLeaveInHours));
        if (document.getElementById("cfgHabitMode")) document.getElementById("cfgHabitMode").value = state.settings.habitMode || "enforce";
        updateExceptionButtonsUI();

        // Cupos anuales separados Alba / Lucía
        document.getElementById("cfgQuotaYear").textContent = settingsYear;
        document.getElementById("lblVacQuotaP1").textContent = `Días de Vacaciones ${p1}`;
        document.getElementById("lblLdQuotaP1").textContent = `Días de Libre Disposición (LD) ${p1}`;
        document.getElementById("lblVacQuotaP2").textContent = `Días de Vacaciones ${p2}`;
        document.getElementById("lblLdQuotaP2").textContent = `Días de Libre Disposición (LD) ${p2}`;

        const q = getYearQuotas(settingsYear);
        document.getElementById("cfgVacQuotaP1").value = q.vacP1;
        document.getElementById("cfgLdQuotaP1").value = q.ldP1;
        document.getElementById("cfgVacQuotaP2").value = q.vacP2;
        document.getElementById("cfgLdQuotaP2").value = q.ldP2;

        document.getElementById("cfgPinEnabled").value = String(state.settings.pinEnabled !== false);
        document.getElementById("cfgPinCode").value = state.settings.pinCode || "1234";
        const luciaPinLbl = document.getElementById("luciaPinStatusLabel");
        if (luciaPinLbl) {
          const isInitial = (state.settings.luciaPinCode || "1234") === "1234" || Boolean(state.settings.luciaMustChangePin);
          luciaPinLbl.textContent = isInitial ? "Inicial (1234 · cambio pendiente)" : "Personalizada";
        }

        const colorKeys = ["AM", "AT", "LM", "LT", "F", "VA", "LDA", "VL", "LDL"];
        const colorsGrid = document.getElementById("colorsConfigGrid");
        colorsGrid.innerHTML = "";

        colorKeys.forEach((k) => {
          const meta = getShiftMeta(k);
          const row = document.createElement("div");
          row.className = "color-row";
          row.innerHTML = `
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="padding: 3px 7px; border-radius: 7px; font-size: 11.5px; font-weight: 800; ${getCellVisualStyle(k)}; border-width: 1px; border-style: solid;">${meta.code}</span>
              <span style="font-size: 12.5px; font-weight: 700;">${meta.label}</span>
            </div>
            <input type="color" value="${state.settings.colors[k]}" data-color-key="${k}" />
          `;
          colorsGrid.appendChild(row);
        });

        colorsGrid.querySelectorAll("input[type='color']").forEach((inp) => {
          inp.addEventListener("change", (e) => {
            const key = e.target.getAttribute("data-color-key");
            state.settings.colors[key] = e.target.value;
            commitStateChange();
          });
        });
      }

      function renderAll() {
        renderHeader();
        renderCalendar();
        renderRecuento();
        renderAjustes();
      }

      // NAVEGACIÓN DE PESTAÑAS
      function switchTab(tabName) {
        document.querySelectorAll(".nav-tab[data-tab]").forEach((t) => {
          t.classList.toggle("active", t.getAttribute("data-tab") === tabName);
        });
        document.getElementById("tab-calendario").classList.toggle("hidden", tabName !== "calendario");
        document.getElementById("tab-recuento").classList.toggle("hidden", tabName !== "recuento");
        document.getElementById("tab-ajustes").classList.toggle("hidden", tabName !== "ajustes");
        if (tabName === "recuento") renderRecuento();
        if (tabName === "ajustes") renderAjustes();
      }

      document.querySelectorAll(".nav-tab[data-tab]").forEach((btn) => {
        btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
      });

      // CAMBIO DE MES CON ANIMACIÓN Y SWIPE
      function changeMonth(delta) {
        const grid = document.getElementById("calendarGrid");
        grid.classList.add(delta > 0 ? "slide-left" : "slide-right");
        setTimeout(() => {
          currentMonth += delta;
          if (currentMonth > 11) {
            currentMonth = 0;
            currentYear++;
          } else if (currentMonth < 0) {
            currentMonth = 11;
            currentYear--;
          }
          renderCalendar();
          grid.classList.remove("slide-left", "slide-right");
        }, 120);
      }

      document.getElementById("prevMonthBtn").addEventListener("click", () => changeMonth(-1));
      document.getElementById("nextMonthBtn").addEventListener("click", () => changeMonth(1));
      document.getElementById("todayBtn").addEventListener("click", () => {
        const t = new Date();
        currentYear = t.getFullYear();
        currentMonth = t.getMonth();
        renderCalendar();
      });

      // Gestos táctiles en el calendario
      let touchStartX = 0;
      let touchStartY = 0;
      let isSwiping = false;
      const swipeArea = document.getElementById("calendarSwipeArea");

      swipeArea.addEventListener("touchstart", (e) => {
        touchStartX = e.changedTouches[0].clientX;
        touchStartY = e.changedTouches[0].clientY;
        isSwiping = false;
      }, { passive: true });

      swipeArea.addEventListener("touchmove", (e) => {
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy)) {
          isSwiping = true;
        }
      }, { passive: true });

      swipeArea.addEventListener("touchend", (e) => {
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
          changeMonth(dx < 0 ? 1 : -1);
        }
        setTimeout(() => { isSwiping = false; }, 60);
      }, { passive: true });

      // RELLENAR MES AUTOMÁTICAMENTE (L, X, J, V = AM; Martes = AT)
      document.getElementById("autoFillBtn").addEventListener("click", () => {
        const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
        let added = 0;
        for (let d = 1; d <= daysInMonth; d++) {
          const dow = new Date(currentYear, currentMonth, d).getDay();
          if (dow === 0 || dow === 6) continue;
          const key = toDateKey(currentYear, currentMonth, d);
          if (!state.shifts[key]) {
            state.shifts[key] = dow === 2 ? "AT" : "AM";
            added++;
          }
        }
        if (added > 0) {
          commitStateChange();
          showToast(`Rellenados ${added} días laborables con el horario habitual`);
        } else {
          showToast("Todos los días laborables de este mes ya tienen turno");
        }
      });

      document.getElementById("clearMonthBtn").addEventListener("click", () => {
        openConfirmModal(
          "Limpiar mes",
          `¿Seguro que quieres borrar todos los turnos de ${MONTHS_ES[currentMonth]} ${currentYear}?`,
          () => {
            const prefix = `${currentYear}-${pad2(currentMonth + 1)}-`;
            let removed = 0;
            Object.keys(state.shifts).forEach((k) => {
              if (k.startsWith(prefix)) {
                delete state.shifts[k];
                if (state.shiftExceptions) delete state.shiftExceptions[k];
                removed++;
              }
            });
            if (removed > 0) {
              commitStateChange();
              showToast(`Limpiados ${removed} días de ${MONTHS_ES[currentMonth]}`);
            }
          }
        );
      });

      // CONTROLES DE RECUENTO
      document.getElementById("prevYearBtn").addEventListener("click", () => {
        recuentoYear--;
        renderRecuento();
      });
      document.getElementById("nextYearBtn").addEventListener("click", () => {
        recuentoYear++;
        renderRecuento();
      });
      document.getElementById("viewAnualBtn").addEventListener("click", () => {
        recuentoMode = "anual";
        renderRecuento();
      });
      document.getElementById("viewMensualBtn").addEventListener("click", () => {
        recuentoMode = "mensual";
        renderRecuento();
      });

      // LISTENERS DE AJUSTES
      function ensureYearAnnualHours(yr) {
        if (!state.settings.annualHours) state.settings.annualHours = {};
        if (!state.settings.annualHours[yr]) {
          state.settings.annualHours[yr] = getYearAnnualHoursConfig(yr);
        }
      }

      function ensureYearQuotas(yr) {
        if (!state.settings.quotas) state.settings.quotas = {};
        if (!state.settings.quotas[yr]) {
          state.settings.quotas[yr] = getYearQuotas(yr);
        }
      }

      document.getElementById("cfgPerson1Name").addEventListener("change", (e) => {
        state.settings.person1Name = e.target.value.trim() || "Alba";
        commitStateChange();
      });
      document.getElementById("cfgPerson2Name").addEventListener("change", (e) => {
        state.settings.person2Name = e.target.value.trim() || "Lucía";
        commitStateChange();
      });
      document.getElementById("cfgTargetPct").addEventListener("change", (e) => {
        state.settings.targetPct = Math.min(100, Math.max(1, Number(e.target.value) || 75));
        commitStateChange();
        showToast(`Objetivo de jornada actualizado al ${state.settings.targetPct}%`);
      });
      document.getElementById("cfgShiftHours").addEventListener("change", (e) => {
        state.settings.shiftHours = Math.max(0.5, Number(e.target.value) || 7);
        commitStateChange();
      });

      document.getElementById("cfgTargetHoursP1").addEventListener("change", (e) => {
        ensureYearAnnualHours(settingsYear);
        state.settings.annualHours[settingsYear].targetP1 = Math.max(0, Number(e.target.value) || 0);
        commitStateChange();
      });
      document.getElementById("cfgCarryoverP1").addEventListener("change", (e) => {
        ensureYearAnnualHours(settingsYear);
        state.settings.annualHours[settingsYear].carryoverP1 = Number(e.target.value) || 0;
        commitStateChange();
      });
      document.getElementById("cfgTargetHoursP2").addEventListener("change", (e) => {
        ensureYearAnnualHours(settingsYear);
        state.settings.annualHours[settingsYear].targetP2 = Math.max(0, Number(e.target.value) || 0);
        commitStateChange();
      });
      document.getElementById("cfgCarryoverP2").addEventListener("change", (e) => {
        ensureYearAnnualHours(settingsYear);
        state.settings.annualHours[settingsYear].carryoverP2 = Number(e.target.value) || 0;
        commitStateChange();
      });
      document.getElementById("cfgIncludeLeaveInHours").addEventListener("change", (e) => {
        state.settings.includeLeaveInHours = e.target.value === "true";
        commitStateChange();
      });

      document.getElementById("cfgVacQuotaP1").addEventListener("change", (e) => {
        ensureYearQuotas(settingsYear);
        state.settings.quotas[settingsYear].vacP1 = Math.max(0, Number(e.target.value) || 0);
        commitStateChange();
      });
      document.getElementById("cfgLdQuotaP1").addEventListener("change", (e) => {
        ensureYearQuotas(settingsYear);
        state.settings.quotas[settingsYear].ldP1 = Math.max(0, Number(e.target.value) || 0);
        commitStateChange();
      });
      document.getElementById("cfgVacQuotaP2").addEventListener("change", (e) => {
        ensureYearQuotas(settingsYear);
        state.settings.quotas[settingsYear].vacP2 = Math.max(0, Number(e.target.value) || 0);
        commitStateChange();
      });
      document.getElementById("cfgLdQuotaP2").addEventListener("change", (e) => {
        ensureYearQuotas(settingsYear);
        state.settings.quotas[settingsYear].ldP2 = Math.max(0, Number(e.target.value) || 0);
        commitStateChange();
      });

      document.getElementById("resetColorsBtn").addEventListener("click", () => {
        state.settings.colors = { ...DEFAULT_COLORS };
        commitStateChange();
        showToast("Paleta natura restaurada");
      });
      document.getElementById("cfgPinEnabled").addEventListener("change", (e) => {
        state.settings.pinEnabled = e.target.value === "true";
        commitStateChange();
        showToast(state.settings.pinEnabled ? "Bloqueo por PIN activado" : "Bloqueo por PIN desactivado");
      });
      document.getElementById("cfgPinCode").addEventListener("change", async (e) => {
        const val = e.target.value.replace(/\D/g, "").slice(0, 4);
        if (val.length !== 4) {
          e.target.value = state.settings.pinCode;
          showToast("El PIN debe tener exactamente 4 dígitos");
          return;
        }
        if (val === (state.settings.luciaPinCode || "1234")) {
          e.target.value = state.settings.pinCode;
          showToast("El PIN de Alba no puede ser igual al de Lucía");
          return;
        }
        state.settings.pinCode = val;
        state.updatedAt = Date.now();
        saveLocalState();
        renderAll();
        await pushToCloud(false);
        sessionStorage.setItem(PIN_SESSION_KEY, val);
        showToast("PIN de Alba actualizado");
      });

      document.getElementById("syncBtn").addEventListener("click", () => pullFromCloud(false));
      document.getElementById("forceSyncNowBtn").addEventListener("click", () => pushToCloud(false));

      document.getElementById("exportJsonBtn").addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `respaldo-turnos-alba-${getTodayKey()}.json`;
        a.click();
        URL.revokeObjectURL(url);
      });

      document.getElementById("importJsonInput").addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          try {
            const imported = JSON.parse(ev.target.result);
            if (imported && imported.shifts) {
              state = migrateAndNormalizeState(imported);
              commitStateChange();
              showToast("Copia de seguridad restaurada");
            }
          } catch (err) {
            showToast("Archivo JSON no válido");
          }
        };
        reader.readAsText(file);
      });

      // SISTEMA DE PIN DE 4 DÍGITOS
      function setupPinPad() {
        const pad = document.getElementById("pinPad");
        const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"];
        pad.innerHTML = "";
        keys.forEach((k) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "pin-key";
          btn.textContent = k;
          btn.addEventListener("click", () => handlePinKey(k));
          pad.appendChild(btn);
        });
      }

      function updatePinDots() {
        const dots = document.querySelectorAll("#pinDots .pin-dot");
        dots.forEach((d, idx) => d.classList.toggle("filled", idx < pinBuffer.length));
      }

      function handlePinKey(k) {
        document.getElementById("pinError").textContent = "";
        if (k === "C") {
          pinBuffer = "";
          updatePinDots();
          return;
        }
        if (k === "⌫") {
          pinBuffer = pinBuffer.slice(0, -1);
          updatePinDots();
          return;
        }
        if (pinBuffer.length < 4) {
          pinBuffer += k;
          updatePinDots();
        }
        if (pinBuffer.length === 4) {
          const enteredPin = pinBuffer;
          const pinErrEl = document.getElementById("pinError");
          pinErrEl.style.color = "var(--text-muted)";
          pinErrEl.textContent = "Comprobando...";

          (async () => {
            try {
              let resolvedRole = null;
              let cloudData = null;
              let serverRespondedAuth = false;

              try {
                const res = await fetch("/api/state", {
                  method: "GET",
                  headers: { "x-app-pin": enteredPin }
                });
                if (res.status === 401) {
                  serverRespondedAuth = true;
                  resolvedRole = null;
                } else if (res.ok) {
                  const ct = res.headers.get("content-type") || "";
                  if (ct.includes("application/json")) {
                    const data = await res.json();
                    if (data && data.ok && data.role) {
                      serverRespondedAuth = true;
                      resolvedRole = data.role;
                      cloudData = data.state || null;
                    }
                  }
                }
              } catch (e) {
                // Sin conexión o entorno local sin Netlify Functions -> fallback local
              }

              if (!serverRespondedAuth) {
                const albaPin = state.settings.pinCode || "0000";
                const luciaPin = state.settings.luciaPinCode || "1234";
                if (enteredPin === albaPin) resolvedRole = "alba";
                else if (enteredPin === luciaPin) resolvedRole = "lucia";
              }

              if (resolvedRole === "alba" || resolvedRole === "lucia") {
                activeRole = resolvedRole;
                sessionStorage.setItem(ROLE_SESSION_KEY, resolvedRole);
                sessionStorage.setItem(PIN_SESSION_KEY, enteredPin);
                sessionStorage.setItem(UNLOCK_SESSION_KEY, "1");
                if (cloudData) {
                  state = migrateAndNormalizeState(cloudData);
                  saveLocalState();
                  setSyncStatus("synced", "Sincronizado");
                }
                pinErrEl.textContent = "";
                document.getElementById("pinScreen").classList.add("hidden");
                pinBuffer = "";
                updatePinDots();
                renderAll();

                if (resolvedRole === "lucia" && (state.settings.luciaMustChangePin || enteredPin === "1234")) {
                  document.getElementById("newLuciaPinInput").value = "";
                  document.getElementById("confirmLuciaPinInput").value = "";
                  document.getElementById("forceChangePinError").textContent = "";
                  document.getElementById("forceChangeLuciaPinModal").classList.remove("hidden");
                } else if (!cloudData) {
                  pullFromCloud(true);
                }
              } else {
                pinErrEl.style.color = "#b94429";
                pinErrEl.textContent = "PIN incorrecto";
                setTimeout(() => {
                  pinBuffer = "";
                  updatePinDots();
                }, 350);
              }
            } catch (err) {
              pinErrEl.style.color = "#b94429";
              pinErrEl.textContent = "Error al abrir sesión. Inténtalo de nuevo.";
              pinBuffer = "";
              updatePinDots();
            }
          })();
        }
      }

      document.getElementById("lockBtn").addEventListener("click", () => {
        sessionStorage.removeItem(UNLOCK_SESSION_KEY);
        sessionStorage.removeItem(ROLE_SESSION_KEY);
        sessionStorage.removeItem(PIN_SESSION_KEY);
        pinBuffer = "";
        updatePinDots();
        document.getElementById("pinScreen").classList.remove("hidden");
      });


      document.getElementById("saveNewLuciaPinBtn").addEventListener("click", async () => {
        const p1 = document.getElementById("newLuciaPinInput").value.replace(/\D/g, "");
        const p2 = document.getElementById("confirmLuciaPinInput").value.replace(/\D/g, "");
        const errEl = document.getElementById("forceChangePinError");
        if (p1.length !== 4) {
          errEl.textContent = "Introduce 4 dígitos numéricos.";
          return;
        }
        if (p1 === "1234") {
          errEl.textContent = "Elige una contraseña distinta a 1234.";
          return;
        }
        if (p1 === (state.settings.pinCode || "0000")) {
          errEl.textContent = "No puede coincidir con la contraseña de Alba.";
          return;
        }
        if (p1 !== p2) {
          errEl.textContent = "Las contraseñas no coinciden.";
          return;
        }
        const prevPin = state.settings.luciaPinCode;
        const prevMust = state.settings.luciaMustChangePin;
        state.settings.luciaPinCode = p1;
        state.settings.luciaMustChangePin = false;
        state.updatedAt = Date.now();
        const pushRes = await pushToCloud(true, { pinChangeRequested: true, newLuciaPin: p1 });
        if (pushRes && !pushRes.ok && (pushRes.status === 400 || pushRes.status === 401)) {
          state.settings.luciaPinCode = prevPin;
          state.settings.luciaMustChangePin = prevMust;
          errEl.textContent = pushRes.error || "Elige otra contraseña.";
          return;
        }
        saveLocalState();
        document.getElementById("forceChangeLuciaPinModal").classList.add("hidden");
        sessionStorage.setItem(PIN_SESSION_KEY, p1);
        renderAll();
        showToast("Contraseña de Lucía actualizada");
      });

      document.getElementById("resetLuciaPinBtn").addEventListener("click", () => {
        openConfirmModal(
          "Resetear contraseña de Lucía",
          "La contraseña volverá a 1234 y se le pedirá cambiarla en su próximo acceso.",
          () => {
            state.settings.luciaPinCode = "1234";
            state.settings.luciaMustChangePin = true;
            commitStateChange();
            showToast("Contraseña de Lucía reseteada a 1234");
          }
        );
      });


      document.getElementById("confirmCancelBtn").addEventListener("click", () => {
        pendingConfirmCallback = null;
        document.getElementById("confirmModal").classList.add("hidden");
      });
      document.getElementById("confirmAcceptBtn").addEventListener("click", () => {
        const fn = pendingConfirmCallback;
        pendingConfirmCallback = null;
        document.getElementById("confirmModal").classList.add("hidden");
        if (typeof fn === "function") fn();
      });

      document.getElementById("cfgYearSelect").addEventListener("change", (e) => {
        settingsYear = Number(e.target.value) || currentYear;
        renderAjustes();
      });

      document.getElementById("cfgHabitMode").addEventListener("change", (e) => {
        state.settings.habitMode = e.target.value;
        commitStateChange();
      });

      function toggleExceptionHandler() {
        exceptionNextClick = !exceptionNextClick;
        updateExceptionButtonsUI();
      }
      document.getElementById("toggleExceptionBtn").addEventListener("click", toggleExceptionHandler);
      document.getElementById("calExceptionBtn").addEventListener("click", toggleExceptionHandler);

      document.getElementById("exportCsvBtn").addEventListener("click", () => {
        const lines = ["fecha,codigo,excepcion"];
        Object.keys(state.shifts).sort().forEach((k) => {
          lines.push(`${k},${state.shifts[k]},${state.shiftExceptions && state.shiftExceptions[k] ? "si" : "no"}`);
        });
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `turnos-${getTodayKey()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      });

      document.getElementById("copyWhatsappBtn").addEventListener("click", () => {
        const m = computeMonthStats(currentYear, currentMonth);
        const p1 = state.settings.person1Name || "Alba";
        const p2 = state.settings.person2Name || "Lucía";
        const txt = isLucia()
          ? `Resumen ${MONTHS_ES[currentMonth]} ${currentYear} (${p2}): ${m.luciaShifts} turnos (${fmtNum(m.luciaHours)} h), ${m.vacP2}V / ${m.ldP2}LD.`
          : `Resumen ${MONTHS_ES[currentMonth]} ${currentYear}: ${p1} ${m.albaShifts} turnos (${fmtNum(m.albaHours)}h, ${m.albaPct.toFixed(1)}%) · ${p2} ${m.luciaShifts} turnos (${fmtNum(m.luciaHours)}h) · Total ${fmtNum(m.totalHours)}h.`;
        navigator.clipboard?.writeText(txt).then(() => showToast("Resumen copiado para WhatsApp")).catch(() => showToast(txt));
      });

      function doLogout() {
        sessionStorage.removeItem(UNLOCK_SESSION_KEY);
        sessionStorage.removeItem(ROLE_SESSION_KEY);
        sessionStorage.removeItem(PIN_SESSION_KEY);
        pinBuffer = "";
        updatePinDots();
        document.getElementById("pinError").textContent = "";
        document.getElementById("pinScreen").classList.remove("hidden");
      }
      document.getElementById("footerLogoutBtn").addEventListener("click", doLogout);

      window.addEventListener("online", () => {
        if (getPendingQueue().length > 0) {
          pushToCloud(true).then(() => setPendingQueue([]));
        }
      });

      // INICIALIZACIÓN
      setupPinPad();
      renderAll();

      if (state.settings.pinEnabled !== false && sessionStorage.getItem(UNLOCK_SESSION_KEY) !== "1") {
        document.getElementById("pinScreen").classList.remove("hidden");
      } else {
        document.getElementById("pinScreen").classList.add("hidden");
        pullFromCloud(true);
      }
    })();