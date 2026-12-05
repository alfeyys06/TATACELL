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
              ? "Izin Akses Database Supabase Ditolak (RLS)"
              : issue
                ? "Sesi Login Supabase Kedaluwarsa (Unauthorized)"
                : "Konfigurasi Backend Supabase Belum Lengkap (.env)"}
          </p>
          {issue?.type === "permission" ? (
            <ul className="text-[11px] sm:text-xs text-amber-800 list-disc list-inside space-y-0.5">
              <li>{issue.message}</li>
              <li>
                Pastikan skema SQL di{" "}
                <code>supabase/migrations/001_tatacell_schema.sql</code> sudah
                dijalankan penuh pada SQL Editor Supabase.
              </li>
              <li>
                Pastikan Anda login dengan akun Owner yang terdaftar di{" "}
                <strong>Authentication → Users</strong>.
              </li>
            </ul>
          ) : issue ? (
            <p className="text-xs text-amber-800">
              {issue.message} Gunakan tombol <strong>Keluar (Logout)</strong>{" "}
              lalu masuk kembali dengan email dan password Owner Anda.
            </p>
          ) : (
            <ul className="text-xs text-amber-800 list-disc list-inside space-y-0.5">
              {envDiagnostics.issues.map((item) => (
                <li key={item}>{item}</li>
              ))}
              <li>
                Aplikasi tetap berjalan dalam{" "}
                <strong>Mode Lokal (IndexedDB)</strong> hingga file{" "}
                <code>.env</code> diisi dengan <code>VITE_SUPABASE_URL</code>{" "}
                dan <code>VITE_SUPABASE_ANON_KEY</code>.
              </li>
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
