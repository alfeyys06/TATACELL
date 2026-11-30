export function GlassCard({
  children,
  className = "",
  padding = "p-3 sm:p-4",
  style,
}) {
  return (
    <section className={`glass-card ${padding} ${className}`} style={style}>
      {children}
    </section>
  );
}

export function KpiCard({
  label,
  value,
  subtext,
  icon: Icon,
  accent = "violet",
  isLoading = false,
  delayMs = 0,
}) {
  const toneMap = {
    violet: "bg-violet-50 text-violet-600 border-violet-100",
    purple: "bg-purple-50 text-purple-600 border-purple-100",
    emerald: "bg-emerald-50 text-emerald-600 border-emerald-100",
    sky: "bg-indigo-50 text-indigo-600 border-indigo-100",
    amber: "bg-amber-50 text-amber-600 border-amber-100",
  };

  return (
    <div
      style={{ animationDelay: `${delayMs}ms` }}
      className="glass-card p-3 sm:p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_34px_rgb(124,58,237,0.12)] animate-fade-in-up"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            {label}
          </p>
          {isLoading ? (
            <div className="skeleton h-6 w-28 mt-1.5" />
          ) : (
            <p className="mt-1 text-lg sm:text-2xl font-bold font-mono text-slate-800 tabular-nums truncate">
              {value}
            </p>
          )}
        </div>
        {Icon && (
          <div
            className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
              toneMap[accent] || toneMap.violet
            }`}
          >
            <Icon className="w-4 h-4" aria-hidden="true" />
          </div>
        )}
      </div>
      {subtext && (
        <p className="mt-1.5 text-[11px] text-slate-500 truncate">{subtext}</p>
      )}
    </div>
  );
}
