import { useMemo, useState } from "react";
import { Check, ReceiptText, Search, Trash2 } from "lucide-react";
import { ConfirmModal } from "../components/ConfirmModal.jsx";
import { DateRangeFilter } from "../components/DateRangeFilter.jsx";
import { GlassCard } from "../components/GlassCard.jsx";
import { useApp } from "../context/appContextObj.js";
import {
  computeDailyClosingBalances,
  formatDateHeader,
  formatDateTime,
  formatRupiah,
  formatTimeShort,
  getDateRangeBounds,
  isDateKeyInRange,
  toLocalDateKey,
} from "../utils/format.js";

export function KeuanganPage() {
  const { snapshot, mutate, addToast } = useApp();

  const [datePreset, setDatePreset] = useState("ALL");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedReceiptId, setCopiedReceiptId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const activeTrx = useMemo(
    () => (snapshot.transaksi || []).filter((t) => t.DIHAPUS !== "YA"),
    [snapshot.transaksi],
  );

  const dateBounds = useMemo(
    () => getDateRangeBounds(datePreset, customFrom, customTo),
    [datePreset, customFrom, customTo],
  );

  const filteredTrx = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeTrx.filter((t) => {
      if (datePreset !== "ALL") {
        const key = toLocalDateKey(t.TIMESTAMP);
        if (!isDateKeyInRange(key, dateBounds)) return false;
      }
      if (!q) return true;
      return (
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
          .includes(q)
      );
    });
  }, [activeTrx, datePreset, dateBounds, searchQuery]);

  const subtotal = useMemo(() => {
    let omzet = 0;
    let fee = 0;
    for (const t of filteredTrx) {
      omzet += Number(t.NOMINAL_PRODUK) || 0;
      fee += Number(t.TOTAL_FEE) || 0;
    }
    return { count: filteredTrx.length, omzet, fee };
  }, [filteredTrx]);

  // WHY: Compute cumulative end-of-day Cash & Saldo across ALL active rows first so date-range filters never skew closing balances.
  const closingBalanceByDate = useMemo(
    () => computeDailyClosingBalances(activeTrx, snapshot.mutasi_kas || []),
    [activeTrx, snapshot.mutasi_kas],
  );

  // WHY: Sum MUTASI + FEE per date to mirror the Google Sheets RINGKASAN net cash/saldo accounting formula.
  const groupedByDate = useMemo(() => {
    const groups = new Map();
    for (const t of filteredTrx) {
      const dateKey = toLocalDateKey(t.TIMESTAMP) || "LAINNYA";
      if (!groups.has(dateKey)) {
        const closing = closingBalanceByDate.get(dateKey) || {
          cashAkhirHari: 0,
          saldoAkhirHari: 0,
        };
        groups.set(dateKey, {
          dateKey,
          items: [],
          totalFee: 0,
          netCash: 0,
          netSaldo: 0,
          cashAkhirHari: closing.cashAkhirHari,
          saldoAkhirHari: closing.saldoAkhirHari,
        });
      }
      const g = groups.get(dateKey);
      g.items.push(t);
      g.totalFee += Number(t.TOTAL_FEE) || 0;
      g.netCash += (Number(t.MUTASI_CASH) || 0) + (Number(t.FEE_CASH) || 0);
      g.netSaldo += (Number(t.MUTASI_SALDO) || 0) + (Number(t.FEE_SALDO) || 0);
    }
    return Array.from(groups.values()).sort((a, b) => {
      if (a.dateKey === "LAINNYA") return 1;
      if (b.dateKey === "LAINNYA") return -1;
      return b.dateKey.localeCompare(a.dateKey);
    });
  }, [filteredTrx, closingBalanceByDate]);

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

        <div className="pt-2 border-t border-violet-100/80 grid grid-cols-3 gap-2 text-[11px] sm:text-xs">
          <div>
            <span className="text-slate-500 block">Transaksi</span>
            <span className="font-bold font-mono tabular-nums text-slate-800">
              {subtotal.count} trx
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">Total Omzet</span>
            <span className="font-bold font-mono tabular-nums text-violet-700">
              {formatRupiah(subtotal.omzet)}
            </span>
          </div>
          <div className="text-right">
            <span className="text-slate-500 block">Total Fee</span>
            <span className="font-bold font-mono tabular-nums text-emerald-700">
              +{formatRupiah(subtotal.fee)}
            </span>
          </div>
        </div>
      </GlassCard>

      {/* Date-Grouped Clean Responsive Tables */}
      {groupedByDate.length === 0 ? (
        <GlassCard>
          <p className="text-center text-xs sm:text-sm text-slate-500 py-8">
            {searchQuery || datePreset !== "ALL"
              ? "Tidak ada transaksi yang cocok dengan filter."
              : "Belum ada transaksi yang tercatat."}
          </p>
        </GlassCard>
      ) : (
        groupedByDate.map((group) => (
          <GlassCard
            key={group.dateKey}
            padding="p-0"
            className="overflow-hidden"
          >
            <div className="px-3 py-2 bg-violet-50/75 border-b border-violet-100/80 space-y-1.5 text-[11px] sm:text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-800">
                  {formatDateHeader(group.dateKey)}
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {group.items.length} trx
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums font-semibold">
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
                <span className="text-slate-300">•</span>
                <span className="text-violet-700">
                  Fee {formatRupiah(group.totalFee)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg bg-white/80 border border-violet-200/70 px-2 py-1 font-mono tabular-nums">
                <span className="font-sans px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[10px] font-bold uppercase tracking-wide">
                  Akhir Hari
                </span>
                <span className="text-slate-700 font-semibold">
                  Cash Akhir:{" "}
                  <strong className="text-slate-900">
                    {formatRupiah(group.cashAkhirHari)}
                  </strong>
                </span>
                <span className="text-slate-300">•</span>
                <span className="text-slate-700 font-semibold">
                  Saldo Akhir:{" "}
                  <strong className="text-slate-900">
                    {formatRupiah(group.saldoAkhirHari)}
                  </strong>
                </span>
              </div>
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
                  {group.items.map((t) => {
                    const cashVal = Number(t.MUTASI_CASH) || 0;
                    const saldoVal = Number(t.MUTASI_SALDO) || 0;
                    const feeCashVal = Number(t.FEE_CASH) || 0;
                    const feeSaldoVal = Number(t.FEE_SALDO) || 0;
                    const isCopied = copiedReceiptId === t.ID_TRANSAKSI;
                    const subParts = [
                      formatTimeShort(t.TIMESTAMP),
                      t.NAMA_PELANGGAN && t.NAMA_PELANGGAN !== "Umum"
                        ? t.NAMA_PELANGGAN
                        : "",
                      t.NOMOR_TUJUAN || "",
                      t.CATATAN || "",
                    ].filter(Boolean);

                    return (
                      <tr
                        key={t.ID_TRANSAKSI}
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
                              onClick={() => setDeleteTarget(t)}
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
          </GlassCard>
        ))
      )}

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
