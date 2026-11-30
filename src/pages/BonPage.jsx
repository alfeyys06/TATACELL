import { useMemo, useState } from "react";
import {
  Banknote,
  BookUser,
  ChevronDown,
  ChevronRight,
  MessageCircle,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmModal } from "../components/ConfirmModal.jsx";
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

function groupBonsByCustomer(items) {
  const map = new Map();

  for (const b of items) {
    const rawName =
      String(b.NAMA_PELANGGAN || "Pelanggan").trim() || "Pelanggan";
    const key = rawName.toLowerCase();

    if (!map.has(key)) {
      map.set(key, {
        key,
        displayName: rawName,
        phone: "",
        bons: [],
        totalTagihan: 0,
        totalDibayar: 0,
        totalSisa: 0,
        worstDue: null,
      });
    }

    const g = map.get(key);
    g.bons.push(b);
    g.totalTagihan += Number(b.NOMINAL_TAGIHAN) || 0;
    g.totalDibayar += Number(b.TOTAL_DIBAYAR) || 0;
    g.totalSisa += Number(b.SISA_TAGIHAN) || 0;

    if (!g.phone && b.NOMOR_TELEPON) {
      g.phone = String(b.NOMOR_TELEPON).trim();
    }

    const due = getDueDateStatus(b.JATUH_TEMPO, b.STATUS_BON);
    if (due) {
      if (
        !g.worstDue ||
        (due.tone === "danger" && g.worstDue.tone !== "danger")
      ) {
        g.worstDue = due;
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => b.totalSisa - a.totalSisa);
}

export function BonPage() {
  const { snapshot, mutate, bulkSoftDelete } = useApp();

  const [searchQuery, setSearchQuery] = useState("");
  const [expandedGroups, setExpandedGroups] = useState({});
  const [showLunasSection, setShowLunasSection] = useState(false);

  // Bulk delete selection state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [confirmBulkMode, setConfirmBulkMode] = useState(null); // 'selected' | 'all' | null
  const [deletingBulk, setDeletingBulk] = useState(false);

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

  const totalActiveBonCount = useMemo(
    () => (snapshot.bon || []).filter((b) => b.DIHAPUS !== "YA").length,
    [snapshot.bon],
  );

  const activeBons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (snapshot.bon || []).filter((b) => {
      if (b.DIHAPUS === "YA") return false;
      if (
        q &&
        !String(b.NAMA_PELANGGAN || "")
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }, [snapshot.bon, searchQuery]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const visibleBonIds = useMemo(
    () => activeBons.map((b) => b.ID_BON).filter(Boolean),
    [activeBons],
  );
  const allVisibleSelected =
    visibleBonIds.length > 0 &&
    visibleBonIds.every((id) => selectedSet.has(id));

  const toggleSelectMode = () => {
    setSelectMode((prev) => {
      if (prev) setSelectedIds([]);
      return !prev;
    });
  };

  const toggleIdsSelected = (ids) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const everySelected = ids.every((id) => next.has(id));
      for (const id of ids) {
        if (everySelected) next.delete(id);
        else next.add(id);
      }
      return Array.from(next);
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of visibleBonIds) {
        if (allVisibleSelected) next.delete(id);
        else next.add(id);
      }
      return Array.from(next);
    });
  };

  const handleConfirmBulkDelete = async () => {
    if (!confirmBulkMode || deletingBulk) return;
    setDeletingBulk(true);
    try {
      if (confirmBulkMode === "all") {
        await bulkSoftDelete(
          "BON",
          { all: true },
          `Semua ${totalActiveBonCount} data bon dihapus.`,
        );
      } else if (selectedIds.length > 0) {
        await bulkSoftDelete(
          "BON",
          { ids: selectedIds },
          `${selectedIds.length} bon terpilih dihapus.`,
        );
      }
      setConfirmBulkMode(null);
      setSelectedIds([]);
      setSelectMode(false);
    } catch {
      // Handled in AppContext
    } finally {
      setDeletingBulk(false);
    }
  };

  const unpaidGroups = useMemo(
    () =>
      groupBonsByCustomer(activeBons.filter((b) => b.STATUS_BON !== "LUNAS")),
    [activeBons],
  );

  const paidGroups = useMemo(
    () =>
      groupBonsByCustomer(activeBons.filter((b) => b.STATUS_BON === "LUNAS")),
    [activeBons],
  );

  const toggleGroup = (key) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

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
  const isLunasExpanded = showLunasSection || unpaidGroups.length === 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-800">
            Buku Bon
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500">
            Daftar piutang dikelompokkan per pelanggan.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {totalActiveBonCount > 0 && (
            <>
              <button
                type="button"
                onClick={toggleSelectMode}
                className={`btn-secondary px-2.5 text-xs ${
                  selectMode
                    ? "bg-violet-100 border-violet-300 text-violet-800"
                    : ""
                }`}
              >
                {selectMode ? "Batal Pilih" : "Pilih"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmBulkMode("all")}
                className="btn-secondary px-2.5 text-xs text-rose-700 border-rose-200 hover:bg-rose-50"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Hapus Semua Bon
              </button>
            </>
          )}
          <button type="button" onClick={openAddModal} className="btn-primary">
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Tambah Bon
          </button>
        </div>
      </div>

      {/* Bulk Selection Action Bar */}
      {selectMode && (
        <div className="glass-card px-3 py-2 flex flex-wrap items-center justify-between gap-2 bg-violet-50/80 border-violet-200/80">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              disabled={visibleBonIds.length === 0}
              className="btn-secondary px-2.5 text-xs"
            >
              {allVisibleSelected
                ? "Batal Pilih Semua"
                : `Pilih Semua (${visibleBonIds.length})`}
            </button>
            <span className="text-[11px] font-semibold text-slate-600 font-mono tabular-nums">
              {selectedIds.length} terpilih
            </span>
          </div>
          <button
            type="button"
            onClick={() => setConfirmBulkMode("selected")}
            disabled={selectedIds.length === 0}
            className="btn-danger px-2.5 text-xs disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Hapus Terpilih ({selectedIds.length})
          </button>
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search
          className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
          aria-hidden="true"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari nama pelanggan..."
          aria-label="Cari nama pelanggan"
          className="glass-input pl-9"
        />
      </div>

      {/* SECTION 1: BELUM LUNAS (Grouped by Customer) */}
      <GlassCard padding="p-0" className="overflow-hidden">
        <div className="px-3 py-2 bg-violet-50/75 border-b border-violet-100/80 flex items-center justify-between">
          <h2 className="text-xs sm:text-sm font-bold text-slate-800">
            Belum Lunas ({unpaidGroups.length} pelanggan)
          </h2>
          <span className="text-xs font-mono tabular-nums font-bold text-rose-600">
            {formatRupiah(
              unpaidGroups.reduce((sum, g) => sum + g.totalSisa, 0),
            )}
          </span>
        </div>

        {unpaidGroups.length === 0 ? (
          <p className="text-center text-xs sm:text-sm text-slate-500 py-6">
            Tidak ada tagihan aktif saat ini.
          </p>
        ) : (
          <ul className="divide-y divide-violet-100/70">
            {unpaidGroups.map((group) => {
              const singleBon = group.bons.length === 1 ? group.bons[0] : null;
              const isExpanded = Boolean(expandedGroups[group.key]);
              const oldestDate = group.bons[group.bons.length - 1]?.TANGGAL_BON;
              const waUrl = group.phone
                ? buildWhatsappUrl(
                    group.phone,
                    `Halo Kak ${group.displayName}, izin mengingatkan tagihan di TATA CELL${
                      oldestDate ? ` sejak ${formatDateOnly(oldestDate)}` : ""
                    } dengan total sisa sebesar ${formatRupiah(group.totalSisa)}. Terima kasih.`,
                  )
                : "";

              return (
                <li key={group.key} className="transition-colors">
                  <div className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-2.5 flex-1 min-w-0">
                      {selectMode && (
                        <input
                          type="checkbox"
                          checked={group.bons.every((b) =>
                            selectedSet.has(b.ID_BON),
                          )}
                          onChange={() =>
                            toggleIdsSelected(group.bons.map((b) => b.ID_BON))
                          }
                          aria-label={`Pilih semua bon ${group.displayName}`}
                          className="mt-1 w-4 h-4 accent-violet-600 rounded shrink-0 cursor-pointer"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          !singleBon ? toggleGroup(group.key) : null
                        }
                        className={`flex-1 min-w-0 text-left flex items-start gap-2.5 ${
                          singleBon ? "cursor-default" : "cursor-pointer"
                        }`}
                      >
                        {!singleBon && (
                          <span className="mt-1 text-slate-400 shrink-0">
                            {isExpanded ? (
                              <ChevronDown
                                className="w-4 h-4"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronRight
                                className="w-4 h-4"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs sm:text-sm font-bold text-slate-800">
                              {group.displayName}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800 font-mono tabular-nums">
                              {group.bons.length} bon aktif
                            </span>
                            {group.worstDue && (
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                                  group.worstDue.tone === "danger"
                                    ? "bg-rose-100 text-rose-700"
                                    : "bg-amber-100 text-amber-800"
                                }`}
                              >
                                {group.worstDue.label}
                              </span>
                            )}
                          </div>

                          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500">
                            <span>
                              Tagihan: {formatRupiah(group.totalTagihan)}
                            </span>
                            <span className="text-emerald-700">
                              Dibayar: {formatRupiah(group.totalDibayar)}
                            </span>
                            <span className="text-rose-600 font-bold">
                              Sisa: {formatRupiah(group.totalSisa)}
                            </span>
                          </div>

                          {singleBon?.CATATAN && (
                            <p className="text-[11px] text-slate-400 italic mt-0.5 truncate">
                              &ldquo;{singleBon.CATATAN}&rdquo;
                            </p>
                          )}
                        </div>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Tagih via WhatsApp"
                          aria-label={`Tagih bon ${group.displayName} via WhatsApp`}
                          className="btn-secondary h-8 px-2.5 text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                        >
                          <MessageCircle
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          />
                          <span>WA</span>
                        </a>
                      )}

                      {singleBon ? (
                        <button
                          type="button"
                          onClick={() => openPayModal(singleBon)}
                          className="btn-primary h-8 px-3 text-xs"
                        >
                          <Banknote
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          />
                          Bayar
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleGroup(group.key)}
                          className="btn-secondary h-8 px-2.5 text-xs"
                        >
                          {isExpanded
                            ? "Tutup"
                            : `Rincian (${group.bons.length})`}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expanded individual ID_BON rows when customer has > 1 active bon */}
                  {!singleBon && isExpanded && (
                    <ul className="bg-violet-50/40 border-t border-violet-100/80 divide-y divide-violet-100/70">
                      {group.bons.map((b) => {
                        const due = getDueDateStatus(
                          b.JATUH_TEMPO,
                          b.STATUS_BON,
                        );
                        return (
                          <li
                            key={b.ID_BON}
                            className="pl-7 pr-3 py-2 flex items-center justify-between gap-2 text-[11px] sm:text-xs"
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              {selectMode && (
                                <input
                                  type="checkbox"
                                  checked={selectedSet.has(b.ID_BON)}
                                  onChange={() => toggleIdsSelected([b.ID_BON])}
                                  aria-label={`Pilih bon ${b.ID_BON}`}
                                  className="mt-0.5 w-4 h-4 accent-violet-600 rounded shrink-0 cursor-pointer"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono text-[10px] text-slate-500">
                                    {b.ID_BON}
                                  </span>
                                  <span className="text-slate-600">
                                    {formatDateOnly(b.TANGGAL_BON)}
                                  </span>
                                  {due && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                                        due.tone === "danger"
                                          ? "bg-rose-100 text-rose-700"
                                          : "bg-amber-100 text-amber-800"
                                      }`}
                                    >
                                      {due.label}
                                    </span>
                                  )}
                                </div>
                                <p className="font-mono tabular-nums text-slate-700 mt-0.5">
                                  Tagihan {formatRupiah(b.NOMINAL_TAGIHAN)} •{" "}
                                  <span className="text-rose-600 font-bold">
                                    Sisa {formatRupiah(b.SISA_TAGIHAN)}
                                  </span>
                                </p>
                                {b.CATATAN && (
                                  <p className="text-[10px] text-slate-400 italic truncate">
                                    {b.CATATAN}
                                  </p>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => openPayModal(b)}
                              className="btn-primary h-8 px-2.5 text-xs shrink-0"
                            >
                              Bayar
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>

      {/* SECTION 2: SUDAH LUNAS (Collapsible & Visually Muted) */}
      {paidGroups.length > 0 && (
        <GlassCard
          padding="p-0"
          className="overflow-hidden opacity-75 hover:opacity-100 transition-opacity"
        >
          <button
            type="button"
            onClick={() => setShowLunasSection((v) => !v)}
            className="w-full px-3 py-2 flex items-center justify-between text-left bg-slate-50/70 hover:bg-slate-100/60 transition-colors cursor-pointer"
          >
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Sudah Lunas ({paidGroups.length} pelanggan)
            </span>
            {isLunasExpanded ? (
              <ChevronDown
                className="w-4 h-4 text-slate-500"
                aria-hidden="true"
              />
            ) : (
              <ChevronRight
                className="w-4 h-4 text-slate-500"
                aria-hidden="true"
              />
            )}
          </button>

          {isLunasExpanded && (
            <ul className="divide-y divide-violet-100/60 border-t border-violet-100/70">
              {paidGroups.map((group) => (
                <li
                  key={group.key}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-[11px] sm:text-xs"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    {selectMode && (
                      <input
                        type="checkbox"
                        checked={group.bons.every((b) =>
                          selectedSet.has(b.ID_BON),
                        )}
                        onChange={() =>
                          toggleIdsSelected(group.bons.map((b) => b.ID_BON))
                        }
                        aria-label={`Pilih bon lunas ${group.displayName}`}
                        className="mt-0.5 w-4 h-4 accent-violet-600 rounded shrink-0 cursor-pointer"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-700 text-xs sm:text-sm">
                          {group.displayName}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-800">
                          LUNAS
                        </span>
                      </div>
                      <p className="text-slate-500 mt-0.5 font-mono tabular-nums">
                        {group.bons.length} bon • Total{" "}
                        {formatRupiah(group.totalTagihan)}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono tabular-nums font-semibold text-emerald-700 shrink-0">
                    Terbayar 100%
                  </span>
                </li>
              ))}
            </ul>
          )}
        </GlassCard>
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
              <span className="text-amber-900 font-medium">
                Sisa Tagihan ({selectedBon.ID_BON})
              </span>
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
                  className="glass-input font-mono tabular-nums"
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
                  className="glass-input font-mono tabular-nums"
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

      <ConfirmModal
        open={Boolean(confirmBulkMode)}
        title={
          confirmBulkMode === "all"
            ? "Hapus Semua Data Bon?"
            : `Hapus ${selectedIds.length} Bon Terpilih?`
        }
        message={
          confirmBulkMode === "all"
            ? `Seluruh ${totalActiveBonCount} data bon (aktif dan lunas) akan ditandai terhapus (soft-delete) di Google Sheets dan dihilangkan dari daftar.`
            : `${selectedIds.length} bon yang dipilih akan ditandai terhapus (soft-delete) dan ringkasan piutang akan diperbarui.`
        }
        confirmLabel={
          confirmBulkMode === "all"
            ? "Ya, Hapus Semua"
            : `Hapus ${selectedIds.length} Bon`
        }
        danger
        busy={deletingBulk}
        onConfirm={handleConfirmBulkDelete}
        onCancel={() => setConfirmBulkMode(null)}
      />
    </div>
  );
}
