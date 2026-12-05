import { useMemo, useState } from "react";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  CalendarClock,
  Pencil,
  Plus,
  Trash2,
  TrendingDown,
  X,
} from "lucide-react";
import { ConfirmModal } from "../components/ConfirmModal.jsx";
import { GlassCard } from "../components/GlassCard.jsx";
import { Modal } from "../components/Modal.jsx";
import { useApp } from "../context/appContextObj.js";
import { formatErrorForUser } from "../utils/errorMapper.js";
import { formatRupiah, generateClientId } from "../utils/format.js";
import {
  buildLocalTimestamp,
  extractTimeHHMM,
  formatDateHeaderID,
  getTodayDateKey,
  toDateKey,
} from "../utils/dateUtils.js";

const EXPENSE_CATEGORIES = [
  { value: "PENGELUARAN_STARTUP", label: "Pengeluaran StartUp" },
  { value: "BIAYA_OPERASIONAL", label: "Biaya Operasional / Perlengkapan" },
  { value: "ADMIN_BANK", label: "Biaya Admin Bank / Aplikasi" },
  { value: "TARIK_PRIBADI", label: "Tarik Pribadi" },
];

const INCOME_CATEGORIES = [
  { value: "MODAL_AWAL", label: "Modal Awal" },
  { value: "TOPUP_SALDO", label: "Topup Saldo Digital" },
  { value: "LAINNYA", label: "Penyesuaian Kas" },
];

const OPERATIONAL_SET = new Set([
  "BIAYA_OPERASIONAL",
  "ADMIN_BANK",
  "TARIK_PRIBADI",
]);

const FILTER_TABS = [
  { id: "ALL", label: "Semua" },
  { id: "STARTUP", label: "StartUp" },
  { id: "OPERATIONAL", label: "Operasional & Admin" },
  { id: "INCOME", label: "Modal & Topup" },
];

const EXPENSE_SET = new Set(EXPENSE_CATEGORIES.map((c) => c.value));

function categoryLabel(code) {
  if (code === "PEMBAYARAN_BON") return "Pembayaran Bon";
  const all = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];
  return all.find((c) => c.value === code)?.label || code;
}

function MutasiEditForm({ mutasi, onClose, onBusyChange }) {
  const { mutate } = useApp();
  const [tanggal, setTanggal] = useState(
    () => toDateKey(mutasi.TIMESTAMP) || getTodayDateKey(),
  );
  const [kategori, setKategori] = useState(
    () => mutasi.KATEGORI_MUTASI || "BIAYA_OPERASIONAL",
  );
  const [jenisAset, setJenisAset] = useState(() =>
    mutasi.JENIS_ASET === "SALDO" ? "SALDO" : "CASH",
  );
  const [nominal, setNominal] = useState(() =>
    String(Math.abs(Number(mutasi.NOMINAL_MUTASI) || 0) || ""),
  );
  const [keterangan, setKeterangan] = useState(() => mutasi.KETERANGAN || "");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isExpenseCat = EXPENSE_SET.has(kategori);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const num = Number(nominal);
    if (!tanggal) return setError("Tanggal wajib diisi.");
    if (!Number.isFinite(num) || num <= 0) {
      return setError("Nominal harus lebih dari 0.");
    }
    if (isExpenseCat && !keterangan.trim()) {
      return setError("Keterangan wajib diisi untuk pengeluaran.");
    }

    setSubmitting(true);
    onBusyChange?.(true);
    setError("");
    try {
      const signedNominal = isExpenseCat ? -Math.abs(num) : Math.abs(num);
      const timestamp = buildLocalTimestamp(tanggal, mutasi.TIMESTAMP);
      await mutate(
        "update_mutasi",
        {
          id_mutasi: mutasi.ID_MUTASI,
          timestamp,
          jenis_aset: jenisAset,
          kategori_mutasi: kategori,
          nominal_mutasi: signedNominal,
          keterangan: keterangan.trim() || categoryLabel(kategori),
        },
        "Catatan mutasi kas diperbarui.",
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
            id="edit-mutasi-title"
            className="text-sm sm:text-base font-bold text-slate-800"
          >
            Edit Mutasi / Pengeluaran
          </h2>
          <p className="text-[10px] font-mono text-slate-400">
            {mutasi.ID_MUTASI}
          </p>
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

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="emut-tgl"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Tanggal
            </label>
            <input
              id="emut-tgl"
              type="date"
              value={tanggal}
              onChange={(e) => setTanggal(e.target.value)}
              className="glass-input"
            />
          </div>
          <div>
            <label
              htmlFor="emut-kat"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Kategori
            </label>
            <select
              id="emut-kat"
              value={kategori}
              onChange={(e) => setKategori(e.target.value)}
              className="glass-input"
            >
              <optgroup label="Pengeluaran (-)">
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Masuk / Penyesuaian (+)">
                {INCOME_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
                {kategori === "PEMBAYARAN_BON" && (
                  <option value="PEMBAYARAN_BON">Pembayaran Bon</option>
                )}
              </optgroup>
            </select>
          </div>
        </div>

        <div>
          <p className="text-[11px] font-semibold text-slate-600 mb-1">
            Sumber Dana / Aset
          </p>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: "CASH", label: "Cash (Laci)" },
              { id: "SALDO", label: "Saldo Digital" },
            ].map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setJenisAset(a.id)}
                className={`rounded-xl border h-9 text-xs font-bold cursor-pointer transition-colors ${
                  jenisAset === a.id
                    ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600"
                    : "bg-white/80 text-slate-700 border-violet-200/80"
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label
            htmlFor="emut-nominal"
            className="block text-[11px] font-semibold text-slate-600 mb-1"
          >
            Nominal (Rp) *
          </label>
          <input
            id="emut-nominal"
            type="number"
            min="1"
            value={nominal}
            onChange={(e) => setNominal(e.target.value)}
            className="glass-input font-mono tabular-nums"
          />
          {Number(nominal) > 0 && (
            <p
              className={`mt-1 text-[11px] font-semibold font-mono tabular-nums ${isExpenseCat ? "text-rose-600" : "text-emerald-700"}`}
            >
              {isExpenseCat ? "Keluar: -" : "Masuk: +"}
              {formatRupiah(Number(nominal))}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="emut-ket"
            className="block text-[11px] font-semibold text-slate-600 mb-1"
          >
            Keterangan {isExpenseCat ? "*" : "(Opsional)"}
          </label>
          <input
            id="emut-ket"
            type="text"
            value={keterangan}
            onChange={(e) => setKeterangan(e.target.value)}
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

export function PengeluaranPage({ initialMode = "" }) {
  const { snapshot, isLoading, pendingIds, mutate } = useApp();

  const [mode, setMode] = useState(() =>
    initialMode === "INCOME" ? "INCOME" : "EXPENSE",
  );
  const [tanggal, setTanggal] = useState(getTodayDateKey);
  const [kategori, setKategori] = useState(() =>
    initialMode === "INCOME" ? "MODAL_AWAL" : "PENGELUARAN_STARTUP",
  );
  const [jenisAset, setJenisAset] = useState("CASH");
  const [nominal, setNominal] = useState("");
  const [keterangan, setKeterangan] = useState("");
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const [historyFilter, setHistoryFilter] = useState("ALL");
  const [editTarget, setEditTarget] = useState(null);
  const [editBusy, setEditBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const isBackdated = tanggal !== getTodayDateKey();
  const activeCategories =
    mode === "EXPENSE" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;

  const activeMutasi = useMemo(
    () => (snapshot.mutasi_kas || []).filter((m) => m.DIHAPUS !== "YA"),
    [snapshot.mutasi_kas],
  );

  // Compute unified expense summary (NOMINAL_MUTASI < 0)
  const expenseSummary = useMemo(() => {
    let total = 0;
    let startup = 0;
    let operational = 0;

    for (const m of activeMutasi) {
      const val = Number(m.NOMINAL_MUTASI) || 0;
      if (val >= 0) continue;
      const absVal = Math.abs(val);
      total += absVal;
      if (m.KATEGORI_MUTASI === "PENGELUARAN_STARTUP") {
        startup += absVal;
      } else if (OPERATIONAL_SET.has(m.KATEGORI_MUTASI)) {
        operational += absVal;
      }
    }
    return { total, startup, operational };
  }, [activeMutasi]);

  const filteredMutasi = useMemo(() => {
    return activeMutasi.filter((m) => {
      const val = Number(m.NOMINAL_MUTASI) || 0;
      if (historyFilter === "STARTUP")
        return m.KATEGORI_MUTASI === "PENGELUARAN_STARTUP";
      if (historyFilter === "OPERATIONAL")
        return OPERATIONAL_SET.has(m.KATEGORI_MUTASI) && val < 0;
      if (historyFilter === "INCOME") return val >= 0;
      return true;
    });
  }, [activeMutasi, historyFilter]);

  const groupedByDate = useMemo(() => {
    const groups = new Map();
    for (const m of filteredMutasi) {
      const dateKey = toDateKey(m.TIMESTAMP) || "LAINNYA";
      if (!groups.has(dateKey)) {
        groups.set(dateKey, { dateKey, items: [] });
      }
      groups.get(dateKey).items.push(m);
    }
    return Array.from(groups.values()).sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey),
    );
  }, [filteredMutasi]);

  const handleModeSwitch = (nextMode) => {
    setMode(nextMode);
    setKategori(nextMode === "EXPENSE" ? "PENGELUARAN_STARTUP" : "MODAL_AWAL");
    setErrors({});
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const num = Number(nominal);
    const nextErr = {};
    if (!tanggal) nextErr.tanggal = "Tanggal wajib diisi.";
    if (!Number.isFinite(num) || num <= 0) {
      nextErr.nominal = "Nominal harus angka lebih dari 0.";
    }
    if (mode === "EXPENSE" && !keterangan.trim()) {
      nextErr.keterangan = "Keterangan wajib diisi saat mencatat pengeluaran.";
    }
    setErrors(nextErr);
    if (Object.keys(nextErr).length > 0) return;

    setSubmitting(true);
    try {
      const signedNominal = mode === "EXPENSE" ? -Math.abs(num) : Math.abs(num);
      const timestamp = buildLocalTimestamp(tanggal);
      await mutate(
        "add_mutasi",
        {
          id_mutasi: generateClientId("MTS"),
          timestamp,
          jenis_aset: jenisAset,
          kategori_mutasi: kategori,
          nominal_mutasi: signedNominal,
          keterangan: keterangan.trim() || categoryLabel(kategori),
          referensi_id: "",
        },
        mode === "EXPENSE"
          ? "Pengeluaran berhasil dicatat."
          : "Modal / Topup berhasil dicatat.",
      );
      setNominal("");
      setKeterangan("");
      setErrors({});
    } catch {
      // Handled in AppContext
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      const linkedPay =
        deleteTarget.KATEGORI_MUTASI === "PEMBAYARAN_BON"
          ? (snapshot.pembayaran_bon || []).find(
              (p) =>
                p.DIHAPUS !== "YA" &&
                (p.ID_PEMBAYARAN === deleteTarget.REFERENSI_ID ||
                  `MTS-${p.ID_PEMBAYARAN}` === deleteTarget.ID_MUTASI),
            )
          : null;

      if (linkedPay) {
        await mutate(
          "soft_delete",
          { sheet: "PEMBAYARAN_BON", id: linkedPay.ID_PEMBAYARAN },
          "Pembayaran bon dibatalkan & saldo dikembalikan.",
        );
      } else {
        await mutate(
          "soft_delete",
          { sheet: "MUTASI_KAS", id: deleteTarget.ID_MUTASI },
          "Catatan mutasi dihapus.",
        );
      }
      setDeleteTarget(null);
    } catch {
      // Handled in AppContext
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-800">
          Pengeluaran & Kas
        </h1>
        <p className="text-[11px] sm:text-xs text-slate-500">
          Catat pengeluaran StartUp, operasional, modal awal, dan topup saldo.
        </p>
      </div>

      {/* 1. Unified Summary Card */}
      <GlassCard
        padding="p-3 sm:p-4"
        className="bg-gradient-to-br from-white/85 via-white/70 to-rose-50/40"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Total Pengeluaran
            </p>
            {isLoading ? (
              <div className="skeleton h-7 w-36 mt-1" />
            ) : (
              <p className="mt-0.5 text-lg sm:text-2xl font-extrabold font-mono tabular-nums text-rose-600 truncate">
                -{formatRupiah(expenseSummary.total)}
              </p>
            )}
          </div>
          <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
            <TrendingDown className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>

        <div className="mt-2.5 pt-2.5 border-t border-violet-100/80 grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-medium text-slate-500">
              StartUp
            </span>
            <p className="mt-0.5 text-xs sm:text-sm font-bold font-mono tabular-nums text-violet-700 truncate">
              -{formatRupiah(expenseSummary.startup)}
            </p>
          </div>
          <div className="min-w-0 pl-3 border-l border-violet-100/80">
            <span className="text-[11px] font-medium text-slate-500">
              Operasional & Admin
            </span>
            <p className="mt-0.5 text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-800 truncate">
              -{formatRupiah(expenseSummary.operational)}
            </p>
          </div>
        </div>
      </GlassCard>

      {/* 2. Expense & Cash Input Form */}
      <GlassCard>
        <div className="grid grid-cols-2 gap-2 mb-3">
          <button
            type="button"
            onClick={() => handleModeSwitch("EXPENSE")}
            className={`flex items-center justify-center gap-1.5 rounded-xl border h-9 px-2.5 text-xs font-bold cursor-pointer transition-all ${
              mode === "EXPENSE"
                ? "bg-rose-600 text-white border-rose-600 shadow-sm"
                : "bg-white/80 text-slate-700 border-violet-200/80 hover:bg-violet-50"
            }`}
          >
            <ArrowDownCircle
              className="w-3.5 h-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>Pengeluaran (-)</span>
          </button>

          <button
            type="button"
            onClick={() => handleModeSwitch("INCOME")}
            className={`flex items-center justify-center gap-1.5 rounded-xl border h-9 px-2.5 text-xs font-bold cursor-pointer transition-all ${
              mode === "INCOME"
                ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                : "bg-white/80 text-slate-700 border-violet-200/80 hover:bg-violet-50"
            }`}
          >
            <ArrowUpCircle
              className="w-3.5 h-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>Modal / Topup (+)</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <div className="grid grid-cols-2 gap-2.5">
            {/* 1. Tanggal */}
            <div>
              <label
                htmlFor="peng-tanggal"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Tanggal
              </label>
              <input
                id="peng-tanggal"
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="glass-input"
              />
              {errors.tanggal && (
                <p className="mt-1 text-[11px] text-rose-600">
                  {errors.tanggal}
                </p>
              )}
            </div>

            {/* 2. Kategori */}
            <div>
              <label
                htmlFor="peng-kategori"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Kategori
              </label>
              <select
                id="peng-kategori"
                value={kategori}
                onChange={(e) => setKategori(e.target.value)}
                className="glass-input"
              >
                {activeCategories.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isBackdated && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-900">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <CalendarClock
                  className="w-3.5 h-3.5 text-amber-600 shrink-0"
                  aria-hidden="true"
                />
                Mode Input Tanggal Sebelumnya ({tanggal})
              </span>
              <button
                type="button"
                onClick={() => setTanggal(getTodayDateKey())}
                className="font-bold text-violet-700 hover:text-violet-900 cursor-pointer shrink-0"
              >
                Reset
              </button>
            </div>
          )}

          {/* 3. Sumber Dana / Aset */}
          <div>
            <p className="text-[11px] font-semibold text-slate-600 mb-1">
              Sumber Dana / Aset
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: "CASH", label: "Cash (Laci)" },
                { id: "SALDO", label: "Saldo Digital" },
              ].map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setJenisAset(a.id)}
                  className={`rounded-xl border h-9 text-xs font-bold cursor-pointer transition-colors ${
                    jenisAset === a.id
                      ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600"
                      : "bg-white/80 text-slate-700 border-violet-200/80 hover:bg-violet-50"
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* 4. Nominal */}
            <div>
              <label
                htmlFor="peng-nominal"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Nominal (Rp) *
              </label>
              <input
                id="peng-nominal"
                type="number"
                min="1"
                value={nominal}
                onChange={(e) => setNominal(e.target.value)}
                placeholder="150000"
                className="glass-input font-mono tabular-nums"
              />
              {Number(nominal) > 0 && (
                <p className="mt-1 text-[11px] font-semibold font-mono tabular-nums text-violet-700">
                  {mode === "EXPENSE"
                    ? "Dicatat keluar: -"
                    : "Dicatat masuk: +"}
                  {formatRupiah(Number(nominal))}
                </p>
              )}
              {errors.nominal && (
                <p className="mt-1 text-[11px] text-rose-600">
                  {errors.nominal}
                </p>
              )}
            </div>

            {/* 5. Keterangan */}
            <div>
              <label
                htmlFor="peng-ket"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Keterangan {mode === "EXPENSE" ? "*" : "(Opsional)"}
              </label>
              <input
                id="peng-ket"
                type="text"
                value={keterangan}
                onChange={(e) => setKeterangan(e.target.value)}
                placeholder={
                  mode === "EXPENSE"
                    ? "Contoh: Beli banner & akrilik kartu"
                    : "Contoh: Modal awal laci / Topup Orderkuota"
                }
                className="glass-input"
              />
              {errors.keterangan && (
                <p className="mt-1 text-[11px] text-rose-600">
                  {errors.keterangan}
                </p>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn-primary w-full sm:w-auto"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {submitting
              ? "Menyimpan..."
              : mode === "EXPENSE"
                ? "Simpan Pengeluaran"
                : "Simpan Modal / Topup"}
          </button>
        </form>
      </GlassCard>

      {/* 3. Filter Tabs & Grouped History */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-1.5">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setHistoryFilter(tab.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold border cursor-pointer transition-colors ${
                historyFilter === tab.id
                  ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600"
                  : "bg-white/80 text-slate-600 border-violet-200/80 hover:bg-violet-50"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <GlassCard className="space-y-2.5">
            <div className="skeleton h-4 w-32" />
            <div className="skeleton h-10 w-full" />
            <div className="skeleton h-10 w-full" />
          </GlassCard>
        ) : groupedByDate.length === 0 ? (
          <GlassCard>
            <p className="text-center text-xs sm:text-sm text-slate-500 py-6">
              Belum ada riwayat pada kategori ini.
            </p>
          </GlassCard>
        ) : (
          groupedByDate.map((group) => (
            <GlassCard
              key={group.dateKey}
              padding="p-0"
              className="overflow-hidden"
            >
              <div className="px-3 py-1.5 bg-violet-50/75 border-b border-violet-100/80 flex items-center justify-between text-[11px] sm:text-xs">
                <span className="font-bold text-slate-800">
                  {formatDateHeaderID(group.dateKey)}
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {group.items.length} catatan
                </span>
              </div>

              <ul className="divide-y divide-violet-100/70">
                {group.items.map((m) => {
                  const val = Number(m.NOMINAL_MUTASI) || 0;
                  const isStartup = m.KATEGORI_MUTASI === "PENGELUARAN_STARTUP";
                  return (
                    <li
                      key={m.ID_MUTASI}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                              isStartup
                                ? "bg-fuchsia-100 text-fuchsia-800"
                                : val < 0
                                  ? "bg-rose-100 text-rose-700"
                                  : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {categoryLabel(m.KATEGORI_MUTASI)}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-violet-100 text-violet-800">
                            {m.JENIS_ASET}
                          </span>
                          {pendingIds?.has(m.ID_MUTASI) && (
                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800">
                              Menunggu Sync
                            </span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm font-medium text-slate-800 mt-0.5 truncate">
                          {m.KETERANGAN || "-"}
                        </p>
                        {extractTimeHHMM(m.TIMESTAMP) && (
                          <p className="text-[10px] text-slate-400 font-mono tabular-nums">
                            {extractTimeHHMM(m.TIMESTAMP)}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`text-xs sm:text-sm font-bold font-mono tabular-nums mr-0.5 ${
                            val >= 0 ? "text-emerald-700" : "text-rose-600"
                          }`}
                        >
                          {val > 0 ? "+" : ""}
                          {formatRupiah(val)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditTarget(m)}
                          title="Edit Catatan"
                          aria-label={`Edit catatan ${m.KETERANGAN || m.ID_MUTASI}`}
                          className="p-1 text-slate-400 hover:text-violet-700 rounded-lg hover:bg-violet-50 transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(m)}
                          aria-label={`Hapus catatan ${m.KETERANGAN || m.ID_MUTASI}`}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </GlassCard>
          ))
        )}
      </div>

      <Modal
        open={Boolean(editTarget)}
        onClose={() => !editBusy && setEditTarget(null)}
        preventClose={editBusy}
        maxWidth="max-w-md"
        ariaLabelledBy="edit-mutasi-title"
      >
        {editTarget && (
          <MutasiEditForm
            key={editTarget.ID_MUTASI}
            mutasi={editTarget}
            onClose={() => setEditTarget(null)}
            onBusyChange={setEditBusy}
          />
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.KATEGORI_MUTASI === "PEMBAYARAN_BON"
            ? "Batalkan Pembayaran Bon?"
            : "Hapus Catatan Mutasi?"
        }
        message={
          deleteTarget
            ? deleteTarget.KATEGORI_MUTASI === "PEMBAYARAN_BON"
              ? `Pembayaran bon senilai ${formatRupiah(Math.abs(Number(deleteTarget.NOMINAL_MUTASI) || 0))} akan dibatalkan. Saldo kas berkurang dan sisa utang pelanggan bertambah kembali.`
              : `${categoryLabel(deleteTarget.KATEGORI_MUTASI)} senilai ${formatRupiah(
                  Math.abs(Number(deleteTarget.NOMINAL_MUTASI) || 0),
                )} akan dihapus.`
            : ""
        }
        confirmLabel={
          deleteTarget?.KATEGORI_MUTASI === "PEMBAYARAN_BON"
            ? "Ya, Batalkan"
            : "Hapus Catatan"
        }
        busy={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
