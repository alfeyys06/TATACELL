import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  BookUser,
  CloudOff,
  DatabaseBackup,
  History,
  LayoutDashboard,
  Menu,
  PlusCircle,
  Receipt,
  RefreshCw,
  RotateCcw,
  WalletCards,
  Wifi,
  X,
} from "lucide-react";
import { useApp } from "../context/appContextObj.js";
import { EnvBanner } from "./EnvBanner.jsx";
import { Modal } from "./Modal.jsx";
import { SyncQueueDrawer } from "./SyncQueueDrawer.jsx";

const PRIMARY_NAV = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "transaksi", label: "Transaksi Baru", icon: PlusCircle },
  { id: "keuangan", label: "Riwayat Transaksi", icon: History },
  { id: "pengeluaran", label: "Pengeluaran & Kas", icon: WalletCards },
  { id: "bon", label: "Buku Bon", icon: Receipt },
];

const SECONDARY_NAV = [
  { id: "nomor", label: "Buku Nomor", icon: BookUser },
  { id: "backup", label: "Data & Backup", icon: DatabaseBackup },
];

const ALL_NAV = [...PRIMARY_NAV, ...SECONDARY_NAV];

function SidebarNavButton({ item, isActive, onSelect }) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/50 ${
        isActive
          ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-sm shadow-violet-600/25"
          : "text-slate-600 hover:bg-violet-50/80 hover:text-violet-800"
      }`}
    >
      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>{item.label}</span>
    </button>
  );
}

function SidebarContent({
  activeTab,
  onSelectTab,
  syncQueueCount,
  failedCount,
  onOpenQueue,
  onOpenReset,
  onClose,
}) {
  return (
    <>
      <div className="shrink-0 flex items-center justify-between gap-2 px-1.5 py-1 mb-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/logo.png"
            alt="Logo Tata Cell"
            className="w-8 h-8 rounded-xl object-cover shadow-sm border border-violet-100 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-tight text-slate-800 truncate">
              TATA CELL
            </p>
            <p className="text-[10px] font-semibold text-violet-700 truncate">
              POS & Pembukuan
            </p>
          </div>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup menu navigasi"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-violet-50 cursor-pointer shrink-0 flex items-center justify-center"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <nav
        aria-label="Menu Utama"
        className="flex-1 min-h-0 overflow-y-auto pr-0.5 space-y-2.5"
      >
        <div className="space-y-0.5">
          {PRIMARY_NAV.map((item) => (
            <SidebarNavButton
              key={item.id}
              item={item}
              isActive={activeTab === item.id}
              onSelect={onSelectTab}
            />
          ))}
        </div>

        <div className="pt-2 border-t border-violet-100/80 space-y-0.5">
          <p className="px-2.5 pb-0.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Lainnya
          </p>
          {SECONDARY_NAV.map((item) => (
            <SidebarNavButton
              key={item.id}
              item={item}
              isActive={activeTab === item.id}
              onSelect={onSelectTab}
            />
          ))}
        </div>
      </nav>

      <div className="shrink-0 pt-2.5 mt-auto border-t border-violet-100/80 space-y-1.5">
        <button
          type="button"
          onClick={onOpenQueue}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold bg-white/80 border border-violet-100 text-slate-700 hover:bg-white cursor-pointer"
        >
          <span>Antrean Sync</span>
          <span
            className={`px-2 py-0.5 rounded-full font-mono tabular-nums ${
              failedCount > 0
                ? "bg-rose-100 text-rose-700"
                : syncQueueCount > 0
                  ? "bg-amber-100 text-amber-800"
                  : "bg-emerald-100 text-emerald-700"
            }`}
          >
            {syncQueueCount}
          </span>
        </button>
        <button
          type="button"
          onClick={onOpenReset}
          className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold border border-rose-200/80 bg-rose-50/70 text-rose-700 hover:bg-rose-100/80 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Reset All Data</span>
        </button>
        <p className="text-[10px] text-center text-slate-400">
          7-Sheet GAS • Offline-First
        </p>
      </div>
    </>
  );
}

export function Layout({ children }) {
  const {
    activeTab,
    setActiveTab,
    isOnline,
    syncQueue,
    isSyncing,
    processSyncQueue,
    fetchBootstrap,
    resetAllData,
  } = useApp();
  const [queueOpen, setQueueOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [includeNomor, setIncludeNomor] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [resetting, setResetting] = useState(false);
  const menuButtonRef = useRef(null);

  const failedCount = syncQueue.filter((q) => q.status === "failed").length;

  // WHY: Move focus back to the hamburger trigger synchronously before setting inert so Chrome never logs a retained-focus warning.
  const closeDrawer = useCallback(() => {
    const btn = menuButtonRef.current;
    if (btn && btn.offsetParent !== null) {
      btn.focus();
    } else if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setMobileOpen(false);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return undefined;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e) => {
      if (e.key === "Escape") closeDrawer();
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileOpen, closeDrawer]);

  const handleSelectTab = (tabId) => {
    setActiveTab(tabId);
    if (mobileOpen) closeDrawer();
  };

  const handleOpenQueue = () => {
    if (mobileOpen) closeDrawer();
    setQueueOpen(true);
  };

  const handleOpenReset = () => {
    if (mobileOpen) closeDrawer();
    setIncludeNomor(false);
    setResetConfirmText("");
    setResetOpen(true);
  };

  const handleConfirmReset = async (e) => {
    e.preventDefault();
    if (resetConfirmText.trim() !== "RESET" || resetting) return;
    setResetting(true);
    try {
      await resetAllData(includeNomor);
      setResetOpen(false);
    } catch {
      // Handled by AppContext toast
    } finally {
      setResetting(false);
    }
  };

  const activeLabel =
    ALL_NAV.find((i) => i.id === activeTab)?.label || "Dashboard";

  return (
    <div className="relative min-h-screen overflow-x-clip">
      {/* Subtle static pastel ambient blur orbs for light violet glass depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-violet-300/35 blur-3xl" />
        <div className="absolute top-1/3 -right-24 w-80 h-80 rounded-full bg-purple-200/40 blur-3xl" />
        <div className="absolute -bottom-20 left-1/3 w-96 h-96 rounded-full bg-indigo-200/30 blur-3xl" />
      </div>

      <div className="lg:flex lg:min-h-screen">
        {/* Desktop Glass Sidebar */}
        <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 lg:sticky lg:top-0 lg:h-dvh p-3">
          <div className="glass-card h-full min-h-0 flex flex-col p-3">
            <SidebarContent
              activeTab={activeTab}
              onSelectTab={handleSelectTab}
              syncQueueCount={syncQueue.length}
              failedCount={failedCount}
              onOpenQueue={handleOpenQueue}
              onOpenReset={handleOpenReset}
            />
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Glass Header */}
          <header className="sticky top-0 z-30 px-3 pt-2 pb-1.5 lg:px-6 lg:pt-3">
            <div className="glass-pill rounded-xl h-12 px-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 lg:hidden min-w-0">
                <button
                  ref={menuButtonRef}
                  type="button"
                  onClick={() => setMobileOpen(true)}
                  aria-label="Buka menu navigasi"
                  aria-expanded={mobileOpen}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/85 border border-violet-200/80 text-slate-700 hover:bg-violet-50 hover:text-violet-700 transition-colors cursor-pointer shrink-0"
                >
                  <Menu className="w-4 h-4" aria-hidden="true" />
                </button>
                <img
                  src="/logo.png"
                  alt="Logo Tata Cell"
                  className="w-7 h-7 rounded-lg object-cover border border-violet-100 shrink-0"
                />
                <span className="font-bold text-xs sm:text-sm text-slate-800 tracking-tight truncate">
                  TATA CELL
                </span>
              </div>

              <div className="hidden lg:block">
                <p className="text-xs font-semibold text-violet-700">
                  {activeLabel}
                </p>
              </div>

              <div className="flex items-center gap-1.5 ml-auto">
                {syncQueue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setQueueOpen(true)}
                    className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                      failedCount > 0
                        ? "bg-rose-50 border-rose-200 text-rose-700"
                        : "bg-amber-50 border-amber-200 text-amber-800"
                    }`}
                  >
                    <span className="font-mono tabular-nums">
                      Pending ({syncQueue.length})
                    </span>
                  </button>
                )}

                <span
                  className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-full text-[11px] font-semibold border ${
                    isOnline
                      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                      : "bg-rose-50 border-rose-200 text-rose-700"
                  }`}
                >
                  {isOnline ? (
                    <Wifi className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <CloudOff className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{isOnline ? "Online" : "Offline"}</span>
                </span>

                <button
                  type="button"
                  onClick={() =>
                    syncQueue.length > 0 ? processSyncQueue() : fetchBootstrap()
                  }
                  disabled={isSyncing || !isOnline}
                  aria-label="Sinkronkan data sekarang"
                  className="btn-secondary h-8 px-2.5 text-[11px]"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">
                    {isSyncing ? "Menyinkron..." : "Sinkronkan"}
                  </span>
                </button>
              </div>
            </div>
          </header>

          {/* Page Content */}
          <main className="flex-1 px-3 pt-2 pb-6 lg:px-6 max-w-5xl w-full mx-auto">
            <EnvBanner />
            <div key={activeTab} className="animate-fade-in-up">
              {children}
            </div>
          </main>
        </div>
      </div>

      {/* Mobile Slide-Over Sidebar Drawer via Portal (uses inert only, no aria-hidden) */}
      {typeof document !== "undefined" &&
        createPortal(
          <div className="lg:hidden" inert={!mobileOpen}>
            <div
              onClick={closeDrawer}
              className={`fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-sm transition-opacity duration-200 ${
                mobileOpen
                  ? "opacity-100 pointer-events-auto"
                  : "opacity-0 pointer-events-none"
              }`}
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Menu Navigasi"
              className={`fixed inset-y-0 left-0 z-50 w-64 max-w-[82vw] h-dvh p-2.5 transition-transform duration-200 ease-out ${
                mobileOpen
                  ? "translate-x-0 pointer-events-auto"
                  : "-translate-x-full pointer-events-none"
              }`}
            >
              <div className="glass-card bg-white/90 h-full min-h-0 flex flex-col p-3">
                <SidebarContent
                  activeTab={activeTab}
                  onSelectTab={handleSelectTab}
                  syncQueueCount={syncQueue.length}
                  failedCount={failedCount}
                  onOpenQueue={handleOpenQueue}
                  onOpenReset={handleOpenReset}
                  onClose={closeDrawer}
                />
              </div>
            </aside>
          </div>,
          document.body,
        )}

      <SyncQueueDrawer open={queueOpen} onClose={() => setQueueOpen(false)} />

      {/* Security Confirmation Modal for Reset All Data */}
      <Modal
        open={resetOpen}
        onClose={() => !resetting && setResetOpen(false)}
        maxWidth="max-w-md"
        ariaLabelledBy="reset-all-data-title"
      >
        <div className="p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-rose-100 text-rose-600 shrink-0">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="reset-all-data-title"
                className="text-lg font-bold text-slate-800"
              >
                Reset Semua Data Operasional
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Tindakan ini menandai seluruh data di sheet{" "}
                <strong>TRANSAKSI</strong>, <strong>MUTASI_KAS</strong>,{" "}
                <strong>BON</strong>, dan <strong>PEMBAYARAN_BON</strong>{" "}
                sebagai terhapus (soft-delete) di Google Sheets serta
                mengosongkan cache lokal dan antrean sinkronisasi. Data master
                modal awal di sheet <strong>MASTER</strong> tetap aman.
              </p>
            </div>
          </div>

          <form onSubmit={handleConfirmReset} className="mt-4 space-y-4">
            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeNomor}
                onChange={(e) => setIncludeNomor(e.target.checked)}
                className="w-4 h-4 accent-rose-600 rounded"
              />
              <span>Ikut hapus data Buku Nomor (DATA_NOMOR)</span>
            </label>

            <div>
              <label
                htmlFor="reset-confirm-input"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Ketik{" "}
                <span className="font-mono font-bold text-rose-600">RESET</span>{" "}
                untuk melanjutkan
              </label>
              <input
                id="reset-confirm-input"
                type="text"
                value={resetConfirmText}
                onChange={(e) =>
                  setResetConfirmText(e.target.value.toUpperCase())
                }
                placeholder="RESET"
                autoComplete="off"
                className="glass-input font-mono uppercase"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setResetOpen(false)}
                className="btn-secondary"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={resetConfirmText.trim() !== "RESET" || resetting}
                className="btn-primary bg-rose-600 hover:bg-rose-700 disabled:opacity-50"
              >
                {resetting ? "Mereset..." : "Ya, Reset Data"}
              </button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
}
