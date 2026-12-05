import { useMemo, useState } from "react";
import { Check, Copy, Edit2, Plus, Search, Trash2, X } from "lucide-react";
import { ConfirmModal } from "../components/ConfirmModal.jsx";
import { GlassCard } from "../components/GlassCard.jsx";
import { Modal } from "../components/Modal.jsx";
import { useApp } from "../context/appContextObj.js";
import { formatErrorForUser } from "../utils/errorMapper.js";
import { generateClientId } from "../utils/format.js";

const JENIS_NOMOR_LIST = [
  "HP / Pulsa",
  "Token / Meteran PLN",
  "Rekening Bank",
  "E-Wallet",
  "BPJS / PBB",
  "Lainnya",
];

export function NomorPage() {
  const { snapshot, isLoading, pendingIds, mutate, addToast } = useApp();

  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [namaPemilik, setNamaPemilik] = useState("");
  const [jenisNomor, setJenisNomor] = useState("HP / Pulsa");
  const [penyediaBank, setPenyediaBank] = useState("");
  const [nomorTujuan, setNomorTujuan] = useState("");
  const [catatan, setCatatan] = useState("");
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const filteredList = useMemo(() => {
    const active = (snapshot.data_nomor || []).filter(
      (n) => n.DIHAPUS !== "YA",
    );
    const q = query.trim().toLowerCase();
    if (!q) return active;
    return active.filter(
      (n) =>
        String(n.NAMA_PEMILIK || "")
          .toLowerCase()
          .includes(q) ||
        String(n.NOMOR_TUJUAN || "")
          .toLowerCase()
          .includes(q) ||
        String(n.PENYEDIA_BANK || "")
          .toLowerCase()
          .includes(q) ||
        String(n.JENIS_NOMOR || "")
          .toLowerCase()
          .includes(q),
    );
  }, [snapshot.data_nomor, query]);

  const openAddModal = () => {
    setEditingId("");
    setNamaPemilik("");
    setJenisNomor("HP / Pulsa");
    setPenyediaBank("");
    setNomorTujuan("");
    setCatatan("");
    setErrors({});
    setModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingId(item.ID_NOMOR);
    setNamaPemilik(item.NAMA_PEMILIK || "");
    setJenisNomor(item.JENIS_NOMOR || "HP / Pulsa");
    setPenyediaBank(item.PENYEDIA_BANK || "");
    setNomorTujuan(item.NOMOR_TUJUAN || "");
    setCatatan(item.CATATAN || "");
    setErrors({});
    setModalOpen(true);
  };

  const handleCopy = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? "" : prev)), 2000);
      addToast("success", `Nomor ${text} disalin ke clipboard.`);
    } catch {
      addToast("error", "Gagal menyalin ke clipboard.");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const nextErr = {};
    if (!namaPemilik.trim()) nextErr.namaPemilik = "Nama pemilik wajib diisi.";
    if (!nomorTujuan.trim())
      nextErr.nomorTujuan = "Nomor tujuan / ID meter wajib diisi.";
    setErrors(nextErr);
    if (Object.keys(nextErr).length > 0) return;

    setSubmitting(true);
    try {
      await mutate(
        "save_nomor",
        {
          id_nomor: editingId || generateClientId("NMR"),
          nama_pemilik: namaPemilik.trim(),
          jenis_nomor: jenisNomor,
          penyedia_bank: penyediaBank.trim(),
          nomor_tujuan: nomorTujuan.trim(),
          catatan: catatan.trim(),
        },
        editingId
          ? "Nomor berhasil diperbarui."
          : "Nomor baru berhasil disimpan.",
      );
      setModalOpen(false);
    } catch (err) {
      setErrors({ submit: formatErrorForUser(err) });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      await mutate(
        "soft_delete",
        { sheet: "DATA_NOMOR", id: deleteTarget.ID_NOMOR },
        "Data nomor dihapus.",
      );
      setDeleteTarget(null);
    } catch {
      // Handled in AppContext
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-800">
            Buku Nomor Pelanggan
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500">
            Simpan nomor HP, ID meteran PLN, e-wallet, dan rekening pelanggan.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="btn-primary shrink-0"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          Tambah Nomor
        </button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search
          className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
          aria-hidden="true"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari nama pemilik, nomor HP, ID PLN, atau nama bank..."
          aria-label="Cari buku nomor"
          className="glass-input pl-9"
        />
      </div>

      {/* Unified divide-y List */}
      <GlassCard padding="p-0" className="overflow-hidden">
        {isLoading ? (
          <div className="p-3 space-y-2.5">
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
          </div>
        ) : filteredList.length === 0 ? (
          <div className="text-center py-8 px-4 space-y-2.5">
            <p className="text-xs sm:text-sm text-slate-500">
              {query
                ? "Tidak ada nomor yang cocok dengan pencarian."
                : "Belum ada data nomor tersimpan."}
            </p>
            {!query && (
              <button
                type="button"
                onClick={openAddModal}
                className="btn-secondary text-xs"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Simpan Nomor Baru
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-violet-100/70">
            {filteredList.map((item) => {
              const isCopied = copiedId === item.ID_NOMOR;
              return (
                <li
                  key={item.ID_NOMOR}
                  className="px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-violet-50/35 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h2 className="text-xs sm:text-sm font-bold text-slate-800 truncate">
                        {item.NAMA_PEMILIK}
                      </h2>
                      <span className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-violet-100 text-violet-800">
                        {item.JENIS_NOMOR}
                      </span>
                      {pendingIds?.has(item.ID_NOMOR) && (
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800">
                          Menunggu Sync
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm font-mono tabular-nums font-bold text-violet-700 mt-0.5 select-all break-all">
                      {item.NOMOR_TUJUAN}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {item.PENYEDIA_BANK || "Umum"}
                      {item.CATATAN ? ` • ${item.CATATAN}` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(item.ID_NOMOR, item.NOMOR_TUJUAN)
                      }
                      aria-label={`Salin nomor ${item.NOMOR_TUJUAN}`}
                      className={`p-1.5 rounded-lg transition-all cursor-pointer active:scale-95 ${
                        isCopied
                          ? "bg-emerald-50 text-emerald-600"
                          : "text-slate-400 hover:text-violet-700 hover:bg-violet-50"
                      }`}
                    >
                      {isCopied ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      aria-label={`Edit nomor ${item.NAMA_PEMILIK}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-violet-700 hover:bg-violet-50 transition-colors cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      aria-label={`Hapus nomor ${item.NAMA_PEMILIK}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>

      {/* Add / Edit Modal (Centered via Portal) */}
      <Modal
        open={modalOpen}
        onClose={() => !submitting && setModalOpen(false)}
        preventClose={submitting}
        maxWidth="max-w-md"
        ariaLabelledBy="nomor-modal-title"
      >
        <div className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h2
              id="nomor-modal-title"
              className="text-base font-bold text-slate-800"
            >
              {editingId ? "Edit Data Nomor" : "Tambah Nomor Pelanggan"}
            </h2>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              aria-label="Tutup"
              className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="nmr-pemilik"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Nama Pemilik *
              </label>
              <input
                id="nmr-pemilik"
                type="text"
                value={namaPemilik}
                onChange={(e) => setNamaPemilik(e.target.value)}
                placeholder="Contoh: Ibu Siti"
                className="glass-input"
              />
              {errors.namaPemilik && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.namaPemilik}
                </p>
              )}
            </div>

            <div>
              <p className="block text-xs font-semibold text-slate-600 mb-1.5">
                Jenis Nomor
              </p>
              <div className="flex flex-wrap gap-1.5">
                {JENIS_NOMOR_LIST.map((j) => (
                  <button
                    key={j}
                    type="button"
                    onClick={() => setJenisNomor(j)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                      jenisNomor === j
                        ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600"
                        : "bg-white/80 text-slate-700 border-violet-200/80 hover:bg-violet-50"
                    }`}
                  >
                    {j}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="nmr-bank"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Penyedia / Bank (Opsional)
              </label>
              <input
                id="nmr-bank"
                type="text"
                value={penyediaBank}
                onChange={(e) => setPenyediaBank(e.target.value)}
                placeholder="Telkomsel, BRI, DANA, PLN"
                className="glass-input"
              />
            </div>

            <div>
              <label
                htmlFor="nmr-tujuan"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Nomor Tujuan *
              </label>
              <input
                id="nmr-tujuan"
                type="text"
                value={nomorTujuan}
                onChange={(e) => setNomorTujuan(e.target.value)}
                placeholder="0812xxxx / 514020407522"
                className="glass-input font-mono tabular-nums"
              />
              {errors.nomorTujuan && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.nomorTujuan}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="nmr-catatan"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Catatan (Opsional)
              </label>
              <input
                id="nmr-catatan"
                type="text"
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Contoh: Meteran rumah depan"
                className="glass-input"
              />
            </div>

            {errors.submit && (
              <p role="alert" className="text-xs text-rose-600 font-medium">
                {errors.submit}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-secondary"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="btn-primary"
              >
                {submitting ? "Menyimpan..." : "Simpan Nomor"}
              </button>
            </div>
          </form>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Data Nomor?"
        message={
          deleteTarget
            ? `Nomor milik ${deleteTarget.NAMA_PEMILIK} (${deleteTarget.NOMOR_TUJUAN}) akan dihapus.`
            : ""
        }
        confirmLabel="Hapus Nomor"
        busy={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
