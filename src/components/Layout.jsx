import { useState } from "react";
import {
  ArrowLeftRight,
  BookUser,
  CloudOff,
  DatabaseBackup,
  LayoutDashboard,
  PlusCircle,
  Receipt,
  RefreshCw,
  Wifi,
} from "lucide-react";
import { useApp } from "../context/appContextObj.js";
import { EnvBanner } from "./EnvBanner.jsx";
import { SyncQueueDrawer } from "./SyncQueueDrawer.jsx";

const NAV_ITEMS = [
  {
    id: "dashboard",
    label: "Dashboard",
    shortLabel: "Home",
    icon: LayoutDashboard,
  },
  {
    id: "transaksi",
    label: "Transaksi Baru",
    shortLabel: "Kasir",
    icon: PlusCircle,
  },
  {
    id: "mutasi",
    label: "Mutasi Kas",
    shortLabel: "Mutasi",
    icon: ArrowLeftRight,
  },
  { id: "bon", label: "Buku Bon", shortLabel: "Bon", icon: Receipt },
  { id: "nomor", label: "Buku Nomor", shortLabel: "Nomor", icon: BookUser },
  {
    id: "backup",
    label: "Data & Backup",
    shortLabel: "Data",
    icon: DatabaseBackup,
  },
];

export function Layout({ children }) {
  const {
    activeTab,
    setActiveTab,
    isOnline,
    syncQueue,
    isSyncing,
    processSyncQueue,
    fetchBootstrap,
  } = useApp();
  const [queueOpen, setQueueOpen] = useState(false);

  const failedCount = syncQueue.filter((q) => q.status === "failed").length;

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
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-dvh p-4">
          <div className="glass-card h-full min-h-0 flex flex-col p-4">
            <div className="shrink-0 flex items-center gap-3 px-2 py-2 mb-5">
              <img
                src="/logo.png"
                alt="Logo Tata Cell"
                className="w-10 h-10 rounded-xl object-cover shadow-sm border border-violet-100"
              />
              <div>
                <p className="text-base font-bold tracking-tight text-slate-800">
                  TATA CELL
                </p>
                <p className="text-[11px] font-semibold text-violet-700">
                  POS & Pembukuan
                </p>
              </div>
            </div>

            <nav
              aria-label="Menu Utama"
              className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5"
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all min-h-[44px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/50 ${
                      isActive
                        ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-sm shadow-violet-600/25"
                        : "text-slate-600 hover:bg-violet-50/80 hover:text-violet-800"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="shrink-0 pt-4 mt-auto border-t border-violet-100/80 space-y-2">
              <button
                type="button"
                onClick={() => setQueueOpen(true)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold bg-white/80 border border-violet-100 text-slate-700 hover:bg-white cursor-pointer"
              >
                <span>Antrean Sync</span>
                <span
                  className={`px-2 py-0.5 rounded-full tabular-nums ${
                    failedCount > 0
                      ? "bg-rose-100 text-rose-700"
                      : syncQueue.length > 0
                        ? "bg-amber-100 text-amber-800"
                        : "bg-emerald-100 text-emerald-700"
                  }`}
                >
                  {syncQueue.length}
                </span>
              </button>
              <p className="text-[11px] text-center text-slate-400">
                7-Sheet GAS • Dexie Offline-First
              </p>
            </div>
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Glass Header */}
          <header className="sticky top-0 z-30 px-4 pt-3 pb-2 lg:px-8 lg:pt-5">
            <div className="glass-pill rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 lg:hidden">
                <img
                  src="/logo.png"
                  alt="Logo Tata Cell"
                  className="w-8 h-8 rounded-lg object-cover border border-violet-100"
                />
                <span className="font-bold text-sm text-slate-800 tracking-tight">
                  TATA CELL
                </span>
              </div>

              <div className="hidden lg:block">
                <p className="text-xs font-semibold text-violet-700">
                  {NAV_ITEMS.find((i) => i.id === activeTab)?.label ||
                    "Dashboard"}
                </p>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                {syncQueue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setQueueOpen(true)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      failedCount > 0
                        ? "bg-rose-50 border-rose-200 text-rose-700"
                        : "bg-amber-50 border-amber-200 text-amber-800"
                    }`}
                  >
                    <span>Pending Sync ({syncQueue.length})</span>
                  </button>
                )}

                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                    isOnline
                      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                      : "bg-rose-50 border-rose-200 text-rose-700"
                  }`}
                >
                  {isOnline ? (
                    <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />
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
                  className="btn-secondary px-3 py-1.5 min-h-[36px] text-xs"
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
          <main className="flex-1 px-4 pt-3 pb-28 lg:px-8 lg:pb-8 max-w-6xl w-full mx-auto">
            <EnvBanner />
            <div key={activeTab} className="animate-fade-in-up">
              {children}
            </div>
          </main>
        </div>
      </div>

      {/* Mobile Floating Glass Pill Bottom Navigation */}
      <nav
        aria-label="Navigasi Mobile"
        className="lg:hidden fixed bottom-3 left-3 right-3 z-40 glass-pill rounded-2xl px-1.5 py-1.5 flex items-center justify-around"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1.5 min-w-[48px] min-h-[44px] text-[11px] font-semibold transition-all cursor-pointer ${
                isActive
                  ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-sm shadow-violet-600/20"
                  : "text-slate-600 hover:text-violet-700"
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      <SyncQueueDrawer open={queueOpen} onClose={() => setQueueOpen(false)} />
    </div>
  );
}
