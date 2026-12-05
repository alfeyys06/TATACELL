/**
 * TATA CELL - Centralized User-Friendly Indonesian Error Mapper
 */

const TECHNICAL_NOISE_RE =
  /postgrest|supabase|postgres|relation|constraint|violates|pgrst/i;

export function mapError(
  err,
  fallback = "Terjadi kesalahan. Silakan coba lagi.",
) {
  const base = {
    message: fallback,
    detail: "",
    category: "unknown",
    isNetworkError: false,
    isUnauthorized: false,
    isPermissionError: false,
    isDuplicateKey: false,
    isValidationError: false,
    isTimeout: false,
  };

  if (!err) return base;

  const rawMsg = String(
    typeof err === "string" ? err : err.message || err.error_description || "",
  ).trim();
  const code = String(err.code || "")
    .trim()
    .toUpperCase();
  const status = Number(err.status || err.statusCode || 0);
  const detail = rawMsg && rawMsg.length <= 160 ? rawMsg : rawMsg.slice(0, 160);

  if (err.isNetworkError || err.isTimeout) {
    return {
      ...base,
      detail,
      category: "network",
      isNetworkError: true,
      isTimeout: Boolean(err.isTimeout),
      message:
        rawMsg ||
        "Koneksi internet tidak stabil atau terputus. Perubahan disimpan di antrean offline dan akan disinkronkan otomatis saat online.",
    };
  }

  if (err.name === "AbortError" || /\baborted\b|timeout/i.test(rawMsg)) {
    return {
      ...base,
      detail,
      category: "network",
      isNetworkError: true,
      isTimeout: true,
      message:
        "Koneksi internet tidak stabil atau terputus. Perubahan disimpan di antrean offline dan akan disinkronkan otomatis saat online.",
    };
  }

  if (
    err instanceof TypeError ||
    /failed to fetch|networkerror|fetch failed|load failed|network request failed/i.test(
      rawMsg,
    )
  ) {
    return {
      ...base,
      detail,
      category: "network",
      isNetworkError: true,
      message:
        "Koneksi internet tidak stabil atau terputus. Perubahan disimpan di antrean offline dan akan disinkronkan otomatis saat online.",
    };
  }

  // Auth errors
  if (/invalid login credentials/i.test(rawMsg)) {
    return {
      ...base,
      detail,
      category: "auth",
      message: "Email atau kata sandi salah. Periksa kembali lalu coba lagi.",
    };
  }

  if (/email not confirmed/i.test(rawMsg)) {
    return {
      ...base,
      detail,
      category: "auth",
      message: "Akun belum terverifikasi di Supabase Auth.",
    };
  }

  if (
    err.isUnauthorized ||
    status === 401 ||
    code === "PGRST301" ||
    /user not found|session expired|jwt expired|invalid refresh token|authsessionmissingerror|not authenticated|invalid jwt|unauthorized/i.test(
      rawMsg,
    )
  ) {
    return {
      ...base,
      detail,
      category: "auth",
      isUnauthorized: true,
      message: "Sesi login berakhir. Silakan masuk kembali.",
    };
  }

  // RLS / Permission errors
  if (
    err.isPermissionError ||
    status === 403 ||
    code === "42501" ||
    /row-level security|permission denied|insufficient_privilege/i.test(rawMsg)
  ) {
    return {
      ...base,
      detail,
      category: "permission",
      isPermissionError: true,
      message: "Akses ditolak. Pastikan Anda sudah login dengan akun pemilik.",
    };
  }

  // Idempotent duplicate key
  if (
    err.isDuplicateKey ||
    code === "23505" ||
    /duplicate key|already exists/i.test(rawMsg)
  ) {
    return {
      ...base,
      detail,
      category: "duplicate",
      isDuplicateKey: true,
      message:
        "Data sudah tersimpan sebelumnya (duplikat diabaikan secara otomatis).",
    };
  }

  // PostgreSQL constraints / custom RPC validation
  if (code === "PGRST116") {
    return {
      ...base,
      detail,
      category: "validation",
      isValidationError: true,
      message: "Data tidak ditemukan atau sudah dihapus.",
    };
  }

  if (
    err.isValidationError ||
    code === "23514" ||
    code === "22P02" ||
    code === "23502" ||
    /check constraint|violates check|nominal.*<=|melebihi sisa|harus lebih dari 0|wajib diisi/i.test(
      rawMsg,
    )
  ) {
    const cleanBusinessMsg =
      rawMsg && !TECHNICAL_NOISE_RE.test(rawMsg)
        ? rawMsg
        : "Nilai input tidak valid. Periksa kembali nominal dan kolom wajib.";
    return {
      ...base,
      detail,
      category: "validation",
      isValidationError: true,
      message: cleanBusinessMsg,
    };
  }

  return {
    ...base,
    detail,
    category: "unknown",
    message:
      rawMsg && !TECHNICAL_NOISE_RE.test(rawMsg) && rawMsg.length <= 160
        ? rawMsg
        : fallback,
  };
}

export function formatErrorForUser(
  err,
  fallback = "Terjadi kesalahan. Silakan coba lagi.",
) {
  const mapped = mapError(err, fallback);
  if (
    mapped.category === "unknown" &&
    mapped.detail &&
    mapped.message === fallback
  ) {
    return `${mapped.message} (${mapped.detail})`;
  }
  return mapped.message;
}
