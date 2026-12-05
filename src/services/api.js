/**
 * TATA CELL - Supabase Cloud API Client
 */
import { getNowTimestamp, toDateKey } from "../utils/dateUtils.js";
import { mapError } from "../utils/errorMapper.js";
import { toSafeNumber } from "../utils/transactionMath.js";
import { getEnvDiagnostics, supabase } from "./supabaseClient.js";

export { getEnvDiagnostics };

export class ApiError extends Error {
  constructor(
    message,
    {
      isNetworkError = false,
      isUnauthorized = false,
      isPermissionError = false,
      isDuplicateKey = false,
      isValidationError = false,
      isTimeout = false,
    } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.isNetworkError = isNetworkError;
    this.isUnauthorized = isUnauthorized;
    this.isPermissionError = isPermissionError;
    this.isDuplicateKey = isDuplicateKey;
    this.isValidationError = isValidationError;
    this.isTimeout = isTimeout;
  }
}

export function classifySupabaseError(err) {
  if (err instanceof ApiError) return err;
  const mapped = mapError(err, "Permintaan ke Supabase Cloud gagal.");
  return new ApiError(mapped.message, {
    isNetworkError: mapped.isNetworkError,
    isUnauthorized: mapped.isUnauthorized,
    isPermissionError: mapped.isPermissionError,
    isDuplicateKey: mapped.isDuplicateKey,
    isValidationError: mapped.isValidationError,
    isTimeout: mapped.isTimeout,
  });
}

function requireSupabase() {
  const diag = getEnvDiagnostics();
  if (!diag.isConfigured || !supabase) {
    throw new ApiError(diag.issues[0] || "Konfigurasi Supabase belum lengkap.");
  }
  return supabase;
}

async function execRpc(fnName, args = undefined) {
  const client = requireSupabase();
  try {
    const { data, error } =
      args === undefined
        ? await client.rpc(fnName)
        : await client.rpc(fnName, args);
    if (error) {
      const classified = classifySupabaseError(error);
      if (classified.isDuplicateKey && fnName !== "get_ringkasan_json") {
        return {
          ok: true,
          duplicate_ignored: true,
          ringkasan: await execRpc("get_ringkasan_json"),
        };
      }
      throw classified;
    }
    return data;
  } catch (err) {
    throw classifySupabaseError(err);
  }
}

async function getRingkasan() {
  return execRpc("get_ringkasan_json");
}

function computeBonStatus(tagihan, dibayar) {
  const total = Math.max(0, toSafeNumber(tagihan));
  const paid = Math.max(0, toSafeNumber(dibayar));
  const sisa = Math.max(0, total - paid);
  const status = sisa === 0 ? "LUNAS" : paid > 0 ? "SEBAGIAN" : "BELUM_LUNAS";
  return { tagihan: total, paid, sisa, status };
}

export async function bootstrap(limit = 500) {
  const data = await execRpc("rpc_bootstrap", { p_limit_tx: limit });
  return { ok: true, data, ringkasan: data?.ringkasan };
}

export async function addTransaksi(data) {
  const res = await execRpc("rpc_add_transaksi", { p_data: data });
  return { ok: true, data: res, ringkasan: res?.ringkasan };
}

export async function updateTransaksi(data) {
  const res = await execRpc("rpc_update_transaksi", { p_data: data });
  return { ok: true, data: res, ringkasan: res?.ringkasan };
}

export async function addMutasi(data) {
  const client = requireSupabase();
  const row = {
    id_mutasi: String(data.id_mutasi || "").trim(),
    timestamp: String(data.timestamp || "").trim() || getNowTimestamp(),
    jenis_aset: data.jenis_aset === "SALDO" ? "SALDO" : "CASH",
    kategori_mutasi: String(data.kategori_mutasi || "LAINNYA")
      .trim()
      .toUpperCase(),
    nominal_mutasi: toSafeNumber(data.nominal_mutasi),
    keterangan: String(data.keterangan || "").trim(),
    referensi_id: String(data.referensi_id || "").trim(),
    dihapus: false,
  };
  try {
    const { error } = await client
      .from("mutasi_kas")
      .upsert(row, { onConflict: "id_mutasi" });
    if (error) {
      const classified = classifySupabaseError(error);
      if (!classified.isDuplicateKey) throw classified;
    }
    const ringkasan = await getRingkasan();
    return { ok: true, data: row, ringkasan };
  } catch (err) {
    throw classifySupabaseError(err);
  }
}

export async function updateMutasi(data) {
  const client = requireSupabase();
  try {
    const idMutasi = String(data.id_mutasi || "").trim();
    const { data: existing, error: fetchErr } = await client
      .from("mutasi_kas")
      .select("id_mutasi, kategori_mutasi, referensi_id")
      .eq("id_mutasi", idMutasi)
      .maybeSingle();
    if (fetchErr) throw classifySupabaseError(fetchErr);

    const existingKat = String(existing?.kategori_mutasi || "")
      .trim()
      .toUpperCase();
    const kategori = String(data.kategori_mutasi || existingKat || "")
      .trim()
      .toUpperCase();
    const refId =
      String(data.referensi_id || existing?.referensi_id || "").trim() ||
      (idMutasi.startsWith("MTS-PAY-") ? idMutasi.slice(4) : "");

    if (
      (kategori === "PEMBAYARAN_BON" || existingKat === "PEMBAYARAN_BON") &&
      refId
    ) {
      return updatePayBon({
        id_pembayaran: refId,
        timestamp: data.timestamp,
        nominal_bayar: Math.abs(toSafeNumber(data.nominal_mutasi)),
        metode_bayar: data.jenis_aset === "SALDO" ? "SALDO" : "CASH",
        catatan: data.keterangan ?? "",
      });
    }

    const patch = {
      timestamp: String(data.timestamp || "").trim() || getNowTimestamp(),
      jenis_aset: data.jenis_aset === "SALDO" ? "SALDO" : "CASH",
      kategori_mutasi: kategori || "LAINNYA",
      nominal_mutasi: toSafeNumber(data.nominal_mutasi),
      keterangan: String(data.keterangan || "").trim(),
    };
    const { error } = await client
      .from("mutasi_kas")
      .update(patch)
      .eq("id_mutasi", idMutasi);
    if (error) {
      const classified = classifySupabaseError(error);
      if (!classified.isDuplicateKey) throw classified;
    }
    const ringkasan = await getRingkasan();
    return { ok: true, data: { id_mutasi: idMutasi, ...patch }, ringkasan };
  } catch (err) {
    throw classifySupabaseError(err);
  }
}

export async function addBon(data) {
  const client = requireSupabase();
  const { tagihan, paid, sisa, status } = computeBonStatus(
    data.nominal_tagihan,
    data.total_dibayar,
  );
  const row = {
    id_bon: String(data.id_bon || "").trim(),
    nama_pelanggan: String(data.nama_pelanggan || "").trim(),
    nomor_telepon: String(data.nomor_telepon || "").trim(),
    id_transaksi: String(data.id_transaksi || "").trim(),
    tanggal_bon: toDateKey(data.tanggal_bon) || "",
    jatuh_tempo: toDateKey(data.jatuh_tempo) || "",
    nominal_tagihan: tagihan,
    total_dibayar: Math.min(tagihan, paid),
    sisa_tagihan: sisa,
    status_bon: status,
    catatan: String(data.catatan || "").trim(),
    dihapus: false,
  };
  try {
    const { error } = await client
      .from("bon")
      .upsert(row, { onConflict: "id_bon" });
    if (error) {
      const classified = classifySupabaseError(error);
      if (!classified.isDuplicateKey) throw classified;
    }
    const ringkasan = await getRingkasan();
    return { ok: true, data: row, ringkasan };
  } catch (err) {
    throw classifySupabaseError(err);
  }
}

export async function updateBon(data) {
  const client = requireSupabase();
  const idBon = String(data.id_bon || "").trim();
  try {
    const { data: existing, error: fetchErr } = await client
      .from("bon")
      .select("total_dibayar")
      .eq("id_bon", idBon)
      .single();
    if (fetchErr) throw classifySupabaseError(fetchErr);

    const { tagihan, sisa, status } = computeBonStatus(
      data.nominal_tagihan,
      existing?.total_dibayar,
    );
    const patch = {
      nama_pelanggan: String(data.nama_pelanggan || "").trim(),
      nomor_telepon: String(data.nomor_telepon || "").trim(),
      tanggal_bon: toDateKey(data.tanggal_bon) || "",
      jatuh_tempo: toDateKey(data.jatuh_tempo) || "",
      nominal_tagihan: tagihan,
      sisa_tagihan: sisa,
      status_bon: status,
      catatan: String(data.catatan || "").trim(),
    };
    const { error } = await client
      .from("bon")
      .update(patch)
      .eq("id_bon", idBon);
    if (error) {
      const classified = classifySupabaseError(error);
      if (!classified.isDuplicateKey) throw classified;
    }
    const ringkasan = await getRingkasan();
    return { ok: true, data: { id_bon: idBon, ...patch }, ringkasan };
  } catch (err) {
    throw classifySupabaseError(err);
  }
}

export function validateBonPaymentAmount(amount, maxAllowed) {
  const num = toSafeNumber(amount);
  const limit = Math.max(0, toSafeNumber(maxAllowed));
  if (!Number.isFinite(Number(amount)) || num <= 0) {
    return "Nominal bayar harus lebih dari 0.";
  }
  if (num > limit) {
    return `Nominal bayar (${num}) melebihi sisa tagihan (${limit}).`;
  }
  return "";
}

export async function payBon(data) {
  const client = requireSupabase();
  const idPay = String(data.id_pembayaran || "").trim();
  const idBon = String(data.id_bon || "").trim();
  try {
    if (idPay) {
      const { data: dup } = await client
        .from("pembayaran_bon")
        .select("id_pembayaran")
        .eq("id_pembayaran", idPay)
        .maybeSingle();
      if (dup) {
        return {
          ok: true,
          duplicateIgnored: true,
          data: { ok: true, id_pembayaran: idPay },
          ringkasan: await getRingkasan(),
        };
      }
    }
    if (idBon) {
      const { data: bonRow, error: bonErr } = await client
        .from("bon")
        .select("sisa_tagihan, dihapus")
        .eq("id_bon", idBon)
        .maybeSingle();
      if (bonErr) throw classifySupabaseError(bonErr);
      if (!bonRow || bonRow.dihapus) {
        throw new ApiError("Data Bon tidak ditemukan atau sudah dihapus.", {
          isValidationError: true,
        });
      }
      const errMsg = validateBonPaymentAmount(
        data.nominal_bayar,
        bonRow.sisa_tagihan,
      );
      if (errMsg) throw new ApiError(errMsg, { isValidationError: true });
    }
    const res = await execRpc("rpc_pay_bon", { p_data: data });
    return { ok: true, data: res, ringkasan: res?.ringkasan };
  } catch (err) {
    throw classifySupabaseError(err);
  }
}

export async function updatePayBon(data) {
  const client = requireSupabase();
  const idPay = String(data.id_pembayaran || "").trim();
  try {
    if (idPay && data.nominal_bayar !== undefined) {
      const { data: oldPay, error: payErr } = await client
        .from("pembayaran_bon")
        .select("id_bon, nominal_bayar, dihapus")
        .eq("id_pembayaran", idPay)
        .maybeSingle();
      if (payErr) throw classifySupabaseError(payErr);
      if (!oldPay || oldPay.dihapus) {
        throw new ApiError("Pembayaran bon tidak ditemukan.", {
          isValidationError: true,
        });
      }
      const { data: bonRow } = await client
        .from("bon")
        .select("sisa_tagihan")
        .eq("id_bon", oldPay.id_bon)
        .maybeSingle();
      if (bonRow) {
        const maxAllowed =
          toSafeNumber(bonRow.sisa_tagihan) +
          toSafeNumber(oldPay.nominal_bayar);
        const errMsg = validateBonPaymentAmount(data.nominal_bayar, maxAllowed);
        if (errMsg) throw new ApiError(errMsg, { isValidationError: true });
      }
    }
    const res = await execRpc("rpc_update_pay_bon", { p_data: data });
    return { ok: true, data: res, ringkasan: res?.ringkasan };
  } catch (err) {
    throw classifySupabaseError(err);
  }
}

export async function saveNomor(data) {
  const client = requireSupabase();
  const row = {
    id_nomor: String(data.id_nomor || "").trim(),
    nama_pemilik: String(data.nama_pemilik || "").trim(),
    jenis_nomor: String(data.jenis_nomor || "").trim(),
    penyedia_bank: String(data.penyedia_bank || "").trim(),
    nomor_tujuan: String(data.nomor_tujuan || "").trim(),
    catatan: String(data.catatan || "").trim(),
    dihapus: false,
  };
  try {
    const { error } = await client
      .from("data_nomor")
      .upsert(row, { onConflict: "id_nomor" });
    if (error) {
      const classified = classifySupabaseError(error);
      if (!classified.isDuplicateKey) throw classified;
    }
    return { ok: true, data: row };
  } catch (err) {
    throw classifySupabaseError(err);
  }
}

export async function softDelete(sheet, id) {
  const res = await execRpc("rpc_soft_delete", { p_sheet: sheet, p_id: id });
  return { ok: true, data: res, ringkasan: res?.ringkasan };
}

export async function bulkSoftDelete(sheet, { ids, all } = {}) {
  const normalizedSheet = String(sheet || "")
    .trim()
    .toUpperCase();
  if (normalizedSheet === "BON") {
    const res = await execRpc("rpc_bulk_soft_delete_bon", {
      p_ids: all ? null : ids || [],
    });
    return { ok: true, data: res, ringkasan: res?.ringkasan };
  }
  const targetIds = Array.isArray(ids) ? ids : [];
  let lastRes = null;
  for (const id of targetIds) {
    lastRes = await softDelete(normalizedSheet, id);
  }
  return { ok: true, data: lastRes?.data, ringkasan: lastRes?.ringkasan };
}

export async function purgeAllBon() {
  const res = await execRpc("rpc_purge_all_bon");
  return { ok: true, data: res, ringkasan: res?.ringkasan };
}

export async function resetAllData(options = {}) {
  const includeNomor =
    typeof options === "boolean" ? options : Boolean(options?.includeNomor);
  const keepPengeluaranKas =
    typeof options === "object" && options !== null
      ? Boolean(options.keepPengeluaranKas)
      : false;
  const res = await execRpc("rpc_reset_all_data", {
    p_include_nomor: includeNomor,
    p_keep_pengeluaran_kas: keepPengeluaranKas,
  });
  return { ok: true, data: res, ringkasan: res?.ringkasan };
}

export function dispatchAction(action, payload = {}) {
  switch (action) {
    case "add_transaksi":
      return addTransaksi(payload);
    case "update_transaksi":
      return updateTransaksi(payload);
    case "add_mutasi":
      return addMutasi(payload);
    case "update_mutasi":
      return updateMutasi(payload);
    case "add_bon":
      return addBon(payload);
    case "update_bon":
      return updateBon(payload);
    case "pay_bon":
      return payBon(payload);
    case "update_pay_bon":
      return updatePayBon(payload);
    case "save_nomor":
      return saveNomor(payload);
    case "soft_delete":
      return softDelete(payload.sheet, payload.id);
    case "bulk_soft_delete":
      return bulkSoftDelete(payload.sheet, payload);
    case "purge_all_bon":
      return purgeAllBon();
    case "reset_all_data":
      return resetAllData(payload);
    default:
      throw new ApiError(`Aksi ${action} tidak dikenali.`);
  }
}

export async function syncBatch(items = []) {
  const results = [];
  let latestRingkasan = null;

  for (const item of items.slice(0, 50)) {
    const action = item.action;
    const payload = item.data ?? item.payload ?? {};
    const id =
      payload.id_transaksi ||
      payload.id_mutasi ||
      payload.id_bon ||
      payload.id_pembayaran ||
      payload.id_nomor ||
      payload.id ||
      "";
    try {
      const res = await dispatchAction(action, payload);
      if (res?.ringkasan) latestRingkasan = res.ringkasan;
      results.push({ ok: true, id, data: res.data, error: null });
    } catch (err) {
      const apiErr = classifySupabaseError(err);
      if (apiErr.isDuplicateKey) {
        results.push({
          ok: true,
          id,
          data: { duplicate_ignored: true },
          error: null,
        });
        continue;
      }
      if (apiErr.isNetworkError && results.length === 0) {
        throw apiErr;
      }
      results.push({
        ok: false,
        id,
        data: null,
        error: apiErr.message,
        isNetworkError: apiErr.isNetworkError,
      });
      if (apiErr.isNetworkError) break;
    }
  }

  return {
    ok: true,
    processed: results.length,
    results,
    ringkasan: latestRingkasan,
  };
}

// --- Monthly Cloud Backups --------------------------------------------------

export async function listBackups() {
  const client = requireSupabase();
  try {
    const { data, error } = await client
      .from("backup_logs")
      .select(
        "id_backup, periode, tipe_backup, jumlah_transaksi, jumlah_mutasi, jumlah_bon, ringkasan, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(24);
    if (error) throw classifySupabaseError(error);
    return data || [];
  } catch (err) {
    throw classifySupabaseError(err);
  }
}

export async function triggerManualBackup() {
  return execRpc("rpc_create_monthly_backup", { p_tipe: "MANUAL" });
}

export async function downloadBackupSnapshot(idBackup) {
  const client = requireSupabase();
  try {
    const { data, error } = await client
      .from("backup_logs")
      .select("id_backup, periode, tipe_backup, created_at, snapshot_data")
      .eq("id_backup", idBackup)
      .single();
    if (error) throw classifySupabaseError(error);

    const payload = {
      app: "Tata Cell POS",
      schemaVersion: "supabase-cloud-v1",
      id_backup: data.id_backup,
      periode: data.periode,
      tipe_backup: data.tipe_backup,
      created_at: data.created_at,
      data: data.snapshot_data,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `TataCell_CloudBackup_${data.periode}_${data.id_backup}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return data;
  } catch (err) {
    throw classifySupabaseError(err);
  }
}

// --- Bulk Historical Snapshot Upsert ----------------------------------------

export async function importFullSnapshotToSupabase(tables, onProgress) {
  const client = requireSupabase();
  const plan = [
    { table: "master", rows: tables.master || [], conflict: "tipe,kode" },
    {
      table: "transaksi",
      rows: tables.transaksi || [],
      conflict: "id_transaksi",
    },
    {
      table: "mutasi_kas",
      rows: tables.mutasi_kas || [],
      conflict: "id_mutasi",
    },
    { table: "bon", rows: tables.bon || [], conflict: "id_bon" },
    {
      table: "pembayaran_bon",
      rows: tables.pembayaran_bon || [],
      conflict: "id_pembayaran",
    },
    {
      table: "data_nomor",
      rows: tables.data_nomor || [],
      conflict: "id_nomor",
    },
  ];

  const total = plan.reduce((acc, s) => acc + s.rows.length, 0);
  let done = 0;
  const CHUNK = 100;

  try {
    for (const step of plan) {
      for (let i = 0; i < step.rows.length; i += CHUNK) {
        const batch = step.rows.slice(i, i + CHUNK);
        const { error } = await client
          .from(step.table)
          .upsert(batch, { onConflict: step.conflict });
        if (error) throw classifySupabaseError(error);
        done += batch.length;
        onProgress?.({ current: done, total, table: step.table });
      }
    }
    const ringkasan = await getRingkasan();
    return { ok: true, total, ringkasan };
  } catch (err) {
    throw classifySupabaseError(err);
  }
}
