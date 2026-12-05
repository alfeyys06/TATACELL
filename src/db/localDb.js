import Dexie from "dexie";
import { createEmptySnapshot } from "../utils/schema.js";
import {
  buildDeterministicBonId,
  recomputeRingkasanFromLists,
} from "../utils/transactionMath.js";
import { getNowTimestamp, toDateKey } from "../utils/dateUtils.js";

export const localDb = new Dexie("TataCellLocalDB");

localDb.version(1).stores({
  cache: "key",
  syncQueue: "++id, action, createdAt, status",
});

const SNAPSHOT_KEY = "bootstrap";

export function dedupeByKey(rows = [], keyFn) {
  const seen = new Set();
  const out = [];
  for (const row of rows || []) {
    if (!row) continue;
    const key = String(keyFn(row) || "").trim();
    if (!key) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

export function dedupeSnapshot(snapshot = {}) {
  return {
    ...snapshot,
    master: dedupeByKey(snapshot.master, (m) => `${m.TIPE}::${m.KODE}`),
    transaksi: dedupeByKey(snapshot.transaksi, (t) => t.ID_TRANSAKSI),
    mutasi_kas: dedupeByKey(snapshot.mutasi_kas, (m) => m.ID_MUTASI),
    bon: dedupeByKey(snapshot.bon, (b) => b.ID_BON),
    pembayaran_bon: dedupeByKey(
      snapshot.pembayaran_bon,
      (p) => p.ID_PEMBAYARAN,
    ),
    data_nomor: dedupeByKey(snapshot.data_nomor, (n) => n.ID_NOMOR),
  };
}

export async function getCachedSnapshot() {
  const row = await localDb.cache.get(SNAPSHOT_KEY);
  return row?.data || createEmptySnapshot();
}

export async function saveCachedSnapshot(snapshot) {
  const clean = dedupeSnapshot(snapshot);
  await localDb.cache.put({
    key: SNAPSHOT_KEY,
    data: clean,
    updatedAt: getNowTimestamp(),
  });
}

export async function clearLocalCache() {
  await localDb.cache.clear();
}

export async function getSyncQueueItems() {
  return localDb.syncQueue.orderBy("id").toArray();
}

export function getSyncTargetKey(action, payload = {}) {
  const act = String(action || "").trim();
  const p = payload || {};
  const entityId =
    p.id_transaksi ||
    p.id_mutasi ||
    p.id_bon ||
    p.id_pembayaran ||
    p.id_nomor ||
    (p.sheet && p.id ? `${p.sheet}:${p.id}` : p.id) ||
    "";
  const cleanId = String(entityId).trim();
  return cleanId ? `${act}::${cleanId}` : "";
}

const IDEMPOTENT_SKIP_ACTIONS = new Set([
  "add_transaksi",
  "add_mutasi",
  "add_bon",
  "pay_bon",
  "soft_delete",
]);
const MERGE_UPDATE_ACTIONS = new Set([
  "update_transaksi",
  "update_mutasi",
  "update_bon",
  "update_pay_bon",
  "save_nomor",
]);

export function resolveSyncQueueUpsert(existingItems = [], action, payload) {
  const targetKey = getSyncTargetKey(action, payload);
  if (!targetKey) return { mode: "insert" };

  const match = existingItems.find(
    (item) => getSyncTargetKey(item.action, item.payload) === targetKey,
  );
  if (!match) return { mode: "insert" };
  if (IDEMPOTENT_SKIP_ACTIONS.has(action)) {
    return { mode: "skip", existingId: match.id };
  }
  if (MERGE_UPDATE_ACTIONS.has(action)) {
    return { mode: "update", existingId: match.id };
  }
  return { mode: "insert" };
}

export async function enqueueSyncItem(action, payload) {
  const existing = await getSyncQueueItems();
  const decision = resolveSyncQueueUpsert(existing, action, payload);
  if (decision.mode === "skip") {
    return decision.existingId;
  }
  if (decision.mode === "update") {
    await localDb.syncQueue.update(decision.existingId, {
      payload,
      status: "pending",
      lastError: "",
    });
    return decision.existingId;
  }
  const id = await localDb.syncQueue.add({
    action,
    payload,
    createdAt: getNowTimestamp(),
    status: "pending",
    lastError: "",
  });
  return id;
}

export async function updateSyncItem(id, patch) {
  await localDb.syncQueue.update(id, patch);
}

export async function deleteSyncItem(id) {
  await localDb.syncQueue.delete(id);
}

export async function clearSyncQueue() {
  await localDb.syncQueue.clear();
}

// WHY: Recompute 8 KPIs locally during offline mutations using the exact Supabase v_ringkasan formula.
export function recomputeLocalRingkasan(snapshot) {
  return recomputeRingkasanFromLists(snapshot);
}

function applyBonPaymentDelta(bonList, idBon, deltaPaid) {
  if (!idBon) return bonList;
  return bonList.map((b) => {
    if (b.ID_BON !== idBon) return b;
    const dibayar = Math.max(0, (Number(b.TOTAL_DIBAYAR) || 0) + deltaPaid);
    const sisa = Math.max(0, (Number(b.NOMINAL_TAGIHAN) || 0) - dibayar);
    return {
      ...b,
      TOTAL_DIBAYAR: dibayar,
      SISA_TAGIHAN: sisa,
      STATUS_BON:
        sisa === 0 ? "LUNAS" : dibayar > 0 ? "SEBAGIAN" : "BELUM_LUNAS",
    };
  });
}

function isLinkedMutasiForPayment(mutasi, idPembayaran) {
  return (
    mutasi.REFERENSI_ID === idPembayaran ||
    mutasi.ID_MUTASI === `MTS-${idPembayaran}`
  );
}

export function isBonMutasiKas(mutasi) {
  const kat = String(mutasi?.KATEGORI_MUTASI || "")
    .trim()
    .toUpperCase();
  const ref = String(mutasi?.REFERENSI_ID || "")
    .trim()
    .toUpperCase();
  return kat === "PEMBAYARAN_BON" || ref.startsWith("PAY-");
}

export function isBonTransaksi(trx) {
  const status = String(trx?.STATUS_BAYAR || "")
    .trim()
    .toUpperCase();
  const bonId = String(trx?.ID_BON || "").trim();
  return status === "BON" || bonId !== "";
}

function cascadeDeleteBons(next, bonIdSet) {
  if (!bonIdSet || bonIdSet.size === 0) return;
  const removedPayIds = new Set();
  next.pembayaran_bon = next.pembayaran_bon.filter((p) => {
    if (bonIdSet.has(p.ID_BON)) {
      if (p.ID_PEMBAYARAN) removedPayIds.add(p.ID_PEMBAYARAN);
      return false;
    }
    return true;
  });
  next.bon = next.bon.filter((b) => !bonIdSet.has(b.ID_BON));
  if (removedPayIds.size > 0) {
    next.mutasi_kas = next.mutasi_kas.filter((m) => {
      if (m.REFERENSI_ID && removedPayIds.has(m.REFERENSI_ID)) return false;
      for (const pid of removedPayIds) {
        if (m.ID_MUTASI === `MTS-${pid}`) return false;
      }
      return true;
    });
  }
}

export function extractPendingEntityIds(syncQueue = []) {
  const ids = new Set();
  for (const item of syncQueue) {
    if (!item || item.status === "failed") continue;
    const p = item.payload || {};
    for (const key of [
      "id_transaksi",
      "id_mutasi",
      "id_bon",
      "id_pembayaran",
      "id_nomor",
      "id",
    ]) {
      const val = String(p[key] || "").trim();
      if (val) ids.add(val);
    }
    if (p.id_pembayaran) ids.add(`MTS-${p.id_pembayaran}`);
  }
  return ids;
}

export function partitionBatchSyncResults(targets = [], results = []) {
  const succeededIds = [];
  const failedItems = [];
  for (let i = 0; i < targets.length; i++) {
    const item = targets[i];
    const res = results[i];
    if (res?.ok === true) {
      succeededIds.push(item.id);
    } else {
      failedItems.push({
        id: item.id,
        error: res?.error || "Item gagal diproses server.",
      });
    }
  }
  return { succeededIds, failedItems };
}

export function applyOptimisticMutation(snapshot, action, payload) {
  const next = {
    ...snapshot,
    transaksi: [...(snapshot.transaksi || [])],
    mutasi_kas: [...(snapshot.mutasi_kas || [])],
    bon: [...(snapshot.bon || [])],
    pembayaran_bon: [...(snapshot.pembayaran_bon || [])],
    data_nomor: [...(snapshot.data_nomor || [])],
  };

  if (action === "add_transaksi") {
    const feeCash = Number(payload.fee_cash) || 0;
    const feeSaldo = Number(payload.fee_saldo) || 0;
    const totalFee = feeCash + feeSaldo;
    const isBon = payload.status_bayar === "BON";
    const bonId = isBon
      ? String(payload.id_bon || "").trim() ||
        buildDeterministicBonId(payload.id_transaksi)
      : "";

    const trxRow = {
      ID_TRANSAKSI: payload.id_transaksi,
      TIMESTAMP: payload.timestamp,
      NAMA_LAYANAN: payload.nama_layanan,
      NAMA_SUMBER: payload.nama_sumber,
      NAMA_PELANGGAN: payload.nama_pelanggan || "Umum",
      NOMOR_TUJUAN: payload.nomor_tujuan || "",
      NOMINAL_PRODUK: Number(payload.nominal_produk) || 0,
      ARAH_MUTASI: payload.arah_mutasi,
      MUTASI_CASH: Number(payload.mutasi_cash) || 0,
      MUTASI_SALDO: Number(payload.mutasi_saldo) || 0,
      FEE_CASH: feeCash,
      FEE_SALDO: feeSaldo,
      TOTAL_FEE: totalFee,
      STATUS_BAYAR: payload.status_bayar,
      ID_BON: bonId,
      CATATAN: payload.catatan || "",
      DIHAPUS: "TIDAK",
    };

    if (!next.transaksi.some((t) => t.ID_TRANSAKSI === trxRow.ID_TRANSAKSI)) {
      next.transaksi.unshift(trxRow);
    }

    if (isBon) {
      const tagihan =
        Number(payload.nominal_tagihan) ||
        Number(payload.nominal_produk) + feeCash;
      if (!next.bon.some((b) => b.ID_BON === bonId)) {
        next.bon.unshift({
          ID_BON: bonId,
          NAMA_PELANGGAN: payload.nama_pelanggan,
          NOMOR_TELEPON: payload.nomor_tujuan || "",
          ID_TRANSAKSI: payload.id_transaksi,
          TANGGAL_BON: toDateKey(payload.timestamp),
          JATUH_TEMPO: payload.jatuh_tempo || "",
          NOMINAL_TAGIHAN: tagihan,
          TOTAL_DIBAYAR: 0,
          SISA_TAGIHAN: tagihan,
          STATUS_BON: "BELUM_LUNAS",
          CATATAN: payload.catatan || "",
          DIHAPUS: "TIDAK",
        });
      }
    }
  } else if (action === "add_bon") {
    const tagihan = Number(payload.nominal_tagihan) || 0;
    const dibayar = Math.min(
      tagihan,
      Math.max(0, Number(payload.total_dibayar) || 0),
    );
    const sisa = Math.max(0, tagihan - dibayar);
    const statusBon =
      sisa === 0 ? "LUNAS" : dibayar > 0 ? "SEBAGIAN" : "BELUM_LUNAS";

    const bonRow = {
      ID_BON: payload.id_bon,
      NAMA_PELANGGAN: payload.nama_pelanggan,
      NOMOR_TELEPON: payload.nomor_telepon || "",
      ID_TRANSAKSI: payload.id_transaksi || "",
      TANGGAL_BON: payload.tanggal_bon || "",
      JATUH_TEMPO: payload.jatuh_tempo || "",
      NOMINAL_TAGIHAN: tagihan,
      TOTAL_DIBAYAR: dibayar,
      SISA_TAGIHAN: sisa,
      STATUS_BON: statusBon,
      CATATAN: payload.catatan || "",
      DIHAPUS: "TIDAK",
    };
    if (!next.bon.some((b) => b.ID_BON === bonRow.ID_BON)) {
      next.bon.unshift(bonRow);
    }
  } else if (action === "add_mutasi") {
    const mutRow = {
      ID_MUTASI: payload.id_mutasi,
      TIMESTAMP: payload.timestamp,
      JENIS_ASET: payload.jenis_aset,
      KATEGORI_MUTASI: payload.kategori_mutasi,
      NOMINAL_MUTASI: Number(payload.nominal_mutasi) || 0,
      KETERANGAN: payload.keterangan || "",
      REFERENSI_ID: payload.referensi_id || "",
      DIHAPUS: "TIDAK",
    };
    if (!next.mutasi_kas.some((m) => m.ID_MUTASI === mutRow.ID_MUTASI)) {
      next.mutasi_kas.unshift(mutRow);
    }
  } else if (action === "pay_bon") {
    const bayar = Number(payload.nominal_bayar) || 0;
    const payRow = {
      ID_PEMBAYARAN: payload.id_pembayaran,
      ID_BON: payload.id_bon,
      TIMESTAMP: payload.timestamp,
      NOMINAL_BAYAR: bayar,
      METODE_BAYAR: payload.metODE_BAYAR || payload.metode_bayar || "CASH",
      CATATAN: payload.catatan || "",
      DIHAPUS: "TIDAK",
    };
    const payAlreadyApplied = next.pembayaran_bon.some(
      (p) => p.ID_PEMBAYARAN === payRow.ID_PEMBAYARAN,
    );
    if (!payAlreadyApplied) {
      next.pembayaran_bon.unshift(payRow);

      next.bon = next.bon.map((b) => {
        if (b.ID_BON !== payload.id_bon) return b;
        const dibayar = (Number(b.TOTAL_DIBAYAR) || 0) + bayar;
        const sisa = Math.max(0, (Number(b.NOMINAL_TAGIHAN) || 0) - dibayar);
        return {
          ...b,
          TOTAL_DIBAYAR: dibayar,
          SISA_TAGIHAN: sisa,
          STATUS_BON: sisa === 0 ? "LUNAS" : "SEBAGIAN",
        };
      });

      const linkedMutId = `MTS-${payload.id_pembayaran}`;
      if (!next.mutasi_kas.some((m) => m.ID_MUTASI === linkedMutId)) {
        next.mutasi_kas.unshift({
          ID_MUTASI: linkedMutId,
          TIMESTAMP: payload.timestamp,
          JENIS_ASET: payload.metode_bayar === "SALDO" ? "SALDO" : "CASH",
          KATEGORI_MUTASI: "PEMBAYARAN_BON",
          NOMINAL_MUTASI: bayar,
          KETERANGAN: `Bayar Bon ${payload.id_bon}`,
          REFERENSI_ID: payload.id_pembayaran,
          DIHAPUS: "TIDAK",
        });
      }
    }
  } else if (action === "save_nomor") {
    const nomorRow = {
      ID_NOMOR: payload.id_nomor,
      NAMA_PEMILIK: payload.nama_pemilik,
      JENIS_NOMOR: payload.jenis_nomor,
      PENYEDIA_BANK: payload.penyedia_bank || "",
      NOMOR_TUJUAN: payload.nomor_tujuan,
      CATATAN: payload.catatan || "",
      DIHAPUS: "TIDAK",
    };
    const idx = next.data_nomor.findIndex(
      (n) => n.ID_NOMOR === nomorRow.ID_NOMOR,
    );
    if (idx >= 0) {
      next.data_nomor[idx] = nomorRow;
    } else {
      next.data_nomor.unshift(nomorRow);
    }
  } else if (action === "soft_delete") {
    const { sheet, id } = payload;
    if (sheet === "TRANSAKSI") {
      const deletedTrx = next.transaksi.find((t) => t.ID_TRANSAKSI === id);
      next.transaksi = next.transaksi.filter((t) => t.ID_TRANSAKSI !== id);
      const linkedBonIds = new Set(
        next.bon
          .filter(
            (b) =>
              b.ID_TRANSAKSI === id ||
              (deletedTrx?.ID_BON && b.ID_BON === deletedTrx.ID_BON),
          )
          .map((b) => b.ID_BON),
      );
      if (deletedTrx?.ID_BON) linkedBonIds.add(deletedTrx.ID_BON);
      cascadeDeleteBons(next, linkedBonIds);
    } else if (sheet === "MUTASI_KAS") {
      const targetMut = next.mutasi_kas.find((m) => m.ID_MUTASI === id);
      next.mutasi_kas = next.mutasi_kas.filter((m) => m.ID_MUTASI !== id);
      if (targetMut?.KATEGORI_MUTASI === "PEMBAYARAN_BON") {
        const linkedPay = next.pembayaran_bon.find((p) =>
          isLinkedMutasiForPayment(targetMut, p.ID_PEMBAYARAN),
        );
        if (linkedPay) {
          next.pembayaran_bon = next.pembayaran_bon.filter(
            (p) => p.ID_PEMBAYARAN !== linkedPay.ID_PEMBAYARAN,
          );
          next.bon = applyBonPaymentDelta(
            next.bon,
            linkedPay.ID_BON,
            -(Number(linkedPay.NOMINAL_BAYAR) || 0),
          );
        }
      }
    } else if (sheet === "PEMBAYARAN_BON") {
      const targetPay = next.pembayaran_bon.find((p) => p.ID_PEMBAYARAN === id);
      next.pembayaran_bon = next.pembayaran_bon.filter(
        (p) => p.ID_PEMBAYARAN !== id,
      );
      next.mutasi_kas = next.mutasi_kas.filter(
        (m) => !isLinkedMutasiForPayment(m, id),
      );
      if (targetPay) {
        next.bon = applyBonPaymentDelta(
          next.bon,
          targetPay.ID_BON,
          -(Number(targetPay.NOMINAL_BAYAR) || 0),
        );
      }
    } else if (sheet === "BON") {
      cascadeDeleteBons(next, new Set([id]));
    } else if (sheet === "DATA_NOMOR") {
      next.data_nomor = next.data_nomor.filter((n) => n.ID_NOMOR !== id);
    }
  } else if (action === "update_transaksi") {
    const feeCash = Number(payload.fee_cash) || 0;
    const feeSaldo = Number(payload.fee_saldo) || 0;
    const totalFee = feeCash + feeSaldo;
    const isBon = payload.status_bayar === "BON";
    const oldTrx = next.transaksi.find(
      (t) => t.ID_TRANSAKSI === payload.id_transaksi,
    );
    const linkedBon = next.bon.find(
      (b) =>
        b.ID_TRANSAKSI === payload.id_transaksi ||
        (oldTrx?.ID_BON && b.ID_BON === oldTrx.ID_BON),
    );
    const bonId = isBon
      ? oldTrx?.ID_BON ||
        linkedBon?.ID_BON ||
        `BON-${String(payload.id_transaksi || "").replace("TRX-", "")}`
      : "";

    next.transaksi = next.transaksi.map((t) => {
      if (t.ID_TRANSAKSI !== payload.id_transaksi) return t;
      return {
        ...t,
        TIMESTAMP: payload.timestamp ?? t.TIMESTAMP,
        NAMA_LAYANAN: payload.nama_layanan ?? t.NAMA_LAYANAN,
        NAMA_SUMBER: payload.nama_sumber ?? t.NAMA_SUMBER,
        NAMA_PELANGGAN: payload.nama_pelanggan || "Umum",
        NOMOR_TUJUAN: payload.nomor_tujuan ?? "",
        NOMINAL_PRODUK: Number(payload.nominal_produk) || 0,
        ARAH_MUTASI: payload.arah_mutasi ?? t.ARAH_MUTASI,
        MUTASI_CASH: Number(payload.mutasi_cash) || 0,
        MUTASI_SALDO: Number(payload.mutasi_saldo) || 0,
        FEE_CASH: feeCash,
        FEE_SALDO: feeSaldo,
        TOTAL_FEE: totalFee,
        STATUS_BAYAR: payload.status_bayar,
        ID_BON: bonId,
        CATATAN: payload.catatan ?? "",
      };
    });

    if (isBon) {
      const tagihan =
        Number(payload.nominal_tagihan) ||
        Number(payload.nominal_produk) + feeCash;
      if (linkedBon) {
        next.bon = next.bon.map((b) => {
          if (b.ID_BON !== linkedBon.ID_BON) return b;
          const dibayar = Number(b.TOTAL_DIBAYAR) || 0;
          const sisa = Math.max(0, tagihan - dibayar);
          return {
            ...b,
            NAMA_PELANGGAN: payload.nama_pelanggan || b.NAMA_PELANGGAN,
            NOMOR_TELEPON: payload.nomor_tujuan ?? b.NOMOR_TELEPON,
            TANGGAL_BON: toDateKey(payload.timestamp) || b.TANGGAL_BON,
            JATUH_TEMPO: payload.jatuh_tempo ?? b.JATUH_TEMPO,
            NOMINAL_TAGIHAN: tagihan,
            SISA_TAGIHAN: sisa,
            STATUS_BON:
              sisa === 0 ? "LUNAS" : dibayar > 0 ? "SEBAGIAN" : "BELUM_LUNAS",
            CATATAN: payload.catatan ?? b.CATATAN,
          };
        });
      } else {
        next.bon.unshift({
          ID_BON: bonId,
          NAMA_PELANGGAN: payload.nama_pelanggan || "Pelanggan",
          NOMOR_TELEPON: payload.nomor_tujuan || "",
          ID_TRANSAKSI: payload.id_transaksi,
          TANGGAL_BON: toDateKey(payload.timestamp),
          JATUH_TEMPO: payload.jatuh_tempo || "",
          NOMINAL_TAGIHAN: tagihan,
          TOTAL_DIBAYAR: 0,
          SISA_TAGIHAN: tagihan,
          STATUS_BON: "BELUM_LUNAS",
          CATATAN: payload.catatan || "",
          DIHAPUS: "TIDAK",
        });
      }
    } else if (linkedBon) {
      cascadeDeleteBons(next, new Set([linkedBon.ID_BON]));
    }
  } else if (action === "update_mutasi") {
    const newNominal = Number(payload.nominal_mutasi) || 0;
    const oldMut = next.mutasi_kas.find(
      (m) => m.ID_MUTASI === payload.id_mutasi,
    );
    next.mutasi_kas = next.mutasi_kas.map((m) => {
      if (m.ID_MUTASI !== payload.id_mutasi) return m;
      return {
        ...m,
        TIMESTAMP: payload.timestamp ?? m.TIMESTAMP,
        JENIS_ASET: payload.jenis_aset ?? m.JENIS_ASET,
        KATEGORI_MUTASI: payload.kategori_mutasi ?? m.KATEGORI_MUTASI,
        NOMINAL_MUTASI: newNominal,
        KETERANGAN: payload.keterangan ?? "",
      };
    });
    if (oldMut?.KATEGORI_MUTASI === "PEMBAYARAN_BON") {
      const linkedPay = next.pembayaran_bon.find((p) =>
        isLinkedMutasiForPayment(oldMut, p.ID_PEMBAYARAN),
      );
      if (linkedPay) {
        const oldBayar = Number(linkedPay.NOMINAL_BAYAR) || 0;
        next.pembayaran_bon = next.pembayaran_bon.map((p) =>
          p.ID_PEMBAYARAN === linkedPay.ID_PEMBAYARAN
            ? {
                ...p,
                TIMESTAMP: payload.timestamp ?? p.TIMESTAMP,
                NOMINAL_BAYAR: Math.max(0, newNominal),
                METODE_BAYAR: payload.jenis_aset === "SALDO" ? "SALDO" : "CASH",
                CATATAN: payload.keterangan ?? p.CATATAN,
              }
            : p,
        );
        next.bon = applyBonPaymentDelta(
          next.bon,
          linkedPay.ID_BON,
          Math.max(0, newNominal) - oldBayar,
        );
      }
    }
  } else if (action === "update_bon") {
    const tagihan = Math.max(0, Number(payload.nominal_tagihan) || 0);
    next.bon = next.bon.map((b) => {
      if (b.ID_BON !== payload.id_bon) return b;
      const dibayar = Number(b.TOTAL_DIBAYAR) || 0;
      const sisa = Math.max(0, tagihan - dibayar);
      return {
        ...b,
        NAMA_PELANGGAN: payload.nama_pelanggan ?? b.NAMA_PELANGGAN,
        NOMOR_TELEPON: payload.nomor_telepon ?? "",
        TANGGAL_BON: payload.tanggal_bon ?? b.TANGGAL_BON,
        JATUH_TEMPO: payload.jatuh_tempo ?? "",
        NOMINAL_TAGIHAN: tagihan,
        SISA_TAGIHAN: sisa,
        STATUS_BON:
          sisa === 0 ? "LUNAS" : dibayar > 0 ? "SEBAGIAN" : "BELUM_LUNAS",
        CATATAN: payload.catatan ?? "",
      };
    });
  } else if (action === "update_pay_bon") {
    const newBayar = Math.max(0, Number(payload.nominal_bayar) || 0);
    const metode = payload.metode_bayar === "SALDO" ? "SALDO" : "CASH";
    const oldPay = next.pembayaran_bon.find(
      (p) => p.ID_PEMBAYARAN === payload.id_pembayaran,
    );
    const oldBayar = Number(oldPay?.NOMINAL_BAYAR) || 0;

    next.pembayaran_bon = next.pembayaran_bon.map((p) => {
      if (p.ID_PEMBAYARAN !== payload.id_pembayaran) return p;
      return {
        ...p,
        TIMESTAMP: payload.timestamp ?? p.TIMESTAMP,
        NOMINAL_BAYAR: newBayar,
        METODE_BAYAR: metode,
        CATATAN: payload.catatan ?? "",
      };
    });

    next.mutasi_kas = next.mutasi_kas.map((m) => {
      if (!isLinkedMutasiForPayment(m, payload.id_pembayaran)) return m;
      return {
        ...m,
        TIMESTAMP: payload.timestamp ?? m.TIMESTAMP,
        JENIS_ASET: metode,
        NOMINAL_MUTASI: newBayar,
      };
    });

    if (oldPay) {
      next.bon = applyBonPaymentDelta(
        next.bon,
        oldPay.ID_BON,
        newBayar - oldBayar,
      );
    }
  } else if (action === "bulk_soft_delete") {
    const { sheet, ids = [], all = false } = payload || {};
    const idSet = new Set(ids);
    if (sheet === "BON") {
      const targetBonIds = all ? new Set(next.bon.map((b) => b.ID_BON)) : idSet;
      cascadeDeleteBons(next, targetBonIds);
    } else if (sheet === "TRANSAKSI") {
      const removedTrx = all
        ? next.transaksi
        : next.transaksi.filter((t) => idSet.has(t.ID_TRANSAKSI));
      const linkedBonIds = new Set(
        removedTrx.map((t) => t.ID_BON).filter(Boolean),
      );
      for (const b of next.bon) {
        if (all || idSet.has(b.ID_TRANSAKSI)) linkedBonIds.add(b.ID_BON);
      }
      next.transaksi = all
        ? []
        : next.transaksi.filter((t) => !idSet.has(t.ID_TRANSAKSI));
      cascadeDeleteBons(next, linkedBonIds);
    } else if (sheet === "MUTASI_KAS") {
      next.mutasi_kas = all
        ? []
        : next.mutasi_kas.filter((m) => !idSet.has(m.ID_MUTASI));
    } else if (sheet === "DATA_NOMOR") {
      next.data_nomor = all
        ? []
        : next.data_nomor.filter((n) => !idSet.has(n.ID_NOMOR));
    }
  } else if (action === "reset_all_data") {
    next.transaksi = [];
    next.bon = [];
    next.pembayaran_bon = [];
    if (payload?.keepPengeluaranKas) {
      next.mutasi_kas = next.mutasi_kas.filter(
        (m) =>
          Number(m.NOMINAL_MUTASI) < 0 ||
          String(m.KATEGORI_MUTASI || "").toUpperCase() ===
            "PENGELUARAN_STARTUP",
      );
    } else {
      next.mutasi_kas = [];
    }
    if (payload?.includeNomor) {
      next.data_nomor = [];
    }
  } else if (action === "purge_all_bon") {
    next.bon = [];
    next.pembayaran_bon = [];
    next.mutasi_kas = next.mutasi_kas.filter((m) => !isBonMutasiKas(m));
    next.transaksi = next.transaksi.filter((t) => !isBonTransaksi(t));
  }

  next.ringkasan = recomputeLocalRingkasan(next);
  return next;
}
