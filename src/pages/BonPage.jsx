import { useMemo, useState } from "react";
import {
  Banknote,
  BookUser,
  MessageCircle,
  Plus,
  Search,
  X,
} from "lucide-react";
import { GlassCard } from "../components/GlassCard.jsx";
import { Modal } from "../components/Modal.jsx";
import { NomorPickerModal } from "../components/NomorPickerModal.jsx";
import { useApp } from "../context/appContextObj.js";
import {
  buildWhatsappUrl,
  formatDateOnly,
  formatRupiah,
  generateClientId,
  getDueDateStatus,
  nowIsoLocal,
  todayDateInput,
} from "../utils/format.js";

const FILTER_TABS = [
  { id: "ALL", label: "Semua" },
  { id: "BELUM_LUNAS", label: "Belum Lunas" },
  { id: "SEBAGIAN", label: "Sebagian" },
  { id: "LUNAS", label: "Lunas" },
];

export function BonPage() {
  const { snapshot, mutate } = useApp();

  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Pay Bon Modal
  const [selectedBon, setSelectedBon] = useState(null);
  const [nominalBayar, setNominalBayar] = useState("");
  const [metodeBayar, setMetodeBayar] = useState("CASH");
  const [catatan, setCatatan] = useState("");
  const [payError, setPayError] = useState("");
  const [submittingPay, setSubmittingPay] = useState(false);

  // Add Manual Bon Modal
  const [addOpen, setAddOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [bonNama, setBonNama] = useState("");
  const [bonTelp, setBonTelp] = useState("");
  const [bonTanggal, setBonTanggal] = useState(todayDateInput);
  const [bonJatuhTempo, setBonJatuhTempo] = useState("");
  const [bonTagihan, setBonTagihan] = useState("");
  const [bonDp, setBonDp] = useState("0");
  const [bonTrxId, setBonTrxId] = useState("");
  const [bonCatatan, setBonCatatan] = useState("");
  const [addErrors, setAddErrors] = useState({});
  const [submittingAdd, setSubmittingAdd] = useState(false);

  const nomorList = useMemo(
    () => (snapshot.data_nomor || []).filter((n) => n.DIHAPUS !== "YA"),
    [snapshot.data_nomor],
  );

  const bonList = useMemo(() => {
    const active = (snapshot.bon || []).filter((b) => b.DIHAPUS !== "YA");
    const q = searchQuery.trim().toLowerCase();
    return active.filter((b) => {
      if (statusFilter !== "ALL" && b.STATUS_BON !== statusFilter) return false;
      if (
        q &&
        !String(b.NAMA_PELANGGAN || "")
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }, [snapshot.bon, statusFilter, searchQuery]);

  const openPayModal = (bon) => {
    setSelectedBon(bon);
    setNominalBayar(String(Number(bon.SISA_TAGIHAN) || 0));
    setMetodeBayar("CASH");
    setCatatan("");
    setPayError("");
  };

  const openAddModal = () => {
    setBonNama("");
    setBonTelp("");
    setBonTanggal(todayDateInput());
    setBonJatuhTempo("");
    setBonTagihan("");
    setBonDp("0");
    setBonTrxId("");
    setBonCatatan("");
    setAddErrors({});
    setAddOpen(true);
  };

  const handlePaySubmit = async (e) => {
    e.preventDefault();
    if (!selectedBon) return;

    const bayar = Number(nominalBayar);
    const sisa = Number(selectedBon.SISA_TAGIHAN) || 0;

    if (!Number.isFinite(bayar) || bayar <= 0) {
      setPayError("Nominal pembayaran harus lebih dari 0.");
      return;
    }
    if (bayar > sisa) {
      setPayError(
        `Nominal bayar tidak boleh melebihi sisa tagihan (${formatRupiah(sisa)}).`,
      );
      return;
    }

    setPayError("");
    setSubmittingPay(true);
    try {
      await mutate(
        "pay_bon",
        {
          id_pembayaran: generateClientId("PAY"),
          id_bon: selectedBon.ID_BON,
          timestamp: nowIsoLocal(),
          nominal_bayar: bayar,
          metode_bayar: metodeBayar,
          catatan: catatan.trim(),
        },
        `Pembayaran bon ${selectedBon.NAMA_PELANGGAN} berhasil dicatat.`,
      );
      setSelectedBon(null);
    } catch {
      // Handled in AppContext
    } finally {
      setSubmittingPay(false);
    }
  };

  const numBonTagihan = Number(bonTagihan) || 0;
  const numBonDp = Number(bonDp) || 0;
  const previewSisaBon = Math.max(0, numBonTagihan - numBonDp);
  const previewStatusBon =
    numBonTagihan <= 0
      ? "BELUM_LUNAS"
      : previewSisaBon === 0
        ? "LUNAS"
        : numBonDp > 0
          ? "SEBAGIAN"
          : "BELUM_LUNAS";

  const handleAddBonSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!bonNama.trim()) errs.bonNama = "Nama pelanggan wajib diisi.";
    if (!bonTanggal) errs.bonTanggal = "Tanggal bon wajib diisi.";
    if (!Number.isFinite(numBonTagihan) || numBonTagihan <= 0) {
      errs.bonTagihan = "Nominal tagihan harus lebih dari 0.";
    }
    if (!Number.isFinite(numBonDp) || numBonDp < 0) {
      errs.bonDp = "DP tidak boleh negatif.";
    } else if (numBonDp > numBonTagihan) {
      errs.bonDp = "Nominal DP tidak boleh melebihi Nominal Tagihan.";
    }
    setAddErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmittingAdd(true);
    try {
      await mutate(
        "add_bon",
        {
          id_bon: generateClientId("BON"),
          nama_pelanggan: bonNama.trim(),
          nomor_telepon: bonTelp.trim(),
          id_transaksi: bonTrxId.trim(),
          tanggal_bon: bonTanggal,
          jatuh_tempo: bonJatuhTempo,
          nominal_tagihan: numBonTagihan,
          total_dibayar: numBonDp,
          catatan: bonCatatan.trim(),
        },
        `Bon atas nama ${bonNama.trim()} berhasil ditambahkan.`,
      );
      setAddOpen(false);
    } catch {
      // Handled in AppContext
    } finally {
      setSubmittingAdd(false);
    }
  };

  const sisaSelected = Number(selectedBon?.SISA_TAGIHAN) || 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-800">
            Buku Bon (Piutang)
          </h1>
          <p className="text-sm text-slate-500">
            Pantau tagihan pelanggan, progress cicilan, jatuh tempo, dan catat
            pelunasan.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="btn-primary shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />+ Tambah Bon
        </button>
      </div>

      {/* Filters & Search */}
      <GlassCard padding="p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border min-h-[38px] cursor-pointer transition-colors ${
                  statusFilter === tab.id
                    ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600"
                    : "bg-white/80 text-slate-600 border-violet-200/80 hover:bg-violet-50"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative sm:w-64">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama pelanggan..."
              aria-label="Cari nama pelanggan"
              className="glass-input pl-10 py-2 min-h-[40px]"
            />
          </div>
        </div>
      </GlassCard>

      {/* Bon Cards */}
      {bonList.length === 0 ? (
        <GlassCard>
          <p className="text-center text-sm text-slate-500 py-10">
            Tidak ada data bon untuk filter ini.
          </p>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {bonList.map((b) => {
            const tagihan = Number(b.NOMINAL_TAGIHAN) || 0;
            const dibayar = Number(b.TOTAL_DIBAYAR) || 0;
            const sisa = Number(b.SISA_TAGIHAN) || 0;
            const pct =
              tagihan > 0
                ? Math.min(100, Math.round((dibayar / tagihan) * 100))
                : 0;
            const dueBadge = getDueDateStatus(b.JATUH_TEMPO, b.STATUS_BON);
            const waUrl =
              b.STATUS_BON !== "LUNAS" && b.NOMOR_TELEPON
                ? buildWhatsappUrl(
                    b.NOMOR_TELEPON,
                    `Halo Kak ${b.NAMA_PELANGGAN || ""}, izin mengingatkan tagihan di TATA CELL tanggal ${formatDateOnly(
                      b.TANGGAL_BON,
                    )} dengan sisa sebesar ${formatRupiah(sisa)}. Terima kasih.`,
                  )
                : "";

            return (
              <GlassCard
                key={b.ID_BON}
                className="flex flex-col justify-between gap-4 transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-slate-800">
                        {b.NAMA_PELANGGAN || "Pelanggan"}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Tanggal: {formatDateOnly(b.TANGGAL_BON)}
                        {b.JATUH_TEMPO
                          ? ` • Tempo: ${formatDateOnly(b.JATUH_TEMPO)}`
                          : ""}
                      </p>
                      {dueBadge && (
                        <span
                          className={`inline-block mt-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            dueBadge.tone === "danger"
                              ? "bg-rose-100 text-rose-700"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {dueBadge.label}
                        </span>
                      )}
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                        b.STATUS_BON === "LUNAS"
                          ? "bg-emerald-100 text-emerald-800"
                          : b.STATUS_BON === "SEBAGIAN"
                            ? "bg-violet-100 text-violet-800"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {b.STATUS_BON}
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-slate-500">Progress Pelunasan</span>
                      <span className="font-bold text-slate-700 font-mono tabular-nums">
                        {pct}%
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-violet-100/80 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          pct === 100
                            ? "bg-emerald-500"
                            : "bg-gradient-to-r from-violet-600 to-purple-500"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-slate-400">Tagihan</span>
                      <p className="font-semibold text-slate-700 font-mono tabular-nums">
                        {formatRupiah(tagihan)}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-400">Dibayar</span>
                      <p className="font-semibold text-emerald-700 font-mono tabular-nums">
                        {formatRupiah(dibayar)}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-400">Sisa</span>
                      <p className="font-bold text-rose-600 font-mono tabular-nums">
                        {formatRupiah(sisa)}
                      </p>
                    </div>
                  </div>

                  {b.CATATAN && (
                    <p className="mt-3 text-xs text-slate-500 italic">
                      &ldquo;{b.CATATAN}&rdquo;
                    </p>
                  )}
                </div>

                {b.STATUS_BON !== "LUNAS" && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openPayModal(b)}
                      className="btn-primary flex-1"
                    >
                      <Banknote className="w-4 h-4" aria-hidden="true" />
                      Bayar / Cicil
                    </button>
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Tagih via WhatsApp"
                        aria-label={`Tagih bon ${b.NAMA_PELANGGAN} via WhatsApp`}
                        className="btn-secondary px-3 text-emerald-700 border-emerald-200 hover:bg-emerald-50 hover:border-emerald-300"
                      >
                        <MessageCircle className="w-4 h-4" aria-hidden="true" />
                        <span className="hidden sm:inline">WA</span>
                      </a>
                    )}
                  </div>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Pay Bon Modal (Centered via Portal) */}
      <Modal
        open={Boolean(selectedBon)}
        onClose={() => setSelectedBon(null)}
        maxWidth="max-w-md"
        ariaLabelledBy="pay-bon-title"
      >
        {selectedBon && (
          <div className="p-6">
            <div className="flex items-center justify-between mb-4">
              <h2
                id="pay-bon-title"
                className="text-base font-bold text-slate-800"
              >
                Bayar Bon — {selectedBon.NAMA_PELANGGAN}
              </h2>
              <button
                type="button"
                onClick={() => setSelectedBon(null)}
                aria-label="Tutup modal"
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-xl bg-amber-50 border border-amber-200/80 p-3.5 mb-4 text-sm flex items-center justify-between">
              <span className="text-amber-900 font-medium">Sisa Tagihan</span>
              <span className="font-bold text-rose-600 font-mono tabular-nums">
                {formatRupiah(sisaSelected)}
              </span>
            </div>

            <form onSubmit={handlePaySubmit} className="space-y-4" noValidate>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="pay-nominal"
                    className="block text-xs font-semibold text-slate-600"
                  >
                    Nominal Bayar (Rp) *
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setNominalBayar(String(sisaSelected));
                      setPayError("");
                    }}
                    className="text-xs font-bold text-violet-700 hover:text-violet-900 cursor-pointer"
                  >
                    Bayar Lunas
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[
                    {
                      label: "50%",
                      val: Math.max(1, Math.round(sisaSelected / 2)),
                    },
                    { label: "10rb", val: Math.min(sisaSelected, 10000) },
                    { label: "20rb", val: Math.min(sisaSelected, 20000) },
                    { label: "50rb", val: Math.min(sisaSelected, 50000) },
                  ]
                    .filter((s) => s.val > 0 && s.val <= sisaSelected)
                    .map((sc) => (
                      <button
                        key={sc.label}
                        type="button"
                        onClick={() => {
                          setNominalBayar(String(sc.val));
                          setPayError("");
                        }}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-violet-50 border border-violet-200 text-violet-700 hover:bg-violet-100 cursor-pointer font-mono tabular-nums"
                      >
                        {sc.label}
                      </button>
                    ))}
                </div>

                <input
                  id="pay-nominal"
                  type="number"
                  min="1"
                  max={sisaSelected || undefined}
                  value={nominalBayar}
                  onChange={(e) => {
                    setNominalBayar(e.target.value);
                    setPayError("");
                  }}
                  className="glass-input font-mono tabular-nums"
                />
                {payError && (
                  <p className="mt-1 text-xs text-rose-600">{payError}</p>
                )}
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-600 mb-1.5">
                  Metode Pembayaran
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: "CASH", label: "CASH (Laci)" },
                    { id: "SALDO", label: "SALDO (Transfer)" },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMetodeBayar(m.id)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border min-h-[44px] cursor-pointer ${
                        metodeBayar === m.id
                          ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600"
                          : "bg-white/80 text-slate-700 border-violet-200/80"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="pay-catatan"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Catatan (Opsional)
                </label>
                <input
                  id="pay-catatan"
                  type="text"
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  placeholder="Contoh: Transfer via SeaBank"
                  className="glass-input"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedBon(null)}
                  className="btn-secondary"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingPay}
                  className="btn-primary"
                >
                  {submittingPay ? "Memproses..." : "Simpan Pembayaran"}
                </button>
              </div>
            </form>
          </div>
        )}
      </Modal>

      {/* Add Manual Bon Modal (Centered via Portal) */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        maxWidth="max-w-lg"
        ariaLabelledBy="add-bon-title"
      >
        <div className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h2
              id="add-bon-title"
              className="text-base font-bold text-slate-800"
            >
              Tambah Data Bon Manual
            </h2>
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              aria-label="Tutup modal"
              className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleAddBonSubmit} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="add-bon-nama"
                    className="block text-xs font-semibold text-slate-600"
                  >
                    Nama Pelanggan *
                  </label>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-900 cursor-pointer"
                  >
                    <BookUser className="w-3.5 h-3.5" aria-hidden="true" />
                    Buku Nomor
                  </button>
                </div>
                <input
                  id="add-bon-nama"
                  type="text"
                  value={bonNama}
                  onChange={(e) => setBonNama(e.target.value)}
                  placeholder="Contoh: Pak Sokhib"
                  className="glass-input"
                />
                {addErrors.bonNama && (
                  <p className="mt-1 text-xs text-rose-600">
                    {addErrors.bonNama}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="add-bon-telp"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Nomor Telepon (Opsional)
                </label>
                <input
                  id="add-bon-telp"
                  type="tel"
                  value={bonTelp}
                  onChange={(e) => setBonTelp(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="glass-input font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="add-bon-tanggal"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Tanggal Bon *
                </label>
                <input
                  id="add-bon-tanggal"
                  type="date"
                  value={bonTanggal}
                  onChange={(e) => setBonTanggal(e.target.value)}
                  className="glass-input"
                />
                {addErrors.bonTanggal && (
                  <p className="mt-1 text-xs text-rose-600">
                    {addErrors.bonTanggal}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="add-bon-tempo"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Jatuh Tempo (Opsional)
                </label>
                <input
                  id="add-bon-tempo"
                  type="date"
                  value={bonJatuhTempo}
                  onChange={(e) => setBonJatuhTempo(e.target.value)}
                  className="glass-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="add-bon-tagihan"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Nominal Tagihan (Rp) *
                </label>
                <input
                  id="add-bon-tagihan"
                  type="number"
                  min="1"
                  value={bonTagihan}
                  onChange={(e) => setBonTagihan(e.target.value)}
                  placeholder="50000"
                  className="glass-input font-mono tabular-nums"
                />
                {addErrors.bonTagihan && (
                  <p className="mt-1 text-xs text-rose-600">
                    {addErrors.bonTagihan}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="add-bon-dp"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Sudah Dibayar / DP (Rp)
                </label>
                <input
                  id="add-bon-dp"
                  type="number"
                  min="0"
                  value={bonDp}
                  onChange={(e) => setBonDp(e.target.value)}
                  className="glass-input font-mono tabular-nums"
                />
                {addErrors.bonDp && (
                  <p className="mt-1 text-xs text-rose-600">
                    {addErrors.bonDp}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="add-bon-trx"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  ID Transaksi Terkait (Opsional)
                </label>
                <input
                  id="add-bon-trx"
                  type="text"
                  value={bonTrxId}
                  onChange={(e) => setBonTrxId(e.target.value)}
                  placeholder="Kosongkan jika piutang lama"
                  className="glass-input font-mono"
                />
              </div>

              <div>
                <label
                  htmlFor="add-bon-catatan"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Catatan (Opsional)
                </label>
                <input
                  id="add-bon-catatan"
                  type="text"
                  value={bonCatatan}
                  onChange={(e) => setBonCatatan(e.target.value)}
                  placeholder="Contoh: Piutang pulsa bulan lalu"
                  className="glass-input"
                />
              </div>
            </div>

            {/* Real-time Sisa & Status Preview */}
            <div className="rounded-xl bg-violet-950/[0.04] border border-violet-200/80 p-3.5 flex items-center justify-between text-sm">
              <div>
                <span className="text-xs text-slate-500">Sisa Tagihan</span>
                <p className="font-bold text-rose-600 font-mono tabular-nums">
                  {formatRupiah(previewSisaBon)}
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-500 block">
                  Status Otomatis
                </span>
                <span
                  className={`inline-block mt-0.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    previewStatusBon === "LUNAS"
                      ? "bg-emerald-100 text-emerald-800"
                      : previewStatusBon === "SEBAGIAN"
                        ? "bg-violet-100 text-violet-800"
                        : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {previewStatusBon}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="btn-secondary"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submittingAdd}
                className="btn-primary"
              >
                {submittingAdd ? "Menyimpan..." : "Simpan Bon"}
              </button>
            </div>
          </form>
        </div>
      </Modal>

      <NomorPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        nomorList={nomorList}
        onSelect={(item) => {
          setBonNama(item.NAMA_PEMILIK || "");
          setBonTelp(item.NOMOR_TUJUAN || "");
        }}
      />
    </div>
  );
}
