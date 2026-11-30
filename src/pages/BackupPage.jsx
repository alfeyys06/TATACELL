import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  UploadCloud,
} from "lucide-react";
import { GlassCard } from "../components/GlassCard.jsx";
import { useApp } from "../context/appContextObj.js";
import {
  downloadCsvTemplate,
  exportFullBackupJson,
  exportTableToCsv,
  parseAndValidateImport,
} from "../utils/csv.js";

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

export function BackupPage() {
  const { snapshot, mutate, addToast } = useApp();

  const [exportTable, setExportTable] = useState("TRANSAKSI");
  const [importTarget, setImportTarget] = useState("TRANSAKSI");
  const [preview, setPreview] = useState(null);
  const [parseError, setParseError] = useState("");
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [importResult, setImportResult] = useState(null);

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
      setParseError(err.message || "Gagal membaca file impor.");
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
          Data, Ekspor & Impor
        </h1>
        <p className="text-[11px] sm:text-xs text-slate-500">
          Ekspor CSV untuk Excel, backup penuh JSON, dan impor data bervalidasi.
        </p>
      </div>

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
                  Full Backup JSON
                </h2>
                <p className="text-[11px] text-slate-500">
                  Arsip seluruh 7 sheet dalam 1 file lokal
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

      {/* Import Section */}
      <GlassCard>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
              <FileUp className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-slate-800">
                Impor CSV / JSON dengan Validasi
              </h2>
              <p className="text-[11px] text-slate-500">
                Preview & cek error baris sebelum dikirim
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

        {/* Preview & Validation Result */}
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

        {/* Sequential Progress Bar */}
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

        {/* Final Import Summary */}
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
