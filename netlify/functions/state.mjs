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

  const storedAlbaPin = (currentState?.settings?.pinCode || "").trim();
  const storedLuciaPin = (currentState?.settings?.luciaPinCode || "").trim();

  const albaPin = storedAlbaPin || envAlbaPin || "0000";
  const luciaPin = storedLuciaPin || envLuciaPin || "1234";

  if (albaPin && providedPin === albaPin) return "alba";
  if (luciaPin && providedPin === luciaPin) return "lucia";

  // Si no hay PIN de entorno y explícitamente está desactivado en ajustes
  if (!envAlbaPin && currentState && currentState.settings?.pinEnabled === false) {
    return "alba";
  }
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
    habitMode: settings.habitMode || "enforce",
    pinEnabled: settings.pinEnabled !== false,
    luciaMustChangePin: Boolean(settings.luciaMustChangePin),
    colors: settings.colors || {},
    annualHours: {},
    quotas: {}
  };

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
    shiftExceptions: fullState.shiftExceptions || {},
    shiftMeta: fullState.shiftMeta || {}
  };
}

function mergeShiftsByRole(role, current, incoming) {
  const curShifts = { ...(current?.shifts || {}) };
  const incShifts = incoming?.shifts || {};
  const curExceptions = { ...(current?.shiftExceptions || {}) };
  const incExceptions = incoming?.shiftExceptions || {};
  const curMeta = { ...(current?.shiftMeta || {}) };
  const incMeta = incoming?.shiftMeta || {};
  const nowIso = new Date().toISOString();

  if (role === "alba") {
    return {
      shifts: { ...incShifts },
      shiftExceptions: { ...incExceptions },
      shiftMeta: { ...curMeta, ...incMeta }
    };
  }

  const allKeys = new Set([...Object.keys(curShifts), ...Object.keys(incShifts)]);
  for (const key of allKeys) {
    const existing = curShifts[key];
    const next = incShifts[key];
    const existingIsLucia = existing && LUCIA_CODES.has(existing);
    const nextIsLucia = next && LUCIA_CODES.has(next);

    if (existing && !existingIsLucia) {
      continue;
    }

    if (!next) {
      if (existingIsLucia) {
        delete curShifts[key];
        delete curExceptions[key];
        curMeta[key] = { by: "lucia", action: "delete", at: nowIso };
      }
    } else if (nextIsLucia) {
      curShifts[key] = next;
      if (incExceptions[key]) {
        curExceptions[key] = true;
      } else {
        delete curExceptions[key];
      }
      curMeta[key] = { by: "lucia", code: next, at: nowIso };
    }
  }

  return { shifts: curShifts, shiftExceptions: curExceptions, shiftMeta: curMeta };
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
        const currentAlbaPin = (current?.settings?.pinCode || process.env.APP_PIN || "0000").trim();
        const existingLuciaPin = (current?.settings?.luciaPinCode || process.env.LUCIA_PIN || "1234").trim();
        let nextLuciaPin = existingLuciaPin;
        let nextLuciaMustChange =
          current?.settings?.luciaMustChangePin !== undefined
            ? Boolean(current.settings.luciaMustChangePin)
            : true;

        if (incoming?.pinChangeRequested === true) {
          const requestedLuciaPin = String(incoming?.newLuciaPin || incoming?.settings?.luciaPinCode || "").replace(/\D/g, "").slice(0, 4);
          if (requestedLuciaPin.length !== 4) {
            return jsonResponse(400, { ok: false, error: "La contraseña debe tener 4 dígitos" });
          }
          if (requestedLuciaPin === "1234") {
            return jsonResponse(400, { ok: false, error: "Elige una contraseña distinta a 1234" });
          }
          if (requestedLuciaPin === currentAlbaPin) {
            return jsonResponse(400, { ok: false, error: "La contraseña de Lucía no puede coincidir con la de Alba" });
          }
          nextLuciaPin = requestedLuciaPin;
          nextLuciaMustChange = false;
        }

        const merged = mergeShiftsByRole("lucia", current, incoming);
        const nextSettings = {
          ...(current?.settings || {}),
          luciaPinCode: nextLuciaPin,
          luciaMustChangePin: nextLuciaMustChange
        };
        const toSave = {
          ...(current || {}),
          settings: nextSettings,
          shifts: merged.shifts,
          shiftExceptions: merged.shiftExceptions,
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

      // Rol Alba
      const incSettings = incoming.settings || {};
      const nextAlbaPin = String(incSettings.pinCode || current?.settings?.pinCode || "0000").trim();
      const nextLuciaPin = String(incSettings.luciaPinCode || current?.settings?.luciaPinCode || "1234").trim();
      if (nextAlbaPin === nextLuciaPin) {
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
      delete toSave.pinChangeRequested;
      delete toSave.newLuciaPin;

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
