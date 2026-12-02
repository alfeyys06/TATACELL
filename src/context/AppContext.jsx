import { useCallback, useEffect, useRef, useState } from "react";
import {
  applyOptimisticMutation,
  clearLocalCache,
  clearSyncQueue,
  deleteSyncItem,
  enqueueSyncItem,
  getCachedSnapshot,
  getSyncQueueItems,
  partitionBatchSyncResults,
  saveCachedSnapshot,
  updateSyncItem,
} from "../db/localDb.js";
import {
  addBon,
  ApiError,
  bulkSoftDelete as bulkSoftDeleteApi,
  callAppsScript,
  getEnvDiagnostics,
  purgeAllBon as purgeAllBonApi,
  resetAllData as resetAllDataApi,
  syncBatch,
} from "../services/api.js";
import { createEmptySnapshot, DEFAULT_MASTER } from "../utils/schema.js";
import { AppContext } from "./appContextObj.js";

function normalizeBootstrapData(raw) {
  const base = createEmptySnapshot();
  const payload = raw?.data || raw || {};
  return {
    master:
      Array.isArray(payload.master) && payload.master.length > 0
        ? payload.master
        : DEFAULT_MASTER,
    transaksi: Array.isArray(payload.transaksi) ? payload.transaksi : [],
    mutasi_kas: Array.isArray(payload.mutasi_kas) ? payload.mutasi_kas : [],
    bon: Array.isArray(payload.bon) ? payload.bon : [],
    pembayaran_bon: Array.isArray(payload.pembayaran_bon)
      ? payload.pembayaran_bon
      : [],
    data_nomor: Array.isArray(payload.data_nomor) ? payload.data_nomor : [],
    ringkasan: payload.ringkasan
      ? { ...base.ringkasan, ...payload.ringkasan }
      : base.ringkasan,
  };
}

export function AppProvider({ children }) {
  const [snapshot, setSnapshot] = useState(createEmptySnapshot);
  const [syncQueue, setSyncQueue] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [activeTab, setActiveTab] = useState("dashboard");
  const [toasts, setToasts] = useState([]);
  const [serverIssue, setServerIssue] = useState(null);
  const [bootstrapFallback, setBootstrapFallback] = useState(false);

  const envDiagnostics = getEnvDiagnostics();
  const syncingRef = useRef(false);
  const mutatingEpochRef = useRef(0);

  const recordServerIssue = useCallback((err) => {
    if (!(err instanceof ApiError)) return;
    if (err.isUnauthorized) {
      setServerIssue({ type: "auth", message: err.message });
    } else if (err.isPermissionError) {
      setServerIssue({ type: "permission", message: err.message });
    }
  }, []);

  const addToast = useCallback((type, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshQueue = useCallback(async () => {
    const items = await getSyncQueueItems();
    setSyncQueue(items);
    return items;
  }, []);

  const fetchBootstrap = useCallback(
    async ({ silent = false } = {}) => {
      if (!envDiagnostics.isConfigured) return false;
      if (!navigator.onLine) {
        setBootstrapFallback(true);
        return false;
      }
      const epochStart = mutatingEpochRef.current;
      try {
        const res = await callAppsScript("bootstrap", { limit: 100 });
        setServerIssue(null);
        setBootstrapFallback(false);
        // WHY: Ignore stale bootstrap snapshots if a local mutation ran while bootstrap was in flight.
        if (epochStart !== mutatingEpochRef.current) return true;
        let fresh = normalizeBootstrapData(res);

        // WHY: Re-apply any unsynced offline mutations on top of server snapshot so pending local work is never hidden.
        const pendingItems = await getSyncQueueItems();
        for (const item of pendingItems) {
          fresh = applyOptimisticMutation(fresh, item.action, item.payload);
        }

        setSnapshot(fresh);
        await saveCachedSnapshot(fresh);
        return true;
      } catch (err) {
        setBootstrapFallback(true);
        recordServerIssue(err);
        if (!silent) {
          addToast("error", err.message);
        }
        return false;
      }
    },
    [envDiagnostics.isConfigured, addToast, recordServerIssue],
  );

  const processSyncQueue = useCallback(
    async (onlyItemId = null) => {
      if (syncingRef.current) return { synced: 0, failed: 0 };
      if (!navigator.onLine) {
        addToast(
          "warning",
          "Perangkat sedang offline. Antrean akan disinkronkan saat online.",
        );
        return { synced: 0, failed: 0 };
      }
      if (!envDiagnostics.isConfigured) {
        addToast("warning", "Konfigurasi .env Apps Script belum diisi.");
        return { synced: 0, failed: 0 };
      }

      syncingRef.current = true;
      setIsSyncing(true);
      let synced = 0;
      let failed = 0;

      try {
        const allItems = await getSyncQueueItems();
        const targets = onlyItemId
          ? allItems.filter((item) => item.id === onlyItemId)
          : allItems.filter((item) => item.status === "pending");

        const mergeRingkasan = (ringkasan) => {
          if (!ringkasan) return;
          setSnapshot((prev) => {
            const updated = {
              ...prev,
              ringkasan: { ...prev.ringkasan, ...ringkasan },
            };
            saveCachedSnapshot(updated);
            return updated;
          });
        };

        if (!onlyItemId && targets.length > 1) {
          const BATCH_CHUNK_SIZE = 50;
          for (let i = 0; i < targets.length; i += BATCH_CHUNK_SIZE) {
            const chunk = targets.slice(i, i + BATCH_CHUNK_SIZE);
            try {
              const res = await syncBatch(
                chunk.map((item) => ({
                  action: item.action,
                  data: item.payload,
                })),
              );
              const results = Array.isArray(res?.results)
                ? res.results
                : Array.isArray(res?.data?.results)
                  ? res.data.results
                  : [];
              const { succeededIds, failedItems } = partitionBatchSyncResults(
                chunk,
                results,
              );

              for (const id of succeededIds) {
                await deleteSyncItem(id);
                synced++;
              }
              for (const f of failedItems) {
                await updateSyncItem(f.id, {
                  status: "failed",
                  lastError: f.error,
                });
                failed++;
              }
              mergeRingkasan(res?.ringkasan);
            } catch (err) {
              if (err instanceof ApiError && err.isNetworkError) {
                for (const item of chunk) {
                  await updateSyncItem(item.id, {
                    status: "pending",
                    lastError: err.message,
                  });
                }
                break;
              }
              recordServerIssue(err);
              for (const item of chunk) {
                await updateSyncItem(item.id, {
                  status: "failed",
                  lastError: err.message,
                });
                failed++;
              }
            }
          }
        } else {
          for (const item of targets) {
            try {
              const res = await callAppsScript(item.action, item.payload);
              await deleteSyncItem(item.id);
              synced++;
              mergeRingkasan(res?.ringkasan);
            } catch (err) {
              if (err instanceof ApiError && err.isNetworkError) {
                await updateSyncItem(item.id, {
                  status: "pending",
                  lastError: err.message,
                });
                break;
              }
              recordServerIssue(err);
              // WHY: Non-network server validation errors are marked 'failed' so the user can inspect, fix, or discard them instead of looping forever.
              await updateSyncItem(item.id, {
                status: "failed",
                lastError: err.message,
              });
              failed++;
            }
          }
        }

        await refreshQueue();
        if (synced > 0) {
          await fetchBootstrap({ silent: true });
          addToast(
            "success",
            `${synced} item antrean berhasil disinkronkan ke Google Sheets.`,
          );
        } else if (failed > 0) {
          addToast(
            "error",
            `${failed} item gagal divalidasi server. Cek panel Antrean Sync.`,
          );
        }
      } finally {
        syncingRef.current = false;
        setIsSyncing(false);
      }

      return { synced, failed };
    },
    [
      envDiagnostics.isConfigured,
      addToast,
      refreshQueue,
      fetchBootstrap,
      recordServerIssue,
    ],
  );

  const mutate = useCallback(
    async (action, payload, successMsg = "Data berhasil disimpan.") => {
      mutatingEpochRef.current++;
      const applyLocal = async () => {
        let nextSnap;
        setSnapshot((prev) => {
          nextSnap = applyOptimisticMutation(prev, action, payload);
          return nextSnap;
        });
        if (nextSnap) await saveCachedSnapshot(nextSnap);
      };

      if (!navigator.onLine || !envDiagnostics.isConfigured) {
        await enqueueSyncItem(action, payload);
        await applyLocal();
        await refreshQueue();
        addToast(
          "warning",
          `${successMsg} (Disimpan lokal ke antrean sinkronisasi)`,
        );
        return { ok: true, offline: true };
      }

      try {
        const res =
          action === "add_bon"
            ? await addBon(payload)
            : action === "bulk_soft_delete"
              ? await bulkSoftDeleteApi(payload.sheet, payload)
              : action === "purge_all_bon"
                ? await purgeAllBonApi()
                : await callAppsScript(action, payload);
        setServerIssue(null);
        setSnapshot((prev) => {
          const nextSnap = applyOptimisticMutation(prev, action, payload);
          if (res?.ringkasan) {
            nextSnap.ringkasan = { ...nextSnap.ringkasan, ...res.ringkasan };
          }
          saveCachedSnapshot(nextSnap);
          return nextSnap;
        });
        if (successMsg) addToast("success", successMsg);
        return { ok: true, offline: false, data: res.data };
      } catch (err) {
        if (err instanceof ApiError && err.isNetworkError) {
          await enqueueSyncItem(action, payload);
          await applyLocal();
          await refreshQueue();
          addToast(
            "warning",
            "Koneksi lambat / terputus. Data disimpan sementara di antrean offline.",
          );
          return { ok: true, offline: true };
        }
        recordServerIssue(err);
        addToast("error", err.message);
        throw err;
      }
    },
    [envDiagnostics.isConfigured, addToast, refreshQueue, recordServerIssue],
  );

  const retryQueueItem = useCallback(
    async (id) => {
      await updateSyncItem(id, { status: "pending", lastError: "" });
      await refreshQueue();
      await processSyncQueue(id);
    },
    [refreshQueue, processSyncQueue],
  );

  const removeQueueItem = useCallback(
    async (id) => {
      await deleteSyncItem(id);
      await refreshQueue();
      await fetchBootstrap({ silent: true });
      addToast("success", "Item dihapus dari antrean sinkronisasi.");
    },
    [refreshQueue, fetchBootstrap, addToast],
  );

  const resetLocalCache = useCallback(async () => {
    await clearLocalCache();
    setSnapshot(createEmptySnapshot());
    addToast("success", "Cache lokal berhasil direset.");
    await fetchBootstrap({ silent: true });
  }, [addToast, fetchBootstrap]);

  const bulkSoftDelete = useCallback(
    async (sheet, { ids, all } = {}) => {
      const msg = all
        ? `Seluruh data ${sheet} berhasil dihapus.`
        : `${ids?.length || 0} data ${sheet} berhasil dihapus.`;
      return mutate("bulk_soft_delete", { sheet, ids, all }, msg);
    },
    [mutate],
  );

  const purgeAllBon = useCallback(
    () =>
      mutate(
        "purge_all_bon",
        {},
        "Semua data bon & riwayat terkait berhasil dihapus. Saldo telah dipulihkan.",
      ),
    [mutate],
  );

  const resetAllData = useCallback(
    async (options = {}) => {
      const includeNomor =
        typeof options === "boolean" ? options : Boolean(options?.includeNomor);
      const keepPengeluaranKas =
        typeof options === "object" && options !== null
          ? Boolean(options.keepPengeluaranKas)
          : false;

      mutatingEpochRef.current++;
      let offlineMode = false;
      let serverRingkasan = null;
      if (navigator.onLine && envDiagnostics.isConfigured) {
        try {
          const res = await resetAllDataApi({
            includeNomor,
            keepPengeluaranKas,
          });
          setServerIssue(null);
          serverRingkasan = res?.ringkasan || null;
        } catch (err) {
          if (err instanceof ApiError && err.isNetworkError) {
            offlineMode = true;
          } else {
            recordServerIssue(err);
            addToast("error", err.message);
            throw err;
          }
        }
      } else {
        offlineMode = true;
      }

      let nextSnap;
      setSnapshot((prev) => {
        nextSnap = applyOptimisticMutation(prev, "reset_all_data", {
          includeNomor,
          keepPengeluaranKas,
        });
        if (serverRingkasan) {
          nextSnap.ringkasan = { ...nextSnap.ringkasan, ...serverRingkasan };
        }
        return nextSnap;
      });
      if (nextSnap) await saveCachedSnapshot(nextSnap);
      await clearSyncQueue();
      await refreshQueue();

      addToast(
        offlineMode ? "warning" : "success",
        offlineMode
          ? "Data lokal direset (mode offline / backend belum terhubung)."
          : keepPengeluaranKas
            ? "Data direset (Pengeluaran Kas & StartUp dipertahankan)."
            : "Seluruh data operasional berhasil direset.",
      );
      return { ok: true, offline: offlineMode };
    },
    [envDiagnostics.isConfigured, addToast, refreshQueue, recordServerIssue],
  );

  // Initial Stale-While-Revalidate Boot
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [cached, queue] = await Promise.all([
          getCachedSnapshot(),
          getSyncQueueItems(),
        ]);
        if (!active) return;
        setSnapshot(cached);
        setSyncQueue(queue);
        setIsLoading(false);

        if (envDiagnostics.isConfigured) {
          if (!navigator.onLine) {
            setBootstrapFallback(true);
          } else if (queue.some((q) => q.status === "pending")) {
            await processSyncQueue();
          } else {
            await fetchBootstrap({ silent: true });
          }
        }
      } catch (err) {
        if (active) {
          setIsLoading(false);
          addToast("error", `Gagal membaca IndexedDB: ${err.message}`);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [envDiagnostics.isConfigured, fetchBootstrap, processSyncQueue, addToast]);

  // Online / Offline listeners + auto-sync on reconnect
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      addToast("success", "Koneksi internet kembali aktif.");
      processSyncQueue();
      fetchBootstrap({ silent: true });
    };
    const handleOffline = () => {
      setIsOnline(false);
      setBootstrapFallback(true);
      addToast(
        "warning",
        "Mode offline aktif. Transaksi tetap tersimpan lokal.",
      );
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [addToast, fetchBootstrap, processSyncQueue]);

  const master = snapshot.master || DEFAULT_MASTER;
  const layananList = master.filter(
    (m) => m.TIPE === "LAYANAN" && m.AKTIF !== "TIDAK",
  );
  const sumberList = master.filter(
    (m) => m.TIPE === "SUMBER" && m.AKTIF !== "TIDAK",
  );

  return (
    <AppContext.Provider
      value={{
        snapshot,
        layananList,
        sumberList,
        syncQueue,
        isLoading,
        isSyncing,
        isOnline,
        activeTab,
        setActiveTab,
        toasts,
        addToast,
        dismissToast,
        envDiagnostics,
        serverIssue,
        serverAuthError:
          serverIssue?.type === "auth" ? serverIssue.message : "",
        usingOfflineFallback:
          envDiagnostics.isConfigured && (!isOnline || bootstrapFallback),
        mutate,
        bulkSoftDelete,
        purgeAllBon,
        resetAllData,
        fetchBootstrap,
        processSyncQueue,
        retryQueueItem,
        removeQueueItem,
        resetLocalCache,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}
