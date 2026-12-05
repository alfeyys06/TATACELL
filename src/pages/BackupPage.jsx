import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  CloudUpload,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  FileUp,
  RefreshCw,
  UploadCloud,
} from "lucide-react";
import { GlassCard } from "../components/GlassCard.jsx";
import { useApp } from "../context/appContextObj.js";
import {
  downloadBackupSnapshot,
  importFullSnapshotToSupabase,
  listBackups,
  triggerManualBackup,
} from "../services/api.js";
import {
  downloadCsvTemplate,
  exportFullBackupJson,
  exportTableToCsv,
  parseAndValidateImport,
} from "../utils/csv.js";
import { formatDateTime } from "../utils/dateUtils.js";
import { formatErrorForUser } from "../utils/errorMapper.js";
import { toSafeNumber } from "../utils/transactionMath.js";
import {
  inflateRawBrowser,
  normalizeExcelDateKey,
  normalizeExcelDeleted,
  normalizeExcelTimestamp,
  parseTataCellWorkbook,
} from "../utils/xlsxParser.js";

const EXPORT_TABLES = [
  { id: "TRANSAKSI", label: "Transaksi (TRANSAKSI)", key: "transaksi" },
  { id: "MUTASI_KAS", label: "Mutasi Kas (MUTASI_KAS)", key: "mutasi_kas" },
  { id: "BON", label: "Buku Bon (BON)", key: "bon" },
  { id: "DATA_NOMOR", label: "Buku Nomor (DATA_NOMOR)", key: "data_nomor" },
];

const IMPORT_TARGETS = [
  { id: "TRANSAKSI", label: "TRANSAKSI" },
  { id: "MUTASI_KAS", label: "MUTASI_KAS" },
  { id: "DATA_NOMOR", label: "DATA_NOMOR" },
];

function jsonSnapshotToSupabaseTables(raw) {
  const src = raw?.data || raw || {};
  return {
    master: (src.master || [])
      .filter((r) => r.TIPE && r.KODE)
      .map((r) => ({
        tipe: String(r.TIPE).trim(),
        kode: String(r.KODE).trim(),
        nama_nilai: String(r.NAMA_NILAI || "").trim(),
        kategori: String(r.KATEGORI || "").trim(),
        aktif: String(r.AKTIF || "YA").trim(),
        catatan: String(r.CATATAN || "").trim(),
      })),
    transaksi: (src.transaksi || [])
      .filter((r) => r.ID_TRANSAKSI)
      .map((r) => ({
        id_transaksi: String(r.ID_TRANSAKSI).trim(),
        timestamp: normalizeExcelTimestamp(r.TIMESTAMP),
        nama_layanan: String(r.NAMA_LAYANAN || "").trim(),
        nama_sumber: String(r.NAMA_SUMBER || "").trim(),
        nama_pelanggan: String(r.NAMA_PELANGGAN || "Umum").trim() || "Umum",
        nomor_tujuan: String(r.NOMOR_TUJUAN || "").trim(),
        nominal_produk: toSafeNumber(r.NOMINAL_PRODUK),
        arah_mutasi: String(r.ARAH_MUTASI || "KELUAR_SALDO").trim(),
        mutasi_cash: toSafeNumber(r.MUTASI_CASH),
        mutasi_saldo: toSafeNumber(r.MUTASI_SALDO),
        fee_cash: toSafeNumber(r.FEE_CASH),
        fee_saldo: toSafeNumber(r.FEE_SALDO),
        total_fee: toSafeNumber(r.TOTAL_FEE),
        status_bayar: String(r.STATUS_BAYAR || "LUNAS")
          .trim()
          .toUpperCase(),
        id_bon: String(r.ID_BON || "").trim(),
        catatan: String(r.CATATAN || "").trim(),
        dihapus: normalizeExcelDeleted(r.DIHAPUS),
      })),
    mutasi_kas: (src.mutasi_kas || [])
      .filter((r) => r.ID_MUTASI)
      .map((r) => ({
        id_mutasi: String(r.ID_MUTASI).trim(),
        timestamp: normalizeExcelTimestamp(r.TIMESTAMP),
        jenis_aset:
          String(r.JENIS_ASET || "")
            .trim()
            .toUpperCase() === "SALDO"
            ? "SALDO"
            : "CASH",
        kategori_mutasi: String(r.KATEGORI_MUTASI || "LAINNYA")
          .trim()
          .toUpperCase(),
        nominal_mutasi: toSafeNumber(r.NOMINAL_MUTASI),
        keterangan: String(r.KETERANGAN || "").trim(),
        referensi_id: String(r.REFERENSI_ID || "").trim(),
        dihapus: normalizeExcelDeleted(r.DIHAPUS),
      })),
    bon: (src.bon || [])
      .filter((r) => r.ID_BON)
      .map((r) => {
        const tagihan = toSafeNumber(r.NOMINAL_TAGIHAN);
        const dibayar = toSafeNumber(r.TOTAL_DIBAYAR);
        const sisa =
          r.SISA_TAGIHAN !== undefined && r.SISA_TAGIHAN !== ""
            ? toSafeNumber(r.SISA_TAGIHAN)
            : Math.max(0, tagihan - dibayar);
        return {
          id_bon: String(r.ID_BON).trim(),
          nama_pelanggan: String(r.NAMA_PELANGGAN || "").trim(),
          nomor_telepon: String(r.NOMOR_TELEPON || "").trim(),
          id_transaksi: String(r.ID_TRANSAKSI || "").trim(),
          tanggal_bon: normalizeExcelDateKey(r.TANGGAL_BON),
          jatuh_tempo: normalizeExcelDateKey(r.JATUH_TEMPO),
          nominal_tagihan: tagihan,
          total_dibayar: dibayar,
          sisa_tagihan: sisa,
          status_bon:
            String(r.STATUS_BON || "")
              .trim()
              .toUpperCase() ||
            (sisa === 0 ? "LUNAS" : dibayar > 0 ? "SEBAGIAN" : "BELUM_LUNAS"),
          catatan: String(r.CATATAN || "").trim(),
          dihapus: normalizeExcelDeleted(r.DIHAPUS),
        };
      }),
    pembayaran_bon: (src.pembayaran_bon || [])
      .filter((r) => r.ID_PEMBAYARAN)
      .map((r) => ({
        id_pembayaran: String(r.ID_PEMBAYARAN).trim(),
        id_bon: String(r.ID_BON || "").trim(),
        timestamp: normalizeExcelTimestamp(r.TIMESTAMP),
        nominal_bayar: toSafeNumber(r.NOMINAL_BAYAR),
        metode_bayar:
          String(r.METODE_BAYAR || "")
            .trim()
            .toUpperCase() === "SALDO"
            ? "SALDO"
            : "CASH",
        catatan: String(r.CATATAN || "").trim(),
        dihapus: normalizeExcelDeleted(r.DIHAPUS),
      })),
    data_nomor: (src.data_nomor || [])
      .filter((r) => r.ID_NOMOR)
      .map((r) => ({
        id_nomor: String(r.ID_NOMOR).trim(),
        nama_pemilik: String(r.NAMA_PEMILIK || "").trim(),
        jenis_nomor: String(r.JENIS_NOMOR || "").trim(),
        penyedia_bank: String(r.PENYEDIA_BANK || "").trim(),
        nomor_tujuan: String(r.NOMOR_TUJUAN || "").trim(),
        catatan: String(r.CATATAN || "").trim(),
        dihapus: normalizeExcelDeleted(r.DIHAPUS),
      })),
  };
}

export function BackupPage() {
  const {
    snapshot,
    mutate,
    addToast,
    isOnline,
    envDiagnostics,
    fetchBootstrap,
  } = useApp();

  // Cloud Backup Logs State
  const [backups, setBackups] = useState([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [downloadingId, setDownloadingId] = useState("");
  const [backupError, setBackupError] = useState("");

  // Legacy XLSX / Full JSON One-Click Migration State
  const [legacyPreview, setLegacyPreview] = useState(null);
  const [legacyError, setLegacyError] = useState("");
  const [legacyImporting, setLegacyImporting] = useState(false);
  const [legacyProgress, setLegacyProgress] = useState({
    current: 0,
    total: 0,
  });

  // Single-Table CSV / JSON Export & Import State
  const [exportTable, setExportTable] = useState("TRANSAKSI");
  const [importTarget, setImportTarget] = useState("TRANSAKSI");
  const [preview, setPreview] = useState(null);
  const [parseError, setParseError] = useState("");
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [importResult, setImportResult] = useState(null);

  const cloudReady = envDiagnostics.isConfigured && isOnline;

  const loadBackups = useCallback(async () => {
    if (!envDiagnostics.isConfigured || !navigator.onLine) return;
    setLoadingBackups(true);
    setBackupError("");
    try {
      const rows = await listBackups();
      setBackups(rows);
    } catch (err) {
      setBackupError(
        formatErrorForUser(err, "Gagal memuat arsip backup Supabase."),
      );
    } finally {
      setLoadingBackups(false);
    }
  }, [envDiagnostics.isConfigured]);

  useEffect(() => {
    if (!cloudReady) return undefined;
    let active = true;
    Promise.resolve()
      .then(() => {
        if (!active) return null;
        setLoadingBackups(true);
        setBackupError("");
        return listBackups();
      })
      .then((rows) => {
        if (active && rows) setBackups(rows);
      })
      .catch((err) => {
        if (active) {
          setBackupError(
            formatErrorForUser(err, "Gagal memuat arsip backup Supabase."),
          );
        }
      })
      .finally(() => {
        if (active) setLoadingBackups(false);
      });
    return () => {
      active = false;
    };
  }, [cloudReady]);

  const handleTriggerBackup = async () => {
    if (!cloudReady || creatingBackup) return;
    setCreatingBackup(true);
    try {
      const res = await triggerManualBackup();
      addToast(
        "success",
        `Snapshot bulanan (${res?.backup?.periode || "MANUAL"}) tersimpan di Supabase Cloud.`,
      );
      await loadBackups();
    } catch (err) {
      addToast(
        "error",
        formatErrorForUser(err, "Gagal membuat snapshot backup."),
      );
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleDownloadCloudBackup = async (idBackup) => {
    if (!cloudReady || downloadingId) return;
    setDownloadingId(idBackup);
    try {
      await downloadBackupSnapshot(idBackup);
      addToast("success", `Arsip ${idBackup} berhasil diunduh.`);
    } catch (err) {
      addToast(
        "error",
        formatErrorForUser(err, "Gagal mengunduh snapshot JSON."),
      );
    } finally {
      setDownloadingId("");
    }
  };

  const handleLegacyFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLegacyError("");
    setLegacyPreview(null);
    try {
      let tables;
      if (file.name.toLowerCase().endsWith(".xlsx")) {
        const buf = await file.arrayBuffer();
        const parsed = await parseTataCellWorkbook(buf, inflateRawBrowser);
        tables = parsed.tables;
      } else if (file.name.toLowerCase().endsWith(".json")) {
        const json = JSON.parse(await file.text());
        tables = jsonSnapshotToSupabaseTables(json);
      } else {
        throw new Error("Format tidak didukung. Pilih file .xlsx atau .json.");
      }

      const counts = {
        master: tables.master.length,
        transaksi: tables.transaksi.length,
        mutasi_kas: tables.mutasi_kas.length,
        bon: tables.bon.length,
        pembayaran_bon: tables.pembayaran_bon.length,
        data_nomor: tables.data_nomor.length,
      };
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      if (total === 0) {
        throw new Error(
          "Tidak ada baris data yang ditemukan dalam file tersebut.",
        );
      }
      setLegacyPreview({ fileName: file.name, tables, counts, total });
    } catch (err) {
      setLegacyError(formatErrorForUser(err, "Gagal membaca file Excel/JSON."));
    } finally {
      e.target.value = "";
    }
  };

  const handleRunLegacyImport = async () => {
    if (!legacyPreview || !cloudReady || legacyImporting) return;
    setLegacyImporting(true);
    setLegacyProgress({ current: 0, total: legacyPreview.total });
    try {
      const res = await importFullSnapshotToSupabase(
        legacyPreview.tables,
        setLegacyProgress,
      );
      await fetchBootstrap({ silent: true });
      setLegacyPreview(null);
      addToast(
        "success",
        `${res.total} baris data lama berhasil di-upsert ke Supabase Cloud.`,
      );
    } catch (err) {
      addToast(
        "error",
        formatErrorForUser(err, "Gagal mengirim data lama ke Supabase."),
      );
    } finally {
      setLegacyImporting(false);
    }
  };

  const handleExportCsv = () => {
    const meta = EXPORT_TABLES.find((t) => t.id === exportTable);
    const rows = snapshot[meta?.key || "transaksi"] || [];
    exportTableToCsv(exportTable, rows);
    addToast(
      "success",
      `CSV ${exportTable} (${rows.length} baris) berhasil diunduh.`,
    );
  };

  const handleExportJson = () => {
    exportFullBackupJson(snapshot);
    addToast("success", "Full Backup JSON berhasil diunduh.");
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError("");
    setImportResult(null);

    try {
      const text = await file.text();
      const result = parseAndValidateImport({
        targetSheet: importTarget,
        fileName: file.name,
        fileText: text,
      });
      setPreview({ fileName: file.name, ...result });
    } catch (err) {
      setPreview(null);
      setParseError(formatErrorForUser(err, "Gagal membaca file impor."));
    } finally {
      e.target.value = "";
    }
  };

  const handleRunImport = async () => {
    if (!preview || preview.validRows.length === 0) return;

    setImporting(true);
    const total = preview.validRows.length;
    setProgress({ current: 0, total });

    let successCount = 0;
    let offlineCount = 0;
    let failedCount = 0;

    for (let i = 0; i < total; i++) {
      const item = preview.validRows[i];
      try {
        const res = await mutate(item.action, item.payload, "");
        if (res?.offline) offlineCount++;
        else successCount++;
      } catch {
        failedCount++;
      }
      setProgress({ current: i + 1, total });
    }

    setImporting(false);
    setImportResult({ successCount, offlineCount, failedCount, total });
    setPreview(null);
    addToast(
      failedCount > 0 ? "warning" : "success",
      `Impor selesai: ${successCount} tersinkron, ${offlineCount} masuk antrean offline, ${failedCount} gagal.`,
    );
  };

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-800">
          Data, Ekspor &amp; Backup Cloud
        </h1>
        <p className="text-[11px] sm:text-xs text-slate-500">
          Arsip otomatis bulanan Supabase, ekspor CSV/JSON, dan impor data lama.
        </p>
      </div>

      {/* Monthly Cloud Backups (Supabase) */}
      <GlassCard>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0 mt-0.5">
              <DatabaseBackup className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-slate-800">
                Arsip Backup Otomatis Bulanan (Supabase Cloud)
              </h2>
              <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                <CalendarClock
                  className="w-3.5 h-3.5 shrink-0 text-violet-600"
                  aria-hidden="true"
                />
                <span>
                  Backup otomatis berjalan setiap tanggal 1 jam 07:05 WIB
                  (retensi 24 bulan).
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={loadBackups}
              disabled={!cloudReady || loadingBackups}
              aria-label="Muat ulang daftar backup"
              className="btn-secondary h-8 px-2.5 text-xs"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingBackups ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              onClick={handleTriggerBackup}
              disabled={!cloudReady || creatingBackup}
              className="btn-primary h-8 px-3 text-xs"
            >
              <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
              {creatingBackup ? "Menyimpan..." : "Buat Snapshot Sekarang"}
            </button>
          </div>
        </div>

        {!envDiagnostics.isConfigured ? (
          <p className="text-xs text-slate-500 bg-slate-50/80 rounded-xl p-3 border border-slate-200/70">
            Isi <code>VITE_SUPABASE_URL</code> dan{" "}
            <code>VITE_SUPABASE_ANON_KEY</code> untuk mengaktifkan arsip backup
            cloud.
          </p>
        ) : !isOnline ? (
          <p className="text-xs text-amber-800 bg-amber-50/80 rounded-xl p-3 border border-amber-200/80">
            Perangkat sedang offline. Daftar arsip cloud akan tersedia saat
            online kembali.
          </p>
        ) : backupError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{backupError}</span>
          </div>
        ) : loadingBackups && backups.length === 0 ? (
          <div className="space-y-2">
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
          </div>
        ) : backups.length === 0 ? (
          <p className="text-xs text-slate-500 bg-white/60 rounded-xl p-3 border border-violet-100 text-center">
            Belum ada snapshot backup di cloud. Klik &quot;Buat Snapshot
            Sekarang&quot; untuk membuat arsip pertama.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
            {backups.map((b) => (
              <div
                key={b.id_backup}
                className="flex items-center justify-between gap-2 rounded-xl border border-violet-100/80 bg-white/75 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono text-xs font-bold text-slate-800">
                      {b.periode}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                        b.tipe_backup === "AUTO_MONTHLY"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-violet-100 text-violet-700"
                      }`}
                    >
                      {b.tipe_backup}
                    </span>
                    <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {b.jumlah_transaksi} trx • {b.jumlah_mutasi} mutasi •{" "}
                      {b.jumlah_bon} bon
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    {formatDateTime(b.created_at)} •{" "}
                    <span className="font-mono">{b.id_backup}</span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleDownloadCloudBackup(b.id_backup)}
                  disabled={downloadingId === b.id_backup}
                  className="btn-secondary h-7 px-2.5 text-[11px] shrink-0"
                >
                  <Download className="w-3 h-3" aria-hidden="true" />
                  {downloadingId === b.id_backup
                    ? "Mengunduh..."
                    : "Unduh JSON"}
                </button>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* One-Click Historical Migration from Excel / JSON */}
      <GlassCard>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-slate-800">
                Impor Data Lama dari Excel/JSON ke Supabase
              </h2>
              <p className="text-[11px] text-slate-500">
                Migrasi penuh 7-sheet (.xlsx) atau Full Backup (.json) secara
                idempoten (aman diulang).
              </p>
            </div>
          </div>

          <label className="btn-secondary cursor-pointer h-8 px-3 text-xs shrink-0">
            <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pilih Excel / JSON</span>
            <input
              type="file"
              accept=".xlsx,.json"
              onChange={handleLegacyFileChange}
              className="sr-only"
            />
          </label>
        </div>

        {legacyError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{legacyError}</span>
          </div>
        )}

        {legacyPreview && (
          <div className="mt-3 rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3 space-y-2.5 animate-fade-in-up">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800">
                Siap diimpor:{" "}
                <span className="font-mono text-[11px] text-slate-600">
                  {legacyPreview.fileName}
                </span>
              </p>
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold font-mono">
                {legacyPreview.total} total baris
              </span>
            </div>
            <p className="text-[11px] text-slate-600 font-mono">
              Master {legacyPreview.counts.master} • Transaksi{" "}
              {legacyPreview.counts.transaksi} • Mutasi{" "}
              {legacyPreview.counts.mutasi_kas} • Bon {legacyPreview.counts.bon}{" "}
              • Bayar Bon {legacyPreview.counts.pembayaran_bon} • Nomor{" "}
              {legacyPreview.counts.data_nomor}
            </p>
            <button
              type="button"
              onClick={handleRunLegacyImport}
              disabled={!cloudReady || legacyImporting}
              className="btn-primary w-full"
            >
              <CloudUpload className="w-4 h-4" aria-hidden="true" />
              {legacyImporting
                ? `Mengunggah ${legacyProgress.current} / ${legacyProgress.total}...`
                : `Kirim Semua (${legacyPreview.total} Baris) ke Supabase`}
            </button>
          </div>
        )}
      </GlassCard>

      {/* Export Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <GlassCard>
          <div className="flex items-center gap-2.5 mb-2">
            <div className="w-8 h-8 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-slate-800">
                Ekspor CSV per Tabel
              </h2>
              <p className="text-[11px] text-slate-500">
                Format UTF-8 BOM, rapi dibuka di Excel
              </p>
            </div>
          </div>

          <div className="space-y-2.5 mt-2.5">
            <div>
              <label
                htmlFor="exp-table"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Pilih Tabel
              </label>
              <select
                id="exp-table"
                value={exportTable}
                onChange={(e) => setExportTable(e.target.value)}
                className="glass-input"
              >
                {EXPORT_TABLES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-primary w-full"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Unduh CSV ({exportTable})
            </button>
          </div>
        </GlassCard>

        <GlassCard className="flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-xs sm:text-sm font-bold text-slate-800">
                  Full Backup JSON Lokal
                </h2>
                <p className="text-[11px] text-slate-500">
                  Arsip seluruh data operasional dalam 1 file lokal
                </p>
              </div>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-600 leading-relaxed mt-1">
              Mencakup Master, Transaksi, Mutasi Kas, Bon, Pembayaran Bon, Buku
              Nomor, dan Ringkasan KPI terbaru.
            </p>
          </div>

          <button
            type="button"
            onClick={handleExportJson}
            className="btn-secondary w-full mt-3"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Unduh Backup JSON
          </button>
        </GlassCard>
      </div>

      {/* Single-Table CSV / JSON Import Section */}
      <GlassCard>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
              <FileUp className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-slate-800">
                Impor CSV / JSON per Tabel dengan Validasi
              </h2>
              <p className="text-[11px] text-slate-500">
                Preview &amp; cek error baris sebelum dikirim
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => downloadCsvTemplate(importTarget)}
            className="btn-secondary px-2.5 text-xs"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Template CSV ({importTarget})
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
          <div>
            <label
              htmlFor="imp-target"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Target Tabel Impor
            </label>
            <select
              id="imp-target"
              value={importTarget}
              onChange={(e) => {
                setImportTarget(e.target.value);
                setPreview(null);
                setParseError("");
              }}
              className="glass-input"
            >
              {IMPORT_TARGETS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="btn-secondary w-full cursor-pointer">
              <UploadCloud className="w-4 h-4" aria-hidden="true" />
              <span>Pilih File (.csv / .json)</span>
              <input
                type="file"
                accept=".csv,.json"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {parseError && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/80 p-3.5 text-sm text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{parseError}</span>
          </div>
        )}

        {preview && (
          <div className="mt-5 space-y-4 border-t border-violet-100/80 pt-4 animate-fade-in-up">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-800">
                Preview:{" "}
                <span className="font-mono text-xs text-slate-600">
                  {preview.fileName}
                </span>
              </p>
              <div className="flex items-center gap-2 text-xs font-semibold">
                <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
                  {preview.validRows.length} Baris Valid
                </span>
                <span className="px-2.5 py-1 rounded-full bg-rose-100 text-rose-700">
                  {preview.errors.length} Error
                </span>
              </div>
            </div>

            {preview.errors.length > 0 && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 max-h-40 overflow-y-auto space-y-1">
                <p className="text-xs font-bold text-rose-800 mb-1">
                  Baris dengan Error (akan dilewati):
                </p>
                {preview.errors.map((err, i) => (
                  <p key={`${err.row}-${i}`} className="text-xs text-rose-700">
                    • Baris {err.row}: {err.reason}
                  </p>
                ))}
              </div>
            )}

            {preview.validRows.length > 0 && (
              <div className="rounded-xl border border-violet-100 bg-white/75 p-3.5 max-h-44 overflow-y-auto space-y-1.5">
                <p className="text-xs font-bold text-slate-600 mb-1">
                  Contoh Baris Valid ({Math.min(5, preview.validRows.length)}{" "}
                  dari {preview.validRows.length}):
                </p>
                {preview.validRows.slice(0, 5).map((r, i) => (
                  <p key={i} className="text-xs text-slate-700">
                    {i + 1}. {r.previewLabel}
                  </p>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={handleRunImport}
              disabled={importing || preview.validRows.length === 0}
              className="btn-primary w-full"
            >
              {importing
                ? `Mengimpor ${progress.current} / ${progress.total}...`
                : `Impor ${preview.validRows.length} Baris Valid`}
            </button>
          </div>
        )}

        {importing && (
          <div className="mt-4 space-y-1.5">
            <div className="flex justify-between text-xs font-semibold text-slate-600">
              <span>Mengirim data bertahap...</span>
              <span className="tabular-nums">
                {progress.current} / {progress.total}
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-violet-100 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-violet-600 to-purple-600 transition-all duration-200"
                style={{
                  width: `${progress.total ? (progress.current / progress.total) * 100 : 0}%`,
                }}
              />
            </div>
          </div>
        )}

        {importResult && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-sm text-emerald-900 flex items-start gap-2.5 animate-fade-in-up">
            <CheckCircle2
              className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <p className="font-bold">Ringkasan Hasil Impor</p>
              <p className="text-xs text-emerald-800 mt-1">
                Total diproses: {importResult.total} • Berhasil sync:{" "}
                {importResult.successCount} • Antrean offline:{" "}
                {importResult.offlineCount} • Gagal: {importResult.failedCount}
              </p>
            </div>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
