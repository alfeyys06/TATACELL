import Dexie from "dexie";
import { createEmptySnapshot, EMPTY_RINGKASAN } from "../utils/schema.js";

export const localDb = new Dexie("TataCellLocalDB");

localDb.version(1).stores({
  cache: "key",
  syncQueue: "++id, action, createdAt, status",
});

const SNAPSHOT_KEY = "bootstrap";

export async function getCachedSnapshot() {
  const row = await localDb.cache.get(SNAPSHOT_KEY);
  return row?.data || createEmptySnapshot();
}

export async function saveCachedSnapshot(snapshot) {
  await localDb.cache.put({
    key: SNAPSHOT_KEY,
    data: snapshot,
    updatedAt: new Date().toISOString(),
  });
}

export async function clearLocalCache() {
  await localDb.cache.clear();
}

export async function getSyncQueueItems() {
  return localDb.syncQueue.orderBy("id").toArray();
}

export async function enqueueSyncItem(action, payload) {
  const id = await localDb.syncQueue.add({
    action,
    payload,
    createdAt: new Date().toISOString(),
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

// WHY: Recompute 8 KPIs locally during offline mutations so Dashboard numbers remain accurate before server sync returns.
export function recomputeLocalRingkasan(snapshot) {
  const transaksi = (snapshot.transaksi || []).filter(
    (t) => t.DIHAPUS !== "YA",
  );
  const mutasi = (snapshot.mutasi_kas || []).filter((m) => m.DIHAPUS !== "YA");
  const bon = (snapshot.bon || []).filter((b) => b.DIHAPUS !== "YA");

  let mutasiCash = 0;
  let mutasiSaldo = 0;
  for (const m of mutasi) {
    const val = Number(m.NOMINAL_MUTASI) || 0;
    if (m.JENIS_ASET === "CASH") mutasiCash += val;
    if (m.JENIS_ASET === "SALDO") mutasiSaldo += val;
  }

  let trxCash = 0;
  let trxSaldo = 0;
  let totalOmzet = 0;
  let totalFeeCash = 0;
  let totalFeeSaldo = 0;

  for (const t of transaksi) {
    trxCash += Number(t.MUTASI_CASH) || 0;
    trxSaldo += Number(t.MUTASI_SALDO) || 0;
    totalOmzet += Number(t.NOMINAL_PRODUK) || 0;
    totalFeeCash += Number(t.FEE_CASH) || 0;
    totalFeeSaldo += Number(t.FEE_SALDO) || 0;
  }

  let totalPiutang = 0;
  for (const b of bon) {
    totalPiutang += Number(b.SISA_TAGIHAN) || 0;
  }

  return {
    ...EMPTY_RINGKASAN,
    "SALDO CASH SAAT INI": mutasiCash + trxCash,
    "SALDO DIGITAL SAAT INI": mutasiSaldo + trxSaldo,
    "TOTAL OMZET NOMINAL": totalOmzet,
    "TOTAL FEE CASH": totalFeeCash,
    "TOTAL FEE SALDO": totalFeeSaldo,
    "TOTAL PENDAPATAN FEE": totalFeeCash + totalFeeSaldo,
    "TOTAL PIUTANG TERSISA": totalPiutang,
    "JUMLAH TRANSAKSI": transaksi.length,
  };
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
      ? `BON-${payload.id_transaksi.replace("TRX-", "")}`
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
      next.bon.unshift({
        ID_BON: bonId,
        NAMA_PELANGGAN: payload.nama_pelanggan,
        NOMOR_TELEPON: payload.nomor_tujuan || "",
        ID_TRANSAKSI: payload.id_transaksi,
        TANGGAL_BON: String(payload.timestamp || "").slice(0, 10),
        JATUH_TEMPO: payload.jatuh_tempo || "",
        NOMINAL_TAGIHAN: tagihan,
        TOTAL_DIBAYAR: 0,
        SISA_TAGIHAN: tagihan,
        STATUS_BON: "BELUM_LUNAS",
        CATATAN: payload.catatan || "",
        DIHAPUS: "TIDAK",
      });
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
    if (
      !next.pembayaran_bon.some((p) => p.ID_PEMBAYARAN === payRow.ID_PEMBAYARAN)
    ) {
      next.pembayaran_bon.unshift(payRow);
    }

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

    next.mutasi_kas.unshift({
      ID_MUTASI: `MTS-${payload.id_pembayaran}`,
      TIMESTAMP: payload.timestamp,
      JENIS_ASET: payload.metode_bayar === "SALDO" ? "SALDO" : "CASH",
      KATEGORI_MUTASI: "PEMBAYARAN_BON",
      NOMINAL_MUTASI: bayar,
      KETERANGAN: `Bayar Bon ${payload.id_bon}`,
      REFERENSI_ID: payload.id_pembayaran,
      DIHAPUS: "TIDAK",
    });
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
      next.transaksi = next.transaksi.filter((t) => t.ID_TRANSAKSI !== id);
    } else if (sheet === "MUTASI_KAS") {
      next.mutasi_kas = next.mutasi_kas.filter((m) => m.ID_MUTASI !== id);
    } else if (sheet === "BON") {
      next.bon = next.bon.filter((b) => b.ID_BON !== id);
    } else if (sheet === "DATA_NOMOR") {
      next.data_nomor = next.data_nomor.filter((n) => n.ID_NOMOR !== id);
    }
  } else if (action === "bulk_soft_delete") {
    const { sheet, ids = [], all = false } = payload || {};
    const idSet = new Set(ids);
    if (sheet === "BON") {
      next.bon = all ? [] : next.bon.filter((b) => !idSet.has(b.ID_BON));
    } else if (sheet === "TRANSAKSI") {
      next.transaksi = all
        ? []
        : next.transaksi.filter((t) => !idSet.has(t.ID_TRANSAKSI));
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
    next.mutasi_kas = [];
    next.bon = [];
    next.pembayaran_bon = [];
    if (payload?.includeNomor) {
      next.data_nomor = [];
    }
  }

  next.ringkasan = recomputeLocalRingkasan(next);
  return next;
}
