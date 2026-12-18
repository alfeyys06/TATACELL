import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  ChevronRight,
  Coins,
  PlusCircle,
  Receipt,
  Scale,
  Smartphone,
  TrendingDown,
  Wallet,
  X,
} from "lucide-react";
import { GlassCard } from "../components/GlassCard.jsx";
import { Modal } from "../components/Modal.jsx";
import { useApp } from "../context/appContextObj.js";
import {
  formatRupiah,
  generateClientId,
  toSafeNumber,
} from "../utils/format.js";
import {
  extractTimeHHMM,
  formatDateOnly,
  getNowTimestamp,
  getTodayDateKey,
  toDateKey,
} from "../utils/dateUtils.js";
import {
  computeReconciliationDiff,
  getTransactionDelta,
} from "../utils/transactionMath.js";

function formatSignedRupiah(val) {
  return `${val > 0 ? "+" : ""}${formatRupiah(val)}`;
}

export function DashboardPage({ onNavigate }) {
  const { snapshot, isLoading, setActiveTab, mutate } = useApp();

  const [reconOpen, setReconOpen] = useState(false);
  const [realCashInput, setRealCashInput] = useState("");
  const [realSaldoInput, setRealSaldoInput] = useState("");
  const [reconNote, setReconNote] = useState("");
  const [confirmReconStep, setConfirmReconStep] = useState(false);
  const [reconSubmitting, setReconSubmitting] = useState(false);

  const go = (tab, mode = "") => {
    if (onNavigate) onNavigate(tab, mode);
    else setActiveTab(tab);
  };

  const ringkasan = snapshot.ringkasan || {};
  const saldoCash = toSafeNumber(ringkasan["SALDO CASH SAAT INI"]);
  const saldoDigital = toSafeNumber(ringkasan["SALDO DIGITAL SAAT INI"]);
  const totalAset = saldoCash + saldoDigital;
  const totalPiutang = toSafeNumber(ringkasan["TOTAL PIUTANG TERSISA"]);

  const activeTrx = useMemo(
    () => (snapshot.transaksi || []).filter((t) => t.DIHAPUS !== "YA"),
    [snapshot.transaksi],
  );

  const activeBonCount = useMemo(
    () =>
      (snapshot.bon || []).filter(
        (b) => b.DIHAPUS !== "YA" && b.STATUS_BON !== "LUNAS",
      ).length,
    [snapshot.bon],
  );

  const totalPengeluaran = useMemo(() => {
    let sum = 0;
    for (const m of snapshot.mutasi_kas || []) {
      if (m.DIHAPUS === "YA") continue;
      const val = Number(m.NOMINAL_MUTASI) || 0;
      if (val < 0) sum += Math.abs(val);
    }
    return sum;
  }, [snapshot.mutasi_kas]);

  const todayStats = useMemo(() => {
    const todayKey = getTodayDateKey();
    let count = 0;
    let fee = 0;
    for (const t of activeTrx) {
      if (toDateKey(t.TIMESTAMP) === todayKey) {
        count++;
        fee += getTransactionDelta(t).totalFee;
      }
    }
    return { count, fee, todayKey };
  }, [activeTrx]);

  const latest5 = activeTrx.slice(0, 5);

  const recon = useMemo(
    () =>
      computeReconciliationDiff({
        systemCash: saldoCash,
        systemSaldo: saldoDigital,
        realCash: realCashInput === "" ? 0 : Number(realCashInput),
        realSaldo: realSaldoInput === "" ? 0 : Number(realSaldoInput),
      }),
    [saldoCash, saldoDigital, realCashInput, realSaldoInput],
  );

  const openReconModal = () => {
    setRealCashInput(String(saldoCash));
    setRealSaldoInput(String(saldoDigital));
    setReconNote("");
    setConfirmReconStep(false);
    setReconOpen(true);
  };

  const handleConfirmReconciliation = async () => {
    if (recon.isBalanced || reconSubmitting) return;
    setReconSubmitting(true);
    const note = reconNote.trim() || "Penyesuaian hasil cek saldo real harian";
    const ts = getNowTimestamp();
    try {
      if (recon.selisihCash !== 0) {
        await mutate(
          "add_mutasi",
          {
            id_mutasi: generateClientId("MTS"),
            timestamp: ts,
            jenis_aset: "CASH",
            kategori_mutasi: "PENYESUAIAN",
            nominal_mutasi: recon.selisihCash,
            keterangan: note,
            referensi_id: "",
          },
          "Penyesuaian Cash Laci berhasil dicatat.",
        );
      }
      if (recon.selisihSaldo !== 0) {
        await mutate(
          "add_mutasi",
          {
            id_mutasi: generateClientId("MTS"),
            timestamp: ts,
            jenis_aset: "SALDO",
            kategori_mutasi: "PENYESUAIAN",
            nominal_mutasi: recon.selisihSaldo,
            keterangan: note,
            referensi_id: "",
          },
          "Penyesuaian Saldo Digital berhasil dicatat.",
        );
      }
      setReconOpen(false);
      setConfirmReconStep(false);
    } catch {
      // Error toast handled by AppContext
    } finally {
      setReconSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* 1. Primary Thumb-Friendly Actions at Top */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        <button
          type="button"
          onClick={() => go("transaksi")}
          className="btn-primary h-auto py-2 px-1.5 sm:px-3 text-[11px] sm:text-xs flex-col sm:flex-row gap-1 leading-tight text-center"
        >
          <PlusCircle
            className="w-7 h-7 p-1.5 rounded-xl bg-white/25 shrink-0"
            aria-hidden="true"
          />
          <span>Transaksi Baru</span>
        </button>

        <button
          type="button"
          onClick={() => go("pengeluaran", "EXPENSE")}
          className="btn-secondary h-auto py-2 px-1.5 sm:px-3 text-[11px] sm:text-xs flex-col sm:flex-row gap-1 leading-tight text-center"
        >
          <TrendingDown
            className="w-7 h-7 p-1.5 clay-icon-bubble tone-rose"
            aria-hidden="true"
          />
          <span>Catat Pengeluaran</span>
        </button>

        <button
          type="button"
          onClick={() => go("bon", "BELUM_LUNAS")}
          className="btn-secondary h-auto py-2 px-1.5 sm:px-3 text-[11px] sm:text-xs flex-col sm:flex-row gap-1 leading-tight text-center"
        >
          <Receipt
            className="w-7 h-7 p-1.5 clay-icon-bubble tone-violet"
            aria-hidden="true"
          />
          <span>Bayar Bon</span>
        </button>

        <button
          type="button"
          onClick={openReconModal}
          className="btn-secondary h-auto py-2 px-1.5 sm:px-3 text-[11px] sm:text-xs flex-col sm:flex-row gap-1 leading-tight text-center"
        >
          <Scale
            className="w-7 h-7 p-1.5 clay-icon-bubble tone-mint"
            aria-hidden="true"
          />
          <span>Cek Saldo Real</span>
        </button>
      </div>

      {/* 2. Unified Main Balance Panel */}
      <GlassCard
        padding="p-3 sm:p-4"
        className="bg-gradient-to-br from-white via-[#FAF8FF] to-[#EDE5FF]"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Total Aset Aktif
            </p>
            {isLoading ? (
              <div className="skeleton h-7 w-40 mt-1" />
            ) : (
              <h1 className="mt-0.5 text-lg sm:text-2xl font-extrabold tracking-tight font-mono tabular-nums text-slate-900 truncate">
                {formatRupiah(totalAset)}
              </h1>
            )}
          </div>
          <div className="w-10 h-10 clay-icon-bubble tone-violet flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>

        <div className="mt-3 pt-2.5 border-t border-violet-100/80 grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
              <Banknote
                className="w-6 h-6 p-1 clay-icon-bubble tone-mint"
                aria-hidden="true"
              />
              <span>Cash Laci</span>
            </div>
            {isLoading ? (
              <div className="skeleton h-5 w-24 mt-1" />
            ) : (
              <p className="mt-0.5 text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-800 truncate">
                {formatRupiah(saldoCash)}
              </p>
            )}
          </div>

          <div className="min-w-0 pl-3 border-l border-violet-100/80">
            <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
              <Smartphone
                className="w-6 h-6 p-1 clay-icon-bubble tone-sky"
                aria-hidden="true"
              />
              <span>Saldo Digital</span>
            </div>
            {isLoading ? (
              <div className="skeleton h-5 w-24 mt-1" />
            ) : (
              <p className="mt-0.5 text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-800 truncate">
                {formatRupiah(saldoDigital)}
              </p>
            )}
          </div>
        </div>
      </GlassCard>

      {/* 3. Quick Operational Metric Strip (3 compact items) */}
      <div className="grid grid-cols-3 gap-2">
        <GlassCard padding="p-2.5 sm:p-3">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold text-slate-500 truncate">
              Fee Hari Ini
            </span>
            <Coins
              className="w-6 h-6 p-1 clay-icon-bubble tone-mint"
              aria-hidden="true"
            />
          </div>
          {isLoading ? (
            <div className="skeleton h-5 w-20 mt-1" />
          ) : (
            <p className="mt-1 text-xs sm:text-base font-bold font-mono tabular-nums text-emerald-700 truncate">
              +{formatRupiah(todayStats.fee)}
            </p>
          )}
          <p className="mt-0.5 text-[10px] sm:text-[11px] text-slate-500 font-mono tabular-nums truncate">
            {todayStats.count} trx
          </p>
        </GlassCard>

        <button
          type="button"
          onClick={() => go("bon", "BELUM_LUNAS")}
          className="glass-card p-2.5 sm:p-3 text-left transition-all hover:-translate-y-0.5 hover:border-violet-200 active:scale-[0.99] cursor-pointer"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold text-slate-500 truncate">
              Piutang Bon
            </span>
            <ChevronRight
              className="w-3.5 h-3.5 text-slate-400 shrink-0"
              aria-hidden="true"
            />
          </div>
          {isLoading ? (
            <div className="skeleton h-5 w-20 mt-1" />
          ) : (
            <p className="mt-1 text-xs sm:text-base font-bold font-mono tabular-nums text-amber-700 truncate">
              {formatRupiah(totalPiutang)}
            </p>
          )}
          <p className="mt-0.5 text-[10px] sm:text-[11px] text-slate-500 font-mono tabular-nums truncate">
            {activeBonCount} bon aktif
          </p>
        </button>

        <button
          type="button"
          onClick={() => go("pengeluaran")}
          className="glass-card p-2.5 sm:p-3 text-left transition-all hover:-translate-y-0.5 hover:border-violet-200 active:scale-[0.99] cursor-pointer"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold text-slate-500 truncate">
              Pengeluaran
            </span>
            <TrendingDown
              className="w-6 h-6 p-1 clay-icon-bubble tone-rose"
              aria-hidden="true"
            />
          </div>
          {isLoading ? (
            <div className="skeleton h-5 w-20 mt-1" />
          ) : (
            <p className="mt-1 text-xs sm:text-base font-bold font-mono tabular-nums text-rose-600 truncate">
              -{formatRupiah(totalPengeluaran)}
            </p>
          )}
          <p className="mt-0.5 text-[10px] sm:text-[11px] text-slate-500 truncate">
            StartUp & ops
          </p>
        </button>
      </div>

      {/* 4. Compact Recent Activity (Max 5 rows) */}
      <GlassCard padding="p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-violet-100/80">
          <h2 className="text-xs sm:text-sm font-bold tracking-tight text-slate-800">
            Aktivitas Terbaru
          </h2>
          <button
            type="button"
            onClick={() => go("keuangan")}
            className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-violet-700 hover:text-violet-900 cursor-pointer"
          >
            <span>Lihat semua</span>
            <ArrowRight className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>

        {isLoading ? (
          <div className="space-y-2 pt-2">
            <div className="skeleton h-9 w-full" />
            <div className="skeleton h-9 w-full" />
            <div className="skeleton h-9 w-full" />
          </div>
        ) : latest5.length === 0 ? (
          <div className="text-center py-6">
            <p className="text-xs sm:text-sm text-slate-500 mb-2.5">
              Belum ada transaksi yang tercatat.
            </p>
            <button
              type="button"
              onClick={() => go("transaksi")}
              className="btn-primary"
            >
              Catat Transaksi Pertama
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-violet-100/70">
            {latest5.map((t) => {
              const dateKey = toDateKey(t.TIMESTAMP);
              const timeStr = extractTimeHHMM(t.TIMESTAMP);
              const whenLabel =
                dateKey === todayStats.todayKey
                  ? timeStr || "Hari ini"
                  : `${formatDateOnly(t.TIMESTAMP)}${timeStr ? ` ${timeStr}` : ""}`;

              return (
                <li
                  key={t.ID_TRANSAKSI}
                  className="py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
                        {t.NAMA_LAYANAN}
                      </p>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${
                          t.STATUS_BAYAR === "LUNAS"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {t.STATUS_BAYAR}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {whenLabel}
                      {t.NAMA_PELANGGAN && t.NAMA_PELANGGAN !== "Umum"
                        ? ` • ${t.NAMA_PELANGGAN}`
                        : ""}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-800">
                      {formatRupiah(t.NOMINAL_PRODUK)}
                    </p>
                    <p className="text-[10px] sm:text-[11px] font-semibold font-mono tabular-nums text-emerald-600">
                      Fee +{formatRupiah(t.TOTAL_FEE)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>

      <Modal
        open={reconOpen}
        onClose={() => !reconSubmitting && setReconOpen(false)}
        ariaLabelledBy="recon-modal-title"
        preventClose={reconSubmitting}
      >
        <div className="p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-violet-100">
            <div>
              <h2
                id="recon-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900"
              >
                Cek Saldo Real / Tutup Kas
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Bandingkan uang fisik &amp; saldo aplikasi dengan pembukuan.
              </p>
            </div>
            <button
              type="button"
              onClick={() => !reconSubmitting && setReconOpen(false)}
              disabled={reconSubmitting}
              aria-label="Tutup modal cek saldo"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-violet-50 disabled:opacity-50"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <div className="flex items-center justify-between gap-1 mb-1">
                <label
                  htmlFor="recon-real-cash"
                  className="text-[11px] font-semibold text-slate-700"
                >
                  Cash Laci Real (Rp)
                </label>
                <button
                  type="button"
                  disabled={confirmReconStep || reconSubmitting}
                  onClick={() => setRealCashInput(String(saldoCash))}
                  className="text-[10px] font-semibold text-violet-700 hover:text-violet-900 disabled:opacity-40 cursor-pointer"
                >
                  Isi Sistem
                </button>
              </div>
              <input
                id="recon-real-cash"
                type="number"
                disabled={confirmReconStep || reconSubmitting}
                value={realCashInput}
                onChange={(e) => setRealCashInput(e.target.value)}
                placeholder="0"
                className="glass-input font-mono tabular-nums disabled:opacity-60"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-1 mb-1">
                <label
                  htmlFor="recon-real-saldo"
                  className="text-[11px] font-semibold text-slate-700"
                >
                  Saldo Digital Real (Rp)
                </label>
                <button
                  type="button"
                  disabled={confirmReconStep || reconSubmitting}
                  onClick={() => setRealSaldoInput(String(saldoDigital))}
                  className="text-[10px] font-semibold text-violet-700 hover:text-violet-900 disabled:opacity-40 cursor-pointer"
                >
                  Isi Sistem
                </button>
              </div>
              <input
                id="recon-real-saldo"
                type="number"
                disabled={confirmReconStep || reconSubmitting}
                value={realSaldoInput}
                onChange={(e) => setRealSaldoInput(e.target.value)}
                placeholder="0"
                className="glass-input font-mono tabular-nums disabled:opacity-60"
              />
            </div>
          </div>

          <div className="rounded-xl border border-violet-100 bg-violet-50/45 overflow-hidden">
            <table className="w-full text-[11px]">
              <thead className="bg-violet-100/60 text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-2.5 py-1.5">
                    Aset
                  </th>
                  <th className="text-right font-semibold px-2 py-1.5">
                    Sistem
                  </th>
                  <th className="text-right font-semibold px-2 py-1.5">Real</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">
                    Selisih
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-violet-100/80 font-mono tabular-nums">
                <tr>
                  <td className="px-2.5 py-1.5 font-sans font-semibold text-slate-700">
                    Cash Laci
                  </td>
                  <td className="px-2 py-1.5 text-right text-slate-600">
                    {formatRupiah(recon.systemCash)}
                  </td>
                  <td className="px-2 py-1.5 text-right text-slate-800 font-semibold">
                    {formatRupiah(recon.realCash)}
                  </td>
                  <td
                    className={`px-2.5 py-1.5 text-right font-bold ${
                      recon.selisihCash === 0
                        ? "text-emerald-700"
                        : recon.selisihCash > 0
                          ? "text-violet-700"
                          : "text-rose-600"
                    }`}
                  >
                    {formatSignedRupiah(recon.selisihCash)}
                  </td>
                </tr>
                <tr>
                  <td className="px-2.5 py-1.5 font-sans font-semibold text-slate-700">
                    Saldo Digital
                  </td>
                  <td className="px-2 py-1.5 text-right text-slate-600">
                    {formatRupiah(recon.systemSaldo)}
                  </td>
                  <td className="px-2 py-1.5 text-right text-slate-800 font-semibold">
                    {formatRupiah(recon.realSaldo)}
                  </td>
                  <td
                    className={`px-2.5 py-1.5 text-right font-bold ${
                      recon.selisihSaldo === 0
                        ? "text-emerald-700"
                        : recon.selisihSaldo > 0
                          ? "text-violet-700"
                          : "text-rose-600"
                    }`}
                  >
                    {formatSignedRupiah(recon.selisihSaldo)}
                  </td>
                </tr>
                <tr className="bg-white/70">
                  <td className="px-2.5 py-1.5 font-sans font-bold text-slate-900">
                    Total Aset Aktif
                  </td>
                  <td className="px-2 py-1.5 text-right font-semibold text-slate-700">
                    {formatRupiah(recon.systemTotal)}
                  </td>
                  <td className="px-2 py-1.5 text-right font-bold text-slate-900">
                    {formatRupiah(recon.realTotal)}
                  </td>
                  <td
                    className={`px-2.5 py-1.5 text-right font-bold ${
                      recon.selisihTotal === 0
                        ? "text-emerald-700"
                        : recon.selisihTotal > 0
                          ? "text-violet-700"
                          : "text-rose-600"
                    }`}
                  >
                    {formatSignedRupiah(recon.selisihTotal)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {recon.isBalanced ? (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              <CheckCircle2
                className="w-4 h-4 text-emerald-600 shrink-0"
                aria-hidden="true"
              />
              <span>Saldo Klop 100% — Pembukuan sesuai fisik.</span>
            </div>
          ) : (
            <div
              role="alert"
              className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px]"
            >
              <AlertTriangle
                className="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Ditemukan selisih antara fisik/aplikasi dengan pembukuan:
                </p>
                {recon.selisihCash !== 0 && (
                  <p className="font-mono tabular-nums">
                    Cash Laci: {formatSignedRupiah(recon.selisihCash)}
                  </p>
                )}
                {recon.selisihSaldo !== 0 && (
                  <p className="font-mono tabular-nums">
                    Saldo Digital: {formatSignedRupiah(recon.selisihSaldo)}
                  </p>
                )}
              </div>
            </div>
          )}

          {confirmReconStep ? (
            <div className="space-y-2.5 p-3 rounded-xl bg-rose-50/80 border border-rose-200">
              <p className="text-xs font-bold text-rose-900">
                Konfirmasi Catat Mutasi Penyesuaian
              </p>
              <p className="text-[11px] text-rose-800 leading-relaxed">
                Sistem akan mencatat mutasi kategori{" "}
                <span className="font-mono font-bold">PENYESUAIAN</span> untuk{" "}
                {recon.selisihCash !== 0 && (
                  <span className="font-mono tabular-nums font-bold">
                    CASH ({formatSignedRupiah(recon.selisihCash)})
                  </span>
                )}
                {recon.selisihCash !== 0 && recon.selisihSaldo !== 0 && " & "}
                {recon.selisihSaldo !== 0 && (
                  <span className="font-mono tabular-nums font-bold">
                    SALDO ({formatSignedRupiah(recon.selisihSaldo)})
                  </span>
                )}
                .
              </p>
              <div>
                <label
                  htmlFor="recon-note"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Catatan Penyesuaian (Opsional)
                </label>
                <input
                  id="recon-note"
                  type="text"
                  disabled={reconSubmitting}
                  value={reconNote}
                  onChange={(e) => setReconNote(e.target.value)}
                  placeholder="Penyesuaian hasil cek saldo real harian"
                  className="glass-input"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={reconSubmitting}
                  onClick={() => setConfirmReconStep(false)}
                  className="btn-secondary"
                >
                  Kembali
                </button>
                <button
                  type="button"
                  disabled={reconSubmitting}
                  onClick={handleConfirmReconciliation}
                  className="btn-primary"
                >
                  {reconSubmitting ? "Menyimpan..." : "Konfirmasi & Catat"}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReconOpen(false)}
                className="btn-secondary"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={recon.isBalanced || reconSubmitting}
                onClick={() => setConfirmReconStep(true)}
                className="btn-primary disabled:opacity-45"
              >
                Catat Penyesuaian Pembukuan
              </button>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
