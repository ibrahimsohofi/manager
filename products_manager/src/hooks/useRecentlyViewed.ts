import { useEffect, useState } from "react";
import {
  RECENTLY_VIEWED_EVENT,
  RECENTLY_VIEWED_STORAGE_KEY,
  type RecentProduct,
  isRecentlyViewedPersistent,
  loadRecentlyViewed,
} from "@/lib/recentlyViewed";

/**
 * Recently opened products of this device (NF-03), kept in sync with the changes made in
 * this tab (view page, delete, reconcile) and in the other open tabs.
 */
export function useRecentlyViewed() {
  const [items, setItems] = useState<RecentProduct[]>(() => loadRecentlyViewed());
  const [persistent, setPersistent] = useState(() => isRecentlyViewedPersistent());

  useEffect(() => {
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
    return () => {
      window.removeEventListener(RECENTLY_VIEWED_EVENT, refresh);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  return { items, persistent };
}
