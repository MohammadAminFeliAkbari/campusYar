"use client";
import { useCallback, useEffect, useState } from "react";
import { getLocalCounts, getAll, getOne } from "../lib/offline/storage";
import type { LocalCounts, NetworkState } from "../lib/offline/types";
import { getNetworkState, subscribeNetworkState } from "../lib/offline/sync";
import { useOnlineStatus } from "./use-online-status";
import type { DatasetSessionRecord } from "../lib/offline/database/schema";

export function useSyncStatus() {
  const [counts, setCounts] = useState<LocalCounts>({ PENDING: 0, SYNCING: 0, SYNCED: 0, FAILED: 0, CONFLICT: 0 });
  const [telemetryPending, setTelemetryPending] = useState(0); const [lastSync, setLastSync] = useState<string | null>(null); const [datasetSession, setDatasetSession] = useState<DatasetSessionRecord | undefined>(); const [network, setNetwork] = useState<NetworkState>(getNetworkState());
  const browserOnline = useOnlineStatus();
  const refresh = useCallback(async () => {
    const [nextCounts, telemetry, last, replay] = await Promise.all([getLocalCounts(), getAll<{ status?: string; state?: string } & { id: string }>("telemetry"), getOne<{ value?: string }>("metadata", "last-successful-sync"), getOne<DatasetSessionRecord>("replay", "active")]);
    setCounts(nextCounts); setTelemetryPending(telemetry.filter((row) => (row.status ?? row.state) !== "SYNCED").length); setLastSync(last?.value ?? null); setDatasetSession(replay);
  }, []);
  useEffect(() => {
    const refreshNow = () => { void refresh(); };
    refreshNow(); const unsubscribe = subscribeNetworkState((value) => { setNetwork(value); refreshNow(); });
    window.addEventListener("focus", refreshNow); window.addEventListener("online", refreshNow); window.addEventListener("campusyar:offline-change", refreshNow);
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("campusyar-offline") : null; channel?.addEventListener("message", refreshNow);
    return () => { unsubscribe(); window.removeEventListener("focus", refreshNow); window.removeEventListener("online", refreshNow); window.removeEventListener("campusyar:offline-change", refreshNow); channel?.close(); };
  }, [refresh]);
  return { counts, telemetryPending, lastSync, datasetSession, network: browserOnline ? network : "OFFLINE" as NetworkState, browserOnline, refresh };
}
