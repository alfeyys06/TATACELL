const PRESETS = [
  { id: "ALL", label: "Semua" },
  { id: "TODAY", label: "Hari Ini" },
  { id: "7D", label: "7 Hari" },
  { id: "MONTH", label: "Bulan Ini" },
  { id: "CUSTOM", label: "Rentang Custom" },
];

export function DateRangeFilter({
  preset,
  customFrom,
  customTo,
  onPresetChange,
  onFromChange,
  onToChange,
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onPresetChange(p.id)}
            className={`px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold border transition-colors cursor-pointer ${
              preset === p.id
                ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600 shadow-sm"
                : "bg-white/80 text-slate-600 border-violet-200/80 hover:bg-violet-50"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {preset === "CUSTOM" && (
        <div className="grid grid-cols-2 gap-2 pt-0.5 animate-fade-in-up">
          <div>
            <label
              htmlFor="filter-date-from"
              className="block text-[11px] font-semibold text-slate-500 mb-1"
            >
              Dari Tanggal
            </label>
            <input
              id="filter-date-from"
              type="date"
              value={customFrom}
              onChange={(e) => onFromChange(e.target.value)}
              className="glass-input text-xs"
            />
          </div>
          <div>
            <label
              htmlFor="filter-date-to"
              className="block text-[11px] font-semibold text-slate-500 mb-1"
            >
              Sampai Tanggal
            </label>
            <input
              id="filter-date-to"
              type="date"
              value={customTo}
              onChange={(e) => onToChange(e.target.value)}
              className="glass-input text-xs"
            />
          </div>
        </div>
      )}
    </div>
  );
}
