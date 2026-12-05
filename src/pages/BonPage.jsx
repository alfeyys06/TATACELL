import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  BookUser,
  ChevronDown,
  ChevronRight,
  History,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmModal } from "../components/ConfirmModal.jsx";
import { GlassCard } from "../components/GlassCard.jsx";
import { Modal } from "../components/Modal.jsx";
import { NomorPickerModal } from "../components/NomorPickerModal.jsx";
import { PayBonEditModal } from "../components/PayBonEditModal.jsx";
import { useApp } from "../context/appContextObj.js";
import { isBonMutasiKas, isBonTransaksi } from "../db/localDb.js";
import {
  buildWhatsappUrl,
  formatRupiah,
  generateClientId,
  toSafeNumber,
} from "../utils/format.js";
import {
  formatDateOnly,
  formatDateTime,
  getDueDateStatus,
  getNowTimestamp,
  getTodayDateKey,
  toDateKey,
} from "../utils/dateUtils.js";
import { formatErrorForUser } from "../utils/errorMapper.js";
import { getTransactionDelta } from "../utils/transactionMath.js";

function BonPaymentHistory({
  payments,
  isOpen,
  pendingIds,
  onToggle,
  onEditPayment,
  onDeletePayment,
}) {
  if (!payments || payments.length === 0) return null;

  return (
    <div className="mt-1.5">
      <button
        type="button"
        onClick={onToggle}
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700 hover:text-violet-900 cursor-pointer"
      >
        <History className="w-3 h-3" aria-hidden="true" />
        <span>Riwayat Pembayaran ({payments.length})</span>
        {isOpen ? (
          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        )}
      </button>

      {isOpen && (
        <ul className="mt-1.5 rounded-lg border border-violet-200/70 bg-white/75 divide-y divide-violet-100/80">
          {payments.map((p) => (
            <li
              key={p.ID_PEMBAYARAN}
              className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap font-mono tabular-nums">
                  <span className="font-bold text-emerald-700">
                    +{formatRupiah(p.NOMINAL_BAYAR)}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[9px] font-bold">
                    {p.METODE_BAYAR || "CASH"}
                  </span>
                  {pendingIds?.has(p.ID_PEMBAYARAN) && (
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800 font-sans">
                      Menunggu Sync
                    </span>
                  )}
                  <span className="text-slate-500 font-sans">
                    {formatDateTime(p.TIMESTAMP)}
                  </span>
                </div>
                {p.CATATAN && (
                  <p className="text-[10px] text-slate-400 italic truncate">
                    {p.CATATAN}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onEditPayment(p)}
                  title="Edit Pembayaran"
                  aria-label={`Edit pembayaran ${p.ID_PEMBAYARAN}`}
                  className="p-1 text-slate-400 hover:text-violet-700 rounded-lg hover:bg-violet-50 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeletePayment(p)}
                  title="Batalkan / Hapus Pembayaran"
                  aria-label={`Batalkan pembayaran ${p.ID_PEMBAYARAN}`}
                  className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BonEditForm({ bon, onClose, onBusyChange }) {
  const { mutate } = useApp();
  const [namaPelanggan, setNamaPelanggan] = useState(
    () => bon.NAMA_PELANGGAN || "",
  );
  const [nomorTelepon, setNomorTelepon] = useState(
    () => bon.NOMOR_TELEPON || "",
  );
  const [nominalTagihan, setNominalTagihan] = useState(() =>
    String(Number(bon.NOMINAL_TAGIHAN) || 0),
  );
  const [tanggalBon, setTanggalBon] = useState(
    () => toDateKey(bon.TANGGAL_BON) || getTodayDateKey(),
  );
  const [jatuhTempo, setJatuhTempo] = useState(
    () => toDateKey(bon.JATUH_TEMPO) || "",
  );
  const [catatan, setCatatan] = useState(() => bon.CATATAN || "");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const numTagihan = Number(nominalTagihan);
    if (!namaPelanggan.trim()) return setError("Nama pelanggan wajib diisi.");
    if (!tanggalBon) return setError("Tanggal bon wajib diisi.");
    if (!Number.isFinite(numTagihan) || numTagihan <= 0) {
      return setError("Nominal tagihan harus lebih dari 0.");
    }

    setSubmitting(true);
    onBusyChange?.(true);
    setError("");
    try {
      await mutate(
        "update_bon",
        {
          id_bon: bon.ID_BON,
          nama_pelanggan: namaPelanggan.trim(),
          nomor_telepon: nomorTelepon.trim(),
          tanggal_bon: tanggalBon,
          jatuh_tempo: jatuhTempo,
          nominal_tagihan: numTagihan,
          catatan: catatan.trim(),
        },
        `Data bon ${namaPelanggan.trim()} diperbarui.`,
      );
      onClose();
    } catch (err) {
      setError(formatErrorForUser(err));
    } finally {
      setSubmitting(false);
      onBusyChange?.(false);
    }
  };

  return (
    <div className="p-4 sm:p-5">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h2
            id="edit-bon-title"
            className="text-sm sm:text-base font-bold text-slate-800"
          >
            Edit Data Bon
          </h2>
          <p className="text-[10px] font-mono text-slate-400">{bon.ID_BON}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Tutup modal"
          className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2.5">
        <div>
          <label
            htmlFor="ebon-nama"
            className="block text-[11px] font-semibold text-slate-600 mb-1"
          >
            Nama Pelanggan *
          </label>
          <input
            id="ebon-nama"
            type="text"
            value={namaPelanggan}
            onChange={(e) => setNamaPelanggan(e.target.value)}
            className="glass-input"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="ebon-hp"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              No. HP / WhatsApp
            </label>
            <input
              id="ebon-hp"
              type="text"
              value={nomorTelepon}
              onChange={(e) => setNomorTelepon(e.target.value)}
              className="glass-input font-mono tabular-nums"
            />
          </div>
          <div>
            <label
              htmlFor="ebon-tagihan"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Nominal Tagihan *
            </label>
            <input
              id="ebon-tagihan"
              type="number"
              min="1"
              value={nominalTagihan}
              onChange={(e) => setNominalTagihan(e.target.value)}
              className="glass-input font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="ebon-tgl"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Tanggal Bon *
            </label>
            <input
              id="ebon-tgl"
              type="date"
              value={tanggalBon}
              onChange={(e) => setTanggalBon(e.target.value)}
              className="glass-input"
            />
          </div>
          <div>
            <label
              htmlFor="ebon-tempo"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Jatuh Tempo
            </label>
            <input
              id="ebon-tempo"
              type="date"
              value={jatuhTempo}
              onChange={(e) => setJatuhTempo(e.target.value)}
              className="glass-input"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="ebon-catatan"
            className="block text-[11px] font-semibold text-slate-600 mb-1"
          >
            Catatan
          </label>
          <input
            id="ebon-catatan"
            type="text"
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
            className="glass-input"
          />
        </div>

        {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}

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
      </form>
    </div>
  );
}

function groupBonsByCustomer(items) {
  const map = new Map();

  for (const b of items) {
    const rawName =
      String(b.NAMA_PELANGGAN || "Pelanggan").trim() || "Pelanggan";
    const key = rawName.toLowerCase();

    if (!map.has(key)) {
      map.set(key, {
        key,
        displayName: rawName,
        phone: "",
        bons: [],
        totalTagihan: 0,
        totalDibayar: 0,
        totalSisa: 0,
        worstDue: null,
      });
    }

    const g = map.get(key);
    g.bons.push(b);
    g.totalTagihan += Number(b.NOMINAL_TAGIHAN) || 0;
    g.totalDibayar += Number(b.TOTAL_DIBAYAR) || 0;
    g.totalSisa += Number(b.SISA_TAGIHAN) || 0;

    if (!g.phone && b.NOMOR_TELEPON) {
      g.phone = String(b.NOMOR_TELEPON).trim();
    }

    const due = getDueDateStatus(b.JATUH_TEMPO, b.STATUS_BON);
    if (due) {
      if (
        !g.worstDue ||
        (due.tone === "danger" && g.worstDue.tone !== "danger")
      ) {
        g.worstDue = due;
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => b.totalSisa - a.totalSisa);
}

export function BonPage() {
  const {
    snapshot,
    isLoading,
    pendingIds,
    mutate,
    bulkSoftDelete,
    purgeAllBon,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState("");
  const [expandedGroups, setExpandedGroups] = useState({});
  const [expandedPayments, setExpandedPayments] = useState({});
  const [showLunasSection, setShowLunasSection] = useState(false);

  // Edit Bon / Payment History & Cancel Payment states
  const [editBonTarget, setEditBonTarget] = useState(null);
  const [editBonBusy, setEditBonBusy] = useState(false);
  const [editPaymentTarget, setEditPaymentTarget] = useState(null);
  const [deletePaymentTarget, setDeletePaymentTarget] = useState(null);
  const [deletingPayment, setDeletingPayment] = useState(false);

  // Bulk delete & Purge All Bon state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [confirmBulkSelected, setConfirmBulkSelected] = useState(false);
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purging, setPurging] = useState(false);

  // Pay Bon Modal
  const [selectedBon, setSelectedBon] = useState(null);
  const [nominalBayar, setNominalBayar] = useState("");
  const [metodeBayar, setMetodeBayar] = useState("CASH");
  const [catatan, setCatatan] = useState("");
  const [payError, setPayError] = useState("");
  const [submittingPay, setSubmittingPay] = useState(false);

  // Add Manual Bon Modal
  const [addOpen, setAddOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [bonNama, setBonNama] = useState("");
  const [bonTelp, setBonTelp] = useState("");
  const [bonTanggal, setBonTanggal] = useState(getTodayDateKey);
  const [bonJatuhTempo, setBonJatuhTempo] = useState("");
  const [bonTagihan, setBonTagihan] = useState("");
  const [bonDp, setBonDp] = useState("0");
  const [bonTrxId, setBonTrxId] = useState("");
  const [bonCatatan, setBonCatatan] = useState("");
  const [addErrors, setAddErrors] = useState({});
  const [submittingAdd, setSubmittingAdd] = useState(false);

  const nomorList = useMemo(
    () => (snapshot.data_nomor || []).filter((n) => n.DIHAPUS !== "YA"),
    [snapshot.data_nomor],
  );

  const totalActiveBonCount = useMemo(
    () => (snapshot.bon || []).filter((b) => b.DIHAPUS !== "YA").length,
    [snapshot.bon],
  );

  const purgeSummary = useMemo(() => {
    const activePay = (snapshot.pembayaran_bon || []).filter(
      (p) => p.DIHAPUS !== "YA",
    );
    const activeMut = (snapshot.mutasi_kas || []).filter(
      (m) => m.DIHAPUS !== "YA" && isBonMutasiKas(m),
    );
    const activeTrx = (snapshot.transaksi || []).filter(
      (t) => t.DIHAPUS !== "YA" && isBonTransaksi(t),
    );

    const seenPayIds = new Set(activePay.map((p) => p.ID_PEMBAYARAN));
    let orphanMutCount = 0;
    let removedMutCash = 0;
    let removedMutSaldo = 0;

    for (const m of activeMut) {
      const val = toSafeNumber(m.NOMINAL_MUTASI);
      if (m.JENIS_ASET === "CASH") removedMutCash += val;
      if (m.JENIS_ASET === "SALDO") removedMutSaldo += val;

      const isLinked =
        (m.REFERENSI_ID && seenPayIds.has(m.REFERENSI_ID)) ||
        Array.from(seenPayIds).some((pid) => m.ID_MUTASI === `MTS-${pid}`);
      if (!isLinked) orphanMutCount++;
    }

    let removedTrxCash = 0;
    let removedTrxSaldo = 0;
    for (const t of activeTrx) {
      const d = getTransactionDelta(t);
      removedTrxCash += d.deltaCash;
      removedTrxSaldo += d.deltaSaldo;
    }

    const paymentCount = activePay.length + orphanMutCount;
    return {
      bonCount: totalActiveBonCount,
      paymentCount,
      trxCount: activeTrx.length,
      deltaCash: -(removedMutCash + removedTrxCash),
      deltaSaldo: -(removedMutSaldo + removedTrxSaldo),
      hasAnyBonData:
        totalActiveBonCount > 0 ||
        paymentCount > 0 ||
        activeMut.length > 0 ||
        activeTrx.length > 0,
    };
  }, [
    snapshot.pembayaran_bon,
    snapshot.mutasi_kas,
    snapshot.transaksi,
    totalActiveBonCount,
  ]);

  const activeBons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (snapshot.bon || []).filter((b) => {
      if (b.DIHAPUS === "YA") return false;
      if (
        q &&
        !String(b.NAMA_PELANGGAN || "")
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }, [snapshot.bon, searchQuery]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const visibleBonIds = useMemo(
    () => activeBons.map((b) => b.ID_BON).filter(Boolean),
    [activeBons],
  );
  const allVisibleSelected =
    visibleBonIds.length > 0 &&
    visibleBonIds.every((id) => selectedSet.has(id));

  const toggleSelectMode = () => {
    setSelectMode((prev) => {
      if (prev) setSelectedIds([]);
      return !prev;
    });
  };

  const toggleIdsSelected = (ids) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const everySelected = ids.every((id) => next.has(id));
      for (const id of ids) {
        if (everySelected) next.delete(id);
        else next.add(id);
      }
      return Array.from(next);
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of visibleBonIds) {
        if (allVisibleSelected) next.delete(id);
        else next.add(id);
      }
      return Array.from(next);
    });
  };

  const handleConfirmBulkDelete = async () => {
    if (!confirmBulkSelected || deletingBulk || selectedIds.length === 0)
      return;
    setDeletingBulk(true);
    try {
      await bulkSoftDelete("BON", { ids: selectedIds });
      setConfirmBulkSelected(false);
      setSelectedIds([]);
      setSelectMode(false);
    } catch {
      // Handled in AppContext
    } finally {
      setDeletingBulk(false);
    }
  };

  const handleConfirmPurgeAllBon = async () => {
    if (purging) return;
    setPurging(true);
    try {
      await purgeAllBon();
      setPurgeOpen(false);
      setSelectedIds([]);
      setSelectMode(false);
    } catch {
      // Handled in AppContext
    } finally {
      setPurging(false);
    }
  };

  const paymentsByBonId = useMemo(() => {
    const map = new Map();
    for (const p of snapshot.pembayaran_bon || []) {
      if (p.DIHAPUS === "YA" || !p.ID_BON) continue;
      if (!map.has(p.ID_BON)) map.set(p.ID_BON, []);
      map.get(p.ID_BON).push(p);
    }
    return map;
  }, [snapshot.pembayaran_bon]);

  const togglePayments = (bonId) => {
    setExpandedPayments((prev) => ({ ...prev, [bonId]: !prev[bonId] }));
  };

  const handleConfirmDeletePayment = async () => {
    if (!deletePaymentTarget || deletingPayment) return;
    setDeletingPayment(true);
    try {
      await mutate(
        "soft_delete",
        { sheet: "PEMBAYARAN_BON", id: deletePaymentTarget.ID_PEMBAYARAN },
        "Pembayaran bon dibatalkan & saldo dikembalikan.",
      );
      setDeletePaymentTarget(null);
    } catch {
      // Handled in AppContext
    } finally {
      setDeletingPayment(false);
    }
  };

  const unpaidGroups = useMemo(
    () =>
      groupBonsByCustomer(activeBons.filter((b) => b.STATUS_BON !== "LUNAS")),
    [activeBons],
  );

  const paidGroups = useMemo(
    () =>
      groupBonsByCustomer(activeBons.filter((b) => b.STATUS_BON === "LUNAS")),
    [activeBons],
  );

  const toggleGroup = (key) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const openPayModal = (bon) => {
    setSelectedBon(bon);
    setNominalBayar(String(Number(bon.SISA_TAGIHAN) || 0));
    setMetodeBayar("CASH");
    setCatatan("");
    setPayError("");
  };

  const openAddModal = () => {
    setBonNama("");
    setBonTelp("");
    setBonTanggal(getTodayDateKey());
    setBonJatuhTempo("");
    setBonTagihan("");
    setBonDp("0");
    setBonTrxId("");
    setBonCatatan("");
    setAddErrors({});
    setAddOpen(true);
  };

  const handlePaySubmit = async (e) => {
    e.preventDefault();
    if (!selectedBon || submittingPay) return;

    const bayar = Number(nominalBayar);
    const sisa = Number(selectedBon.SISA_TAGIHAN) || 0;

    if (!Number.isFinite(bayar) || bayar <= 0) {
      setPayError("Nominal pembayaran harus lebih dari 0.");
      return;
    }
    if (bayar > sisa) {
      setPayError(
        `Nominal bayar tidak boleh melebihi sisa tagihan (${formatRupiah(sisa)}).`,
      );
      return;
    }

    setPayError("");
    setSubmittingPay(true);
    try {
      await mutate(
        "pay_bon",
        {
          id_pembayaran: generateClientId("PAY"),
          id_bon: selectedBon.ID_BON,
          timestamp: getNowTimestamp(),
          nominal_bayar: bayar,
          metode_bayar: metodeBayar,
          catatan: catatan.trim(),
        },
        `Pembayaran bon ${selectedBon.NAMA_PELANGGAN} berhasil dicatat.`,
      );
      setSelectedBon(null);
    } catch (err) {
      setPayError(formatErrorForUser(err));
    } finally {
      setSubmittingPay(false);
    }
  };

  const numBonTagihan = bonTagihan === "" ? 0 : Number(bonTagihan);
  const numBonDp = bonDp === "" ? 0 : Number(bonDp);
  const previewSisaBon = Math.max(
    0,
    (Number.isFinite(numBonTagihan) ? numBonTagihan : 0) -
      (Number.isFinite(numBonDp) ? numBonDp : 0),
  );
  const previewStatusBon =
    !Number.isFinite(numBonTagihan) || numBonTagihan <= 0
      ? "BELUM_LUNAS"
      : previewSisaBon === 0
        ? "LUNAS"
        : numBonDp > 0
          ? "SEBAGIAN"
          : "BELUM_LUNAS";

  const handleAddBonSubmit = async (e) => {
    e.preventDefault();
    if (submittingAdd) return;
    const errs = {};
    if (!bonNama.trim()) errs.bonNama = "Nama pelanggan wajib diisi.";
    if (!bonTanggal) errs.bonTanggal = "Tanggal bon wajib diisi.";
    if (!Number.isFinite(numBonTagihan) || numBonTagihan <= 0) {
      errs.bonTagihan = "Nominal tagihan harus lebih dari 0.";
    }
    if (!Number.isFinite(numBonDp) || numBonDp < 0) {
      errs.bonDp = "DP tidak boleh negatif.";
    } else if (Number.isFinite(numBonTagihan) && numBonDp > numBonTagihan) {
      errs.bonDp = "Nominal DP tidak boleh melebihi Nominal Tagihan.";
    }
    setAddErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmittingAdd(true);
    try {
      await mutate(
        "add_bon",
        {
          id_bon: generateClientId("BON"),
          nama_pelanggan: bonNama.trim(),
          nomor_telepon: bonTelp.trim(),
          id_transaksi: bonTrxId.trim(),
          tanggal_bon: bonTanggal,
          jatuh_tempo: bonJatuhTempo,
          nominal_tagihan: numBonTagihan,
          total_dibayar: numBonDp,
          catatan: bonCatatan.trim(),
        },
        `Bon atas nama ${bonNama.trim()} berhasil ditambahkan.`,
      );
      setAddOpen(false);
    } catch (err) {
      setAddErrors({ submit: formatErrorForUser(err) });
    } finally {
      setSubmittingAdd(false);
    }
  };

  const sisaSelected = Number(selectedBon?.SISA_TAGIHAN) || 0;
  const isLunasExpanded = showLunasSection || unpaidGroups.length === 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-800">
            Buku Bon
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500">
            Daftar piutang dikelompokkan per pelanggan.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {totalActiveBonCount > 0 && (
            <button
              type="button"
              onClick={toggleSelectMode}
              className={`btn-secondary px-2.5 text-xs ${
                selectMode
                  ? "bg-violet-100 border-violet-300 text-violet-800"
                  : ""
              }`}
            >
              {selectMode ? "Batal Pilih" : "Pilih"}
            </button>
          )}
          {purgeSummary.hasAnyBonData && (
            <button
              type="button"
              onClick={() => setPurgeOpen(true)}
              className="btn-secondary px-2.5 text-xs text-rose-700 border-rose-200 hover:bg-rose-50"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Hapus Semua Bon
            </button>
          )}
          <button type="button" onClick={openAddModal} className="btn-primary">
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Tambah Bon
          </button>
        </div>
      </div>

      {/* Bulk Selection Action Bar */}
      {selectMode && (
        <div className="glass-card px-3 py-2 flex flex-wrap items-center justify-between gap-2 bg-violet-50/80 border-violet-200/80">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              disabled={visibleBonIds.length === 0}
              className="btn-secondary px-2.5 text-xs"
            >
              {allVisibleSelected
                ? "Batal Pilih Semua"
                : `Pilih Semua (${visibleBonIds.length})`}
            </button>
            <span className="text-[11px] font-semibold text-slate-600 font-mono tabular-nums">
              {selectedIds.length} terpilih
            </span>
          </div>
          <button
            type="button"
            onClick={() => setConfirmBulkSelected(true)}
            disabled={selectedIds.length === 0}
            className="btn-danger px-2.5 text-xs disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Hapus Terpilih ({selectedIds.length})
          </button>
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search
          className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
          aria-hidden="true"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari nama pelanggan..."
          aria-label="Cari nama pelanggan"
          className="glass-input pl-9"
        />
      </div>

      {/* SECTION 1: BELUM LUNAS (Grouped by Customer) */}
      <GlassCard padding="p-0" className="overflow-hidden">
        <div className="px-3 py-2 bg-violet-50/75 border-b border-violet-100/80 flex items-center justify-between">
          <h2 className="text-xs sm:text-sm font-bold text-slate-800">
            Belum Lunas ({unpaidGroups.length} pelanggan)
          </h2>
          <span className="text-xs font-mono tabular-nums font-bold text-rose-600">
            {formatRupiah(
              unpaidGroups.reduce((sum, g) => sum + g.totalSisa, 0),
            )}
          </span>
        </div>

        {isLoading ? (
          <div className="p-3 space-y-2.5">
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
          </div>
        ) : unpaidGroups.length === 0 ? (
          <div className="text-center py-7 px-4 space-y-2">
            <p className="text-xs sm:text-sm text-slate-500">
              {searchQuery
                ? "Tidak ada tagihan bon yang cocok dengan pencarian."
                : "Belum ada tagihan bon aktif saat ini."}
            </p>
            {!searchQuery && (
              <button
                type="button"
                onClick={openAddModal}
                className="btn-secondary text-xs"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Tambah Bon Manual
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-violet-100/70">
            {unpaidGroups.map((group) => {
              const singleBon = group.bons.length === 1 ? group.bons[0] : null;
              const isExpanded = Boolean(expandedGroups[group.key]);
              const oldestDate = group.bons[group.bons.length - 1]?.TANGGAL_BON;
              const waUrl = group.phone
                ? buildWhatsappUrl(
                    group.phone,
                    `Halo Kak ${group.displayName}, izin mengingatkan tagihan di TATA CELL${
                      oldestDate ? ` sejak ${formatDateOnly(oldestDate)}` : ""
                    } dengan total sisa sebesar ${formatRupiah(group.totalSisa)}. Terima kasih.`,
                  )
                : "";

              return (
                <li key={group.key} className="transition-colors">
                  <div className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-2.5 flex-1 min-w-0">
                      {selectMode && (
                        <input
                          type="checkbox"
                          checked={group.bons.every((b) =>
                            selectedSet.has(b.ID_BON),
                          )}
                          onChange={() =>
                            toggleIdsSelected(group.bons.map((b) => b.ID_BON))
                          }
                          aria-label={`Pilih semua bon ${group.displayName}`}
                          className="mt-1 w-4 h-4 accent-violet-600 rounded shrink-0 cursor-pointer"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          !singleBon ? toggleGroup(group.key) : null
                        }
                        className={`flex-1 min-w-0 text-left flex items-start gap-2.5 ${
                          singleBon ? "cursor-default" : "cursor-pointer"
                        }`}
                      >
                        {!singleBon && (
                          <span className="mt-1 text-slate-400 shrink-0">
                            {isExpanded ? (
                              <ChevronDown
                                className="w-4 h-4"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronRight
                                className="w-4 h-4"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs sm:text-sm font-bold text-slate-800">
                              {group.displayName}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800 font-mono tabular-nums">
                              {group.bons.length} bon aktif
                            </span>
                            {group.bons.some((b) =>
                              pendingIds?.has(b.ID_BON),
                            ) && (
                              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800">
                                Menunggu Sync
                              </span>
                            )}
                            {group.worstDue && (
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                                  group.worstDue.tone === "danger"
                                    ? "bg-rose-100 text-rose-700"
                                    : "bg-amber-100 text-amber-800"
                                }`}
                              >
                                {group.worstDue.label}
                              </span>
                            )}
                          </div>

                          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500">
                            <span>
                              Tagihan: {formatRupiah(group.totalTagihan)}
                            </span>
                            <span className="text-emerald-700">
                              Dibayar: {formatRupiah(group.totalDibayar)}
                            </span>
                            <span className="text-rose-600 font-bold">
                              Sisa: {formatRupiah(group.totalSisa)}
                            </span>
                          </div>

                          {singleBon?.CATATAN && (
                            <p className="text-[11px] text-slate-400 italic mt-0.5 truncate">
                              &ldquo;{singleBon.CATATAN}&rdquo;
                            </p>
                          )}
                        </div>
                      </button>

                      {singleBon && (
                        <BonPaymentHistory
                          payments={paymentsByBonId.get(singleBon.ID_BON)}
                          isOpen={Boolean(expandedPayments[singleBon.ID_BON])}
                          pendingIds={pendingIds}
                          onToggle={() => togglePayments(singleBon.ID_BON)}
                          onEditPayment={(p) =>
                            setEditPaymentTarget({
                              payment: p,
                              customerName: group.displayName,
                            })
                          }
                          onDeletePayment={(p) =>
                            setDeletePaymentTarget({
                              ...p,
                              customerName: group.displayName,
                            })
                          }
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Tagih via WhatsApp"
                          aria-label={`Tagih bon ${group.displayName} via WhatsApp`}
                          className="btn-secondary h-8 px-2.5 text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                        >
                          <MessageCircle
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          />
                          <span>WA</span>
                        </a>
                      )}

                      {singleBon ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setEditBonTarget(singleBon)}
                            title="Edit Data Bon"
                            aria-label={`Edit bon ${group.displayName}`}
                            className="btn-secondary h-8 px-2 text-xs"
                          >
                            <Pencil
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => openPayModal(singleBon)}
                            className="btn-primary h-8 px-3 text-xs"
                          >
                            <Banknote
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                            Bayar
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleGroup(group.key)}
                          className="btn-secondary h-8 px-2.5 text-xs"
                        >
                          {isExpanded
                            ? "Tutup"
                            : `Rincian (${group.bons.length})`}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expanded individual ID_BON rows when customer has > 1 active bon */}
                  {!singleBon && isExpanded && (
                    <ul className="bg-violet-50/40 border-t border-violet-100/80 divide-y divide-violet-100/70">
                      {group.bons.map((b) => {
                        const due = getDueDateStatus(
                          b.JATUH_TEMPO,
                          b.STATUS_BON,
                        );
                        return (
                          <li
                            key={b.ID_BON}
                            className="pl-7 pr-3 py-2 flex items-start justify-between gap-2 text-[11px] sm:text-xs"
                          >
                            <div className="flex items-start gap-2 min-w-0 flex-1">
                              {selectMode && (
                                <input
                                  type="checkbox"
                                  checked={selectedSet.has(b.ID_BON)}
                                  onChange={() => toggleIdsSelected([b.ID_BON])}
                                  aria-label={`Pilih bon ${b.ID_BON}`}
                                  className="mt-0.5 w-4 h-4 accent-violet-600 rounded shrink-0 cursor-pointer"
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono text-[10px] text-slate-500">
                                    {b.ID_BON}
                                  </span>
                                  <span className="text-slate-600">
                                    {formatDateOnly(b.TANGGAL_BON)}
                                  </span>
                                  {due && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                                        due.tone === "danger"
                                          ? "bg-rose-100 text-rose-700"
                                          : "bg-amber-100 text-amber-800"
                                      }`}
                                    >
                                      {due.label}
                                    </span>
                                  )}
                                </div>
                                <p className="font-mono tabular-nums text-slate-700 mt-0.5">
                                  Tagihan {formatRupiah(b.NOMINAL_TAGIHAN)} •{" "}
                                  <span className="text-rose-600 font-bold">
                                    Sisa {formatRupiah(b.SISA_TAGIHAN)}
                                  </span>
                                </p>
                                {b.CATATAN && (
                                  <p className="text-[10px] text-slate-400 italic truncate">
                                    {b.CATATAN}
                                  </p>
                                )}
                                <BonPaymentHistory
                                  payments={paymentsByBonId.get(b.ID_BON)}
                                  isOpen={Boolean(expandedPayments[b.ID_BON])}
                                  pendingIds={pendingIds}
                                  onToggle={() => togglePayments(b.ID_BON)}
                                  onEditPayment={(p) =>
                                    setEditPaymentTarget({
                                      payment: p,
                                      customerName: group.displayName,
                                    })
                                  }
                                  onDeletePayment={(p) =>
                                    setDeletePaymentTarget({
                                      ...p,
                                      customerName: group.displayName,
                                    })
                                  }
                                />
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setEditBonTarget(b)}
                                title="Edit Data Bon"
                                aria-label={`Edit bon ${b.ID_BON}`}
                                className="btn-secondary h-8 px-2 text-xs"
                              >
                                <Pencil
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => openPayModal(b)}
                                className="btn-primary h-8 px-2.5 text-xs"
                              >
                                Bayar
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>

      {/* SECTION 2: SUDAH LUNAS (Collapsible & Visually Muted) */}
      {paidGroups.length > 0 && (
        <GlassCard
          padding="p-0"
          className="overflow-hidden opacity-75 hover:opacity-100 transition-opacity"
        >
          <button
            type="button"
            onClick={() => setShowLunasSection((v) => !v)}
            className="w-full px-3 py-2 flex items-center justify-between text-left bg-slate-50/70 hover:bg-slate-100/60 transition-colors cursor-pointer"
          >
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Sudah Lunas ({paidGroups.length} pelanggan)
            </span>
            {isLunasExpanded ? (
              <ChevronDown
                className="w-4 h-4 text-slate-500"
                aria-hidden="true"
              />
            ) : (
              <ChevronRight
                className="w-4 h-4 text-slate-500"
                aria-hidden="true"
              />
            )}
          </button>

          {isLunasExpanded && (
            <ul className="divide-y divide-violet-100/60 border-t border-violet-100/70">
              {paidGroups.map((group) => (
                <li
                  key={group.key}
                  className="px-3 py-2 space-y-1.5 text-[11px] sm:text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      {selectMode && (
                        <input
                          type="checkbox"
                          checked={group.bons.every((b) =>
                            selectedSet.has(b.ID_BON),
                          )}
                          onChange={() =>
                            toggleIdsSelected(group.bons.map((b) => b.ID_BON))
                          }
                          aria-label={`Pilih bon lunas ${group.displayName}`}
                          className="mt-0.5 w-4 h-4 accent-violet-600 rounded shrink-0 cursor-pointer"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-700 text-xs sm:text-sm">
                            {group.displayName}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-800">
                            LUNAS
                          </span>
                        </div>
                        <p className="text-slate-500 mt-0.5 font-mono tabular-nums">
                          {group.bons.length} bon • Total{" "}
                          {formatRupiah(group.totalTagihan)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {group.bons.length === 1 && (
                        <button
                          type="button"
                          onClick={() => setEditBonTarget(group.bons[0])}
                          title="Edit Data Bon"
                          aria-label={`Edit bon lunas ${group.displayName}`}
                          className="btn-secondary h-7 px-2 text-[11px]"
                        >
                          <Pencil className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                      <span className="font-mono tabular-nums font-semibold text-emerald-700">
                        Lunas
                      </span>
                    </div>
                  </div>
                  {group.bons.map((b) => (
                    <div key={b.ID_BON}>
                      {group.bons.length > 1 && (
                        <div className="flex items-center justify-between gap-2 pt-1 text-[10px] text-slate-500 font-mono">
                          <span>
                            {b.ID_BON} • {formatRupiah(b.NOMINAL_TAGIHAN)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setEditBonTarget(b)}
                            aria-label={`Edit bon ${b.ID_BON}`}
                            className="p-1 text-slate-400 hover:text-violet-700 rounded hover:bg-violet-50 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                      <BonPaymentHistory
                        payments={paymentsByBonId.get(b.ID_BON)}
                        isOpen={Boolean(expandedPayments[b.ID_BON])}
                        pendingIds={pendingIds}
                        onToggle={() => togglePayments(b.ID_BON)}
                        onEditPayment={(p) =>
                          setEditPaymentTarget({
                            payment: p,
                            customerName: group.displayName,
                          })
                        }
                        onDeletePayment={(p) =>
                          setDeletePaymentTarget({
                            ...p,
                            customerName: group.displayName,
                          })
                        }
                      />
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </GlassCard>
      )}

      {/* Pay Bon Modal (Centered via Portal) */}
      <Modal
        open={Boolean(selectedBon)}
        onClose={() => !submittingPay && setSelectedBon(null)}
        preventClose={submittingPay}
        maxWidth="max-w-md"
        ariaLabelledBy="pay-bon-title"
      >
        {selectedBon && (
          <div className="p-6">
            <div className="flex items-center justify-between mb-4">
              <h2
                id="pay-bon-title"
                className="text-base font-bold text-slate-800"
              >
                Bayar Bon — {selectedBon.NAMA_PELANGGAN}
              </h2>
              <button
                type="button"
                onClick={() => setSelectedBon(null)}
                aria-label="Tutup modal"
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-xl bg-amber-50 border border-amber-200/80 p-3.5 mb-4 text-sm flex items-center justify-between">
              <span className="text-amber-900 font-medium">
                Sisa Tagihan ({selectedBon.ID_BON})
              </span>
              <span className="font-bold text-rose-600 font-mono tabular-nums">
                {formatRupiah(sisaSelected)}
              </span>
            </div>

            <form onSubmit={handlePaySubmit} className="space-y-4" noValidate>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="pay-nominal"
                    className="block text-xs font-semibold text-slate-600"
                  >
                    Nominal Bayar (Rp) *
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setNominalBayar(String(sisaSelected));
                      setPayError("");
                    }}
                    className="text-xs font-bold text-violet-700 hover:text-violet-900 cursor-pointer"
                  >
                    Bayar Lunas
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[
                    {
                      label: "50%",
                      val: Math.max(1, Math.round(sisaSelected / 2)),
                    },
                    { label: "10rb", val: Math.min(sisaSelected, 10000) },
                    { label: "20rb", val: Math.min(sisaSelected, 20000) },
                    { label: "50rb", val: Math.min(sisaSelected, 50000) },
                  ]
                    .filter((s) => s.val > 0 && s.val <= sisaSelected)
                    .map((sc) => (
                      <button
                        key={sc.label}
                        type="button"
                        onClick={() => {
                          setNominalBayar(String(sc.val));
                          setPayError("");
                        }}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-violet-50 border border-violet-200 text-violet-700 hover:bg-violet-100 cursor-pointer font-mono tabular-nums"
                      >
                        {sc.label}
                      </button>
                    ))}
                </div>

                <input
                  id="pay-nominal"
                  type="number"
                  min="1"
                  max={sisaSelected || undefined}
                  value={nominalBayar}
                  aria-invalid={Boolean(payError)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNominalBayar(val);
                    const num = Number(val);
                    if (val !== "" && (!Number.isFinite(num) || num <= 0)) {
                      setPayError("Nominal pembayaran harus lebih dari 0.");
                    } else if (num > sisaSelected) {
                      setPayError(
                        `Nominal bayar tidak boleh melebihi sisa tagihan (${formatRupiah(sisaSelected)}).`,
                      );
                    } else {
                      setPayError("");
                    }
                  }}
                  className="glass-input font-mono tabular-nums"
                />
                {payError && (
                  <p className="mt-1 text-xs text-rose-600">{payError}</p>
                )}
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-600 mb-1.5">
                  Metode Pembayaran
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: "CASH", label: "CASH (Laci)" },
                    { id: "SALDO", label: "SALDO (Transfer)" },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMetodeBayar(m.id)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border min-h-[44px] cursor-pointer ${
                        metodeBayar === m.id
                          ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600"
                          : "bg-white/80 text-slate-700 border-violet-200/80"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="pay-catatan"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Catatan (Opsional)
                </label>
                <input
                  id="pay-catatan"
                  type="text"
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  placeholder="Contoh: Transfer via SeaBank"
                  className="glass-input"
                />
              </div>

              {addErrors.submit && (
                <p role="alert" className="text-xs text-rose-600 font-medium">
                  {addErrors.submit}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={submittingPay}
                  onClick={() => setSelectedBon(null)}
                  className="btn-secondary"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingPay}
                  className="btn-primary"
                >
                  {submittingPay ? "Memproses..." : "Simpan Pembayaran"}
                </button>
              </div>
            </form>
          </div>
        )}
      </Modal>

      {/* Add Manual Bon Modal (Centered via Portal) */}
      <Modal
        open={addOpen}
        onClose={() => !submittingAdd && setAddOpen(false)}
        preventClose={submittingAdd}
        maxWidth="max-w-lg"
        ariaLabelledBy="add-bon-title"
      >
        <div className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h2
              id="add-bon-title"
              className="text-base font-bold text-slate-800"
            >
              Tambah Data Bon Manual
            </h2>
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              aria-label="Tutup modal"
              className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleAddBonSubmit} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="add-bon-nama"
                    className="block text-xs font-semibold text-slate-600"
                  >
                    Nama Pelanggan *
                  </label>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-900 cursor-pointer"
                  >
                    <BookUser className="w-3.5 h-3.5" aria-hidden="true" />
                    Buku Nomor
                  </button>
                </div>
                <input
                  id="add-bon-nama"
                  type="text"
                  value={bonNama}
                  onChange={(e) => setBonNama(e.target.value)}
                  placeholder="Contoh: Pak Sokhib"
                  className="glass-input"
                />
                {addErrors.bonNama && (
                  <p className="mt-1 text-xs text-rose-600">
                    {addErrors.bonNama}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="add-bon-telp"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Nomor Telepon (Opsional)
                </label>
                <input
                  id="add-bon-telp"
                  type="tel"
                  value={bonTelp}
                  onChange={(e) => setBonTelp(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="glass-input font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="add-bon-tanggal"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Tanggal Bon *
                </label>
                <input
                  id="add-bon-tanggal"
                  type="date"
                  value={bonTanggal}
                  onChange={(e) => setBonTanggal(e.target.value)}
                  className="glass-input"
                />
                {addErrors.bonTanggal && (
                  <p className="mt-1 text-xs text-rose-600">
                    {addErrors.bonTanggal}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="add-bon-tempo"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Jatuh Tempo (Opsional)
                </label>
                <input
                  id="add-bon-tempo"
                  type="date"
                  value={bonJatuhTempo}
                  onChange={(e) => setBonJatuhTempo(e.target.value)}
                  className="glass-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="add-bon-tagihan"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Nominal Tagihan (Rp) *
                </label>
                <input
                  id="add-bon-tagihan"
                  type="number"
                  min="1"
                  value={bonTagihan}
                  onChange={(e) => setBonTagihan(e.target.value)}
                  placeholder="50000"
                  className="glass-input font-mono tabular-nums"
                />
                {addErrors.bonTagihan && (
                  <p className="mt-1 text-xs text-rose-600">
                    {addErrors.bonTagihan}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="add-bon-dp"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Sudah Dibayar / DP (Rp)
                </label>
                <input
                  id="add-bon-dp"
                  type="number"
                  min="0"
                  value={bonDp}
                  onChange={(e) => setBonDp(e.target.value)}
                  className="glass-input font-mono tabular-nums"
                />
                {addErrors.bonDp && (
                  <p className="mt-1 text-xs text-rose-600">
                    {addErrors.bonDp}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="add-bon-trx"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  ID Transaksi Terkait (Opsional)
                </label>
                <input
                  id="add-bon-trx"
                  type="text"
                  value={bonTrxId}
                  onChange={(e) => setBonTrxId(e.target.value)}
                  placeholder="Kosongkan jika piutang lama"
                  className="glass-input font-mono tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="add-bon-catatan"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Catatan (Opsional)
                </label>
                <input
                  id="add-bon-catatan"
                  type="text"
                  value={bonCatatan}
                  onChange={(e) => setBonCatatan(e.target.value)}
                  placeholder="Contoh: Piutang pulsa bulan lalu"
                  className="glass-input"
                />
              </div>
            </div>

            <div className="rounded-xl bg-violet-950/[0.04] border border-violet-200/80 p-3.5 flex items-center justify-between text-sm">
              <div>
                <span className="text-xs text-slate-500">Sisa Tagihan</span>
                <p className="font-bold text-rose-600 font-mono tabular-nums">
                  {formatRupiah(previewSisaBon)}
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-500 block">
                  Status Otomatis
                </span>
                <span
                  className={`inline-block mt-0.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    previewStatusBon === "LUNAS"
                      ? "bg-emerald-100 text-emerald-800"
                      : previewStatusBon === "SEBAGIAN"
                        ? "bg-violet-100 text-violet-800"
                        : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {previewStatusBon}
                </span>
              </div>
            </div>

            {addErrors.submit && (
              <p role="alert" className="text-xs text-rose-600 font-medium">
                {addErrors.submit}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="btn-secondary"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submittingAdd}
                className="btn-primary"
              >
                {submittingAdd ? "Menyimpan..." : "Simpan Bon"}
              </button>
            </div>
          </form>
        </div>
      </Modal>

      <NomorPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        nomorList={nomorList}
        onSelect={(item) => {
          setBonNama(item.NAMA_PEMILIK || "");
          setBonTelp(item.NOMOR_TUJUAN || "");
        }}
      />

      <Modal
        open={Boolean(editBonTarget)}
        onClose={() => !editBonBusy && setEditBonTarget(null)}
        preventClose={editBonBusy}
        maxWidth="max-w-md"
        ariaLabelledBy="edit-bon-title"
      >
        {editBonTarget && (
          <BonEditForm
            key={editBonTarget.ID_BON}
            bon={editBonTarget}
            onClose={() => setEditBonTarget(null)}
            onBusyChange={setEditBonBusy}
          />
        )}
      </Modal>

      <PayBonEditModal
        open={Boolean(editPaymentTarget)}
        payment={editPaymentTarget?.payment || null}
        customerName={editPaymentTarget?.customerName || ""}
        onClose={() => setEditPaymentTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deletePaymentTarget)}
        title="Batalkan / Hapus Pembayaran Bon?"
        message={
          deletePaymentTarget
            ? `Pembayaran bon ${deletePaymentTarget.customerName || ""} senilai ${formatRupiah(
                deletePaymentTarget.NOMINAL_BAYAR,
              )} akan dibatalkan. Saldo kas (${
                deletePaymentTarget.METODE_BAYAR || "CASH"
              }) akan otomatis berkurang dan sisa utang pelanggan bertambah kembali.`
            : ""
        }
        confirmLabel="Ya, Batalkan Pembayaran"
        danger
        busy={deletingPayment}
        onConfirm={handleConfirmDeletePayment}
        onCancel={() => setDeletePaymentTarget(null)}
      />

      <ConfirmModal
        open={confirmBulkSelected}
        title={`Hapus ${selectedIds.length} Bon Terpilih?`}
        message={`${selectedIds.length} bon yang dipilih beserta riwayat pembayaran terkait akan ditandai terhapus (soft-delete) dan ringkasan piutang akan diperbarui.`}
        confirmLabel={`Hapus ${selectedIds.length} Bon`}
        danger
        busy={deletingBulk}
        onConfirm={handleConfirmBulkDelete}
        onCancel={() => setConfirmBulkSelected(false)}
      />

      {/* Explicit Yes/No Modal for Purge All Bon (Sapu Bersih Total & Pulihkan Saldo) */}
      <Modal
        open={purgeOpen}
        onClose={() => !purging && setPurgeOpen(false)}
        preventClose={purging}
        maxWidth="max-w-md"
        ariaLabelledBy="purge-all-bon-title"
      >
        <div className="p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-xl bg-rose-100 text-rose-600 shrink-0">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="purge-all-bon-title"
                className="text-sm sm:text-base font-bold text-slate-800"
              >
                Hapus Semua Bon &amp; Pulihkan Saldo?
              </h3>
              <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                Sapu bersih seluruh piutang bon beserta riwayat pelunasan dan
                transaksi asal bon terkait agar pembukuan dan saldo kas kembali
                bersih.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 space-y-2 text-[11px] text-slate-700">
            <div>
              <p className="font-bold text-rose-800">
                Jumlah data yang akan dihapus:
              </p>
              <ul className="mt-1 space-y-0.5 font-mono tabular-nums text-slate-800">
                <li>
                  • <strong>{purgeSummary.bonCount}</strong> Tagihan Bon
                </li>
                <li>
                  • <strong>{purgeSummary.paymentCount}</strong> Riwayat
                  Pelunasan / Mutasi Bon
                </li>
                <li>
                  • <strong>{purgeSummary.trxCount}</strong> Transaksi Asal Bon
                  di Riwayat Transaksi
                </li>
              </ul>
            </div>

            <div className="rounded-lg bg-white/90 border border-rose-200/80 p-2.5 space-y-1 font-mono tabular-nums">
              <p className="font-sans text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Pratinjau Pemulihan Saldo:
              </p>
              <p className="text-slate-800">
                Saldo Cash:{" "}
                <strong
                  className={
                    purgeSummary.deltaCash >= 0
                      ? "text-emerald-700"
                      : "text-rose-700"
                  }
                >
                  {purgeSummary.deltaCash > 0 ? "+" : ""}
                  {formatRupiah(purgeSummary.deltaCash)}
                </strong>
              </p>
              <p className="text-slate-800">
                Saldo Digital:{" "}
                <strong
                  className={
                    purgeSummary.deltaSaldo >= 0
                      ? "text-emerald-700"
                      : "text-rose-700"
                  }
                >
                  {purgeSummary.deltaSaldo > 0 ? "+" : ""}
                  {formatRupiah(purgeSummary.deltaSaldo)}
                </strong>
              </p>
            </div>

            <div>
              <p className="font-bold text-emerald-800">Yang tetap aman:</p>
              <p className="mt-0.5">
                Transaksi <strong>LUNAS</strong>, <strong>Modal Awal</strong>,{" "}
                <strong>Pengeluaran Kas / StartUp</strong>,{" "}
                <strong>MASTER</strong>, dan <strong>Buku Nomor</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={purging}
              onClick={() => setPurgeOpen(false)}
              className="btn-secondary"
            >
              Tidak, Batalkan
            </button>
            <button
              type="button"
              disabled={purging}
              onClick={handleConfirmPurgeAllBon}
              className="btn-danger"
            >
              {purging
                ? "Memproses..."
                : "Iya, Hapus Semua Bon & Pulihkan Saldo"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
