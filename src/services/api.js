/**
 * TATA CELL - Google Apps Script API Client
 */

const REQUEST_TIMEOUT_MS = 20000;
const RETRY_DELAYS_MS = [1500, 3000];

const waitMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
    {
      isNetworkError = false,
      isUnauthorized = false,
      isPermissionError = false,
      isTimeout = false,
    } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.isNetworkError = isNetworkError;
    this.isUnauthorized = isUnauthorized;
    this.isPermissionError = isPermissionError;
    this.isTimeout = isTimeout;
  }
}

export function classifyAppsScriptError(rawError, httpStatus = 200) {
  const msg = String(rawError || "").trim();
  if (httpStatus === 401 || /unauthorized/i.test(msg)) {
    return {
      isUnauthorized: true,
      isPermissionError: false,
      message: "API Key tidak cocok dengan Apps Script (Unauthorized).",
    };
  }
  if (
    /tidak memiliki izin|permission to access|requested document|akses.*dokumen/i.test(
      msg,
    )
  ) {
    return {
      isUnauthorized: false,
      isPermissionError: true,
      message:
        "Apps Script tidak memiliki izin mengakses Google Sheets. Pastikan Web App di-deploy sebagai 'Execute as: Me' dan akun Google tersebut adalah Pemilik/Editor Spreadsheet.",
    };
  }
  return {
    isUnauthorized: false,
    isPermissionError: false,
    message: msg,
  };
}

export async function callAppsScript(action, data = {}) {
  const { apiUrl, apiKey } = getApiConfig();
  const diag = getEnvDiagnostics();
  if (!diag.isConfigured) {
    throw new ApiError(diag.issues[0], { isNetworkError: false });
  }

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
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

      const classified = classifyAppsScriptError(
        parsed?.error,
        response.status,
      );
      if (classified.isUnauthorized || classified.isPermissionError) {
        throw new ApiError(classified.message, {
          isUnauthorized: classified.isUnauthorized,
          isPermissionError: classified.isPermissionError,
        });
      }

      // WHY: LockService contention returns { ok: false, retryable: true }; short backoff avoids surfacing transient clashes to the cashier.
      if (
        parsed?.ok === false &&
        parsed?.retryable === true &&
        attempt < RETRY_DELAYS_MS.length
      ) {
        clearTimeout(timer);
        await waitMs(RETRY_DELAYS_MS[attempt]);
        continue;
      }

      if (!response.ok || parsed?.ok === false) {
        throw new ApiError(
          parsed?.retryable
            ? "Server sedang sibuk memproses permintaan lain. Silakan coba lagi sebentar."
            : parsed?.error || `Permintaan gagal (HTTP ${response.status}).`,
          { isNetworkError: false },
        );
      }

      return parsed;
    } catch (err) {
      if (err instanceof ApiError) throw err;

      if (err.name === "AbortError") {
        throw new ApiError(
          "Koneksi lambat / server belum merespons (timeout 20 detik). Data disimpan sementara di antrean offline.",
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
          "Koneksi lambat / terputus. Data disimpan sementara di antrean offline.",
          {
            isNetworkError: true,
          },
        );
      }

      throw new ApiError(
        err.message || "Gagal menghubungi server Apps Script.",
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

export function addBon(data) {
  return callAppsScript("add_bon", data);
}

export function updateTransaksi(data) {
  return callAppsScript("update_transaksi", data);
}

export function updateMutasi(data) {
  return callAppsScript("update_mutasi", data);
}

export function updateBon(data) {
  return callAppsScript("update_bon", data);
}

export function updatePayBon(data) {
  return callAppsScript("update_pay_bon", data);
}

export function resetAllData(options = {}) {
  const payload =
    typeof options === "boolean"
      ? { includeNomor: options, keepPengeluaranKas: false }
      : {
          includeNomor: Boolean(options?.includeNomor),
          keepPengeluaranKas: Boolean(options?.keepPengeluaranKas),
        };
  return callAppsScript("reset_all_data", payload);
}

export function syncBatch(items = []) {
  return callAppsScript("batch", { items: items.slice(0, 50) });
}

export function bulkSoftDelete(sheet, { ids, all } = {}) {
  return callAppsScript("bulk_soft_delete", { sheet, ids, all });
}

export function purgeAllBon() {
  return callAppsScript("purge_all_bon", {});
}
