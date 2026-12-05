/**
 * TATA CELL - Supabase Client, Remember-Me Storage Adapter & Env Diagnostics
 */
import { createClient } from "@supabase/supabase-js";

export const REMEMBER_ME_KEY = "tatacell_remember_me";
export const SAVED_EMAIL_KEY = "tatacell_saved_email";

function defaultLocalStorage() {
  return typeof window !== "undefined" ? window.localStorage : null;
}

function defaultSessionStorage() {
  return typeof window !== "undefined" ? window.sessionStorage : null;
}

export function getRememberMePreference(storage = defaultLocalStorage()) {
  try {
    return storage?.getItem?.(REMEMBER_ME_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setRememberMePreference(
  enabled,
  storage = defaultLocalStorage(),
) {
  try {
    storage?.setItem?.(REMEMBER_ME_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage access errors (private browsing)
  }
}

/**
 * Custom Supabase Auth storage adapter:
 * - rememberMe === true  -> store session in localStorage, clear duplicate in sessionStorage
 * - rememberMe === false -> store session in sessionStorage (cleared on browser close), clear duplicate in localStorage
 */
export function createRememberMeStorage({
  local = defaultLocalStorage(),
  session = defaultSessionStorage(),
} = {}) {
  return {
    getItem(key) {
      try {
        const remember = getRememberMePreference(local);
        const primary = remember ? local : session;
        const secondary = remember ? session : local;
        const val = primary?.getItem?.(key);
        if (val !== null && val !== undefined) return val;
        return secondary?.getItem?.(key) ?? null;
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        const remember = getRememberMePreference(local);
        const target = remember ? local : session;
        const other = remember ? session : local;
        target?.setItem?.(key, value);
        other?.removeItem?.(key);
      } catch {
        // Ignore quota / storage access errors
      }
    },
    removeItem(key) {
      try {
        local?.removeItem?.(key);
        session?.removeItem?.(key);
      } catch {
        // Ignore storage access errors
      }
    },
  };
}

export function getSupabaseConfig() {
  const env =
    typeof import.meta !== "undefined" && import.meta.env
      ? import.meta.env
      : {};
  const url = String(env.VITE_SUPABASE_URL || "").trim();
  const anonKey = String(env.VITE_SUPABASE_ANON_KEY || "").trim();
  return { url, anonKey };
}

export function getEnvDiagnostics() {
  const { url, anonKey } = getSupabaseConfig();
  const issues = [];

  if (!url || url.includes("YOUR_PROJECT")) {
    issues.push(
      "VITE_SUPABASE_URL belum diisi dengan URL project Supabase Anda.",
    );
  } else if (!/^https:\/\/.+/.test(url)) {
    issues.push(
      "VITE_SUPABASE_URL harus diawali https:// (contoh: https://xxxx.supabase.co).",
    );
  }

  if (
    !anonKey ||
    anonKey.includes("YOUR_SUPABASE_ANON_KEY") ||
    anonKey.includes("YOUR_ANON_KEY")
  ) {
    issues.push(
      "VITE_SUPABASE_ANON_KEY belum diisi dengan Anon / Publishable Key Supabase.",
    );
  }

  return {
    isConfigured: issues.length === 0,
    issues,
    url,
  };
}

const initialConfig = getSupabaseConfig();
const initialDiag = getEnvDiagnostics();
const authStorage =
  typeof window !== "undefined" ? createRememberMeStorage() : undefined;

export const supabase = initialDiag.isConfigured
  ? createClient(initialConfig.url, initialConfig.anonKey, {
      auth: {
        ...(authStorage ? { storage: authStorage } : {}),
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;
