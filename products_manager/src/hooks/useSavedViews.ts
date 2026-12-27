import { useCallback, useEffect, useRef, useState } from "react";
import {
  type InventoryFilters,
  type SavedView,
  SAVED_VIEWS_STORAGE_KEY,
  cleanViewName,
  createViewId,
  loadSavedViews,
  persistSavedViews,
} from "@/lib/savedViews";

/**
 * User-created inventory views, persisted per browser device (localStorage).
 * Every mutation returns whether it could be stored, so the caller can warn the user
 * when the browser refuses to save (private mode, quota). The in-memory list is kept
 * either way so the current session still works.
 */
export function useSavedViews() {
  const [views, setViews] = useState<SavedView[]>(() => loadSavedViews());
  const viewsRef = useRef(views);
  viewsRef.current = views;

  // Keep several open tabs of the dashboard in sync
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === SAVED_VIEWS_STORAGE_KEY) {
        setViews(loadSavedViews());
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const commit = useCallback((next: SavedView[]) => {
    viewsRef.current = next;
    setViews(next);
    return persistSavedViews(next);
  }, []);

  const createView = useCallback(
    (name: string, filters: InventoryFilters) => {
      const now = new Date().toISOString();
      const view: SavedView = {
        id: createViewId(),
        name: cleanViewName(name),
        filters: { ...filters, search: filters.search.trim() },
        createdAt: now,
        updatedAt: now,
      };
      const stored = commit([...viewsRef.current, view]);
      return { view, stored };
    },
    [commit],
  );

  const renameView = useCallback(
    (id: string, name: string) => {
      const now = new Date().toISOString();
      return commit(
        viewsRef.current.map((view) =>
          view.id === id ? { ...view, name: cleanViewName(name), updatedAt: now } : view,
        ),
      );
    },
    [commit],
  );

  const deleteView = useCallback(
    (id: string) => commit(viewsRef.current.filter((view) => view.id !== id)),
    [commit],
  );

  return { views, createView, renameView, deleteView };
}
