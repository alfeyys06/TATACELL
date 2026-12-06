/**
 * TATA CELL - Timezone-safe local date helpers (single source of truth).
 * Business dates/timestamps are ALWAYS local "YYYY-MM-DD" / "YYYY-MM-DD HH:mm:ss",
 * never toISOString() (UTC shifts the date back 1 day between 00:00-06:59 WIB).
 */

const pad = (n) => String(n).padStart(2, "0");

// ISO string carrying an explicit zone (…Z or ±HH:MM) is a real instant -> convert to local.
const HAS_ZONE = /T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;
const LOCAL_PREFIX =
  /^(\d{4}-\d{2}-\d{2})(?:[T\s]+(\d{2}):(\d{2})(?::(\d{2}))?)?/;
const BARE_TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

function fromDate(d) {
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
  };
}

function parseDate(str) {
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : fromDate(d);
}

// Split any supported value into local { date, time } without letting UTC shift the day.
function splitLocal(val) {
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : fromDate(val);
  }
  const str = String(val ?? "").trim();
  if (!str) return null;
  if (HAS_ZONE.test(str)) return parseDate(str);
  const m = str.match(LOCAL_PREFIX);
  if (m) {
    return { date: m[1], time: m[2] ? `${m[2]}:${m[3]}:${m[4] || "00"}` : "" };
  }
  const t = str.match(BARE_TIME);
  if (t) return { date: "", time: `${pad(t[1])}:${t[2]}:${t[3] || "00"}` };
  // Last resort, e.g. Apps Script "Wed Dec 02 2026 10:00:00 GMT+0700".
  return parseDate(str);
}

export function getTodayDateKey() {
  return fromDate(new Date()).date;
}

export function getNowTime() {
  return fromDate(new Date()).time;
}

export function getNowTimestamp() {
  const { date, time } = fromDate(new Date());
  return `${date} ${time}`;
}

export function toDateKey(val) {
  return splitLocal(val)?.date || "";
}

// HH:mm:ss; "00:00:00" when the value has no time part, current time when empty.
export function extractTime(val) {
  if (val === null || val === undefined || val === "") return getNowTime();
  return splitLocal(val)?.time || "00:00:00";
}

export function extractTimeHHMM(val) {
  return (splitLocal(val)?.time || "").slice(0, 5);
}

/**
 * Join a <input type="date"> key with a time -> "YYYY-MM-DD HH:mm:ss" (never "Z").
 * existingTime: old TIMESTAMP or "HH:mm[:ss]" to keep on edit; omitted -> current local time.
 */
export function buildLocalTimestamp(dateKey, existingTime = null) {
  const date = toDateKey(dateKey) || getTodayDateKey();
  return `${date} ${existingTime ? extractTime(existingTime) : getNowTime()}`;
}

// Local noon makes a weekday/date shift impossible in any timezone or DST change.
function dateKeyToNoon(val) {
  const key = toDateKey(val);
  if (!key) return null;
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

export function formatDateHeaderID(dateKey) {
  const d = dateKeyToNoon(dateKey);
  if (!d) return dateKey || "-";
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function formatDateOnly(val) {
  if (!val) return "-";
  const d = dateKeyToNoon(val);
  if (!d) return String(val);
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function formatDateTime(val) {
  if (!val) return "-";
  const hhmm = extractTimeHHMM(val);
  return `${formatDateOnly(val)}${hhmm ? ` ${hhmm}` : ""}`;
}

export function getDateRangeBounds(preset, customFrom = "", customTo = "") {
  const now = new Date();
  const today = fromDate(now).date;
  if (preset === "TODAY") return { from: today, to: today };
  if (preset === "7D") {
    const start = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 6,
      12,
    );
    return { from: fromDate(start).date, to: today };
  }
  if (preset === "MONTH") {
    return {
      from: fromDate(new Date(now.getFullYear(), now.getMonth(), 1, 12)).date,
      to: today,
    };
  }
  if (preset === "CUSTOM")
    return { from: customFrom || "", to: customTo || "" };
  return { from: "", to: "" };
}

export function isDateKeyInRange(dateKey, bounds) {
  if (!dateKey) return false;
  if (bounds.from && dateKey < bounds.from) return false;
  if (bounds.to && dateKey > bounds.to) return false;
  return true;
}

const dayNumber = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};

export function getDueDateStatus(jatuhTempo, statusBon) {
  if (!jatuhTempo || statusBon === "LUNAS") return null;
  const dueKey = toDateKey(jatuhTempo);
  if (!dueKey) return null;
  const diffDays = dayNumber(dueKey) - dayNumber(getTodayDateKey());
  if (diffDays < 0) return { label: "Lewat Jatuh Tempo", tone: "danger" };
  if (diffDays === 0) return { label: "Jatuh Tempo Hari Ini", tone: "warning" };
  if (diffDays <= 2)
    return { label: `Jatuh Tempo H-${diffDays}`, tone: "warning" };
  return null;
}

export function backupFileTimestamp() {
  const { date, time } = fromDate(new Date());
  return `${date.replace(/-/g, "")}_${time.slice(0, 5).replace(":", "")}`;
}

export function toMonthKey(val) {
  const key = toDateKey(val);
  return key ? key.slice(0, 7) : "";
}

export function formatMonthLabelID(monthKey) {
  const m = String(monthKey || "")
    .trim()
    .match(/^(\d{4})-(\d{2})$/);
  if (!m) return monthKey || "-";
  const d = new Date(Number(m[1]), Number(m[2]) - 1, 15, 12, 0, 0);
  if (Number.isNaN(d.getTime())) return monthKey;
  return new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
  }).format(d);
}

export function extractMonthKeys(items = []) {
  const set = new Set();
  for (const item of items) {
    const raw =
      item && typeof item === "object"
        ? (item.TIMESTAMP ?? item.timestamp)
        : item;
    const mk = toMonthKey(raw);
    if (mk) set.add(mk);
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function matchesMonthFilter(val, selectedMonth = "ALL") {
  if (!selectedMonth || selectedMonth === "ALL") return true;
  return toMonthKey(val) === selectedMonth;
}
