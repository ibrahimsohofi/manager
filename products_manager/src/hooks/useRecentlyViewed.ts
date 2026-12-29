import { useEffect, useState } from "react";
import {
  RECENTLY_VIEWED_EVENT,
  RECENTLY_VIEWED_STORAGE_KEY,
  type RecentProduct,
  isRecentlyViewedPersistent,
  loadRecentlyViewed,
  nextRecentWeekReset,
  syncRecentlyViewed,
} from "@/lib/recentlyViewed";

/**
 * Recently opened products (NF-03), stored in the database and mirrored on this device.
 * Kept in sync with the changes made in this tab (view page, delete, clear) and in the other
 * open tabs. `online` is false when the API could not be reached (last known list shown).
 * The list expires every Monday 00:00:01: the hook drops the expired entries when the week
 * turns while the page stays open.
 */
export function useRecentlyViewed() {
  const [items, setItems] = useState<RecentProduct[]>(() => loadRecentlyViewed());
  const [persistent, setPersistent] = useState(() => isRecentlyViewedPersistent());
  const [online, setOnline] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      setItems(loadRecentlyViewed());
      setPersistent(isRecentlyViewedPersistent());
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === RECENTLY_VIEWED_STORAGE_KEY) refresh();
    };

    // A change may have happened between the first render and this subscription
    refresh();
    window.addEventListener(RECENTLY_VIEWED_EVENT, refresh);
    window.addEventListener("storage", handleStorage);

    // The database is the source of truth: load it once, then at every week reset
    syncRecentlyViewed()
      .then((result) => {
        if (cancelled) return;
        setItems(result.items);
        setOnline(result.online);
      })
      .catch(() => {});

    let timer: number | undefined;
    const msUntilReset = Math.max(1000, nextRecentWeekReset().getTime() - Date.now() + 500);
    timer = window.setTimeout(() => {
      syncRecentlyViewed()
        .then((result) => {
          if (cancelled) return;
          setItems(result.items);
          setOnline(result.online);
        })
        .catch(() => {});
    }, Math.min(msUntilReset, 2 ** 31 - 1));

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener(RECENTLY_VIEWED_EVENT, refresh);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  return { items, persistent, online };
}
