/**
 * TATA CELL - Formatters, WhatsApp & ID Generators
 */

import { getTransactionDelta, toSafeNumber } from "./transactionMath.js";
import { toDateKey } from "./dateUtils.js";

export { toSafeNumber };

export function formatRupiah(amount) {
  const num = toSafeNumber(amount);
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(abs);
  return num < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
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

/**
 * Compute end-of-day Cash & Saldo closing balances backward from official
 * ringkasan totals across active transaksi, mutasi_kas, and pembayaran_bon.
 */
export function computeDailyClosingBalances({
  transaksi = [],
  mutasi_kas = [],
  pembayaran_bon = [],
  ringkasan = {},
} = {}) {
  const deltasByDate = new Map();
  const matchedPaymentIds = new Set();
  const ensureDate = (dateKey) => {
    if (!deltasByDate.has(dateKey)) {
      deltasByDate.set(dateKey, { deltaCash: 0, deltaSaldo: 0 });
    }
    return deltasByDate.get(dateKey);
  };

  for (const t of transaksi) {
    if (!t || t.DIHAPUS === "YA") continue;
    const dateKey = toDateKey(t.TIMESTAMP) || "LAINNYA";
    const entry = ensureDate(dateKey);
    const d = getTransactionDelta(t);
    entry.deltaCash += d.deltaCash;
    entry.deltaSaldo += d.deltaSaldo;
  }

  for (const m of mutasi_kas) {
    if (!m || m.DIHAPUS === "YA") continue;
    const dateKey = toDateKey(m.TIMESTAMP) || "LAINNYA";
    const val = toSafeNumber(m.NOMINAL_MUTASI);
    const entry = ensureDate(dateKey);
    if (m.JENIS_ASET === "CASH") entry.deltaCash += val;
    if (m.JENIS_ASET === "SALDO") entry.deltaSaldo += val;
    if (m.KATEGORI_MUTASI === "PEMBAYARAN_BON") {
      if (m.REFERENSI_ID) matchedPaymentIds.add(String(m.REFERENSI_ID));
      if (String(m.ID_MUTASI || "").startsWith("MTS-")) {
        matchedPaymentIds.add(String(m.ID_MUTASI).slice(4));
      }
    }
  }

  for (const p of pembayaran_bon) {
    if (!p || p.DIHAPUS === "YA") continue;
    const dateKey = toDateKey(p.TIMESTAMP) || "LAINNYA";
    const entry = ensureDate(dateKey);
    // WHY: Avoid double-counting when mutasi_kas already carries the cash/saldo inflow for this payment.
    if (!matchedPaymentIds.has(String(p.ID_PEMBAYARAN || ""))) {
      const bayar = toSafeNumber(p.NOMINAL_BAYAR);
      if (p.METODE_BAYAR === "SALDO") entry.deltaSaldo += bayar;
      else entry.deltaCash += bayar;
    }
  }

  const sortedDesc = Array.from(deltasByDate.keys()).sort((a, b) => {
    if (a === "LAINNYA") return 1;
    if (b === "LAINNYA") return -1;
    return b.localeCompare(a);
  });

  const closingByDate = new Map();
  let runningCash = toSafeNumber(ringkasan["SALDO CASH SAAT INI"]);
  let runningSaldo = toSafeNumber(ringkasan["SALDO DIGITAL SAAT INI"]);

  for (const dateKey of sortedDesc) {
    const d = deltasByDate.get(dateKey);
    closingByDate.set(dateKey, {
      cashAkhir: runningCash,
      saldoAkhir: runningSaldo,
    });
    runningCash -= d.deltaCash;
    runningSaldo -= d.deltaSaldo;
  }

  return closingByDate;
}
