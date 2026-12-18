import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useApp } from "../context/appContextObj.js";

export function ToastContainer() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  const styleByType = {
    success: {
      wrap: "border-white bg-[#DCF7EA] text-[#16794F]",
      icon: CheckCircle2,
      iconColor: "text-emerald-600",
    },
    warning: {
      wrap: "border-white bg-[#FFF0D4] text-[#A85D00]",
      icon: Info,
      iconColor: "text-amber-600",
    },
    error: {
      wrap: "border-white bg-[#FFE2EC] text-[#B82D5C]",
      icon: AlertCircle,
      iconColor: "text-rose-600",
    },
  };

  return (
    <div
      aria-live="polite"
      className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-50 flex flex-col gap-2 pointer-events-none"
    >
      {toasts.map((toast) => {
        const cfg = styleByType[toast.type] || styleByType.success;
        const Icon = cfg.icon;
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-2xl border px-4 py-3 clay-soft animate-scale-in ${cfg.wrap}`}
          >
            <Icon
              className={`w-5 h-5 shrink-0 mt-0.5 ${cfg.iconColor}`}
              aria-hidden="true"
            />
            <p className="text-sm font-medium flex-1 leading-snug">
              {toast.message}
            </p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Tutup notifikasi"
              className="text-slate-400 hover:text-slate-600 p-0.5 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
