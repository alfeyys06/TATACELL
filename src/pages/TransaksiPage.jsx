import { useMemo, useRef, useState } from "react";
import {
  BookUser,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
} from "lucide-react";
import { GlassCard } from "../components/GlassCard.jsx";
import { NomorPickerModal } from "../components/NomorPickerModal.jsx";
import { useApp } from "../context/appContextObj.js";
import {
  formatRupiah,
  generateClientId,
  nowTimeInput,
  todayDateInput,
} from "../utils/format.js";

const POPULAR_CHIPS = [
  "Pulsa",
  "Paket Data",
  "PLN Token",
  "Topup E-Wallet",
  "Transfer Bank (TF)",
  "Tarik Tunai (Tartun)",
];
const NOMINAL_PRESETS = [
  { value: 10000, label: "10rb" },
  { value: 20000, label: "20rb" },
  { value: 25000, label: "25rb" },
  { value: 50000, label: "50rb" },
  { value: 100000, label: "100rb" },
  { value: 200000, label: "200rb" },
];

function inferJenisNomor(serviceName) {
  if (/pln|listrik/i.test(serviceName)) return "Token / Meteran PLN";
  if (/transfer|tf/i.test(serviceName)) return "Rekening Bank";
  if (/e-wallet/i.test(serviceName)) return "E-Wallet";
  if (/bpjs|pbb/i.test(serviceName)) return "BPJS / PBB";
  return "HP / Pulsa";
}

export function TransaksiPage() {
  const { snapshot, layananList, mutate } = useApp();

  const [tanggalTrx, setTanggalTrx] = useState(todayDateInput);
  const [jamTrx, setJamTrx] = useState(nowTimeInput);
  const [showTimeInput, setShowTimeInput] = useState(false);
  const [namaLayanan, setNamaLayanan] = useState(
    () => layananList[0]?.NAMA_NILAI || "Pulsa",
  );
  const [arahMutasi, setArahMutasi] = useState("KELUAR_SALDO");
  const [nominalProduk, setNominalProduk] = useState("");
  const [feeCash, setFeeCash] = useState("2000");
  const [feeSaldo, setFeeSaldo] = useState("0");
  const [customCash, setCustomCash] = useState("");
  const [customSaldo, setCustomSaldo] = useState("");
  const [statusBayar, setStatusBayar] = useState("LUNAS");
  const [namaPelanggan, setNamaPelanggan] = useState("");
  const [nomorTujuan, setNomorTujuan] = useState("");
  const [saveToBukuNomor, setSaveToBukuNomor] = useState(true);
  const [nominalTagihan, setNominalTagihan] = useState("");
  const [jatuhTempo, setJatuhTempo] = useState("");
  const [catatan, setCatatan] = useState("");
  const [showSecondary, setShowSecondary] = useState(false);
  const [showManualMutation, setShowManualMutation] = useState(false);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const bonNamaInputRef = useRef(null);

  const nomorList = useMemo(
    () => (snapshot.data_nomor || []).filter((n) => n.DIHAPUS !== "YA"),
    [snapshot.data_nomor],
  );

  const trimmedNomor = nomorTujuan.trim();
  const isNewNumber =
    trimmedNomor.length > 0 &&
    !nomorList.some(
      (n) => String(n.NOMOR_TUJUAN || "").trim() === trimmedNomor,
    );

  const isBackdated = tanggalTrx !== todayDateInput();
  const numNominal = Number(nominalProduk) || 0;
  const numFeeCash = Number(feeCash) || 0;
  const numFeeSaldo = Number(feeSaldo) || 0;
  const totalFee = numFeeCash + numFeeSaldo;

  const computedFlow = useMemo(() => {
    if (arahMutasi === "CUSTOM") {
      return {
        cash: statusBayar === "BON" ? 0 : Number(customCash) || 0,
        saldo: Number(customSaldo) || 0,
      };
    }
    if (arahMutasi === "MASUK_SALDO") {
      return {
        cash: statusBayar === "BON" ? 0 : -numNominal,
        saldo: numNominal + numFeeSaldo,
      };
    }
    return {
      cash: statusBayar === "BON" ? 0 : numNominal + numFeeCash,
      saldo: -(numNominal - numFeeSaldo),
    };
  }, [
    arahMutasi,
    statusBayar,
    numNominal,
    numFeeCash,
    numFeeSaldo,
    customCash,
    customSaldo,
  ]);

  const defaultTagihan = numNominal + numFeeCash;

  const handleSelectService = (serviceName) => {
    setNamaLayanan(serviceName);
    if (/tarik tunai|tartun|pkh/i.test(serviceName)) {
      setArahMutasi("MASUK_SALDO");
    } else {
      setArahMutasi("KELUAR_SALDO");
    }
  };

  const handleToggleStatus = (nextStatus) => {
    setStatusBayar(nextStatus);
    if (nextStatus === "BON") {
      setTimeout(() => bonNamaInputRef.current?.focus(), 20);
    }
  };

  const validate = () => {
    const nextErr = {};
    if (!tanggalTrx) nextErr.tanggalTrx = "Tanggal transaksi wajib diisi.";
    if (!namaLayanan)
      nextErr.namaLayanan = "Pilih jenis layanan terlebih dahulu.";
    if (!Number.isFinite(numNominal) || numNominal <= 0) {
      nextErr.nominalProduk = "Nominal produk harus lebih dari 0.";
    }
    if (numFeeCash < 0) nextErr.feeCash = "Fee cash tidak boleh negatif.";
    if (numFeeSaldo < 0) nextErr.feeSaldo = "Fee saldo tidak boleh negatif.";
    if (statusBayar === "BON") {
      if (!namaPelanggan.trim()) {
        nextErr.namaPelanggan =
          "Nama pelanggan wajib diisi untuk transaksi BON.";
      }
      const tagihanVal =
        nominalTagihan !== "" ? Number(nominalTagihan) : defaultTagihan;
      if (!Number.isFinite(tagihanVal) || tagihanVal <= 0) {
        nextErr.nominalTagihan = "Nominal tagihan BON harus lebih dari 0.";
      }
    }
    setErrors(nextErr);
    return Object.keys(nextErr).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || !validate()) return;

    setSubmitting(true);
    try {
      const normalizedTime =
        jamTrx.length === 5 ? `${jamTrx}:00` : jamTrx || nowTimeInput();
      const formattedTimestamp = `${tanggalTrx} ${normalizedTime}`;

      // WHY: Keep nama_sumber in payload as '' to preserve the 7-sheet Apps Script API contract without exposing an unnecessary dropdown.
      const payload = {
        id_transaksi: generateClientId("TRX"),
        timestamp: formattedTimestamp,
        nama_layanan: namaLayanan,
        nama_sumber: "",
        nama_pelanggan: namaPelanggan.trim() || "Umum",
        nomor_tujuan: trimmedNomor,
        nominal_produk: numNominal,
        arah_mutasi: arahMutasi,
        mutasi_cash: computedFlow.cash,
        mutasi_saldo: computedFlow.saldo,
        fee_cash: numFeeCash,
        fee_saldo: numFeeSaldo,
        status_bayar: statusBayar,
        nominal_tagihan:
          statusBayar === "BON"
            ? nominalTagihan !== ""
              ? Number(nominalTagihan)
              : defaultTagihan
            : 0,
        jatuh_tempo: statusBayar === "BON" ? jatuhTempo : "",
        catatan: catatan.trim(),
      };

      await mutate(
        "add_transaksi",
        payload,
        `Transaksi ${namaLayanan} berhasil dicatat.`,
      );

      if (isNewNumber && saveToBukuNomor) {
        await mutate(
          "save_nomor",
          {
            id_nomor: generateClientId("NMR"),
            nama_pemilik: namaPelanggan.trim() || "Pelanggan",
            jenis_nomor: inferJenisNomor(namaLayanan),
            penyedia_bank: "",
            nomor_tujuan: trimmedNomor,
            catatan: `Disimpan otomatis dari transaksi ${namaLayanan}`,
          },
          "Nomor pelanggan baru disimpan ke Buku Nomor.",
        );
      }

      setNominalProduk("");
      setNomorTujuan("");
      setCatatan("");
      setNominalTagihan("");
      setJatuhTempo("");
      setStatusBayar("LUNAS");
      setJamTrx(nowTimeInput());
      setErrors({});
    } catch {
      // Error toast handled by AppContext
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-800">
          Transaksi Baru
        </h1>
        <p className="text-[11px] sm:text-xs text-slate-500">
          Input cepat kasir tanpa field yang tidak diperlukan.
        </p>
      </div>

      <GlassCard>
        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          {/* 1. Tanggal & Backdate */}
          <div className="space-y-2">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label
                  htmlFor="trx-tanggal"
                  className="block text-[11px] font-semibold text-slate-600 mb-1"
                >
                  Tanggal
                </label>
                <input
                  id="trx-tanggal"
                  type="date"
                  value={tanggalTrx}
                  onChange={(e) => setTanggalTrx(e.target.value)}
                  className="glass-input"
                />
                {errors.tanggalTrx && (
                  <p className="mt-1 text-[11px] text-rose-600">
                    {errors.tanggalTrx}
                  </p>
                )}
              </div>

              {showTimeInput ? (
                <div className="w-32">
                  <label
                    htmlFor="trx-jam"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Jam
                  </label>
                  <input
                    id="trx-jam"
                    type="time"
                    step="1"
                    value={jamTrx}
                    onChange={(e) => setJamTrx(e.target.value)}
                    className="glass-input font-mono tabular-nums"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowTimeInput(true)}
                  className="btn-secondary px-2.5 text-xs shrink-0"
                >
                  Ubah Jam
                </button>
              )}
            </div>

            {isBackdated && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-900">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <CalendarClock
                    className="w-3.5 h-3.5 text-amber-600 shrink-0"
                    aria-hidden="true"
                  />
                  Mode Input Tanggal Sebelumnya ({tanggalTrx})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setTanggalTrx(todayDateInput());
                    setJamTrx(nowTimeInput());
                  }}
                  className="font-bold text-violet-700 hover:text-violet-900 cursor-pointer shrink-0"
                >
                  Reset
                </button>
              </div>
            )}
          </div>

          {/* 2. Jenis Layanan */}
          <div className="space-y-1.5">
            <label
              htmlFor="trx-layanan"
              className="block text-[11px] font-semibold text-slate-600"
            >
              Jenis Layanan *
            </label>
            <div className="flex flex-wrap gap-1.5">
              {POPULAR_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleSelectService(chip)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold border transition-all cursor-pointer active:scale-[0.98] ${
                    namaLayanan === chip
                      ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600 shadow-sm"
                      : "bg-white/80 text-slate-700 border-violet-200/80 hover:bg-violet-50"
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
            <select
              id="trx-layanan"
              value={namaLayanan}
              onChange={(e) => handleSelectService(e.target.value)}
              className="glass-input"
            >
              {layananList.map((l) => (
                <option key={l.KODE} value={l.NAMA_NILAI}>
                  {l.NAMA_NILAI}
                </option>
              ))}
            </select>
            {errors.namaLayanan && (
              <p className="mt-1 text-[11px] text-rose-600">
                {errors.namaLayanan}
              </p>
            )}
          </div>

          {/* Nomor Tujuan (Opsional) */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="trx-nomor"
                className="block text-[11px] font-semibold text-slate-600"
              >
                Nomor Tujuan (Opsional)
              </label>
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700 hover:text-violet-900 cursor-pointer"
              >
                <BookUser className="w-3.5 h-3.5" aria-hidden="true" />
                Pilih dari Buku Nomor
              </button>
            </div>
            <input
              id="trx-nomor"
              type="text"
              value={nomorTujuan}
              onChange={(e) => setNomorTujuan(e.target.value)}
              placeholder="Boleh dikosongkan (08xx / No Meter PLN / Rekening)"
              className="glass-input font-mono tabular-nums"
            />
            {isNewNumber && (
              <label className="mt-1.5 inline-flex items-center gap-2 text-[11px] text-violet-800 font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={saveToBukuNomor}
                  onChange={(e) => setSaveToBukuNomor(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-violet-300 text-violet-600 focus:ring-violet-500"
                />
                Simpan ke Buku Nomor
              </label>
            )}
          </div>

          {/* 3. Nominal Produk */}
          <div>
            <label
              htmlFor="trx-nominal"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Nominal Produk (Rp) *
            </label>
            <div className="flex flex-wrap gap-1 mb-1.5">
              {NOMINAL_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setNominalProduk(String(preset.value))}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer font-mono tabular-nums transition-colors ${
                    numNominal === preset.value
                      ? "bg-violet-600 text-white border-violet-600"
                      : "bg-white/80 border-violet-200/80 text-slate-700 hover:bg-violet-50"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <input
              id="trx-nominal"
              type="number"
              min="0"
              value={nominalProduk}
              onChange={(e) => setNominalProduk(e.target.value)}
              placeholder="50000"
              className="glass-input font-mono tabular-nums"
            />
            {numNominal > 0 && (
              <p className="mt-1 text-[11px] font-semibold text-violet-700 font-mono tabular-nums">
                = {formatRupiah(numNominal)}
              </p>
            )}
            {errors.nominalProduk && (
              <p className="mt-1 text-[11px] text-rose-600">
                {errors.nominalProduk}
              </p>
            )}
          </div>

          {/* 4. Fee Cash & Fee Saldo */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="trx-fee-cash"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Fee Cash (Rp)
              </label>
              <input
                id="trx-fee-cash"
                type="number"
                min="0"
                value={feeCash}
                onChange={(e) => setFeeCash(e.target.value)}
                className="glass-input font-mono tabular-nums"
              />
              {errors.feeCash && (
                <p className="mt-1 text-[11px] text-rose-600">
                  {errors.feeCash}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="trx-fee-saldo"
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Fee Saldo (Rp)
              </label>
              <input
                id="trx-fee-saldo"
                type="number"
                min="0"
                value={feeSaldo}
                onChange={(e) => setFeeSaldo(e.target.value)}
                className="glass-input font-mono tabular-nums"
              />
              {errors.feeSaldo && (
                <p className="mt-1 text-[11px] text-rose-600">
                  {errors.feeSaldo}
                </p>
              )}
            </div>
          </div>

          {/* 5. Status Pembayaran */}
          <div>
            <p className="text-[11px] font-semibold text-slate-600 mb-1">
              Status Pembayaran
            </p>
            <div className="grid grid-cols-2 gap-2">
              {["LUNAS", "BON"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => handleToggleStatus(st)}
                  className={`h-9 px-3 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                    statusBayar === st
                      ? st === "LUNAS"
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-amber-500 text-white border-amber-500"
                      : "bg-white/80 text-slate-700 border-violet-200/80 hover:bg-white"
                  }`}
                >
                  {st === "LUNAS" ? "Lunas (Tunai)" : "Bon (Piutang)"}
                </button>
              ))}
            </div>
          </div>

          {/* Progressive Disclosure: BON fields */}
          {statusBayar === "BON" && (
            <div className="space-y-2.5 p-3 rounded-xl bg-amber-50/75 border border-amber-200 animate-fade-in-up">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="trx-bon-pelanggan"
                    className="block text-[11px] font-semibold text-amber-900"
                  >
                    Nama Pelanggan *
                  </label>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700 hover:text-violet-900 cursor-pointer"
                  >
                    <BookUser className="w-3.5 h-3.5" aria-hidden="true" />
                    Buku Nomor
                  </button>
                </div>
                <input
                  ref={bonNamaInputRef}
                  id="trx-bon-pelanggan"
                  type="text"
                  value={namaPelanggan}
                  onChange={(e) => setNamaPelanggan(e.target.value)}
                  placeholder="Nama pelanggan yang berhutang"
                  className="glass-input"
                />
                {errors.namaPelanggan && (
                  <p className="mt-1 text-[11px] text-rose-600">
                    {errors.namaPelanggan}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="trx-tagihan"
                    className="block text-[11px] font-semibold text-amber-900 mb-1"
                  >
                    Tagihan (Rp)
                  </label>
                  <input
                    id="trx-tagihan"
                    type="number"
                    min="1"
                    value={nominalTagihan}
                    onChange={(e) => setNominalTagihan(e.target.value)}
                    placeholder={String(defaultTagihan || 0)}
                    className="glass-input font-mono tabular-nums"
                  />
                  <p className="mt-0.5 text-[10px] text-amber-800 font-mono tabular-nums">
                    Default: {formatRupiah(defaultTagihan)}
                  </p>
                  {errors.nominalTagihan && (
                    <p className="mt-1 text-[11px] text-rose-600">
                      {errors.nominalTagihan}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="trx-jatuh-tempo"
                    className="block text-[11px] font-semibold text-amber-900 mb-1"
                  >
                    Jatuh Tempo
                  </label>
                  <input
                    id="trx-jatuh-tempo"
                    type="date"
                    value={jatuhTempo}
                    onChange={(e) => setJatuhTempo(e.target.value)}
                    className="glass-input"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Compact 1-Line Mutasi Preview + Sesuaikan Mutasi */}
          <div className="rounded-xl bg-violet-950/[0.04] border border-violet-200/80 px-3 py-2 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] sm:text-xs">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
                <span
                  className={`font-bold ${computedFlow.cash >= 0 ? "text-emerald-700" : "text-rose-600"}`}
                >
                  Cash {computedFlow.cash > 0 ? "+" : ""}
                  {formatRupiah(computedFlow.cash)}
                </span>
                <span className="text-slate-300">|</span>
                <span
                  className={`font-bold ${computedFlow.saldo >= 0 ? "text-emerald-700" : "text-rose-600"}`}
                >
                  Saldo {computedFlow.saldo > 0 ? "+" : ""}
                  {formatRupiah(computedFlow.saldo)}
                </span>
                <span className="text-slate-300">|</span>
                <span className="font-bold text-emerald-700">
                  Fee +{formatRupiah(totalFee)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowManualMutation((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700 hover:text-violet-900 cursor-pointer"
              >
                <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                <span>{showManualMutation ? "Tutup" : "Sesuaikan Mutasi"}</span>
              </button>
            </div>

            {showManualMutation && (
              <div className="pt-2 border-t border-violet-200/70 space-y-2 animate-fade-in-up">
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    {
                      id: "KELUAR_SALDO",
                      title: "Jual / Topup",
                      desc: "Cash +, Saldo -",
                    },
                    {
                      id: "MASUK_SALDO",
                      title: "Tarik Tunai",
                      desc: "Cash -, Saldo +",
                    },
                    { id: "CUSTOM", title: "Custom", desc: "Input manual" },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setArahMutasi(m.id)}
                      className={`text-left p-2 rounded-lg border transition-all cursor-pointer ${
                        arahMutasi === m.id
                          ? "bg-violet-50 border-violet-500 ring-1 ring-violet-400/40"
                          : "bg-white/75 border-violet-200/70"
                      }`}
                    >
                      <p className="text-[11px] font-bold text-slate-800">
                        {m.title}
                      </p>
                      <p className="text-[10px] text-slate-500">{m.desc}</p>
                    </button>
                  ))}
                </div>

                {arahMutasi === "CUSTOM" && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="trx-custom-cash"
                        className="block text-[11px] font-semibold text-slate-600 mb-1"
                      >
                        Mutasi Cash Manual
                      </label>
                      <input
                        id="trx-custom-cash"
                        type="number"
                        value={customCash}
                        onChange={(e) => setCustomCash(e.target.value)}
                        placeholder="52000 atau -50000"
                        className="glass-input font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="trx-custom-saldo"
                        className="block text-[11px] font-semibold text-slate-600 mb-1"
                      >
                        Mutasi Saldo Manual
                      </label>
                      <input
                        id="trx-custom-saldo"
                        type="number"
                        value={customSaldo}
                        onChange={(e) => setCustomSaldo(e.target.value)}
                        placeholder="-50000 atau 50000"
                        className="glass-input font-mono tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Secondary Area: Pelanggan (for Lunas) & Catatan (Opsional) */}
          <div>
            <button
              type="button"
              onClick={() => setShowSecondary((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-violet-700 cursor-pointer"
            >
              {showSecondary ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Catatan & Pelanggan (Opsional)</span>
            </button>

            {showSecondary && (
              <div className="mt-2 pt-2 border-t border-violet-100/80 grid grid-cols-1 sm:grid-cols-2 gap-2.5 animate-fade-in-up">
                {statusBayar !== "BON" && (
                  <div>
                    <label
                      htmlFor="trx-pelanggan-opt"
                      className="block text-[11px] font-semibold text-slate-600 mb-1"
                    >
                      Nama Pelanggan (Opsional)
                    </label>
                    <input
                      id="trx-pelanggan-opt"
                      type="text"
                      value={namaPelanggan}
                      onChange={(e) => setNamaPelanggan(e.target.value)}
                      placeholder="Umum / Nama Pelanggan"
                      className="glass-input"
                    />
                  </div>
                )}

                <div className={statusBayar === "BON" ? "sm:col-span-2" : ""}>
                  <label
                    htmlFor="trx-catatan"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Catatan (Opsional)
                  </label>
                  <input
                    id="trx-catatan"
                    type="text"
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    placeholder="Paket 15GB / keterangan tambahan"
                    className="glass-input"
                  />
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn-primary w-full h-10 text-xs sm:text-sm"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            {submitting ? "Menyimpan Transaksi..." : "Simpan Transaksi"}
          </button>
        </form>
      </GlassCard>

      <NomorPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        nomorList={nomorList}
        onSelect={(item) => {
          setNamaPelanggan(item.NAMA_PEMILIK || "");
          setNomorTujuan(item.NOMOR_TUJUAN || "");
        }}
      />
    </div>
  );
}
