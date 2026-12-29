import { getStore } from "@netlify/blobs";

const STORE_NAME = "turnos-alba-store";
const STATE_KEY = "cuadrante-principal-v1";
const LUCIA_CODES = new Set(["LM", "LT", "VL", "LDL", "CVL", "CLDL"]);

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate"
    }
  });
}

function resolveRole(req, currentState) {
  const providedPin = (req.headers.get("x-app-pin") || "").trim();
  const envAlbaPin = (process.env.APP_PIN || "").trim();
  const envLuciaPin = (process.env.LUCIA_PIN || "").trim();

  const storedAlbaPin = (currentState?.settings?.pinCode || "1234").trim();
  const storedLuciaPin = (currentState?.settings?.luciaPinCode || "1234").trim();

  const albaPin = envAlbaPin || storedAlbaPin;
  const luciaPin = envLuciaPin || storedLuciaPin;

  // Si ambos coinciden por configuración, priorizar env o denegar ambigüedad en escritura
  if (albaPin && luciaPin && albaPin === luciaPin && envAlbaPin && envLuciaPin) {
    return null;
  }

  if (albaPin && providedPin === albaPin) return "alba";
  if (luciaPin && providedPin === luciaPin) return "lucia";

  // Si no hay PIN configurado en entorno y el usuario no envió PIN pero la app no exige PIN
  if (!envAlbaPin && currentState?.settings?.pinEnabled === false) return "alba";
  return null;
}

function sanitizeStateForLucia(fullState) {
  if (!fullState || typeof fullState !== "object") return null;
  const settings = fullState.settings || {};
  const safeSettings = {
    person1Name: settings.person1Name || "Alba",
    person2Name: settings.person2Name || "Lucía",
    targetPct: settings.targetPct ?? 75,
    shiftHours: settings.shiftHours ?? 7,
    includeLeaveInHours: Boolean(settings.includeLeaveInHours),
    pinEnabled: settings.pinEnabled !== false,
    luciaMustChangePin: Boolean(settings.luciaMustChangePin),
    colors: settings.colors || {},
    annualHours: {},
    quotas: {}
  };

  // Solo cupos y horas objetivo de Lucía (sin exponer objetivos de Alba si no hace falta)
  for (const [yr, q] of Object.entries(settings.quotas || {})) {
    safeSettings.quotas[yr] = {
      vacP2: q?.vacP2 ?? 23,
      ldP2: q?.ldP2 ?? 6
    };
  }
  for (const [yr, h] of Object.entries(settings.annualHours || {})) {
    safeSettings.annualHours[yr] = {
      targetP2: h?.targetP2 ?? 383,
      carryoverP2: h?.carryoverP2 ?? 0
    };
  }

  return {
    updatedAt: fullState.updatedAt || Date.now(),
    syncedAt: fullState.syncedAt || null,
    settings: safeSettings,
    shifts: fullState.shifts || {},
    shiftMeta: fullState.shiftMeta || {}
  };
}

function mergeShiftsByRole(role, current, incoming) {
  const curShifts = { ...(current?.shifts || {}) };
  const incShifts = incoming?.shifts || {};
  const curMeta = { ...(current?.shiftMeta || {}) };
  const incMeta = incoming?.shiftMeta || {};
  const nowIso = new Date().toISOString();

  if (role === "alba") {
    return {
      shifts: { ...incShifts },
      shiftMeta: { ...curMeta, ...incMeta }
    };
  }

  // Lucía: solo puede modificar o borrar sus propios códigos
  const allKeys = new Set([...Object.keys(curShifts), ...Object.keys(incShifts)]);
  for (const key of allKeys) {
    const existing = curShifts[key];
    const next = incShifts[key];
    const existingIsLucia = existing && LUCIA_CODES.has(existing);
    const nextIsLucia = next && LUCIA_CODES.has(next);

    if (existing && !existingIsLucia) {
      // Preservar días de Alba / Festivos intactos
      continue;
    }

    if (!next) {
      if (existingIsLucia) {
        delete curShifts[key];
        curMeta[key] = { by: "lucia", action: "delete", at: nowIso };
      }
    } else if (nextIsLucia) {
      curShifts[key] = next;
      curMeta[key] = { by: "lucia", code: next, at: nowIso };
    }
  }

  return { shifts: curShifts, shiftMeta: curMeta };
}

export default async (req) => {
  try {
    const store = getStore({ name: STORE_NAME, consistency: "strong" });
    const current = (await store.get(STATE_KEY, { type: "json" })) || null;

    const role = resolveRole(req, current);
    if (!role) {
      return jsonResponse(401, { ok: false, error: "PIN incorrecto o no autorizado" });
    }

    if (req.method === "GET") {
      const payload = role === "lucia" ? sanitizeStateForLucia(current) : current;
      return jsonResponse(200, {
        ok: true,
        role,
        state: payload,
        serverTime: new Date().toISOString()
      });
    }

    if (req.method === "POST" || req.method === "PUT") {
      const incoming = await req.json();
      if (!incoming || typeof incoming !== "object") {
        return jsonResponse(400, { ok: false, error: "Payload inválido" });
      }

      if (role === "lucia") {
        const merged = mergeShiftsByRole("lucia", current, incoming);
        const nextSettings = {
          ...(current?.settings || {}),
          luciaPinCode: incoming?.settings?.luciaPinCode || current?.settings?.luciaPinCode || "1234",
          luciaMustChangePin:
            incoming?.settings?.luciaMustChangePin !== undefined
              ? Boolean(incoming.settings.luciaMustChangePin)
              : Boolean(current?.settings?.luciaMustChangePin)
        };
        const toSave = {
          ...(current || {}),
          settings: nextSettings,
          shifts: merged.shifts,
          shiftMeta: merged.shiftMeta,
          updatedAt: Date.now(),
          syncedAt: new Date().toISOString()
        };
        await store.setJSON(STATE_KEY, toSave);
        return jsonResponse(200, {
          ok: true,
          role,
          state: sanitizeStateForLucia(toSave),
          serverTime: new Date().toISOString()
        });
      }

      // Rol Alba: evitar colisión de PINes si ambos vienen informados
      const incSettings = incoming.settings || {};
      if (
        incSettings.pinCode &&
        incSettings.luciaPinCode &&
        String(incSettings.pinCode).trim() === String(incSettings.luciaPinCode).trim()
      ) {
        return jsonResponse(400, {
          ok: false,
          error: "La contraseña de Alba y la de Lucía no pueden ser iguales"
        });
      }

      if (
        current &&
        current.updatedAt &&
        incoming.updatedAt &&
        Number(incoming.updatedAt) < Number(current.updatedAt) &&
        !incoming.forceOverwrite
      ) {
        return jsonResponse(200, {
          ok: true,
          role,
          merged: true,
          state: current,
          serverTime: new Date().toISOString()
        });
      }

      const merged = mergeShiftsByRole("alba", current, incoming);
      const toSave = {
        ...incoming,
        shifts: merged.shifts,
        shiftMeta: { ...(current?.shiftMeta || {}), ...merged.shiftMeta },
        updatedAt: incoming.updatedAt || Date.now(),
        syncedAt: new Date().toISOString()
      };
      delete toSave.forceOverwrite;

      await store.setJSON(STATE_KEY, toSave);
      return jsonResponse(200, {
        ok: true,
        role,
        state: toSave,
        serverTime: new Date().toISOString()
      });
    }

    return jsonResponse(405, { ok: false, error: "Método no permitido" });
  } catch (err) {
    return jsonResponse(500, {
      ok: false,
      error: err?.message || "Error interno en Netlify Blobs"
    });
  }
};
