/**
 * TATA CELL - Google Apps Script API Client
 */

const REQUEST_TIMEOUT_MS = 20000;

export function getApiConfig() {
  const apiUrl = String(import.meta.env.VITE_API_URL || "").trim();
  const apiKey = String(import.meta.env.VITE_API_KEY || "").trim();
  return { apiUrl, apiKey };
}

export function getEnvDiagnostics() {
  const { apiUrl, apiKey } = getApiConfig();
  const issues = [];

  if (
    !apiUrl ||
    apiUrl.includes("PASTE_URL") ||
    apiUrl.includes("YOUR_DEPLOYMENT_ID")
  ) {
    issues.push(
      "VITE_API_URL belum diisi dengan URL deployment Web App Google Apps Script.",
    );
  } else if (!/^https:\/\/script\.google\.com\//.test(apiUrl)) {
    issues.push(
      "VITE_API_URL sebaiknya berupa URL HTTPS https://script.google.com/macros/s/.../exec.",
    );
  }

  if (
    !apiKey ||
    apiKey.includes("PASTE_API_KEY") ||
    apiKey.includes("YOUR_SECRET")
  ) {
    issues.push(
      "VITE_API_KEY belum diisi dengan API Key yang cocok dengan Script Properties di Apps Script.",
    );
  }

  return {
    isConfigured: issues.length === 0,
    issues,
    apiUrl,
  };
}

export class ApiError extends Error {
  constructor(
    message,
    { isNetworkError = false, isUnauthorized = false, isTimeout = false } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.isNetworkError = isNetworkError;
    this.isUnauthorized = isUnauthorized;
    this.isTimeout = isTimeout;
  }
}

export async function callAppsScript(action, data = {}) {
  const { apiUrl, apiKey } = getApiConfig();
  const diag = getEnvDiagnostics();
  if (!diag.isConfigured) {
    throw new ApiError(diag.issues[0], { isNetworkError: false });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    // WHY: text/plain avoids CORS OPTIONS preflight which Google Apps Script Web App does not respond to.
    const response = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: JSON.stringify({ apiKey, action, data }),
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new ApiError(
        `Respons server tidak valid (HTTP ${response.status}). Pastikan Web App Apps Script di-deploy dengan akses "Anyone".`,
        { isNetworkError: false },
      );
    }

    if (
      response.status === 401 ||
      /unauthorized/i.test(String(parsed?.error || ""))
    ) {
      throw new ApiError(
        "API Key tidak cocok dengan Apps Script (Unauthorized).",
        {
          isUnauthorized: true,
        },
      );
    }

    if (!response.ok || parsed?.ok === false) {
      throw new ApiError(
        parsed?.error || `Permintaan gagal (HTTP ${response.status}).`,
        {
          isNetworkError: false,
        },
      );
    }

    return parsed;
  } catch (err) {
    if (err instanceof ApiError) throw err;

    if (err.name === "AbortError") {
      throw new ApiError(
        "Server Google Sheets lambat merespons (timeout 20 detik).",
        {
          isNetworkError: true,
          isTimeout: true,
        },
      );
    }

    if (
      err instanceof TypeError ||
      /failed to fetch|network/i.test(err.message)
    ) {
      throw new ApiError(
        "Tidak ada koneksi internet / URL API tidak terjangkau.",
        {
          isNetworkError: true,
        },
      );
    }

    throw new ApiError(err.message || "Gagal menghubungi server Apps Script.");
  } finally {
    clearTimeout(timer);
  }
}

export function addBon(data) {
  return callAppsScript("add_bon", data);
}

export function resetAllData(includeNomor = false) {
  return callAppsScript("reset_all_data", { includeNomor });
}

export function bulkSoftDelete(sheet, { ids, all } = {}) {
  return callAppsScript("bulk_soft_delete", { sheet, ids, all });
}
