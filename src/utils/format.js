/**
 * TATA CELL - Formatters, Date Helpers, WhatsApp & ID Generators
 */

export function formatRupiah(amount) {
  const num = Number(amount) || 0;
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(abs);
  return num < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

export function formatDateTime(isoOrStr) {
  if (!isoOrStr) return "-";
  const d = new Date(isoOrStr);
  if (Number.isNaN(d.getTime())) return String(isoOrStr);
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatDateOnly(isoOrStr) {
  if (!isoOrStr) return "-";
  const d = new Date(isoOrStr);
  if (Number.isNaN(d.getTime())) return String(isoOrStr);
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function nowIsoLocal() {
  return new Date().toISOString();
}

export function formatLocalDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function todayDateInput() {
  return formatLocalDateKey(new Date());
}

export function nowTimeInput() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

// WHY: Handle both date-only strings ("2026-11-30"), local timestamps ("2026-11-30 14:00:00"), and UTC ISO strings without UTC day-shift bugs.
export function toLocalDateKey(ts) {
  if (!ts) return "";
  const str = String(ts).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(str)) return str.slice(0, 10);
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str.slice(0, 10);
  return formatLocalDateKey(d);
}

export function getDateRangeBounds(preset, customFrom = "", customTo = "") {
  const now = new Date();
  const today = formatLocalDateKey(now);

  if (preset === "TODAY") {
    return { from: today, to: today };
  }
  if (preset === "7D") {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { from: formatLocalDateKey(start), to: today };
  }
  if (preset === "MONTH") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: formatLocalDateKey(start), to: today };
  }
  if (preset === "CUSTOM") {
    return { from: customFrom || "", to: customTo || "" };
  }
  return { from: "", to: "" };
}

export function isDateKeyInRange(dateKey, bounds) {
  if (!dateKey) return false;
  if (bounds.from && dateKey < bounds.from) return false;
  if (bounds.to && dateKey > bounds.to) return false;
  return true;
}

export function getDueDateStatus(jatuhTempo, statusBon) {
  if (!jatuhTempo || statusBon === "LUNAS") return null;
  const dueKey = toLocalDateKey(jatuhTempo);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueKey)) return null;

  const todayKey = todayDateInput();
  const dueMs = new Date(`${dueKey}T00:00:00`).getTime();
  const todayMs = new Date(`${todayKey}T00:00:00`).getTime();
  const diffDays = Math.round((dueMs - todayMs) / 86400000);

  if (diffDays < 0) {
    return { label: "Lewat Jatuh Tempo", tone: "danger" };
  }
  if (diffDays === 0) {
    return { label: "Jatuh Tempo Hari Ini", tone: "warning" };
  }
  if (diffDays <= 2) {
    return { label: `Jatuh Tempo H-${diffDays}`, tone: "warning" };
  }
  return null;
}

export function buildWhatsappUrl(phone, message) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  const normalized = digits.startsWith("0")
    ? `62${digits.slice(1)}`
    : digits.startsWith("62")
      ? digits
      : `62${digits}`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

// WHY: Client-generated IDs keep retries idempotent so offline sync never duplicates rows on Apps Script.
export function generateClientId(prefix) {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${Date.now()}-${rand}`;
}

export function backupFileTimestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}
