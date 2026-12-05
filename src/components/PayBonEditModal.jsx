import { useState } from "react";
import { AlertTriangle, Trash2, X } from "lucide-react";
import { useApp } from "../context/appContextObj.js";
import { formatRupiah } from "../utils/format.js";
import {
  buildLocalTimestamp,
  extractTime,
  getTodayDateKey,
  toDateKey,
} from "../utils/dateUtils.js";
import { formatErrorForUser } from "../utils/errorMapper.js";
import { Modal } from "./Modal.jsx";

function PayBonEditForm({ payment, customerName, onClose, onBusyChange }) {
  const { mutate } = useApp();
  const [tanggal, setTanggal] = useState(
    () => toDateKey(payment.TIMESTAMP) || getTodayDateKey(),
  );
  const [jam, setJam] = useState(() => extractTime(payment.TIMESTAMP));
  const [nominalBayar, setNominalBayar] = useState(() =>
    String(Number(payment.NOMINAL_BAYAR ?? payment.NOMINAL_MUTASI) || ""),
  );
  const [metodeBayar, setMetodeBayar] = useState(() =>
    (payment.METODE_BAYAR || payment.JENIS_ASET) === "SALDO" ? "SALDO" : "CASH",
  );
  const [catatan, setCatatan] = useState(() =>
    String(payment.CATATAN ?? payment.KETERANGAN ?? ""),
  );
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [canceling, setCanceling] = useState(false);

  const origNominal =
    Number(payment.NOMINAL_BAYAR ?? payment.NOMINAL_MUTASI) || 0;
  const origMetodeLabel =
    (payment.METODE_BAYAR || payment.JENIS_ASET) === "SALDO"
      ? "Saldo Digital"
      : "Cash";

  const handleConfirmCancelPayment = async () => {
    if (canceling || submitting) return;
    setCanceling(true);
    onBusyChange?.(true);
    setError("");
    try {
      if (payment.isOrphanMutasi) {
        await mutate(
          "soft_delete",
          { sheet: "MUTASI_KAS", id: payment.ID_MUTASI },
          "Transaksi dibatalkan & saldo berhasil dipulihkan.",
        );
      } else {
        await mutate(
          "soft_delete",
          { sheet: "PEMBAYARAN_BON", id: payment.ID_PEMBAYARAN },
          "Transaksi dibatalkan & saldo berhasil dipulihkan.",
        );
      }
      onClose();
    } catch (err) {
      setError(formatErrorForUser(err));
    } finally {
      setCanceling(false);
      onBusyChange?.(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || canceling) return;
    const num = Number(nominalBayar);
    if (!tanggal) {
      setError("Tanggal wajib diisi.");
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setError("Nominal pembayaran harus lebih dari 0.");
      return;
    }

    setSubmitting(true);
    onBusyChange?.(true);
    setError("");
    try {
      const timestamp = buildLocalTimestamp(tanggal, jam || "00:00:00");

      if (payment.isOrphanMutasi) {
        await mutate(
          "update_mutasi",
          {
            id_mutasi: payment.ID_MUTASI,
            timestamp,
            jenis_aset: metodeBayar,
            kategori_mutasi: "PEMBAYARAN_BON",
            nominal_mutasi: num,
            keterangan:
              catatan.trim() || payment.KETERANGAN || "Pembayaran Bon",
          },
          "Pembayaran bon berhasil diperbarui.",
        );
      } else {
        await mutate(
          "update_pay_bon",
          {
            id_pembayaran: payment.ID_PEMBAYARAN,
            timestamp,
            nominal_bayar: num,
            metode_bayar: metodeBayar,
            catatan: catatan.trim(),
          },
          "Pembayaran bon berhasil diperbarui.",
        );
      }
      onClose();
    } catch (err) {
      setError(formatErrorForUser(err));
    } finally {
      setSubmitting(false);
      onBusyChange?.(false);
    }
  };

  return (
    <div className="p-4 sm:p-5">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h2
            id="edit-pay-bon-title"
            className="text-sm sm:text-base font-bold text-slate-800"
          >
            Edit Pembayaran Bon
          </h2>
          {customerName && (
            <p className="text-[11px] text-slate-500">{customerName}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting || canceling}
          aria-label="Tutup modal"
          className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {confirmCancel ? (
        <div className="space-y-3 animate-fade-in-up">
          <div className="rounded-xl border border-rose-200 bg-rose-50/75 p-3.5 space-y-2 text-xs text-rose-950">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p className="font-bold text-slate-900">
                  Batalkan Pelunasan Bon Ini?
                </p>
                <p className="text-slate-700 leading-relaxed">
                  Catatan pelunasan ini akan dihapus bersih dari Riwayat.
                </p>
                <p className="text-slate-700 leading-relaxed">
                  Saldo <strong>{origMetodeLabel}</strong> akan dikurangi
                  kembali sebesar{" "}
                  <strong className="font-mono text-rose-700">
                    {formatRupiah(origNominal)}
                  </strong>
                  , dan sisa tagihan BON pelanggan akan muncul lagi sebagai
                  Belum Lunas / Sebagian.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmCancel(false)}
              disabled={canceling}
              className="btn-secondary"
            >
              Tidak, Kembali
            </button>
            <button
              type="button"
              onClick={handleConfirmCancelPayment}
              disabled={canceling}
              className="btn-danger"
            >
              {canceling ? "Memproses..." : "Iya, Batalkan & Pulihkan Saldo"}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="epb-tanggal"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Tanggal
              </label>
              <input
                id="epb-tanggal"
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="glass-input"
              />
            </div>
            <div>
              <label
                htmlFor="epb-jam"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Jam
              </label>
              <input
                id="epb-jam"
                type="time"
                step="1"
                value={jam}
                onChange={(e) => setJam(e.target.value)}
                className="glass-input font-mono tabular-nums"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="epb-nominal"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Nominal Bayar (Rp) *
            </label>
            <input
              id="epb-nominal"
              type="number"
              min="1"
              value={nominalBayar}
              onChange={(e) => setNominalBayar(e.target.value)}
              className="glass-input font-mono tabular-nums"
            />
          </div>

          <div>
            <p className="text-[11px] font-semibold text-slate-600 mb-1">
              Metode Pembayaran
            </p>
            <div className="grid grid-cols-2 gap-2">
              {["CASH", "SALDO"].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMetodeBayar(m)}
                  className={`h-9 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                    metodeBayar === m
                      ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600"
                      : "bg-white/80 text-slate-700 border-violet-200/80"
                  }`}
                >
                  {m === "CASH" ? "Cash (Laci)" : "Saldo / Transfer"}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="epb-catatan"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Catatan
            </label>
            <input
              id="epb-catatan"
              type="text"
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Keterangan cicilan / pelunasan"
              className="glass-input"
            />
          </div>

          {error && (
            <p className="text-xs text-rose-600 font-medium">{error}</p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="btn-secondary"
            >
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? "Menyimpan..." : "Simpan Perubahan"}
            </button>
          </div>

          <div className="border-t border-rose-100 pt-3 mt-4 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-rose-700">
              Transaksi Salah / Tidak Jadi?
            </span>
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              disabled={submitting}
              className="btn-secondary h-8 px-2.5 text-[11px] text-rose-700 border-rose-200 hover:bg-rose-50 shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Batalkan Pelunasan Bon
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function PayBonEditModal({ open, payment, customerName = "", onClose }) {
  const [busy, setBusy] = useState(false);

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      preventClose={busy}
      maxWidth="max-w-md"
      ariaLabelledBy="edit-pay-bon-title"
    >
      {payment && (
        <PayBonEditForm
          key={payment.ID_PEMBAYARAN || payment.ID_MUTASI}
          payment={payment}
          customerName={customerName}
          onClose={onClose}
          onBusyChange={setBusy}
        />
      )}
    </Modal>
  );
}
