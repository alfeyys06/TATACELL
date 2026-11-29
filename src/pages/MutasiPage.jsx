import { useMemo, useState } from "react";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  CalendarClock,
  Plus,
  Trash2,
} from "lucide-react";
import { ConfirmModal } from "../components/ConfirmModal.jsx";
import { DateRangeFilter } from "../components/DateRangeFilter.jsx";
import { GlassCard } from "../components/GlassCard.jsx";
import { useApp } from "../context/appContextObj.js";
import {
  formatDateTime,
  formatRupiah,
  generateClientId,
  getDateRangeBounds,
  isDateKeyInRange,
  nowTimeInput,
  todayDateInput,
  toLocalDateKey,
} from "../utils/format.js";

const KATEGORI_OPTIONS = [
  { value: "MODAL_AWAL", label: "Modal Awal", defaultArah: "MASUK" },
  { value: "TOPUP_SALDO", label: "Topup Saldo", defaultArah: "MASUK" },
  {
    value: "BIAYA_OPERASIONAL",
    label: "Biaya Operasional",
    defaultArah: "KELUAR",
  },
  {
    value: "TARIK_PRIBADI",
    label: "Tarik Pribadi (Prive)",
    defaultArah: "KELUAR",
  },
  { value: "LAINNYA", label: "Lainnya", defaultArah: "MASUK" },
];

export function MutasiPage() {
  const { snapshot, mutate } = useApp();

  const [tanggalMutasi, setTanggalMutasi] = useState(todayDateInput);
  const [jenisAset, setJenisAset] = useState("CASH");
  const [kategori, setKategori] = useState("MODAL_AWAL");
  const [arah, setArah] = useState("MASUK");
  const [nominal, setNominal] = useState("");
  const [keterangan, setKeterangan] = useState("");
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const [filterAset, setFilterAset] = useState("ALL");
  const [datePreset, setDatePreset] = useState("ALL");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const isBackdated = tanggalMutasi !== todayDateInput();
  const dateBounds = useMemo(
    () => getDateRangeBounds(datePreset, customFrom, customTo),
    [datePreset, customFrom, customTo],
  );

  const mutasiList = useMemo(() => {
    const active = (snapshot.mutasi_kas || []).filter(
      (m) => m.DIHAPUS !== "YA",
    );
    return active.filter((m) => {
      if (filterAset !== "ALL" && m.JENIS_ASET !== filterAset) return false;
      if (datePreset !== "ALL") {
        const key = toLocalDateKey(m.TIMESTAMP);
        if (!isDateKeyInRange(key, dateBounds)) return false;
      }
      return true;
    });
  }, [snapshot.mutasi_kas, filterAset, datePreset, dateBounds]);

  const filterSummary = useMemo(() => {
    let masuk = 0;
    let keluar = 0;
    for (const m of mutasiList) {
      const val = Number(m.NOMINAL_MUTASI) || 0;
      if (val >= 0) masuk += val;
      else keluar += Math.abs(val);
    }
    return { count: mutasiList.length, masuk, keluar };
  }, [mutasiList]);

  const handleKategoriChange = (val) => {
    setKategori(val);
    const found = KATEGORI_OPTIONS.find((k) => k.value === val);
    if (found) setArah(found.defaultArah);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const num = Number(nominal);
    const nextErr = {};
    if (!tanggalMutasi) nextErr.tanggal = "Tanggal mutasi wajib diisi.";
    if (!Number.isFinite(num) || num <= 0) {
      nextErr.nominal = "Nominal mutasi harus angka lebih dari 0.";
    }
    if (!keterangan.trim()) {
      nextErr.keterangan = "Keterangan mutasi wajib diisi.";
    }
    setErrors(nextErr);
    if (Object.keys(nextErr).length > 0) return;

    setSubmitting(true);
    try {
      const signedNominal = arah === "KELUAR" ? -Math.abs(num) : Math.abs(num);
      const timestamp = `${tanggalMutasi} ${nowTimeInput()}`;
      await mutate(
        "add_mutasi",
        {
          id_mutasi: generateClientId("MTS"),
          timestamp,
          jenis_aset: jenisAset,
          kategori_mutasi: kategori,
          nominal_mutasi: signedNominal,
          keterangan: keterangan.trim(),
          referensi_id: "",
        },
        `Mutasi ${jenisAset} berhasil dicatat.`,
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
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await mutate(
        "soft_delete",
        { sheet: "MUTASI_KAS", id: deleteTarget.ID_MUTASI },
        "Mutasi kas dihapus.",
      );
      setDeleteTarget(null);
    } catch {
      // Handled in AppContext
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-800">
          Mutasi Kas & Modal
        </h1>
        <p className="text-sm text-slate-500">
          Catat modal awal, topup saldo, biaya operasional, dan arus kas
          non-transaksi.
        </p>
      </div>

      {/* Add Mutation Form */}
      <GlassCard>
        <h2 className="text-base font-bold text-slate-800 mb-4">
          Catat Mutasi Baru
        </h2>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label
                htmlFor="mut-tanggal"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Tanggal Mutasi
              </label>
              <input
                id="mut-tanggal"
                type="date"
                value={tanggalMutasi}
                onChange={(e) => setTanggalMutasi(e.target.value)}
                className="glass-input"
              />
              {errors.tanggal && (
                <p className="mt-1 text-xs text-rose-600">{errors.tanggal}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="mut-aset"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Jenis Aset
              </label>
              <select
                id="mut-aset"
                value={jenisAset}
                onChange={(e) => setJenisAset(e.target.value)}
                className="glass-input"
              >
                <option value="CASH">CASH (Laci Tunai)</option>
                <option value="SALDO">SALDO (Digital / Bank)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="mut-kategori"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Kategori Mutasi
              </label>
              <select
                id="mut-kategori"
                value={kategori}
                onChange={(e) => handleKategoriChange(e.target.value)}
                className="glass-input"
              >
                {KATEGORI_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-600 mb-1.5">
                Arah Arus
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setArah("MASUK")}
                  className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-xs font-bold min-h-[44px] cursor-pointer ${
                    arah === "MASUK"
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-white/80 text-slate-700 border-violet-200/80"
                  }`}
                >
                  <ArrowUpCircle className="w-4 h-4" aria-hidden="true" />
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => setArah("KELUAR")}
                  className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-xs font-bold min-h-[44px] cursor-pointer ${
                    arah === "KELUAR"
                      ? "bg-rose-600 text-white border-rose-600"
                      : "bg-white/80 text-slate-700 border-violet-200/80"
                  }`}
                >
                  <ArrowDownCircle className="w-4 h-4" aria-hidden="true" />
                  Keluar
                </button>
              </div>
            </div>
          </div>

          {isBackdated && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 animate-fade-in-up">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <CalendarClock
                  className="w-4 h-4 text-amber-600 shrink-0"
                  aria-hidden="true"
                />
                Mode Input Tanggal Sebelumnya ({tanggalMutasi})
              </span>
              <button
                type="button"
                onClick={() => setTanggalMutasi(todayDateInput())}
                className="font-bold text-violet-700 hover:text-violet-900 cursor-pointer shrink-0"
              >
                Kembali ke Hari Ini
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="mut-nominal"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Nominal (Rp) *
              </label>
              <input
                id="mut-nominal"
                type="number"
                min="1"
                value={nominal}
                onChange={(e) => setNominal(e.target.value)}
                placeholder="500000"
                className="glass-input font-mono tabular-nums"
              />
              {Number(nominal) > 0 && (
                <p className="mt-1 text-[11px] font-semibold text-violet-700 font-mono tabular-nums">
                  = {formatRupiah(Number(nominal))}
                </p>
              )}
              {errors.nominal && (
                <p className="mt-1 text-xs text-rose-600">{errors.nominal}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="mut-ket"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Keterangan *
              </label>
              <input
                id="mut-ket"
                type="text"
                value={keterangan}
                onChange={(e) => setKeterangan(e.target.value)}
                placeholder="Contoh: Tambah saldo Orderkuota / Bayar WiFi"
                className="glass-input"
              />
              {errors.keterangan && (
                <p className="mt-1 text-xs text-rose-600">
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
            {submitting ? "Menyimpan..." : "Simpan Mutasi"}
          </button>
        </form>
      </GlassCard>

      {/* Mutation History with Date Range & Asset Filter */}
      <GlassCard>
        <div className="space-y-4 mb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h2 className="text-base font-bold text-slate-800">
              Riwayat Mutasi ({mutasiList.length})
            </h2>
            <div className="flex items-center gap-1.5">
              {["ALL", "CASH", "SALDO"].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilterAset(f)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                    filterAset === f
                      ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600"
                      : "bg-white/80 text-slate-600 border-violet-200/80 hover:bg-violet-50"
                  }`}
                >
                  {f === "ALL" ? "Semua Aset" : f}
                </button>
              ))}
            </div>
          </div>

          <DateRangeFilter
            preset={datePreset}
            customFrom={customFrom}
            customTo={customTo}
            onPresetChange={setDatePreset}
            onFromChange={setCustomFrom}
            onToChange={setCustomTo}
          />

          {(datePreset !== "ALL" || filterAset !== "ALL") && (
            <div className="rounded-xl bg-violet-50/80 border border-violet-200/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-semibold text-violet-900">
                Sub-Total Filter ({filterSummary.count} mutasi)
              </span>
              <div className="flex items-center gap-4 font-mono tabular-nums">
                <span className="text-emerald-700 font-bold">
                  Masuk: +{formatRupiah(filterSummary.masuk)}
                </span>
                <span className="text-rose-600 font-bold">
                  Keluar: -{formatRupiah(filterSummary.keluar)}
                </span>
              </div>
            </div>
          )}
        </div>

        {mutasiList.length === 0 ? (
          <p className="text-center text-sm text-slate-500 py-8">
            Belum ada mutasi kas untuk filter ini.
          </p>
        ) : (
          <div className="overflow-x-auto -mx-5 px-5">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-violet-100 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 pr-4">Waktu</th>
                  <th className="py-2.5 pr-4">Aset</th>
                  <th className="py-2.5 pr-4">Kategori</th>
                  <th className="py-2.5 pr-4">Keterangan</th>
                  <th className="py-2.5 pr-4 text-right">Nominal</th>
                  <th className="py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-violet-100/60">
                {mutasiList.map((m) => {
                  const val = Number(m.NOMINAL_MUTASI) || 0;
                  return (
                    <tr
                      key={m.ID_MUTASI}
                      className="hover:bg-violet-50/40 transition-colors"
                    >
                      <td className="py-3 pr-4 whitespace-nowrap text-xs text-slate-500">
                        {formatDateTime(m.TIMESTAMP)}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            m.JENIS_ASET === "CASH"
                              ? "bg-violet-100 text-violet-800"
                              : "bg-indigo-100 text-indigo-800"
                          }`}
                        >
                          {m.JENIS_ASET}
                        </span>
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap text-xs font-semibold text-slate-700">
                        {m.KATEGORI_MUTASI}
                      </td>
                      <td className="py-3 pr-4 text-slate-700">
                        {m.KETERANGAN || "-"}
                      </td>
                      <td
                        className={`py-3 pr-4 whitespace-nowrap text-right font-bold font-mono tabular-nums ${
                          val >= 0 ? "text-emerald-600" : "text-rose-600"
                        }`}
                      >
                        {val > 0 ? "+" : ""}
                        {formatRupiah(val)}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(m)}
                          aria-label={`Hapus mutasi ${m.KETERANGAN || m.ID_MUTASI}`}
                          className="p-2 text-slate-400 hover:text-rose-600 rounded-xl hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Mutasi Kas?"
        message={
          deleteTarget
            ? `Mutasi ${deleteTarget.KATEGORI_MUTASI} senilai ${formatRupiah(deleteTarget.NOMINAL_MUTASI)} akan dihapus.`
            : ""
        }
        confirmLabel="Hapus Mutasi"
        busy={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
