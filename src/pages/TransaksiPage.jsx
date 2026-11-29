import { useMemo, useState } from "react";
import { BookUser, CalendarClock, Check } from "lucide-react";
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
  const { snapshot, layananList, sumberList, mutate } = useApp();

  const [tanggalTrx, setTanggalTrx] = useState(todayDateInput);
  const [jamTrx, setJamTrx] = useState(nowTimeInput);
  const [namaLayanan, setNamaLayanan] = useState(
    () => layananList[0]?.NAMA_NILAI || "Pulsa",
  );
  const [namaSumber, setNamaSumber] = useState(
    () => sumberList[0]?.NAMA_NILAI || "Orderkuota",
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
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const [pickerOpen, setPickerOpen] = useState(false);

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

  const handleSelectChip = (serviceName) => {
    setNamaLayanan(serviceName);
    if (/tarik tunai|tartun|pkh/i.test(serviceName)) {
      setArahMutasi("MASUK_SALDO");
    } else {
      setArahMutasi("KELUAR_SALDO");
    }
  };

  const validate = () => {
    const nextErr = {};
    if (!tanggalTrx) nextErr.tanggalTrx = "Tanggal transaksi wajib diisi.";
    if (!namaLayanan)
      nextErr.namaLayanan = "Pilih jenis layanan terlebih dahulu.";
    if (!namaSumber) nextErr.namaSumber = "Pilih sumber saldo terlebih dahulu.";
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
    if (!validate()) return;

    setSubmitting(true);
    try {
      const normalizedTime =
        jamTrx.length === 5 ? `${jamTrx}:00` : jamTrx || nowTimeInput();
      const formattedTimestamp = `${tanggalTrx} ${normalizedTime}`;

      const payload = {
        id_transaksi: generateClientId("TRX"),
        timestamp: formattedTimestamp,
        nama_layanan: namaLayanan,
        nama_sumber: namaSumber,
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

      // Auto-save new customer number to DATA_NOMOR if checkbox is checked
      if (isNewNumber && saveToBukuNomor) {
        await mutate(
          "save_nomor",
          {
            id_nomor: generateClientId("NMR"),
            nama_pemilik: namaPelanggan.trim() || "Pelanggan",
            jenis_nomor: inferJenisNomor(namaLayanan),
            penyedia_bank: namaSumber,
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
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-800">
          Transaksi Baru
        </h1>
        <p className="text-sm text-slate-500">
          Input kasir cepat dengan kalkulasi otomatis mutasi cash, saldo, dan
          bon.
        </p>
      </div>

      <GlassCard>
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          {/* Date & Time (Backdate Support) */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="trx-tanggal"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Tanggal Transaksi
                </label>
                <input
                  id="trx-tanggal"
                  type="date"
                  value={tanggalTrx}
                  onChange={(e) => setTanggalTrx(e.target.value)}
                  className="glass-input"
                />
                {errors.tanggalTrx && (
                  <p className="mt-1 text-xs text-rose-600">
                    {errors.tanggalTrx}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="trx-jam"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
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
            </div>

            {isBackdated && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 animate-fade-in-up">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <CalendarClock
                    className="w-4 h-4 text-amber-600 shrink-0"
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
                  Kembali ke Hari Ini
                </button>
              </div>
            )}
          </div>

          {/* Popular Service Chips */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
              Layanan Populer
            </p>
            <div className="flex flex-wrap gap-2">
              {POPULAR_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleSelectChip(chip)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all min-h-[38px] cursor-pointer active:scale-[0.98] ${
                    namaLayanan === chip
                      ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-600 shadow-sm"
                      : "bg-white/80 text-slate-700 border-violet-200/80 hover:bg-violet-50"
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          {/* Service & Source Dropdowns */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="trx-layanan"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Jenis Layanan *
              </label>
              <select
                id="trx-layanan"
                value={namaLayanan}
                onChange={(e) => handleSelectChip(e.target.value)}
                className="glass-input"
              >
                {layananList.map((l) => (
                  <option key={l.KODE} value={l.NAMA_NILAI}>
                    {l.NAMA_NILAI}
                  </option>
                ))}
              </select>
              {errors.namaLayanan && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.namaLayanan}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="trx-sumber"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Sumber Saldo *
              </label>
              <select
                id="trx-sumber"
                value={namaSumber}
                onChange={(e) => setNamaSumber(e.target.value)}
                className="glass-input"
              >
                {sumberList.map((s) => (
                  <option key={s.KODE} value={s.NAMA_NILAI}>
                    {s.NAMA_NILAI}
                  </option>
                ))}
              </select>
              {errors.namaSumber && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.namaSumber}
                </p>
              )}
            </div>
          </div>

          {/* 3 Mutation Modes */}
          <div>
            <p className="text-xs font-semibold text-slate-600 mb-1.5">
              Mode Arah Mutasi
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                {
                  id: "KELUAR_SALDO",
                  title: "Jual Produk / Topup",
                  desc: "Cash (+), Saldo (-)",
                },
                {
                  id: "MASUK_SALDO",
                  title: "Tarik Tunai / Tartun",
                  desc: "Cash (-), Saldo (+)",
                },
                {
                  id: "CUSTOM",
                  title: "Custom / Transfer",
                  desc: "Input Cash & Saldo manual",
                },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setArahMutasi(m.id)}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    arahMutasi === m.id
                      ? "bg-violet-50/90 border-violet-500 ring-2 ring-violet-400/25"
                      : "bg-white/70 border-violet-200/70 hover:bg-white"
                  }`}
                >
                  <p className="text-xs font-bold text-slate-800">{m.title}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{m.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Customer & Target Number */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="trx-pelanggan"
                  className="block text-xs font-semibold text-slate-600"
                >
                  Nama Pelanggan {statusBayar === "BON" ? "*" : "(Opsional)"}
                </label>
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-900 cursor-pointer"
                >
                  <BookUser className="w-3.5 h-3.5" aria-hidden="true" />
                  Pilih dari Buku Nomor
                </button>
              </div>
              <input
                id="trx-pelanggan"
                type="text"
                value={namaPelanggan}
                onChange={(e) => setNamaPelanggan(e.target.value)}
                placeholder="Umum / Nama Pelanggan"
                className="glass-input"
              />
              {errors.namaPelanggan && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.namaPelanggan}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="trx-nomor"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Nomor Tujuan / ID Pelanggan
              </label>
              <input
                id="trx-nomor"
                type="text"
                value={nomorTujuan}
                onChange={(e) => setNomorTujuan(e.target.value)}
                placeholder="08xx / No Meter PLN / Rekening"
                className="glass-input font-mono"
              />
              {isNewNumber && (
                <label className="mt-2 inline-flex items-center gap-2 text-xs text-violet-800 font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={saveToBukuNomor}
                    onChange={(e) => setSaveToBukuNomor(e.target.checked)}
                    className="w-4 h-4 rounded border-violet-300 text-violet-600 focus:ring-violet-500"
                  />
                  Simpan nomor ini ke Buku Nomor
                </label>
              )}
            </div>
          </div>

          {/* Nominal + Presets + Fees */}
          <div>
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {NOMINAL_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setNominalProduk(String(preset.value))}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer font-mono tabular-nums transition-colors ${
                    numNominal === preset.value
                      ? "bg-violet-600 text-white border-violet-600"
                      : "bg-white/80 border-violet-200/80 text-slate-700 hover:bg-violet-50 hover:border-violet-300"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="trx-nominal"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Nominal Produk (Rp) *
                </label>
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
                  <p className="mt-1 text-xs text-rose-600">
                    {errors.nominalProduk}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="trx-fee-cash"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Fee Cash / Admin (Rp)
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
                  <p className="mt-1 text-xs text-rose-600">{errors.feeCash}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="trx-fee-saldo"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Fee Saldo / Cashback (Rp)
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
                  <p className="mt-1 text-xs text-rose-600">
                    {errors.feeSaldo}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Custom Cash & Saldo inputs */}
          {arahMutasi === "CUSTOM" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-indigo-50/70 border border-indigo-200/80">
              <div>
                <label
                  htmlFor="trx-custom-cash"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Mutasi Cash Manual (gunakan - jika keluar)
                </label>
                <input
                  id="trx-custom-cash"
                  type="number"
                  value={customCash}
                  onChange={(e) => setCustomCash(e.target.value)}
                  placeholder="Contoh: 52000 atau -50000"
                  className="glass-input font-mono tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="trx-custom-saldo"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Mutasi Saldo Manual (gunakan - jika keluar)
                </label>
                <input
                  id="trx-custom-saldo"
                  type="number"
                  value={customSaldo}
                  onChange={(e) => setCustomSaldo(e.target.value)}
                  placeholder="Contoh: -50000 atau 50000"
                  className="glass-input font-mono tabular-nums"
                />
              </div>
            </div>
          )}

          {/* LUNAS vs BON Toggle + Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <div>
              <p className="text-xs font-semibold text-slate-600 mb-1.5">
                Status Pembayaran
              </p>
              <div className="grid grid-cols-2 gap-2">
                {["LUNAS", "BON"].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusBayar(st)}
                    className={`py-2.5 px-3 rounded-xl text-xs font-bold border min-h-[44px] cursor-pointer transition-all ${
                      statusBayar === st
                        ? st === "LUNAS"
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-amber-500 text-white border-amber-500"
                        : "bg-white/80 text-slate-700 border-violet-200/80 hover:bg-white"
                    }`}
                  >
                    {st === "LUNAS" ? "LUNAS (Tunai)" : "BON (Piutang)"}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="trx-catatan"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Catatan Transaksi
              </label>
              <input
                id="trx-catatan"
                type="text"
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Paket 15GB / Keterangan tambahan"
                className="glass-input"
              />
            </div>
          </div>

          {/* BON Fields */}
          {statusBayar === "BON" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-amber-50/75 border border-amber-200 animate-fade-in-up">
              <div>
                <label
                  htmlFor="trx-tagihan"
                  className="block text-xs font-semibold text-amber-900 mb-1.5"
                >
                  Nominal Tagihan BON (Rp)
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
                <p className="mt-1 text-[11px] text-amber-800">
                  Default: {formatRupiah(defaultTagihan)} • Tanggal Bon:{" "}
                  {tanggalTrx}
                </p>
                {errors.nominalTagihan && (
                  <p className="mt-1 text-xs text-rose-600">
                    {errors.nominalTagihan}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="trx-jatuh-tempo"
                  className="block text-xs font-semibold text-amber-900 mb-1.5"
                >
                  Jatuh Tempo (Opsional)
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
          )}

          {/* Realtime Calculation Preview */}
          <div className="rounded-2xl bg-violet-950/[0.04] border border-violet-200/80 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-violet-700 mb-2">
              Pratinjau Mutasi Real-Time
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div className="flex items-center justify-between sm:block">
                <span className="text-slate-500 text-xs">Mutasi Cash Laci</span>
                <p
                  className={`font-bold font-mono tabular-nums ${computedFlow.cash >= 0 ? "text-emerald-700" : "text-rose-600"}`}
                >
                  {computedFlow.cash > 0 ? "+" : ""}
                  {formatRupiah(computedFlow.cash)}
                </p>
              </div>
              <div className="flex items-center justify-between sm:block">
                <span className="text-slate-500 text-xs">
                  Mutasi Saldo ({namaSumber})
                </span>
                <p
                  className={`font-bold font-mono tabular-nums ${computedFlow.saldo >= 0 ? "text-emerald-700" : "text-rose-600"}`}
                >
                  {computedFlow.saldo > 0 ? "+" : ""}
                  {formatRupiah(computedFlow.saldo)}
                </p>
              </div>
              <div className="flex items-center justify-between sm:block">
                <span className="text-slate-500 text-xs">Total Fee Toko</span>
                <p className="font-bold text-emerald-700 font-mono tabular-nums">
                  +{formatRupiah(totalFee)}
                </p>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn-primary w-full py-3 text-base"
          >
            <Check className="w-5 h-5" aria-hidden="true" />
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
