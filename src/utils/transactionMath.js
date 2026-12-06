import { toDateKey } from "./dateUtils.js";
import { EMPTY_RINGKASAN } from "./schema.js";

export function toSafeNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export const TRANSACTION_FLOWS = [
  {
    id: "KELUAR_SALDO",
    label: "Saldo Keluar → Cash Masuk",
    short: "Jual / Topup",
  },
  {
    id: "MASUK_SALDO",
    label: "Cash Keluar → Saldo Masuk",
    short: "Tarik Tunai",
  },
  { id: "CASH_SAJA", label: "Cash Saja", short: "Tunai Masuk" },
  { id: "SALDO_SAJA", label: "Saldo Saja", short: "Saldo Keluar" },
  { id: "CUSTOM", label: "Custom Manual", short: "Manual" },
];

export function isCashOutToSaldoService(serviceName = "") {
  return /tarik tunai|tartun|pkh|setor tunai/i.test(String(serviceName || ""));
}

export function inferDefaultFlow(serviceName = "") {
  return isCashOutToSaldoService(serviceName) ? "MASUK_SALDO" : "KELUAR_SALDO";
}

/**
 * Warn against accidental inverted cash-flow directions or unbalanced CUSTOM principal inputs.
 */
export function getTransactionFlowWarning({
  namaLayanan = "",
  arahMutasi = "KELUAR_SALDO",
  statusBayar = "LUNAS",
  mutasiCash = 0,
  mutasiSaldo = 0,
} = {}) {
  const arah = String(arahMutasi || "KELUAR_SALDO")
    .trim()
    .toUpperCase();
  const status = String(statusBayar || "LUNAS")
    .trim()
    .toUpperCase();

  if (isCashOutToSaldoService(namaLayanan) && arah === "KELUAR_SALDO") {
    return {
      type: "cash_in_guard",
      message:
        "Perhatian: Mode Cash Masuk / Saldo Keluar untuk layanan ini hanya digunakan untuk tarik tunai pribadi dari ATM ke laci. Pastikan bukan transaksi pelanggan biasa.",
      diff: 0,
    };
  }

  if (
    arah === "CUSTOM" &&
    status === "LUNAS" &&
    !/admin|parkir/i.test(String(namaLayanan || ""))
  ) {
    const c = toSafeNumber(mutasiCash);
    const s = toSafeNumber(mutasiSaldo);
    const diff = c + s;
    if ((c !== 0 || s !== 0) && diff !== 0) {
      return {
        type: "custom_imbalance",
        message:
          "Mutasi Cash dan Saldo mode Custom tidak seimbang (jumlah pokok ≠ 0). Pastikan tanda (+/-) dan nominal sudah benar sebelum menyimpan.",
        diff,
      };
    }
  }

  return null;
}

/**
 * Compute real vs system balance reconciliation difference.
 */
export function computeReconciliationDiff({
  systemCash = 0,
  systemSaldo = 0,
  realCash = 0,
  realSaldo = 0,
} = {}) {
  const sCash = toSafeNumber(systemCash);
  const sSaldo = toSafeNumber(systemSaldo);
  const rCash = toSafeNumber(realCash);
  const rSaldo = toSafeNumber(realSaldo);
  const selisihCash = rCash - sCash;
  const selisihSaldo = rSaldo - sSaldo;
  return {
    systemCash: sCash,
    systemSaldo: sSaldo,
    systemTotal: sCash + sSaldo,
    realCash: rCash,
    realSaldo: rSaldo,
    realTotal: rCash + rSaldo,
    selisihCash,
    selisihSaldo,
    selisihTotal: selisihCash + selisihSaldo,
    isBalanced: selisihCash === 0 && selisihSaldo === 0,
  };
}

/**
 * Single source of truth for transaction principal & fee accounting matching
 * Supabase v_ringkasan formulas:
 *   SALDO CASH    = SUM(MUTASI_KAS[CASH])  + SUM(TRANSAKSI.MUTASI_CASH)  + SUM(TRANSAKSI.FEE_CASH)
 *   SALDO DIGITAL = SUM(MUTASI_KAS[SALDO]) + SUM(TRANSAKSI.MUTASI_SALDO) + SUM(TRANSAKSI.FEE_SALDO)
 *
 * GOLDEN RULE: mutasiCash and mutasiSaldo returned here NEVER include feeCash / feeSaldo.
 * On BON status, mutasiCash/feeCash/feeSaldo are 0 so fictitious cash/fee is never recorded before payment.
 */
export function computeTransactionAccounting({
  nominalProduk = 0,
  arahMutasi = "KELUAR_SALDO",
  hasFee = false,
  feeMode = "CASH",
  feeCashInput = 0,
  feeSaldoInput = 0,
  customCash = 0,
  customSaldo = 0,
  statusBayar = "LUNAS",
} = {}) {
  const nominal = Math.max(0, toSafeNumber(nominalProduk));
  const isBon =
    String(statusBayar || "LUNAS")
      .trim()
      .toUpperCase() === "BON";
  const arah = String(arahMutasi || "KELUAR_SALDO")
    .trim()
    .toUpperCase();

  let mutasiCash = 0;
  let mutasiSaldo = 0;

  if (arah === "CUSTOM") {
    mutasiCash = isBon ? 0 : toSafeNumber(customCash);
    mutasiSaldo = toSafeNumber(customSaldo);
  } else if (arah === "MASUK_SALDO") {
    mutasiCash = isBon ? 0 : -nominal;
    mutasiSaldo = nominal;
  } else if (arah === "CASH_SAJA") {
    mutasiCash = isBon ? 0 : nominal;
    mutasiSaldo = 0;
  } else if (arah === "SALDO_SAJA") {
    mutasiCash = 0;
    mutasiSaldo = -nominal;
  } else {
    // KELUAR_SALDO (default): Saldo keluar, Cash masuk (if LUNAS)
    mutasiCash = isBon ? 0 : nominal;
    mutasiSaldo = -nominal;
  }

  const rawFeeCash =
    hasFee && (feeMode === "CASH" || feeMode === "BOTH")
      ? Math.max(0, toSafeNumber(feeCashInput))
      : 0;
  const rawFeeSaldo =
    hasFee && (feeMode === "SALDO" || feeMode === "BOTH")
      ? Math.max(0, toSafeNumber(feeSaldoInput))
      : 0;

  // WHY: RINGKASAN adds TRANSAKSI.FEE_CASH & FEE_SALDO unconditionally; zeroing them on BON avoids double-count when pay_bon arrives in MUTASI_KAS.
  const feeCash = isBon ? 0 : rawFeeCash;
  const feeSaldo = isBon ? 0 : rawFeeSaldo;
  const totalFee = feeCash + feeSaldo;

  return {
    nominalProduk: nominal,
    arahMutasi: arah,
    mutasiCash,
    mutasiSaldo,
    feeCash,
    feeSaldo,
    totalFee,
    deltaCash: mutasiCash + feeCash,
    deltaSaldo: mutasiSaldo + feeSaldo,
    suggestedTagihan: isBon ? nominal + rawFeeCash : 0,
  };
}

/**
 * Extract exact RINGKASAN balance & fee deltas from a persisted TRANSAKSI row.
 */
export function getTransactionDelta(trx = {}) {
  const mutasiCash = toSafeNumber(trx.MUTASI_CASH);
  const mutasiSaldo = toSafeNumber(trx.MUTASI_SALDO);
  const feeCash = toSafeNumber(trx.FEE_CASH);
  const feeSaldo = toSafeNumber(trx.FEE_SALDO);
  return {
    mutasiCash,
    mutasiSaldo,
    feeCash,
    feeSaldo,
    totalFee: feeCash + feeSaldo,
    deltaCash: mutasiCash + feeCash,
    deltaSaldo: mutasiSaldo + feeSaldo,
  };
}

/**
 * Recompute all 8 RINGKASAN KPIs using the exact v_ringkasan formulas.
 */
export function recomputeRingkasanFromLists(snapshot = {}) {
  const transaksi = (snapshot.transaksi || []).filter(
    (t) => t && t.DIHAPUS !== "YA",
  );
  const mutasi = (snapshot.mutasi_kas || []).filter(
    (m) => m && m.DIHAPUS !== "YA",
  );
  const bon = (snapshot.bon || []).filter((b) => b && b.DIHAPUS !== "YA");

  let mutasiCash = 0;
  let mutasiSaldo = 0;
  for (const m of mutasi) {
    const val = toSafeNumber(m.NOMINAL_MUTASI);
    if (m.JENIS_ASET === "CASH") mutasiCash += val;
    if (m.JENIS_ASET === "SALDO") mutasiSaldo += val;
  }

  let trxCash = 0;
  let trxSaldo = 0;
  let totalOmzet = 0;
  let totalFeeCash = 0;
  let totalFeeSaldo = 0;

  for (const t of transaksi) {
    const d = getTransactionDelta(t);
    trxCash += d.mutasiCash;
    trxSaldo += d.mutasiSaldo;
    totalOmzet += toSafeNumber(t.NOMINAL_PRODUK);
    totalFeeCash += d.feeCash;
    totalFeeSaldo += d.feeSaldo;
  }

  let totalPiutang = 0;
  for (const b of bon) {
    totalPiutang += toSafeNumber(b.SISA_TAGIHAN);
  }

  return {
    ...EMPTY_RINGKASAN,
    "SALDO CASH SAAT INI": mutasiCash + trxCash + totalFeeCash,
    "SALDO DIGITAL SAAT INI": mutasiSaldo + trxSaldo + totalFeeSaldo,
    "TOTAL OMZET NOMINAL": totalOmzet,
    "TOTAL FEE CASH": totalFeeCash,
    "TOTAL FEE SALDO": totalFeeSaldo,
    "TOTAL PENDAPATAN FEE": totalFeeCash + totalFeeSaldo,
    "TOTAL PIUTANG TERSISA": totalPiutang,
    "JUMLAH TRANSAKSI": transaksi.length,
  };
}

export function buildDeterministicBonId(idTransaksi) {
  const clean = String(idTransaksi || "")
    .trim()
    .replace(/^TRX-/, "");
  return clean ? `BON-${clean}` : "";
}

/**
 * Detect potential same-day duplicate active transaction matching service + amounts + fees + status.
 */
export function findPotentialDuplicateTransaction(
  transactions = [],
  candidate = {},
) {
  const targetDate = toDateKey(candidate.timestamp || candidate.tanggal);
  if (!targetDate) return null;

  const targetLayanan = String(
    candidate.nama_layanan ?? candidate.namaLayanan ?? "",
  )
    .trim()
    .toLowerCase();
  const targetNominal = toSafeNumber(
    candidate.nominal_produk ?? candidate.nominalProduk,
  );
  const targetCash = toSafeNumber(
    candidate.mutasi_cash ?? candidate.mutasiCash,
  );
  const targetSaldo = toSafeNumber(
    candidate.mutasi_saldo ?? candidate.mutasiSaldo,
  );
  const targetFeeCash = toSafeNumber(candidate.fee_cash ?? candidate.feeCash);
  const targetFeeSaldo = toSafeNumber(
    candidate.fee_saldo ?? candidate.feeSaldo,
  );
  const targetStatus = String(
    candidate.status_bayar ?? candidate.statusBayar ?? "LUNAS",
  )
    .trim()
    .toUpperCase();

  for (const t of transactions) {
    if (!t || t.DIHAPUS === "YA") continue;
    if (toDateKey(t.TIMESTAMP) !== targetDate) continue;
    if (
      String(t.NAMA_LAYANAN || "")
        .trim()
        .toLowerCase() !== targetLayanan
    ) {
      continue;
    }
    if (toSafeNumber(t.NOMINAL_PRODUK) !== targetNominal) continue;
    if (toSafeNumber(t.MUTASI_CASH) !== targetCash) continue;
    if (toSafeNumber(t.MUTASI_SALDO) !== targetSaldo) continue;
    if (toSafeNumber(t.FEE_CASH) !== targetFeeCash) continue;
    if (toSafeNumber(t.FEE_SALDO) !== targetFeeSaldo) continue;
    if (
      String(t.STATUS_BAYAR || "LUNAS")
        .trim()
        .toUpperCase() !== targetStatus
    ) {
      continue;
    }
    return t;
  }
  return null;
}
