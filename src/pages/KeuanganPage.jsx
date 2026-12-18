import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Pencil,
  ReceiptText,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmModal } from "../components/ConfirmModal.jsx";
import { DateRangeFilter } from "../components/DateRangeFilter.jsx";
import { GlassCard } from "../components/GlassCard.jsx";
import { Modal } from "../components/Modal.jsx";
import { PayBonEditModal } from "../components/PayBonEditModal.jsx";
import { useApp } from "../context/appContextObj.js";
import {
  computeDailyClosingBalances,
  formatRupiah,
  toSafeNumber,
} from "../utils/format.js";
import {
  buildLocalTimestamp,
  extractMonthKeys,
  extractTime,
  extractTimeHHMM,
  formatDateHeaderID,
  formatDateTime,
  formatMonthLabelID,
  getDateRangeBounds,
  getTodayDateKey,
  isDateKeyInRange,
  matchesMonthFilter,
  toDateKey,
} from "../utils/dateUtils.js";
import { formatErrorForUser } from "../utils/errorMapper.js";
import {
  computeTransactionAccounting,
  getTransactionDelta,
} from "../utils/transactionMath.js";

function TransaksiEditForm({
  trx,
  linkedBon,
  layananList,
  onClose,
  onBusyChange,
}) {
  const { mutate } = useApp();
  const [tanggal, setTanggal] = useState(
    () => toDateKey(trx.TIMESTAMP) || getTodayDateKey(),
  );
  const [jam, setJam] = useState(() => extractTime(trx.TIMESTAMP));
  const [namaLayanan, setNamaLayanan] = useState(() => trx.NAMA_LAYANAN || "");
  const [nominalProduk, setNominalProduk] = useState(() =>
    String(Number(trx.NOMINAL_PRODUK) || 0),
  );
  const [mutasiCash, setMutasiCash] = useState(() =>
    String(Number(trx.MUTASI_CASH) || 0),
  );
  const [mutasiSaldo, setMutasiSaldo] = useState(() =>
    String(Number(trx.MUTASI_SALDO) || 0),
  );
  const [feeCash, setFeeCash] = useState(() =>
    String(Number(trx.FEE_CASH) || 0),
  );
  const [feeSaldo, setFeeSaldo] = useState(() =>
    String(Number(trx.FEE_SALDO) || 0),
  );
  const [statusBayar, setStatusBayar] = useState(() =>
    trx.STATUS_BAYAR === "BON" ? "BON" : "LUNAS",
  );
  const [nominalTagihan, setNominalTagihan] = useState(() =>
    String(
      Number(linkedBon?.NOMINAL_TAGIHAN) ||
        (Number(trx.NOMINAL_PRODUK) || 0) + (Number(trx.FEE_CASH) || 0),
    ),
  );
  const [jatuhTempo, setJatuhTempo] = useState(
    () => toDateKey(linkedBon?.JATUH_TEMPO) || "",
  );
  const [namaPelanggan, setNamaPelanggan] = useState(() =>
    trx.NAMA_PELANGGAN && trx.NAMA_PELANGGAN !== "Umum"
      ? trx.NAMA_PELANGGAN
      : "",
  );
  const [nomorTujuan, setNomorTujuan] = useState(() => trx.NOMOR_TUJUAN || "");
  const [catatan, setCatatan] = useState(() => trx.CATATAN || "");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [canceling, setCanceling] = useState(false);

  const origDelta = getTransactionDelta(trx);
  const restoreCash = -origDelta.deltaCash;
  const restoreSaldo = -origDelta.deltaSaldo;

  const editPreview = computeTransactionAccounting({
    nominalProduk,
    arahMutasi: "CUSTOM",
    hasFee: toSafeNumber(feeCash) > 0 || toSafeNumber(feeSaldo) > 0,
    feeMode: "BOTH",
    feeCashInput: feeCash,
    feeSaldoInput: feeSaldo,
    customCash: mutasiCash,
    customSaldo: mutasiSaldo,
    statusBayar,
  });

  const formatSignedRestore = (val) =>
    `${val > 0 ? "+" : ""}${formatRupiah(val)}`;

  const handleConfirmCancelTrx = async () => {
    if (canceling || submitting) return;
    setCanceling(true);
    onBusyChange?.(true);
    setError("");
    try {
      await mutate(
        "soft_delete",
        { sheet: "TRANSAKSI", id: trx.ID_TRANSAKSI },
        "Transaksi dibatalkan & saldo berhasil dipulihkan.",
      );
      onClose();
    } catch (err) {
      setError(formatErrorForUser(err));
    } finally {
      setCanceling(false);
      onBusyChange?.(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || canceling) return;
    const numProduk = Number(nominalProduk);
    const numMutCash = Number(mutasiCash);
    const numMutSaldo = Number(mutasiSaldo);
    const numFeeCash = Number(feeCash);
    const numFeeSaldo = Number(feeSaldo);
    const numTagihan =
      nominalTagihan !== ""
        ? Number(nominalTagihan)
        : editPreview.suggestedTagihan;

    if (!tanggal) return setError("Tanggal wajib diisi.");
    if (!namaLayanan.trim()) return setError("Jenis layanan wajib dipilih.");
    if (!Number.isFinite(numProduk) || numProduk <= 0) {
      return setError("Nominal produk harus lebih dari 0.");
    }
    if (!Number.isFinite(numMutCash) || !Number.isFinite(numMutSaldo)) {
      return setError("Mutasi cash dan saldo harus berupa angka valid.");
    }
    if (!Number.isFinite(numFeeCash) || numFeeCash < 0) {
      return setError("Fee cash tidak boleh negatif.");
    }
    if (!Number.isFinite(numFeeSaldo) || numFeeSaldo < 0) {
      return setError("Fee saldo tidak boleh negatif.");
    }
    if (statusBayar === "BON") {
      if (!namaPelanggan.trim()) {
        return setError("Nama pelanggan wajib diisi untuk transaksi BON.");
      }
      if (!Number.isFinite(numTagihan) || numTagihan <= 0) {
        return setError("Nominal tagihan BON harus lebih dari 0.");
      }
    }

    setSubmitting(true);
    onBusyChange?.(true);
    setError("");
    try {
      await mutate(
        "update_transaksi",
        {
          id_transaksi: trx.ID_TRANSAKSI,
          timestamp: buildLocalTimestamp(tanggal, jam || "00:00:00"),
          nama_layanan: namaLayanan,
          nama_sumber: trx.NAMA_SUMBER ?? "",
          nama_pelanggan: namaPelanggan.trim() || "Umum",
          nomor_tujuan: nomorTujuan.trim(),
          nominal_produk: editPreview.nominalProduk,
          arah_mutasi: trx.ARAH_MUTASI || "KELUAR_SALDO",
          mutasi_cash: editPreview.mutasiCash,
          mutasi_saldo: editPreview.mutasiSaldo,
          fee_cash: editPreview.feeCash,
          fee_saldo: editPreview.feeSaldo,
          status_bayar: statusBayar,
          nominal_tagihan: statusBayar === "BON" ? numTagihan : 0,
          jatuh_tempo: statusBayar === "BON" ? jatuhTempo : "",
          catatan: catatan.trim(),
        },
        "Transaksi berhasil diperbarui.",
      );
      onClose();
    } catch (err) {
      setError(formatErrorForUser(err));
    } finally {
      setSubmitting(false);
      onBusyChange?.(false);
    }
  };

  const serviceOptions = layananList.some((l) => l.NAMA_NILAI === namaLayanan)
    ? layananList
    : [{ KODE: "CURRENT", NAMA_NILAI: namaLayanan }, ...layananList];

  return (
    <div className="p-4 sm:p-5 max-h-[88vh] overflow-y-auto">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h2
            id="edit-trx-title"
            className="text-sm sm:text-base font-bold text-slate-800"
          >
            Edit Transaksi
          </h2>
          <p className="text-[10px] font-mono text-slate-400">
            {trx.ID_TRANSAKSI}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting || canceling}
          aria-label="Tutup modal"
          className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {confirmCancel ? (
        <div className="space-y-3 animate-fade-in-up">
          <div className="rounded-xl border border-rose-200 bg-rose-50/75 p-3.5 space-y-2.5 text-xs text-rose-950">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p className="font-bold text-slate-900">
                  Batalkan &amp; Hapus Transaksi Ini?
                </p>
                <p className="text-slate-700 leading-relaxed">
                  Transaksi ini akan dihapus bersih dari Riwayat agar pembukuan
                  tidak membingungkan.
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-white clay-soft border border-rose-200/80 p-2.5 space-y-1 font-mono tabular-nums text-[11px]">
              <p className="font-sans text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Pratinjau Pemulihan Saldo:
              </p>
              <p className="text-slate-800">
                Cash kembali:{" "}
                <strong
                  className={
                    restoreCash >= 0 ? "text-emerald-700" : "text-rose-700"
                  }
                >
                  {formatSignedRestore(restoreCash)}
                </strong>
              </p>
              <p className="text-slate-800">
                Saldo Digital kembali:{" "}
                <strong
                  className={
                    restoreSaldo >= 0 ? "text-emerald-700" : "text-rose-700"
                  }
                >
                  {formatSignedRestore(restoreSaldo)}
                </strong>
              </p>
              {trx.STATUS_BAYAR === "BON" && (
                <p className="font-sans text-[11px] font-semibold text-amber-800 pt-0.5">
                  Tagihan BON terkait juga ikut dibatalkan.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmCancel(false)}
              disabled={canceling}
              className="btn-secondary"
            >
              Tidak, Kembali
            </button>
            <button
              type="button"
              onClick={handleConfirmCancelTrx}
              disabled={canceling}
              className="btn-danger"
            >
              {canceling ? "Memproses..." : "Iya, Batalkan & Pulihkan Saldo"}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="etrx-tgl"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Tanggal
              </label>
              <input
                id="etrx-tgl"
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="glass-input"
              />
            </div>
            <div>
              <label
                htmlFor="etrx-jam"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Jam
              </label>
              <input
                id="etrx-jam"
                type="time"
                step="1"
                value={jam}
                onChange={(e) => setJam(e.target.value)}
                className="glass-input font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="etrx-layanan"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Jenis Layanan
              </label>
              <select
                id="etrx-layanan"
                value={namaLayanan}
                onChange={(e) => setNamaLayanan(e.target.value)}
                className="glass-input"
              >
                {serviceOptions.map((l) => (
                  <option key={l.KODE} value={l.NAMA_NILAI}>
                    {l.NAMA_NILAI}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="etrx-nominal"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Nominal Produk
              </label>
              <input
                id="etrx-nominal"
                type="number"
                min="0"
                value={nominalProduk}
                onChange={(e) => setNominalProduk(e.target.value)}
                className="glass-input font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="etrx-mcash"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Mutasi Cash Pokok
              </label>
              <input
                id="etrx-mcash"
                type="number"
                disabled={statusBayar === "BON"}
                value={statusBayar === "BON" ? "0" : mutasiCash}
                onChange={(e) => setMutasiCash(e.target.value)}
                className="glass-input font-mono tabular-nums disabled:opacity-60"
              />
            </div>
            <div>
              <label
                htmlFor="etrx-msaldo"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Mutasi Saldo
              </label>
              <input
                id="etrx-msaldo"
                type="number"
                value={mutasiSaldo}
                onChange={(e) => setMutasiSaldo(e.target.value)}
                className="glass-input font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="etrx-fcash"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Fee Cash
              </label>
              <input
                id="etrx-fcash"
                type="number"
                min="0"
                disabled={statusBayar === "BON"}
                value={statusBayar === "BON" ? "0" : feeCash}
                onChange={(e) => setFeeCash(e.target.value)}
                className="glass-input font-mono tabular-nums disabled:opacity-60"
              />
            </div>
            <div>
              <label
                htmlFor="etrx-fsaldo"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Fee Saldo
              </label>
              <input
                id="etrx-fsaldo"
                type="number"
                min="0"
                disabled={statusBayar === "BON"}
                value={statusBayar === "BON" ? "0" : feeSaldo}
                onChange={(e) => setFeeSaldo(e.target.value)}
                className="glass-input font-mono tabular-nums disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold text-slate-600 mb-1">
              Status Pembayaran
            </p>
            <div className="grid grid-cols-2 gap-2">
              {["LUNAS", "BON"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusBayar(st)}
                  className={`h-9 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                    statusBayar === st
                      ? st === "LUNAS"
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-amber-500 text-white border-amber-500"
                      : "bg-white clay-soft text-slate-700 border-violet-200/80"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {statusBayar === "BON" && (
            <div className="space-y-2 p-2.5 rounded-xl bg-amber-50/75 border border-amber-200">
              <p className="text-[10px] font-semibold text-amber-900 leading-snug">
                Status BON: Mutasi Cash &amp; Fee pada baris TRANSAKSI otomatis
                Rp 0 agar tidak menambah kas fiktif sebelum bon dilunasi.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="etrx-tagihan"
                    className="block text-[11px] font-semibold text-amber-900 mb-1"
                  >
                    Tagihan Bon
                  </label>
                  <input
                    id="etrx-tagihan"
                    type="number"
                    min="1"
                    value={nominalTagihan}
                    onChange={(e) => setNominalTagihan(e.target.value)}
                    className="glass-input font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="etrx-tempo"
                    className="block text-[11px] font-semibold text-amber-900 mb-1"
                  >
                    Jatuh Tempo
                  </label>
                  <input
                    id="etrx-tempo"
                    type="date"
                    value={jatuhTempo}
                    onChange={(e) => setJatuhTempo(e.target.value)}
                    className="glass-input"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="rounded-lg bg-violet-50/70 border border-violet-200/70 px-2.5 py-1.5 text-[10px] font-mono tabular-nums flex flex-wrap items-center justify-between gap-1">
            <span className="font-sans font-semibold text-slate-600">
              Dampak Saldo Akhir:
            </span>
            <span className="font-bold text-slate-800">
              Cash {editPreview.deltaCash > 0 ? "+" : ""}
              {formatRupiah(editPreview.deltaCash)} • Saldo{" "}
              {editPreview.deltaSaldo > 0 ? "+" : ""}
              {formatRupiah(editPreview.deltaSaldo)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="etrx-pelanggan"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Nama Pelanggan {statusBayar === "BON" ? "*" : ""}
              </label>
              <input
                id="etrx-pelanggan"
                type="text"
                value={namaPelanggan}
                onChange={(e) => setNamaPelanggan(e.target.value)}
                placeholder="Umum / Nama"
                className="glass-input"
              />
            </div>
            <div>
              <label
                htmlFor="etrx-nomor"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Nomor Tujuan
              </label>
              <input
                id="etrx-nomor"
                type="text"
                value={nomorTujuan}
                onChange={(e) => setNomorTujuan(e.target.value)}
                placeholder="08xx / ID PLN"
                className="glass-input font-mono tabular-nums"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="etrx-catatan"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Catatan
            </label>
            <input
              id="etrx-catatan"
              type="text"
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Keterangan transaksi"
              className="glass-input"
            />
          </div>

          {error && (
            <p className="text-xs text-rose-600 font-medium">{error}</p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="btn-secondary"
            >
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? "Menyimpan..." : "Simpan Perubahan"}
            </button>
          </div>

          <div className="border-t border-rose-100 pt-3 mt-4 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-rose-700">
              Transaksi Salah / Tidak Jadi?
            </span>
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              disabled={submitting}
              className="btn-secondary h-8 px-2.5 text-[11px] text-rose-700 border-rose-200 hover:bg-rose-50 shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Batalkan &amp; Hapus Transaksi
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function KeuanganPage() {
  const {
    snapshot,
    layananList,
    isLoading,
    pendingIds,
    isFullArchiveLoaded,
    isLoadingArchive,
    loadFullArchive,
    setActiveTab,
    mutate,
    addToast,
  } = useApp();

  const [datePreset, setDatePreset] = useState("ALL");
  const [selectedMonth, setSelectedMonth] = useState("ALL");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedReceiptId, setCopiedReceiptId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [editTrxTarget, setEditTrxTarget] = useState(null);
  const [editTrxBusy, setEditTrxBusy] = useState(false);
  const [editPayTarget, setEditPayTarget] = useState(null);

  const activeTrx = useMemo(
    () => (snapshot.transaksi || []).filter((t) => t.DIHAPUS !== "YA"),
    [snapshot.transaksi],
  );

  const bonMap = useMemo(() => {
    const map = new Map();
    for (const b of snapshot.bon || []) {
      if (b.DIHAPUS === "YA") continue;
      map.set(b.ID_BON, b);
    }
    return map;
  }, [snapshot.bon]);

  const activePayBonItems = useMemo(() => {
    const items = [];
    const seenIds = new Set();

    for (const p of snapshot.pembayaran_bon || []) {
      if (p.DIHAPUS === "YA") continue;
      seenIds.add(p.ID_PEMBAYARAN);
      const bon = bonMap.get(p.ID_BON);
      const nominal = Number(p.NOMINAL_BAYAR) || 0;
      const metode = p.METODE_BAYAR === "SALDO" ? "SALDO" : "CASH";
      items.push({
        kind: "PAY_BON",
        key: `PAY-${p.ID_PEMBAYARAN}`,
        TIMESTAMP: p.TIMESTAMP,
        customerName: bon?.NAMA_PELANGGAN || "",
        ID_BON: p.ID_BON,
        ID_PEMBAYARAN: p.ID_PEMBAYARAN,
        NOMINAL_BAYAR: nominal,
        METODE_BAYAR: metode,
        CATATAN: p.CATATAN || "",
        rawPayment: p,
      });
    }

    // Fallback for any PEMBAYARAN_BON mutasi_kas rows without a matching pembayaran_bon entry
    for (const m of snapshot.mutasi_kas || []) {
      if (m.DIHAPUS === "YA" || m.KATEGORI_MUTASI !== "PEMBAYARAN_BON")
        continue;
      const linkedByRef = m.REFERENSI_ID && seenIds.has(m.REFERENSI_ID);
      const linkedById = Array.from(seenIds).some(
        (pid) => m.ID_MUTASI === `MTS-${pid}`,
      );
      if (linkedByRef || linkedById) continue;
      const nominal = Number(m.NOMINAL_MUTASI) || 0;
      const metode = m.JENIS_ASET === "SALDO" ? "SALDO" : "CASH";
      items.push({
        kind: "PAY_BON",
        key: `MTS-${m.ID_MUTASI}`,
        TIMESTAMP: m.TIMESTAMP,
        customerName: "",
        ID_BON: m.REFERENSI_ID || "",
        ID_MUTASI: m.ID_MUTASI,
        NOMINAL_BAYAR: nominal,
        METODE_BAYAR: metode,
        CATATAN: m.KETERANGAN || "",
        isOrphanMutasi: true,
        rawPayment: { ...m, isOrphanMutasi: true },
      });
    }

    return items;
  }, [snapshot.pembayaran_bon, snapshot.mutasi_kas, bonMap]);

  const availableMonths = useMemo(
    () => extractMonthKeys([...activeTrx, ...activePayBonItems]),
    [activeTrx, activePayBonItems],
  );

  const dateBounds = useMemo(
    () => getDateRangeBounds(datePreset, customFrom, customTo),
    [datePreset, customFrom, customTo],
  );

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = [];

    for (const t of activeTrx) {
      if (!matchesMonthFilter(t.TIMESTAMP, selectedMonth)) {
        continue;
      }
      if (
        datePreset !== "ALL" &&
        !isDateKeyInRange(toDateKey(t.TIMESTAMP), dateBounds)
      ) {
        continue;
      }
      if (q) {
        const match =
          String(t.NAMA_LAYANAN || "")
            .toLowerCase()
            .includes(q) ||
          String(t.NAMA_PELANGGAN || "")
            .toLowerCase()
            .includes(q) ||
          String(t.CATATAN || "")
            .toLowerCase()
            .includes(q) ||
          String(t.NOMOR_TUJUAN || "")
            .toLowerCase()
            .includes(q);
        if (!match) continue;
      }
      list.push({
        kind: "TRX",
        key: `TRX-${t.ID_TRANSAKSI}`,
        TIMESTAMP: t.TIMESTAMP,
        trx: t,
      });
    }

    for (const p of activePayBonItems) {
      if (!matchesMonthFilter(p.TIMESTAMP, selectedMonth)) {
        continue;
      }
      if (
        datePreset !== "ALL" &&
        !isDateKeyInRange(toDateKey(p.TIMESTAMP), dateBounds)
      ) {
        continue;
      }
      if (q) {
        const match =
          "bayar bon pelunasan".includes(q) ||
          p.customerName.toLowerCase().includes(q) ||
          String(p.ID_BON || "")
            .toLowerCase()
            .includes(q) ||
          p.CATATAN.toLowerCase().includes(q);
        if (!match) continue;
      }
      list.push(p);
    }

    return list.sort((a, b) =>
      String(b.TIMESTAMP || "").localeCompare(String(a.TIMESTAMP || "")),
    );
  }, [
    activeTrx,
    activePayBonItems,
    selectedMonth,
    datePreset,
    dateBounds,
    searchQuery,
  ]);

  const subtotal = useMemo(() => {
    let count = 0;
    let omzet = 0;
    let fee = 0;
    for (const item of filteredEntries) {
      if (item.kind !== "TRX") continue;
      count++;
      omzet += toSafeNumber(item.trx.NOMINAL_PRODUK);
      fee += getTransactionDelta(item.trx).totalFee;
    }
    return { count, omzet, fee };
  }, [filteredEntries]);

  // WHY: Anchor closing balances backward from official ringkasan across ALL active sheets so BAYAR BON-only dates never fall back to 0.
  const closingBalanceByDate = useMemo(
    () =>
      computeDailyClosingBalances({
        transaksi: activeTrx,
        mutasi_kas: snapshot.mutasi_kas || [],
        pembayaran_bon: snapshot.pembayaran_bon || [],
        ringkasan: snapshot.ringkasan || {},
      }),
    [
      activeTrx,
      snapshot.mutasi_kas,
      snapshot.pembayaran_bon,
      snapshot.ringkasan,
    ],
  );

  // WHY: Group both TRANSAKSI and BAYAR BON chronologically per date while computing daily net Cash/Saldo/Fee.
  const groupedByDate = useMemo(() => {
    const groups = new Map();
    for (const entry of filteredEntries) {
      const dateKey = toDateKey(entry.TIMESTAMP) || "LAINNYA";
      if (!groups.has(dateKey)) {
        const closing = closingBalanceByDate.get(dateKey) || {
          cashAkhir: 0,
          saldoAkhir: 0,
        };
        groups.set(dateKey, {
          dateKey,
          items: [],
          totalFee: 0,
          netCash: 0,
          netSaldo: 0,
          cashAkhir: closing.cashAkhir,
          saldoAkhir: closing.saldoAkhir,
        });
      }
      const g = groups.get(dateKey);
      g.items.push(entry);
      if (entry.kind === "TRX") {
        const d = getTransactionDelta(entry.trx);
        g.totalFee += d.totalFee;
        g.netCash += d.deltaCash;
        g.netSaldo += d.deltaSaldo;
      } else {
        if (entry.METODE_BAYAR === "SALDO") g.netSaldo += entry.NOMINAL_BAYAR;
        else g.netCash += entry.NOMINAL_BAYAR;
      }
    }
    return Array.from(groups.values()).sort((a, b) => {
      if (a.dateKey === "LAINNYA") return 1;
      if (b.dateKey === "LAINNYA") return -1;
      return b.dateKey.localeCompare(a.dateKey);
    });
  }, [filteredEntries, closingBalanceByDate]);

  const handleCopyReceipt = async (t) => {
    const lines = [
      "*STRUK TATA CELL*",
      `Tanggal : ${formatDateTime(t.TIMESTAMP)}`,
      `Layanan : ${t.NAMA_LAYANAN}`,
      t.NOMOR_TUJUAN ? `Nomor   : ${t.NOMOR_TUJUAN}` : null,
      `Nominal : ${formatRupiah(t.NOMINAL_PRODUK)}`,
      `Total   : ${formatRupiah((Number(t.NOMINAL_PRODUK) || 0) + (Number(t.FEE_CASH) || 0))}`,
      `Status  : ${t.STATUS_BAYAR}`,
      "Terima kasih telah bertransaksi!",
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedReceiptId(t.ID_TRANSAKSI);
      setTimeout(
        () =>
          setCopiedReceiptId((prev) => (prev === t.ID_TRANSAKSI ? "" : prev)),
        2000,
      );
      addToast("success", "Struk singkat disalin, siap tempel ke WhatsApp.");
    } catch {
      addToast("error", "Gagal menyalin struk ke clipboard.");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.kind === "PAY_BON") {
        if (deleteTarget.isOrphanMutasi) {
          await mutate(
            "soft_delete",
            { sheet: "MUTASI_KAS", id: deleteTarget.ID_MUTASI },
            "Catatan pembayaran bon dihapus.",
          );
        } else {
          await mutate(
            "soft_delete",
            { sheet: "PEMBAYARAN_BON", id: deleteTarget.ID_PEMBAYARAN },
            "Pembayaran bon dibatalkan & saldo dikembalikan.",
          );
        }
      } else {
        await mutate(
          "soft_delete",
          { sheet: "TRANSAKSI", id: deleteTarget.trx.ID_TRANSAKSI },
          "Transaksi dihapus.",
        );
      }
      setDeleteTarget(null);
    } catch {
      // Handled by AppContext
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-800">
          Riwayat Transaksi
        </h1>
        <p className="text-[11px] sm:text-xs text-slate-500">
          Rekap transaksi, arus kas harian, dan posisi saldo akhir hari.
        </p>
      </div>

      {/* Filter & Summary Strip */}
      <GlassCard padding="p-3 sm:p-4" className="space-y-2">
        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari layanan, pelanggan, nomor, atau catatan..."
            aria-label="Cari riwayat transaksi"
            className="glass-input pl-9"
          />
        </div>

        <DateRangeFilter
          preset={datePreset}
          customFrom={customFrom}
          customTo={customTo}
          onPresetChange={setDatePreset}
          onFromChange={setCustomFrom}
          onToChange={setCustomTo}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              aria-label="Filter bulan"
              className="glass-input h-8 py-1 text-xs w-auto min-w-[155px]"
            >
              <option value="ALL">Semua Bulan</option>
              {availableMonths.map((mk) => (
                <option key={mk} value={mk}>
                  {formatMonthLabelID(mk)}
                </option>
              ))}
            </select>
            {!isFullArchiveLoaded && activeTrx.length >= 450 && (
              <span className="text-[10px] text-amber-700 font-medium hidden sm:inline">
                Maks. 500 trx terbaru
              </span>
            )}
          </div>

          {isFullArchiveLoaded ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              Arsip Penuh Dimuat
            </span>
          ) : (
            <button
              type="button"
              disabled={isLoadingArchive}
              onClick={() => loadFullArchive()}
              className="btn-secondary h-8 px-2.5 text-[11px] shrink-0"
            >
              <Archive
                className="w-3.5 h-3.5 text-violet-600"
                aria-hidden="true"
              />
              <span>
                {isLoadingArchive ? "Memuat Arsip..." : "Muat Semua Arsip"}
              </span>
            </button>
          )}
        </div>

        <div className="pt-2 border-t border-violet-100/80 grid grid-cols-3 gap-2 text-[11px] sm:text-xs">
          <div>
            <span className="text-slate-500 block">Transaksi</span>
            {isLoading ? (
              <div className="skeleton h-4 w-14 mt-1" />
            ) : (
              <span className="font-bold font-mono tabular-nums text-slate-800">
                {subtotal.count} trx
              </span>
            )}
          </div>
          <div>
            <span className="text-slate-500 block">Total Omzet</span>
            {isLoading ? (
              <div className="skeleton h-4 w-20 mt-1" />
            ) : (
              <span className="font-bold font-mono tabular-nums text-violet-700">
                {formatRupiah(subtotal.omzet)}
              </span>
            )}
          </div>
          <div className="text-right">
            <span className="text-slate-500 block">Total Fee</span>
            {isLoading ? (
              <div className="skeleton h-4 w-16 mt-1 ml-auto" />
            ) : (
              <span className="font-bold font-mono tabular-nums text-emerald-700">
                +{formatRupiah(subtotal.fee)}
              </span>
            )}
          </div>
        </div>
      </GlassCard>

      {/* Date-Grouped Clean Responsive Tables */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2].map((idx) => (
            <GlassCard key={idx} className="space-y-2.5">
              <div className="flex justify-between items-center">
                <div className="skeleton h-4 w-36" />
                <div className="skeleton h-4 w-20" />
              </div>
              <div className="skeleton h-10 w-full" />
              <div className="skeleton h-10 w-full" />
            </GlassCard>
          ))}
        </div>
      ) : groupedByDate.length === 0 ? (
        <GlassCard className="text-center py-8 space-y-2.5">
          <p className="text-xs sm:text-sm text-slate-500">
            {searchQuery || datePreset !== "ALL"
              ? "Tidak ada transaksi yang cocok dengan filter."
              : "Belum ada transaksi yang tercatat."}
          </p>
          {!searchQuery && datePreset === "ALL" && (
            <button
              type="button"
              onClick={() => setActiveTab("transaksi")}
              className="btn-primary text-xs"
            >
              Catat Transaksi Pertama
            </button>
          )}
        </GlassCard>
      ) : (
        groupedByDate.map((group) => (
          <GlassCard
            key={group.dateKey}
            padding="p-0"
            className="overflow-hidden"
          >
            <div className="px-3 py-2 bg-violet-50/75 border-b border-violet-100/80 flex items-center justify-between gap-2 text-[11px] sm:text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-bold text-slate-800 truncate">
                  {formatDateHeaderID(group.dateKey)}
                </span>
                <span className="px-1.5 py-0.5 rounded-full bg-white clay-soft border border-violet-200/70 font-mono tabular-nums text-[10px] font-semibold text-slate-600 shrink-0">
                  {group.items.length} trx
                </span>
              </div>
              <span className="font-mono tabular-nums font-bold text-violet-700 shrink-0">
                Fee {formatRupiah(group.totalFee)}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-violet-100/80 text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-slate-500 bg-white/40">
                    <th className="py-1.5 pl-2.5 pr-1.5 sm:pl-4 sm:pr-3">
                      Layanan
                    </th>
                    <th className="py-1.5 px-1.5 sm:px-3 text-right">
                      Nominal
                    </th>
                    <th className="py-1.5 px-1.5 sm:px-3">Mutasi</th>
                    <th className="py-1.5 px-1.5 sm:px-3">Fee</th>
                    <th className="py-1.5 pl-1 pr-2 sm:pl-3 sm:pr-4 text-right">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-violet-100/70">
                  {group.items.map((entry) => {
                    if (entry.kind === "PAY_BON") {
                      const isSaldo = entry.METODE_BAYAR === "SALDO";
                      const subParts = [
                        extractTimeHHMM(entry.TIMESTAMP),
                        entry.ID_BON || "",
                        entry.CATATAN || "",
                      ].filter(Boolean);

                      return (
                        <tr
                          key={entry.key}
                          className="bg-emerald-50/25 hover:bg-emerald-50/45 transition-colors"
                        >
                          <td className="py-1.5 pl-2.5 pr-1.5 sm:pl-4 sm:pr-3 align-top">
                            <div className="flex items-center gap-1 flex-wrap">
                              <span className="font-semibold text-slate-800 text-[11px] sm:text-xs leading-tight">
                                {entry.customerName
                                  ? `Pelunasan — ${entry.customerName}`
                                  : "Pelunasan Bon"}
                              </span>
                              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200/80">
                                BAYAR BON
                              </span>
                              {(pendingIds?.has(entry.ID_PEMBAYARAN) ||
                                pendingIds?.has(entry.ID_MUTASI)) && (
                                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800">
                                  Menunggu Sync
                                </span>
                              )}
                            </div>
                            {subParts.length > 0 && (
                              <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                                {subParts.join(" • ")}
                              </p>
                            )}
                          </td>

                          <td className="py-1.5 px-1.5 sm:px-3 align-top text-right whitespace-nowrap text-[11px] sm:text-xs font-bold font-mono tabular-nums text-emerald-700">
                            {formatRupiah(entry.NOMINAL_BAYAR)}
                          </td>

                          <td className="py-1.5 px-1.5 sm:px-3 align-top whitespace-nowrap text-[10px] sm:text-[11px] font-mono tabular-nums leading-tight">
                            <div className="text-emerald-700 font-semibold">
                              {isSaldo ? "S" : "C"}:+
                              {formatRupiah(entry.NOMINAL_BAYAR)}
                            </div>
                          </td>

                          <td className="py-1.5 px-1.5 sm:px-3 align-top whitespace-nowrap text-[10px] sm:text-[11px] font-mono text-slate-400">
                            -
                          </td>

                          <td className="py-1.5 pl-1 pr-2 sm:pl-3 sm:pr-4 align-top text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => setEditPayTarget(entry)}
                                title="Edit Pembayaran Bon"
                                aria-label={`Edit pembayaran bon ${entry.customerName || entry.ID_BON}`}
                                className="p-1 text-slate-400 hover:text-violet-700 rounded-lg hover:bg-violet-50 transition-colors cursor-pointer"
                              >
                                <Pencil
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(entry)}
                                title="Batalkan Pembayaran Bon"
                                aria-label={`Batalkan pembayaran bon ${entry.customerName || entry.ID_BON}`}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                              >
                                <Trash2
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }

                    const t = entry.trx;
                    const cashVal = Number(t.MUTASI_CASH) || 0;
                    const saldoVal = Number(t.MUTASI_SALDO) || 0;
                    const feeCashVal = Number(t.FEE_CASH) || 0;
                    const feeSaldoVal = Number(t.FEE_SALDO) || 0;
                    const isCopied = copiedReceiptId === t.ID_TRANSAKSI;
                    const subParts = [
                      extractTimeHHMM(t.TIMESTAMP),
                      t.NAMA_PELANGGAN && t.NAMA_PELANGGAN !== "Umum"
                        ? t.NAMA_PELANGGAN
                        : "",
                      t.NOMOR_TUJUAN || "",
                      t.CATATAN || "",
                    ].filter(Boolean);

                    return (
                      <tr
                        key={entry.key}
                        className="hover:bg-violet-50/35 transition-colors"
                      >
                        <td className="py-1.5 pl-2.5 pr-1.5 sm:pl-4 sm:pr-3 align-top">
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="font-semibold text-slate-800 text-[11px] sm:text-xs leading-tight">
                              {t.NAMA_LAYANAN}
                            </span>
                            {t.STATUS_BAYAR === "BON" && (
                              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800">
                                BON
                              </span>
                            )}
                            {pendingIds?.has(t.ID_TRANSAKSI) && (
                              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800">
                                Menunggu Sync
                              </span>
                            )}
                          </div>
                          {subParts.length > 0 && (
                            <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                              {subParts.join(" • ")}
                            </p>
                          )}
                        </td>

                        <td className="py-1.5 px-1.5 sm:px-3 align-top text-right whitespace-nowrap text-[11px] sm:text-xs font-bold font-mono tabular-nums text-slate-900">
                          {formatRupiah(t.NOMINAL_PRODUK)}
                        </td>

                        <td className="py-1.5 px-1.5 sm:px-3 align-top whitespace-nowrap text-[10px] sm:text-[11px] font-mono tabular-nums leading-tight">
                          <div
                            className={
                              cashVal >= 0
                                ? "text-emerald-700 font-semibold"
                                : "text-rose-600 font-semibold"
                            }
                          >
                            C:{cashVal > 0 ? "+" : ""}
                            {formatRupiah(cashVal)}
                          </div>
                          <div
                            className={
                              saldoVal >= 0
                                ? "text-emerald-700 font-semibold"
                                : "text-slate-500 font-semibold"
                            }
                          >
                            S:{saldoVal > 0 ? "+" : ""}
                            {formatRupiah(saldoVal)}
                          </div>
                        </td>

                        <td className="py-1.5 px-1.5 sm:px-3 align-top whitespace-nowrap text-[10px] sm:text-[11px] font-mono tabular-nums leading-tight">
                          <div className="text-emerald-700 font-semibold">
                            C:+{formatRupiah(feeCashVal)}
                          </div>
                          <div className="text-slate-500">
                            S:+{formatRupiah(feeSaldoVal)}
                          </div>
                        </td>

                        <td className="py-1.5 pl-1 pr-2 sm:pl-3 sm:pr-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => setEditTrxTarget(t)}
                              title="Edit Transaksi"
                              aria-label={`Edit transaksi ${t.NAMA_LAYANAN}`}
                              className="p-1 text-slate-400 hover:text-violet-700 rounded-lg hover:bg-violet-50 transition-colors cursor-pointer"
                            >
                              <Pencil
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyReceipt(t)}
                              title="Salin Struk Singkat"
                              aria-label={`Salin struk transaksi ${t.NAMA_LAYANAN}`}
                              className={`p-1 rounded-lg transition-colors cursor-pointer ${
                                isCopied
                                  ? "text-emerald-600 bg-emerald-50"
                                  : "text-slate-400 hover:text-violet-700 hover:bg-violet-50"
                              }`}
                            >
                              {isCopied ? (
                                <Check
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ReceiptText
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(entry)}
                              aria-label={`Hapus transaksi ${t.NAMA_LAYANAN}`}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <Trash2
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="bg-violet-50/60 border-t border-violet-100/80 px-3 py-2 space-y-1 text-[11px] sm:text-xs font-mono tabular-nums">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold">
                <span className="font-sans text-[10px] uppercase tracking-wide text-slate-500 font-bold">
                  Arus Hari Ini:
                </span>
                <span
                  className={
                    group.netCash >= 0 ? "text-emerald-700" : "text-rose-600"
                  }
                >
                  Cash {group.netCash > 0 ? "+" : ""}
                  {formatRupiah(group.netCash)}
                </span>
                <span className="text-slate-300">•</span>
                <span
                  className={
                    group.netSaldo >= 0 ? "text-emerald-700" : "text-rose-600"
                  }
                >
                  Saldo {group.netSaldo > 0 ? "+" : ""}
                  {formatRupiah(group.netSaldo)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold">
                <span className="font-sans text-[10px] uppercase tracking-wide text-violet-700 font-bold">
                  Saldo Akhir Hari:
                </span>
                <span className="text-slate-700">
                  Cash Akhir:{" "}
                  <strong className="text-slate-900">
                    {formatRupiah(group.cashAkhir)}
                  </strong>
                </span>
                <span className="text-slate-300">•</span>
                <span className="text-slate-700">
                  Saldo Akhir:{" "}
                  <strong className="text-slate-900">
                    {formatRupiah(group.saldoAkhir)}
                  </strong>
                </span>
              </div>
            </div>
          </GlassCard>
        ))
      )}

      <Modal
        open={Boolean(editTrxTarget)}
        onClose={() => !editTrxBusy && setEditTrxTarget(null)}
        preventClose={editTrxBusy}
        maxWidth="max-w-md"
        ariaLabelledBy="edit-trx-title"
      >
        {editTrxTarget && (
          <TransaksiEditForm
            key={editTrxTarget.ID_TRANSAKSI}
            trx={editTrxTarget}
            linkedBon={
              (editTrxTarget.ID_BON && bonMap.get(editTrxTarget.ID_BON)) ||
              Array.from(bonMap.values()).find(
                (b) => b.ID_TRANSAKSI === editTrxTarget.ID_TRANSAKSI,
              )
            }
            layananList={layananList}
            onClose={() => setEditTrxTarget(null)}
            onBusyChange={setEditTrxBusy}
          />
        )}
      </Modal>

      <PayBonEditModal
        open={Boolean(editPayTarget)}
        payment={editPayTarget?.rawPayment || null}
        customerName={editPayTarget?.customerName || ""}
        onClose={() => setEditPayTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.kind === "PAY_BON"
            ? "Batalkan Pembayaran Bon?"
            : "Hapus Transaksi?"
        }
        message={
          deleteTarget?.kind === "PAY_BON"
            ? `Pembayaran bon senilai ${formatRupiah(deleteTarget.NOMINAL_BAYAR)} akan dibatalkan. Saldo ${
                deleteTarget.METODE_BAYAR === "SALDO" ? "Digital" : "Cash"
              } akan berkurang otomatis dan sisa tagihan pelanggan bertambah kembali.`
            : deleteTarget?.trx
              ? `Transaksi ${deleteTarget.trx.NAMA_LAYANAN} senilai ${formatRupiah(deleteTarget.trx.NOMINAL_PRODUK)} akan ditandai dihapus (soft delete).`
              : ""
        }
        confirmLabel={
          deleteTarget?.kind === "PAY_BON"
            ? "Ya, Batalkan Pembayaran"
            : "Hapus Transaksi"
        }
        busy={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
