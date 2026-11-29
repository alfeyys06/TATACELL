import { ShieldAlert } from "lucide-react";
import { useApp } from "../context/appContextObj.js";

export function EnvBanner() {
  const { envDiagnostics, serverAuthError } = useApp();

  if (envDiagnostics.isConfigured && !serverAuthError) return null;

  return (
    <div className="glass-card border-amber-300/80 bg-amber-50/80 p-4 mb-5 animate-fade-in-up">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
          <ShieldAlert className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="text-sm text-amber-950 space-y-1">
          <p className="font-semibold">
            {serverAuthError
              ? "Otentikasi Apps Script Ditolak (Unauthorized)"
              : "Konfigurasi Backend Apps Script Belum Lengkap (.env)"}
          </p>
          {serverAuthError ? (
            <p className="text-xs text-amber-800">
              {serverAuthError} Periksa kembali <code>VITE_API_KEY</code> di
              file <code>.env</code> agar sama persis dengan Script Properties
              pada Google Apps Script.
            </p>
          ) : (
            <ul className="text-xs text-amber-800 list-disc list-inside space-y-0.5">
              {envDiagnostics.issues.map((issue) => (
                <li key={issue}>{issue}</li>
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
