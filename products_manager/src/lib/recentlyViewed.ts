import type { Product } from "@/types";

/**
 * NF-03 — Recently opened products.
 *
 * The last product pages opened on this device, newest first, with just enough data to
 * draw a compact card (no prices: the dashboard hides them by default). Stored in
 * localStorage only: no server call, no table, product data is never modified.
 */

export interface RecentProduct {
  id: number;
  name: string;
  sku?: string;
  barcode?: string;
  categoryName?: string;
  imageUrl?: string;
  remainingStock: number;
  minStockLevel: number;
  /** ISO date of the last time the product page was opened */
  viewedAt: string;
}

// No fixed limit: every product opened on this device is kept. The list is only shortened
// (oldest first) if the browser storage is full, see `commit`.
export const RECENTLY_VIEWED_STORAGE_KEY = "products_manager.recentlyViewed";
/** Same-tab change notification (the `storage` event only fires in the other tabs) */
export const RECENTLY_VIEWED_EVENT = "products_manager:recently-viewed";
const STORAGE_VERSION = 1;

/** Router state set by the dashboard cards: a deleted product then goes back instead of a 404 page */
export const RECENTLY_VIEWED_NAV_STATE = { from: "recently-viewed" } as const;
export const isFromRecentlyViewed = (state: unknown) =>
  (state as { from?: unknown } | null)?.from === RECENTLY_VIEWED_NAV_STATE.from;

// Set when the browser refuses to store (quota, disabled storage): the list then lives in
// memory for this session so the dashboard still works until the page is closed.
let memoryFallback: RecentProduct[] | null = null;

const optionalText = (value: unknown, max = 200) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

const toCount = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

/** Validate untrusted data (localStorage can be edited by hand or come from an older build) */
function sanitizeEntry(raw: unknown): RecentProduct | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Record<string, unknown>;
  const id = Number(entry.id);
  const name = optionalText(entry.name);
  if (!Number.isInteger(id) || id <= 0 || !name) return null;
  const viewedAt =
    typeof entry.viewedAt === "string" && !Number.isNaN(Date.parse(entry.viewedAt))
      ? entry.viewedAt
      : new Date(0).toISOString();
  return {
    id,
    name,
    sku: optionalText(entry.sku, 100),
    barcode: optionalText(entry.barcode, 100),
    categoryName: optionalText(entry.categoryName),
    imageUrl: optionalText(entry.imageUrl, 500),
    remainingStock: toCount(entry.remainingStock),
    minStockLevel: toCount(entry.minStockLevel),
    viewedAt,
  };
}

/** Compact card data taken from a full product */
export function toRecentProduct(product: Product, viewedAt = new Date().toISOString()): RecentProduct {
  return (
    sanitizeEntry({
      id: product.id,
      name: product.name,
      sku: product.sku,
      barcode: product.barcode,
      categoryName: product.category_name,
      imageUrl: product.image_url,
      remainingStock: product.remaining_stock,
      minStockLevel: product.min_stock_level,
      viewedAt,
    }) ?? {
      id: product.id,
      name: String(product.name ?? product.id),
      remainingStock: 0,
      minStockLevel: 0,
      viewedAt,
    }
  );
}

export function loadRecentlyViewed(): RecentProduct[] {
  if (memoryFallback) return memoryFallback;
  try {
    const stored = window.localStorage.getItem(RECENTLY_VIEWED_STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored) as { items?: unknown };
    if (!parsed || !Array.isArray(parsed.items)) return [];
    const seen = new Set<number>();
    const items: RecentProduct[] = [];
    for (const raw of parsed.items) {
      const entry = sanitizeEntry(raw);
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      items.push(entry);
    }
    return items;
  } catch {
    // Private mode / corrupted JSON: start with an empty list instead of breaking the page
    return [];
  }
}

/** False when the list only lives in memory (the browser refused to store it) */
export const isRecentlyViewedPersistent = () => memoryFallback === null;

/** Store the list and notify every mounted list in this tab. Returns false when not stored. */
function commit(items: RecentProduct[]): boolean {
  let next = items;
  let stored = false;
  // Storage full: keep the newest half and retry, so the most recent products are still
  // saved. Storage disabled entirely: fall back to memory with the full list.
  for (;;) {
    try {
      window.localStorage.setItem(
        RECENTLY_VIEWED_STORAGE_KEY,
        JSON.stringify({ version: STORAGE_VERSION, items: next }),
      );
      memoryFallback = null;
      stored = true;
      break;
    } catch {
      if (next.length <= 1) break;
      next = next.slice(0, Math.ceil(next.length / 2));
    }
  }
  if (!stored) memoryFallback = items;
  window.dispatchEvent(new Event(RECENTLY_VIEWED_EVENT));
  return stored;
}

/** A product page was opened: put it first (moving it if already listed), keep every product */
export function recordProductView(product: Product): boolean {
  if (!product || !Number.isInteger(Number(product.id))) return false;
  const entry = toRecentProduct(product);
  return commit([entry, ...loadRecentlyViewed().filter((item) => item.id !== entry.id)]);
}

/** Remove one product (deleted, or removed by the user). Returns the removed entry, if any. */
export function removeRecentProduct(id: number): RecentProduct | null {
  const items = loadRecentlyViewed();
  const removed = items.find((item) => item.id === id) ?? null;
  if (removed) commit(items.filter((item) => item.id !== id));
  return removed;
}

export function clearRecentlyViewed(): boolean {
  return commit([]);
}

const sameDisplay = (a: RecentProduct, b: RecentProduct) =>
  a.name === b.name &&
  a.sku === b.sku &&
  a.barcode === b.barcode &&
  a.categoryName === b.categoryName &&
  a.imageUrl === b.imageUrl &&
  a.remainingStock === b.remainingStock &&
  a.minStockLevel === b.minStockLevel;

/**
 * Refresh the card data of listed products with fresh server data and drop the products
 * that no longer exist. Order and "viewed at" dates are kept; nothing is written when
 * nothing changed.
 */
export function reconcileRecentlyViewed(fresh: Product[], missingIds: number[] = []): void {
  const items = loadRecentlyViewed();
  if (items.length === 0) return;
  const freshById = new Map(fresh.map((product) => [Number(product.id), product]));
  const missing = new Set(missingIds);
  let changed = false;
  const next: RecentProduct[] = [];
  for (const item of items) {
    if (missing.has(item.id)) {
      changed = true;
      continue;
    }
    const product = freshById.get(item.id);
    if (!product) {
      next.push(item);
      continue;
    }
    const updated = toRecentProduct(product, item.viewedAt);
    if (!sameDisplay(item, updated)) changed = true;
    next.push(updated);
  }
  if (changed) commit(next);
}
