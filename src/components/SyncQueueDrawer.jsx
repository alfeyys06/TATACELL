import { AlertCircle, CloudUpload, RefreshCw, Trash2, X } from "lucide-react";
import { useApp } from "../context/appContextObj.js";
import { formatDateTime } from "../utils/dateUtils.js";
import { Modal } from "./Modal.jsx";

const ACTION_LABELS = {
  add_transaksi: "Transaksi Baru",
  update_transaksi: "Edit Transaksi",
  add_bon: "Tambah Bon Manual",
  update_bon: "Edit Data Bon",
  add_mutasi: "Mutasi Kas",
  update_mutasi: "Edit Mutasi Kas",
  pay_bon: "Pembayaran Bon",
  update_pay_bon: "Edit Pembayaran Bon",
  save_nomor: "Simpan Nomor",
  soft_delete: "Hapus Data",
  bulk_soft_delete: "Hapus Banyak Data",
  purge_all_bon: "Sapu Bersih Semua Bon",
};

export function SyncQueueDrawer({ open, onClose }) {
  const {
    syncQueue,
    isSyncing,
    isOnline,
    processSyncQueue,
    retryQueueItem,
    removeQueueItem,
  } = useApp();

  return (
    <Modal
      open={open}
      onClose={onClose}
      maxWidth="max-w-lg"
      ariaLabelledBy="sync-drawer-title"
    >
      <div className="flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-violet-100/80">
          <div>
            <h2
              id="sync-drawer-title"
              className="text-base font-bold text-slate-800"
            >
              Antrean Sinkronisasi ({syncQueue.length})
            </h2>
            <p className="text-xs text-slate-500">
              {isOnline
                ? "Perangkat online — siap mengirim antrean ke Supabase Cloud."
                : "Perangkat offline — data aman di IndexedDB."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel antrean"
            className="p-2 text-slate-400 hover:text-slate-600 rounded-xl cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-3">
          {syncQueue.length === 0 ? (
            <div className="text-center py-8 text-sm text-slate-500">
              Tidak ada item dalam antrean. Semua data sudah tersinkron.
            </div>
          ) : (
            syncQueue.map((item) => (
              <div
                key={item.id}
                className={`rounded-xl border p-3.5 ${
                  item.status === "failed"
                    ? "border-rose-200 bg-rose-50/70"
                    : "border-amber-200/80 bg-amber-50/50"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                      {ACTION_LABELS[item.action] || item.action}
                    </span>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {formatDateTime(item.createdAt)}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded-full ${
                      item.status === "failed"
                        ? "bg-rose-100 text-rose-700"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {item.status === "failed"
                      ? "Gagal Validasi"
                      : "Menunggu Sync"}
                  </span>
                </div>

                {item.lastError && (
                  <div className="mt-2 flex items-start gap-1.5 text-xs text-rose-700">
                    <AlertCircle
                      className="w-4 h-4 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{item.lastError}</span>
                  </div>
                )}

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => retryQueueItem(item.id)}
                    disabled={isSyncing || !isOnline}
                    className="btn-secondary py-1.5 px-3 min-h-[36px] text-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Coba Lagi
                  </button>
                  <button
                    type="button"
                    onClick={() => removeQueueItem(item.id)}
                    disabled={isSyncing}
                    className="btn-secondary py-1.5 px-3 min-h-[36px] text-xs text-rose-600 hover:text-rose-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Hapus dari Antrean
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-5 py-4 border-t border-violet-100/80 flex items-center justify-between gap-3">
          <button type="button" onClick={onClose} className="btn-secondary">
            Tutup
          </button>
          <button
            type="button"
            onClick={() => processSyncQueue()}
            disabled={isSyncing || !isOnline || syncQueue.length === 0}
            className="btn-primary"
          >
            <CloudUpload className="w-4 h-4" aria-hidden="true" />
            {isSyncing ? "Menyinkronkan..." : "Sinkronkan Sekarang"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
