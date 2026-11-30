import { useEffect, useRef, useState } from "react";
import {
  cacheReleaseHistory,
  ReleaseHistoryAccessError,
  fetchReleaseHistory,
  HISTORY_STALE_MS,
  mergeReleaseHistory,
  readReleaseHistoryCache,
} from "@/lib/releaseHistory";

export function useReleaseHistory(open: boolean) {
  const [releases, setReleases] = useState(() => mergeReleaseHistory());
  const [status, setStatus] = useState<
    "local" | "syncing" | "synced" | "offline" | "limited"
  >("local");
  const [refreshId, setRefreshId] = useState(0);
  const forceRefresh = useRef(false);
  const lastFailure = useRef(0);
  useEffect(() => {
    if (!open) return;
    const force = forceRefresh.current;
    forceRefresh.current = false;
    const cached = readReleaseHistoryCache();
    if (cached) setReleases(mergeReleaseHistory(cached));
    if (!force && cached && Date.now() - cached.fetchedAt < HISTORY_STALE_MS) {
      setStatus("synced");
      return;
    }
    if (!force && Date.now() - lastFailure.current < 5 * 60_000) return;
    const controller = new AbortController();
    setStatus("syncing");
    void fetchReleaseHistory(controller.signal)
      .then((snapshot) => {
        if (controller.signal.aborted) return;
        setReleases(mergeReleaseHistory(snapshot));
        cacheReleaseHistory(snapshot);
        setStatus("synced");
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        lastFailure.current = Date.now();
        setStatus(
          error instanceof ReleaseHistoryAccessError ? "limited" : "offline",
        );
      });
    return () => controller.abort();
  }, [open, refreshId]);
  return {
    releases,
    status,
    refresh: () => {
      forceRefresh.current = true;
      setRefreshId((id) => id + 1);
    },
  };
}
