import { ShieldAlert } from "lucide-react";
import { useApp } from "../context/appContextObj.js";

export function EnvBanner() {
  const { envDiagnostics, serverAuthError, serverIssue } = useApp();
  const issue =
    serverIssue ||
    (serverAuthError ? { type: "auth", message: serverAuthError } : null);

  if (envDiagnostics.isConfigured && !issue) return null;

  return (
    <div className="glass-card border-amber-300/80 bg-amber-50/80 p-3 sm:p-4 mb-3 animate-fade-in-up">
      <div className="flex items-start gap-2.5">
        <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
          <ShieldAlert className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="text-xs sm:text-sm text-amber-950 space-y-1">
          <p className="font-semibold">
            {issue?.type === "permission"
              ? "Izin Akses Google Sheets Ditolak (Apps Script)"
              : issue
                ? "Otentikasi Apps Script Ditolak (Unauthorized)"
                : "Konfigurasi Backend Apps Script Belum Lengkap (.env)"}
          </p>
          {issue?.type === "permission" ? (
            <ul className="text-[11px] sm:text-xs text-amber-800 list-disc list-inside space-y-0.5">
              <li>
                Pastikan Web App Apps Script di-deploy dengan{" "}
                <strong>Execute as: Me</strong> dan{" "}
                <strong>Who has access: Anyone</strong>.
              </li>
              <li>
                Pastikan akun Google tersebut adalah{" "}
                <strong>Pemilik / Editor</strong> Google Sheets dan{" "}
                <code>SPREADSHEET_ID</code> di Script Properties benar.
              </li>
              <li>
                Jalankan fungsi <code>bootstrap</code> di editor Apps Script
                lalu klik <em>Review Permissions → Allow</em>, lalu{" "}
                <strong>Deploy → Manage deployments → New version</strong>.
              </li>
            </ul>
          ) : issue ? (
            <p className="text-xs text-amber-800">
              {issue.message} Periksa kembali <code>VITE_API_KEY</code> di file{" "}
              <code>.env</code> agar sama persis dengan Script Properties pada
              Google Apps Script.
            </p>
          ) : (
            <ul className="text-xs text-amber-800 list-disc list-inside space-y-0.5">
              {envDiagnostics.issues.map((item) => (
                <li key={item}>{item}</li>
              ))}
              <li>
                Aplikasi tetap berjalan dalam{" "}
                <strong>Mode Lokal (IndexedDB)</strong> hingga file{" "}
                <code>.env</code> diisi dan server di-restart.
              </li>
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
