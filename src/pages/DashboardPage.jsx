import { useMemo } from "react";
import {
  ArrowRight,
  Banknote,
  ChevronRight,
  Coins,
  PlusCircle,
  Receipt,
  Smartphone,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { GlassCard } from "../components/GlassCard.jsx";
import { useApp } from "../context/appContextObj.js";
import { formatRupiah, toSafeNumber } from "../utils/format.js";
import {
  extractTimeHHMM,
  formatDateOnly,
  getTodayDateKey,
  toDateKey,
} from "../utils/dateUtils.js";
import { getTransactionDelta } from "../utils/transactionMath.js";

export function DashboardPage({ onNavigate }) {
  const { snapshot, isLoading, setActiveTab } = useApp();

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

  return (
    <div className="space-y-3">
      {/* 1. Three Primary Thumb-Friendly Actions at Top */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => go("transaksi")}
          className="btn-primary h-auto py-2 px-1.5 sm:px-3 text-[11px] sm:text-xs flex-col sm:flex-row gap-1 leading-tight text-center"
        >
          <PlusCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Transaksi Baru</span>
        </button>

        <button
          type="button"
          onClick={() => go("pengeluaran", "EXPENSE")}
          className="btn-secondary h-auto py-2 px-1.5 sm:px-3 text-[11px] sm:text-xs flex-col sm:flex-row gap-1 leading-tight text-center"
        >
          <TrendingDown
            className="w-3.5 h-3.5 text-rose-500 shrink-0"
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
            className="w-3.5 h-3.5 text-violet-600 shrink-0"
            aria-hidden="true"
          />
          <span>Bayar Bon</span>
        </button>
      </div>

      {/* 2. Unified Main Balance Panel */}
      <GlassCard
        padding="p-3 sm:p-4"
        className="bg-gradient-to-br from-white/85 via-white/70 to-violet-50/70"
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
          <div className="w-8 h-8 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>

        <div className="mt-3 pt-2.5 border-t border-violet-100/80 grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
              <Banknote
                className="w-3.5 h-3.5 text-violet-600 shrink-0"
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
                className="w-3.5 h-3.5 text-purple-600 shrink-0"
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
              className="w-3.5 h-3.5 text-emerald-600 shrink-0"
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
              className="w-3.5 h-3.5 text-rose-500 shrink-0"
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
    </div>
  );
}
