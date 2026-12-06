import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookUser,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { GlassCard } from "../components/GlassCard.jsx";
import { Modal } from "../components/Modal.jsx";
import { NomorPickerModal } from "../components/NomorPickerModal.jsx";
import { useApp } from "../context/appContextObj.js";
import { formatErrorForUser } from "../utils/errorMapper.js";
import { formatRupiah, generateClientId } from "../utils/format.js";
import {
  buildLocalTimestamp,
  extractTimeHHMM,
  getNowTime,
  getTodayDateKey,
} from "../utils/dateUtils.js";
import {
  buildDeterministicBonId,
  computeTransactionAccounting,
  findPotentialDuplicateTransaction,
  getTransactionFlowWarning,
  inferDefaultFlow,
  toSafeNumber,
  TRANSACTION_FLOWS,
} from "../utils/transactionMath.js";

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

const FEE_MODES = [
  { id: "CASH", label: "Fee Cash" },
  { id: "SALDO", label: "Fee Saldo" },
  { id: "BOTH", label: "Keduanya" },
];

function inferJenisNomor(serviceName) {
  if (/pln|listrik/i.test(serviceName)) return "Token / Meteran PLN";
  if (/transfer|tf/i.test(serviceName)) return "Rekening Bank";
  if (/e-wallet/i.test(serviceName)) return "E-Wallet";
  if (/bpjs|pbb/i.test(serviceName)) return "BPJS / PBB";
  return "HP / Pulsa";
}

function formatSigned(val) {
  return `${val > 0 ? "+" : ""}${formatRupiah(val)}`;
}

export function TransaksiPage() {
  const { snapshot, layananList, mutate, addToast } = useApp();

  // Tanggal & Jam
  const [tanggalTrx, setTanggalTrx] = useState(getTodayDateKey);
  const [jamTrx, setJamTrx] = useState(getNowTime);
  const [showTimeInput, setShowTimeInput] = useState(false);

  // Langkah 1 & 2: Layanan & Alur Transaksi
  const [namaLayanan, setNamaLayanan] = useState(
    () => layananList[0]?.NAMA_NILAI || "Pulsa",
  );
  const [arahMutasi, setArahMutasi] = useState(() =>
    inferDefaultFlow(layananList[0]?.NAMA_NILAI || "Pulsa"),
  );
  const [customCash, setCustomCash] = useState("");
  const [customSaldo, setCustomSaldo] = useState("");

  // Langkah 3: Nominal Pokok
  const [nominalProduk, setNominalProduk] = useState("");

  // Langkah 4: Konfirmasi Fee Terpadu
  const [hasFee, setHasFee] = useState(false);
  const [feeMode, setFeeMode] = useState("CASH");
  const [feeCashInput, setFeeCashInput] = useState("");
  const [feeSaldoInput, setFeeSaldoInput] = useState("");

  // Langkah 5: Status & Detail Opsional
  const [statusBayar, setStatusBayar] = useState("LUNAS");
  const [namaPelanggan, setNamaPelanggan] = useState("");
  const [nomorTujuan, setNomorTujuan] = useState("");
  const [saveToBukuNomor, setSaveToBukuNomor] = useState(true);
  const [nominalTagihan, setNominalTagihan] = useState("");
  const [jatuhTempo, setJatuhTempo] = useState("");
  const [catatan, setCatatan] = useState("");
  const [showOptional, setShowOptional] = useState(false);

  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState(null);

  const bonNamaInputRef = useRef(null);
  const draftIdRef = useRef("");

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

  const isBackdated = tanggalTrx !== getTodayDateKey();
  const numNominal = toSafeNumber(nominalProduk);

  const accounting = useMemo(
    () =>
      computeTransactionAccounting({
        nominalProduk,
        arahMutasi,
        hasFee,
        feeMode,
        feeCashInput,
        feeSaldoInput,
        customCash,
        customSaldo,
        statusBayar,
      }),
    [
      nominalProduk,
      arahMutasi,
      hasFee,
      feeMode,
      feeCashInput,
      feeSaldoInput,
      customCash,
      customSaldo,
      statusBayar,
    ],
  );

  const flowWarning = useMemo(
    () =>
      getTransactionFlowWarning({
        namaLayanan,
        arahMutasi,
        statusBayar,
        mutasiCash: accounting.mutasiCash,
        mutasiSaldo: accounting.mutasiSaldo,
      }),
    [
      namaLayanan,
      arahMutasi,
      statusBayar,
      accounting.mutasiCash,
      accounting.mutasiSaldo,
    ],
  );

  const handleSelectService = (serviceName) => {
    setNamaLayanan(serviceName);
    setArahMutasi(inferDefaultFlow(serviceName));
  };

  const handleToggleFee = (nextHasFee) => {
    setHasFee(nextHasFee);
    if (!nextHasFee) {
      setFeeCashInput("");
      setFeeSaldoInput("");
    }
    setErrors((prev) => ({ ...prev, feeCash: undefined, feeSaldo: undefined }));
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
    if (!Number.isFinite(Number(nominalProduk)) || numNominal <= 0) {
      nextErr.nominalProduk = "Nominal pokok harus lebih dari 0.";
    }
    if (hasFee) {
      if (feeMode === "CASH" || feeMode === "BOTH") {
        const fc = feeCashInput === "" ? 0 : Number(feeCashInput);
        if (!Number.isFinite(fc) || fc < 0) {
          nextErr.feeCash = "Fee cash harus angka >= 0.";
        }
      }
      if (feeMode === "SALDO" || feeMode === "BOTH") {
        const fs = feeSaldoInput === "" ? 0 : Number(feeSaldoInput);
        if (!Number.isFinite(fs) || fs < 0) {
          nextErr.feeSaldo = "Fee saldo harus angka >= 0.";
        }
      }
    }
    if (arahMutasi === "CUSTOM") {
      if (customCash !== "" && !Number.isFinite(Number(customCash))) {
        nextErr.submit = "Nilai mutasi cash manual harus angka yang valid.";
      }
      if (customSaldo !== "" && !Number.isFinite(Number(customSaldo))) {
        nextErr.submit = "Nilai mutasi saldo manual harus angka yang valid.";
      }
    }
    if (statusBayar === "BON") {
      if (!namaPelanggan.trim()) {
        nextErr.namaPelanggan =
          "Nama pelanggan wajib diisi untuk transaksi BON.";
      }
      const tagihanVal =
        nominalTagihan !== ""
          ? Number(nominalTagihan)
          : accounting.suggestedTagihan;
      if (!Number.isFinite(tagihanVal) || tagihanVal <= 0) {
        nextErr.nominalTagihan = "Nominal tagihan BON harus lebih dari 0.";
      }
    }
    setErrors(nextErr);
    return Object.keys(nextErr).length === 0;
  };

  const executeSave = async (payload) => {
    setSubmitting(true);
    try {
      await mutate(
        "add_transaksi",
        payload,
        `Transaksi ${payload.nama_layanan} berhasil dicatat.`,
      );

      if (isNewNumber && saveToBukuNomor) {
        try {
          await mutate(
            "save_nomor",
            {
              id_nomor: generateClientId("NMR"),
              nama_pemilik: payload.nama_pelanggan || "Pelanggan",
              jenis_nomor: inferJenisNomor(payload.nama_layanan),
              penyedia_bank: "",
              nomor_tujuan: trimmedNomor,
              catatan: `Disimpan otomatis dari transaksi ${payload.nama_layanan}`,
            },
            "Nomor pelanggan baru disimpan ke Buku Nomor.",
          );
        } catch (nomorErr) {
          addToast(
            "warning",
            `Transaksi tersimpan, namun gagal simpan ke Buku Nomor: ${formatErrorForUser(nomorErr)}`,
          );
        }
      }

      // Reset draft ID only after a successful commit so retries remain idempotent.
      draftIdRef.current = "";
      setDuplicateWarning(null);
      setNominalProduk("");
      setCustomCash("");
      setCustomSaldo("");
      setHasFee(false);
      setFeeCashInput("");
      setFeeSaldoInput("");
      setNomorTujuan("");
      setCatatan("");
      setNominalTagihan("");
      setJatuhTempo("");
      setStatusBayar("LUNAS");
      setJamTrx(getNowTime());
      setErrors({});
    } catch (err) {
      setDuplicateWarning(null);
      setErrors((prev) => ({
        ...prev,
        submit: formatErrorForUser(err, "Gagal menyimpan transaksi."),
      }));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || !validate()) return;

    if (!draftIdRef.current) {
      draftIdRef.current = generateClientId("TRX");
    }
    const idTransaksi = draftIdRef.current;

    const payload = {
      id_transaksi: idTransaksi,
      timestamp: buildLocalTimestamp(tanggalTrx, jamTrx || null),
      nama_layanan: namaLayanan,
      nama_sumber: "",
      nama_pelanggan: namaPelanggan.trim() || "Umum",
      nomor_tujuan: trimmedNomor,
      nominal_produk: accounting.nominalProduk,
      arah_mutasi: accounting.arahMutasi,
      mutasi_cash: accounting.mutasiCash,
      mutasi_saldo: accounting.mutasiSaldo,
      fee_cash: accounting.feeCash,
      fee_saldo: accounting.feeSaldo,
      status_bayar: statusBayar,
      id_bon: statusBayar === "BON" ? buildDeterministicBonId(idTransaksi) : "",
      nominal_tagihan:
        statusBayar === "BON"
          ? nominalTagihan !== ""
            ? Number(nominalTagihan)
            : accounting.suggestedTagihan
          : 0,
      jatuh_tempo: statusBayar === "BON" ? jatuhTempo : "",
      catatan: catatan.trim(),
    };

    const potentialMatch = findPotentialDuplicateTransaction(
      snapshot.transaksi || [],
      payload,
    );
    if (potentialMatch) {
      setDuplicateWarning({ match: potentialMatch, payload });
      return;
    }

    await executeSave(payload);
  };

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-800">
          Transaksi Baru
        </h1>
        <p className="text-[11px] sm:text-xs text-slate-500">
          Alur kasir terpandu 5 langkah dengan perhitungan saldo bebas duplikasi
          fee.
        </p>
      </div>

      <GlassCard>
        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          {/* Tanggal & Backdate */}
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
                  Mode Tanggal Sebelumnya ({tanggalTrx})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setTanggalTrx(getTodayDateKey());
                    setJamTrx(getNowTime());
                  }}
                  className="font-bold text-violet-700 hover:text-violet-900 cursor-pointer shrink-0"
                >
                  Reset
                </button>
              </div>
            )}
          </div>

          {/* Langkah 1: Pilih Jenis Layanan */}
          <div className="space-y-1.5 pt-1 border-t border-violet-100/80">
            <label
              htmlFor="trx-layanan"
              className="block text-[11px] font-bold text-violet-800"
            >
              1. Pilih Jenis Layanan *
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

          {/* Langkah 2: Jenis Alur Transaksi (Cash / Saldo) */}
          <div className="space-y-1.5 pt-1 border-t border-violet-100/80">
            <p className="text-[11px] font-bold text-violet-800">
              2. Jenis Alur Transaksi (Pokok Cash / Saldo)
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {TRANSACTION_FLOWS.map((flow) => (
                <button
                  key={flow.id}
                  type="button"
                  onClick={() => setArahMutasi(flow.id)}
                  className={`text-left px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer ${
                    arahMutasi === flow.id
                      ? "bg-violet-50 border-violet-500 ring-1 ring-violet-400/40"
                      : "bg-white/75 border-violet-200/70 hover:bg-violet-50/40"
                  }`}
                >
                  <p className="text-[11px] font-bold text-slate-800 leading-tight">
                    {flow.label}
                  </p>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    {flow.short}
                  </p>
                </button>
              ))}
            </div>

            {arahMutasi === "CUSTOM" && (
              <div className="grid grid-cols-2 gap-2 pt-1 animate-fade-in-up">
                <div>
                  <label
                    htmlFor="trx-custom-cash"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Mutasi Cash Pokok
                  </label>
                  <input
                    id="trx-custom-cash"
                    type="number"
                    disabled={statusBayar === "BON"}
                    value={statusBayar === "BON" ? "0" : customCash}
                    onChange={(e) => setCustomCash(e.target.value)}
                    placeholder="49220 atau -100000"
                    className="glass-input font-mono tabular-nums disabled:opacity-60"
                  />
                </div>
                <div>
                  <label
                    htmlFor="trx-custom-saldo"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Mutasi Saldo Pokok
                  </label>
                  <input
                    id="trx-custom-saldo"
                    type="number"
                    value={customSaldo}
                    onChange={(e) => setCustomSaldo(e.target.value)}
                    placeholder="-49220 atau 100000"
                    className="glass-input font-mono tabular-nums"
                  />
                </div>
              </div>
            )}

            {flowWarning && (
              <div
                role="alert"
                className="bg-amber-50/95 border border-amber-300 text-amber-900 rounded-xl px-2.5 py-2 text-[11px] flex items-start gap-2 animate-fade-in-up"
              >
                <AlertTriangle
                  className="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="min-w-0 leading-relaxed">
                  <p>{flowWarning.message}</p>
                  {flowWarning.type === "custom_imbalance" && (
                    <p className="font-mono tabular-nums font-bold mt-0.5">
                      Selisih pokok: {formatSigned(flowWarning.diff)}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Langkah 3: Input Nominal Pokok */}
          <div className="pt-1 border-t border-violet-100/80">
            <label
              htmlFor="trx-nominal"
              className="block text-[11px] font-bold text-violet-800 mb-1"
            >
              3. Nominal Pokok (Rp) *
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
              min="1"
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

          {/* Langkah 4: Konfirmasi Fee */}
          <div className="space-y-2 pt-1 border-t border-violet-100/80">
            <p className="text-[11px] font-bold text-violet-800">
              4. Konfirmasi Fee (Ada Fee?)
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleToggleFee(false)}
                className={`h-9 px-3 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                  !hasFee
                    ? "bg-slate-800 text-white border-slate-800"
                    : "bg-white/80 text-slate-700 border-violet-200/80 hover:bg-violet-50"
                }`}
              >
                Tidak Ada Fee
              </button>
              <button
                type="button"
                onClick={() => handleToggleFee(true)}
                className={`h-9 px-3 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                  hasFee
                    ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600"
                    : "bg-white/80 text-slate-700 border-violet-200/80 hover:bg-violet-50"
                }`}
              >
                Ada Fee
              </button>
            </div>

            {hasFee && (
              <div className="p-2.5 rounded-xl bg-violet-50/65 border border-violet-200/80 space-y-2 animate-fade-in-up">
                <div className="grid grid-cols-3 gap-1.5">
                  {FEE_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setFeeMode(m.id)}
                      className={`h-8 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                        feeMode === m.id
                          ? "bg-violet-600 text-white border-violet-600"
                          : "bg-white/85 text-slate-700 border-violet-200/80"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div
                  className={`grid gap-2 ${
                    feeMode === "BOTH" ? "grid-cols-2" : "grid-cols-1"
                  }`}
                >
                  {(feeMode === "CASH" || feeMode === "BOTH") && (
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
                        value={feeCashInput}
                        onChange={(e) => setFeeCashInput(e.target.value)}
                        placeholder="2000"
                        className="glass-input font-mono tabular-nums"
                      />
                      {errors.feeCash && (
                        <p className="mt-1 text-[11px] text-rose-600">
                          {errors.feeCash}
                        </p>
                      )}
                    </div>
                  )}

                  {(feeMode === "SALDO" || feeMode === "BOTH") && (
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
                        value={feeSaldoInput}
                        onChange={(e) => setFeeSaldoInput(e.target.value)}
                        placeholder="1000"
                        className="glass-input font-mono tabular-nums"
                      />
                      {errors.feeSaldo && (
                        <p className="mt-1 text-[11px] text-rose-600">
                          {errors.feeSaldo}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Langkah 5: Status Pembayaran & Detail */}
          <div className="space-y-2 pt-1 border-t border-violet-100/80">
            <p className="text-[11px] font-bold text-violet-800">
              5. Status Pembayaran &amp; Detail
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

            {statusBayar === "BON" && (
              <div className="space-y-2.5 p-3 rounded-xl bg-amber-50/75 border border-amber-200 animate-fade-in-up">
                <div className="flex items-start gap-2 rounded-lg bg-white/80 border border-amber-200/90 px-2.5 py-2 text-[11px] text-amber-900">
                  <AlertTriangle
                    className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span className="leading-snug">
                    Pada status <strong>BON</strong>, uang cash &amp; fee masuk
                    diset <strong>Rp 0</strong> terlebih dahulu dan baru dicatat
                    saat pelunasan bon agar saldo tidak terhitung ganda.
                  </span>
                </div>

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
                      Tagihan Piutang (Rp)
                    </label>
                    <input
                      id="trx-tagihan"
                      type="number"
                      min="1"
                      value={nominalTagihan}
                      onChange={(e) => setNominalTagihan(e.target.value)}
                      placeholder={String(accounting.suggestedTagihan || 0)}
                      className="glass-input font-mono tabular-nums"
                    />
                    <p className="mt-0.5 text-[10px] text-amber-800 font-mono tabular-nums">
                      Default: {formatRupiah(accounting.suggestedTagihan)}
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

            {/* Optional Catatan / Pelanggan Lunas */}
            <div>
              <button
                type="button"
                onClick={() => setShowOptional((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-violet-700 cursor-pointer"
              >
                {showOptional ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Catatan &amp; Pelanggan (Opsional)</span>
              </button>

              {showOptional && (
                <div className="mt-2 pt-2 border-t border-violet-100/80 grid grid-cols-1 sm:grid-cols-2 gap-2 animate-fade-in-up">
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
          </div>

          {/* Live Preview Dampak Saldo (Single Source of Truth matching RINGKASAN) */}
          <div className="rounded-xl bg-violet-50/80 border border-violet-200/80 p-3 space-y-1.5 text-[11px] font-mono tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-1 text-slate-600">
              <span className="font-sans font-semibold">Pokok:</span>
              <span>
                Cash {formatSigned(accounting.mutasiCash)} • Saldo{" "}
                {formatSigned(accounting.mutasiSaldo)}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 text-slate-600">
              <span className="font-sans font-semibold">Fee:</span>
              <span className="text-emerald-700 font-semibold">
                Cash +{formatRupiah(accounting.feeCash)} • Saldo +
                {formatRupiah(accounting.feeSaldo)}
              </span>
            </div>
            <div className="pt-1.5 border-t border-violet-200/80 flex flex-wrap items-center justify-between gap-1 text-xs">
              <span className="font-sans font-bold text-slate-800">
                Total Perubahan Saldo Akhir:
              </span>
              <span className="font-bold">
                <span
                  className={
                    accounting.deltaCash >= 0
                      ? "text-emerald-700"
                      : "text-rose-600"
                  }
                >
                  Cash: {formatSigned(accounting.deltaCash)}
                </span>
                <span className="text-slate-300 mx-1.5">•</span>
                <span
                  className={
                    accounting.deltaSaldo >= 0
                      ? "text-emerald-700"
                      : "text-rose-600"
                  }
                >
                  Saldo: {formatSigned(accounting.deltaSaldo)}
                </span>
              </span>
            </div>
          </div>

          {errors.submit && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50/85 px-3 py-2 text-xs text-rose-700 font-medium"
            >
              {errors.submit}
            </div>
          )}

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

      <Modal
        open={Boolean(duplicateWarning)}
        onClose={() => !submitting && setDuplicateWarning(null)}
        preventClose={submitting}
        maxWidth="max-w-md"
        ariaLabelledBy="dup-trx-title"
      >
        {duplicateWarning && (
          <div className="p-4 sm:p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="dup-trx-title"
                  className="text-sm sm:text-base font-bold text-slate-800"
                >
                  Potensi Transaksi Duplikat Terdeteksi
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                  Sudah ada transaksi identik pada tanggal yang sama dengan
                  layanan, nominal, mutasi, dan fee persis sama.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 space-y-1 text-xs text-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-800">
                  {duplicateWarning.match.NAMA_LAYANAN}
                </span>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-white border border-amber-200 font-mono tabular-nums">
                  {extractTimeHHMM(duplicateWarning.match.TIMESTAMP) || "--:--"}
                </span>
              </div>
              <p className="font-mono tabular-nums font-bold text-violet-700">
                {formatRupiah(duplicateWarning.match.NOMINAL_PRODUK)} •{" "}
                {duplicateWarning.match.STATUS_BAYAR}
              </p>
              <p className="text-[11px] text-slate-600">
                Pelanggan: {duplicateWarning.match.NAMA_PELANGGAN || "Umum"}
              </p>
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDuplicateWarning(null)}
                className="btn-secondary"
              >
                Batal (Jangan Simpan)
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => executeSave(duplicateWarning.payload)}
                className="btn-primary"
              >
                {submitting
                  ? "Menyimpan..."
                  : "Tetap Simpan (Transaksi Berbeda)"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
