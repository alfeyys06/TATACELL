import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Banknote,
  CalendarDays,
  Check,
  Coins,
  PlusCircle,
  Receipt,
  ReceiptText,
  Search,
  Smartphone,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { ConfirmModal } from "../components/ConfirmModal.jsx";
import { DateRangeFilter } from "../components/DateRangeFilter.jsx";
import { GlassCard, KpiCard } from "../components/GlassCard.jsx";
import { useApp } from "../context/appContextObj.js";
import {
  formatDateTime,
  formatRupiah,
  getDateRangeBounds,
  isDateKeyInRange,
  todayDateInput,
  toLocalDateKey,
} from "../utils/format.js";

export function DashboardPage() {
  const { snapshot, isLoading, setActiveTab, mutate, addToast } = useApp();
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [datePreset, setDatePreset] = useState("ALL");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [trxSearch, setTrxSearch] = useState("");
  const [copiedReceiptId, setCopiedReceiptId] = useState("");

  const ringkasan = snapshot.ringkasan || {};
  const saldoCash = Number(ringkasan["SALDO CASH SAAT INI"]) || 0;
  const saldoDigital = Number(ringkasan["SALDO DIGITAL SAAT INI"]) || 0;
  const totalAset = saldoCash + saldoDigital;
  const totalFeeCash = Number(ringkasan["TOTAL FEE CASH"]) || 0;
  const totalFeeSaldo = Number(ringkasan["TOTAL FEE SALDO"]) || 0;
  const totalFee =
    Number(ringkasan["TOTAL PENDAPATAN FEE"]) || totalFeeCash + totalFeeSaldo;
  const totalOmzet = Number(ringkasan["TOTAL OMZET NOMINAL"]) || 0;
  const totalPiutang = Number(ringkasan["TOTAL PIUTANG TERSISA"]) || 0;
  const jumlahTransaksi = Number(ringkasan["JUMLAH TRANSAKSI"]) || 0;

  const activeTrx = useMemo(
    () => (snapshot.transaksi || []).filter((t) => t.DIHAPUS !== "YA"),
    [snapshot.transaksi],
  );

  const todayStats = useMemo(() => {
    const todayKey = todayDateInput();
    let count = 0;
    let omzet = 0;
    let fee = 0;
    for (const t of activeTrx) {
      if (toLocalDateKey(t.TIMESTAMP) === todayKey) {
        count++;
        omzet += Number(t.NOMINAL_PRODUK) || 0;
        fee += Number(t.TOTAL_FEE) || 0;
      }
    }
    return { count, omzet, fee, todayKey };
  }, [activeTrx]);

  const dateBounds = useMemo(
    () => getDateRangeBounds(datePreset, customFrom, customTo),
    [datePreset, customFrom, customTo],
  );

  const matchingTrx = useMemo(() => {
    const q = trxSearch.trim().toLowerCase();
    return activeTrx.filter((t) => {
      if (datePreset !== "ALL") {
        const key = toLocalDateKey(t.TIMESTAMP);
        if (!isDateKeyInRange(key, dateBounds)) return false;
      }
      if (!q) return true;
      return (
        String(t.NAMA_PELANGGAN || "")
          .toLowerCase()
          .includes(q) ||
        String(t.NOMOR_TUJUAN || "")
          .toLowerCase()
          .includes(q) ||
        String(t.NAMA_LAYANAN || "")
          .toLowerCase()
          .includes(q)
      );
    });
  }, [activeTrx, datePreset, dateBounds, trxSearch]);

  const filterSubtotal = useMemo(() => {
    let omzet = 0;
    let fee = 0;
    for (const t of matchingTrx) {
      omzet += Number(t.NOMINAL_PRODUK) || 0;
      fee += Number(t.TOTAL_FEE) || 0;
    }
    return { count: matchingTrx.length, omzet, fee };
  }, [matchingTrx]);

  const visibleTrx = matchingTrx.slice(0, 10);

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
      await mutate(
        "soft_delete",
        { sheet: "TRANSAKSI", id: deleteTarget.ID_TRANSAKSI },
        "Transaksi dihapus.",
      );
      setDeleteTarget(null);
    } catch {
      // Toast handled by mutate
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-800">
            Ringkasan Toko
          </h1>
          <p className="text-sm text-slate-500">
            Pantau kas laci, saldo digital, laba fee, dan piutang secara
            real-time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("transaksi")}
            className="btn-primary"
          >
            <PlusCircle className="w-4 h-4" aria-hidden="true" />
            Transaksi Baru
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("mutasi")}
            className="btn-secondary"
          >
            <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
            Catat Mutasi
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("bon")}
            className="btn-secondary"
          >
            <Receipt className="w-4 h-4" aria-hidden="true" />
            Bayar Bon
          </button>
        </div>
      </div>

      {/* Today's Snapshot Strip */}
      <GlassCard
        padding="p-4"
        className="border-violet-200/80 bg-gradient-to-r from-violet-50/80 via-white/75 to-purple-50/80"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
              <CalendarDays className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-violet-800">
                Ringkasan Hari Ini
              </p>
              <p className="text-xs text-slate-500">
                Performa operasional tanggal {todayStats.todayKey}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:gap-6 text-left sm:text-right">
            <div>
              <p className="text-[11px] font-medium text-slate-500">
                Transaksi
              </p>
              <p className="text-sm sm:text-base font-bold text-slate-800 font-mono tabular-nums">
                {todayStats.count} trx
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500">
                Omzet Hari Ini
              </p>
              <p className="text-sm sm:text-base font-bold text-violet-700 font-mono tabular-nums">
                {formatRupiah(todayStats.omzet)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500">
                Fee Hari Ini
              </p>
              <p className="text-sm sm:text-base font-bold text-emerald-600 font-mono tabular-nums">
                +{formatRupiah(todayStats.fee)}
              </p>
            </div>
          </div>
        </div>
      </GlassCard>

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <KpiCard
          label="Saldo Cash Laci"
          value={formatRupiah(saldoCash)}
          subtext="Uang tunai fisik di kasir"
          icon={Banknote}
          accent="violet"
          isLoading={isLoading}
          delayMs={0}
        />
        <KpiCard
          label="Saldo Digital"
          value={formatRupiah(saldoDigital)}
          subtext="Gabungan saldo aplikasi & bank"
          icon={Smartphone}
          accent="purple"
          isLoading={isLoading}
          delayMs={40}
        />
        <KpiCard
          label="Total Aset (Cash + Digital)"
          value={formatRupiah(totalAset)}
          subtext="Total modal operasional aktif"
          icon={Wallet}
          accent="sky"
          isLoading={isLoading}
          delayMs={80}
        />
        <KpiCard
          label="Total Pendapatan Fee"
          value={formatRupiah(totalFee)}
          subtext={`Cash: ${formatRupiah(totalFeeCash)} • Saldo: ${formatRupiah(totalFeeSaldo)}`}
          icon={Coins}
          accent="emerald"
          isLoading={isLoading}
          delayMs={120}
        />
        <KpiCard
          label="Total Omzet Nominal"
          value={formatRupiah(totalOmzet)}
          subtext={`${jumlahTransaksi} transaksi tercatat`}
          icon={TrendingUp}
          accent="violet"
          isLoading={isLoading}
          delayMs={160}
        />
        <KpiCard
          label="Total Piutang (BON)"
          value={formatRupiah(totalPiutang)}
          subtext="Tagihan pelanggan belum lunas"
          icon={Receipt}
          accent="amber"
          isLoading={isLoading}
          delayMs={200}
        />
      </div>

      {/* Recent Transactions with Date Range Filter, Sub-Total & Quick Receipt Copy */}
      <GlassCard>
        <div className="space-y-4 mb-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-800">
                Riwayat Transaksi Terbaru
              </h2>
              <p className="text-xs text-slate-500">
                Menampilkan maksimal 10 transaksi sesuai filter
              </p>
            </div>

            <div className="relative md:w-64">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={trxSearch}
                onChange={(e) => setTrxSearch(e.target.value)}
                placeholder="Cari pelanggan / nomor / layanan..."
                aria-label="Cari riwayat transaksi"
                className="glass-input pl-9 py-1.5 min-h-[38px] text-xs"
              />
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

          {(datePreset !== "ALL" || trxSearch.trim() !== "") && (
            <div className="rounded-xl bg-violet-50/80 border border-violet-200/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs animate-fade-in-up">
              <span className="font-semibold text-violet-900">
                Sub-Total Filter ({filterSubtotal.count} transaksi)
              </span>
              <div className="flex items-center gap-4 font-mono tabular-nums">
                <span className="text-violet-700 font-bold">
                  Omzet: {formatRupiah(filterSubtotal.omzet)}
                </span>
                <span className="text-emerald-700 font-bold">
                  Fee: +{formatRupiah(filterSubtotal.fee)}
                </span>
              </div>
            </div>
          )}
        </div>

        {isLoading ? (
          <div className="space-y-3">
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
          </div>
        ) : visibleTrx.length === 0 ? (
          <div className="text-center py-10">
            <p className="text-sm text-slate-500 mb-3">
              {trxSearch || datePreset !== "ALL"
                ? "Tidak ada transaksi yang cocok dengan filter."
                : "Belum ada transaksi yang tercatat."}
            </p>
            {!trxSearch && datePreset === "ALL" && (
              <button
                type="button"
                onClick={() => setActiveTab("transaksi")}
                className="btn-primary"
              >
                Catat Transaksi Pertama
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto -mx-5 px-5">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-violet-100 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 pr-4">Waktu</th>
                  <th className="py-2.5 pr-4">Layanan & Sumber</th>
                  <th className="py-2.5 pr-4">Pelanggan</th>
                  <th className="py-2.5 pr-4 text-right">Nominal</th>
                  <th className="py-2.5 pr-4 text-right">Fee</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-violet-100/60">
                {visibleTrx.map((t) => {
                  const isCopied = copiedReceiptId === t.ID_TRANSAKSI;
                  return (
                    <tr
                      key={t.ID_TRANSAKSI}
                      className="hover:bg-violet-50/40 transition-colors"
                    >
                      <td className="py-3 pr-4 whitespace-nowrap text-xs text-slate-500">
                        {formatDateTime(t.TIMESTAMP)}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <p className="font-semibold text-slate-800">
                          {t.NAMA_LAYANAN}
                        </p>
                        <p className="text-xs text-slate-500">
                          {t.NAMA_SUMBER}
                        </p>
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <p className="text-slate-700">
                          {t.NAMA_PELANGGAN || "Umum"}
                        </p>
                        {t.NOMOR_TUJUAN && (
                          <p className="text-xs font-mono text-slate-400">
                            {t.NOMOR_TUJUAN}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap text-right font-semibold text-slate-800 font-mono tabular-nums">
                        {formatRupiah(t.NOMINAL_PRODUK)}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap text-right font-semibold text-emerald-600 font-mono tabular-nums">
                        +{formatRupiah(t.TOTAL_FEE)}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            t.STATUS_BAYAR === "LUNAS"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {t.STATUS_BAYAR}
                        </span>
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleCopyReceipt(t)}
                            title="Salin Struk Singkat"
                            aria-label={`Salin struk transaksi ${t.NAMA_LAYANAN}`}
                            className={`p-2 rounded-xl transition-colors cursor-pointer ${
                              isCopied
                                ? "text-emerald-600 bg-emerald-50"
                                : "text-slate-400 hover:text-violet-700 hover:bg-violet-50"
                            }`}
                          >
                            {isCopied ? (
                              <Check className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <ReceiptText
                                className="w-4 h-4"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(t)}
                            aria-label={`Hapus transaksi ${t.NAMA_LAYANAN}`}
                            className="p-2 text-slate-400 hover:text-rose-600 rounded-xl hover:bg-rose-50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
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
        title="Hapus Transaksi?"
        message={
          deleteTarget
            ? `Transaksi ${deleteTarget.NAMA_LAYANAN} senilai ${formatRupiah(deleteTarget.NOMINAL_PRODUK)} akan ditandai dihapus (soft delete).`
            : ""
        }
        confirmLabel="Hapus Transaksi"
        busy={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
