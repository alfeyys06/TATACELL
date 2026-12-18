import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { Modal } from "./Modal.jsx";

export function NomorPickerModal({ open, onClose, nomorList, onSelect }) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return nomorList;
    return nomorList.filter(
      (n) =>
        String(n.NAMA_PEMILIK || "")
          .toLowerCase()
          .includes(q) ||
        String(n.NOMOR_TUJUAN || "")
          .toLowerCase()
          .includes(q) ||
        String(n.PENYEDIA_BANK || "")
          .toLowerCase()
          .includes(q),
    );
  }, [nomorList, query]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      maxWidth="max-w-md"
      ariaLabelledBy="picker-title"
    >
      <div className="flex flex-col max-h-[82vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-violet-100/80">
          <h2 id="picker-title" className="text-base font-bold text-slate-800">
            Pilih dari Buku Nomor
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className="p-4 border-b border-violet-100/60">
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama, nomor, atau penyedia..."
              className="glass-input pl-10"
              autoFocus
            />
          </div>
        </div>
        <div className="p-3 overflow-y-auto flex-1 space-y-2">
          {filtered.length === 0 ? (
            <p className="text-center text-sm text-slate-500 py-8">
              Nomor tidak ditemukan.
            </p>
          ) : (
            filtered.map((item) => (
              <button
                key={item.ID_NOMOR}
                type="button"
                onClick={() => {
                  onSelect(item);
                  setQuery("");
                  onClose();
                }}
                className="w-full text-left p-3 rounded-xl border border-violet-100 bg-white clay-soft hover:bg-violet-50 hover:border-violet-300 transition-colors cursor-pointer"
              >
                <p className="text-sm font-bold text-slate-800">
                  {item.NAMA_PEMILIK}
                </p>
                <p className="text-xs font-mono text-violet-700 mt-0.5">
                  {item.NOMOR_TUJUAN}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {item.JENIS_NOMOR}{" "}
                  {item.PENYEDIA_BANK ? `• ${item.PENYEDIA_BANK}` : ""}
                </p>
              </button>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
}
