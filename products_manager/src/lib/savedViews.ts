import type { TFunction } from "i18next";
import type { Category } from "@/types";

/**
 * NF-09 — Inventory saved views.
 *
 * A view is a named snapshot of the dashboard controls (search, category, stock status,
 * sort). Views live in localStorage only: they never create database records, and the
 * product table + server-side pagination stay the source of truth for what is shown.
 */

export type StockStatusFilter = "all" | "in_stock" | "low" | "out";
export type SortField =
  | "created_at"
  | "updated_at"
  | "name"
  | "remaining_stock"
  | "selling_price";
export type SortOrder = "ASC" | "DESC";

export interface InventoryFilters {
  /** Raw search-box text: "@12" for an ID search, plain text otherwise */
  search: string;
  /** "all" or a category id */
  category: string;
  stockStatus: StockStatusFilter;
  sortBy: SortField;
  sortOrder: SortOrder;
}

export interface SavedView {
  id: string;
  name: string;
  filters: InventoryFilters;
  createdAt: string;
  updatedAt: string;
}

export interface BuiltInView {
  id: string;
  labelKey: string;
  descriptionKey: string;
  tone: "low" | "out";
  filters: InventoryFilters;
}

export const DEFAULT_FILTERS: InventoryFilters = {
  search: "",
  category: "all",
  stockStatus: "all",
  sortBy: "created_at",
  sortOrder: "DESC",
};

export const STOCK_STATUS_OPTIONS: {
  value: StockStatusFilter;
  labelKey: string;
}[] = [
  { value: "all", labelKey: "filters.stockStatus.all" },
  { value: "in_stock", labelKey: "filters.stockStatus.inStock" },
  { value: "low", labelKey: "filters.stockStatus.low" },
  { value: "out", labelKey: "filters.stockStatus.out" },
];

/** Sort columns accepted by GET /api/products (validSortColumns in backend/server.js) */
export const SORT_OPTIONS: {
  value: `${SortField}:${SortOrder}`;
  labelKey: string;
}[] = [
  { value: "created_at:DESC", labelKey: "filters.sort.newest" },
  { value: "created_at:ASC", labelKey: "filters.sort.oldest" },
  { value: "updated_at:DESC", labelKey: "filters.sort.updated" },
  { value: "name:ASC", labelKey: "filters.sort.nameAsc" },
  { value: "name:DESC", labelKey: "filters.sort.nameDesc" },
  { value: "remaining_stock:ASC", labelKey: "filters.sort.stockAsc" },
  { value: "remaining_stock:DESC", labelKey: "filters.sort.stockDesc" },
  { value: "selling_price:ASC", labelKey: "filters.sort.priceAsc" },
  { value: "selling_price:DESC", labelKey: "filters.sort.priceDesc" },
];

/** Read-only views available on every device */
export const BUILT_IN_VIEWS: BuiltInView[] = [
  {
    id: "builtin:low-stock",
    labelKey: "views.builtIn.lowStock",
    descriptionKey: "views.builtIn.lowStockDesc",
    tone: "low",
    filters: {
      ...DEFAULT_FILTERS,
      stockStatus: "low",
      sortBy: "remaining_stock",
      sortOrder: "ASC",
    },
  },
  {
    id: "builtin:out-of-stock",
    labelKey: "views.builtIn.outOfStock",
    descriptionKey: "views.builtIn.outOfStockDesc",
    tone: "out",
    filters: {
      ...DEFAULT_FILTERS,
      stockStatus: "out",
      sortBy: "name",
      sortOrder: "ASC",
    },
  },
];

export const VIEW_NAME_MAX_LENGTH = 60;
export const SAVED_VIEWS_STORAGE_KEY = "products_manager.savedViews";
const STORAGE_VERSION = 1;

const STOCK_VALUES = new Set<string>(STOCK_STATUS_OPTIONS.map((o) => o.value));
const SORT_FIELDS = new Set<string>([
  "created_at",
  "updated_at",
  "name",
  "remaining_stock",
  "selling_price",
]);

export const sortValue = (filters: Pick<InventoryFilters, "sortBy" | "sortOrder">) =>
  `${filters.sortBy}:${filters.sortOrder}` as const;

export function parseSortValue(value: string): Pick<InventoryFilters, "sortBy" | "sortOrder"> {
  const [field, order] = value.split(":");
  return {
    sortBy: SORT_FIELDS.has(field) ? (field as SortField) : DEFAULT_FILTERS.sortBy,
    sortOrder: order === "ASC" ? "ASC" : "DESC",
  };
}

/** Validate untrusted data (localStorage can be edited by hand or come from an older build) */
export function sanitizeFilters(raw: unknown): InventoryFilters | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const category =
    typeof value.category === "string" && /^(all|\d+)$/.test(value.category)
      ? value.category
      : "all";
  const stockStatus =
    typeof value.stockStatus === "string" && STOCK_VALUES.has(value.stockStatus)
      ? (value.stockStatus as StockStatusFilter)
      : "all";
  const sort = parseSortValue(`${value.sortBy}:${value.sortOrder}`);
  return {
    search: typeof value.search === "string" ? value.search.slice(0, 200) : "",
    category,
    stockStatus,
    ...sort,
  };
}

const normalizeName = (name: string) => name.trim().replace(/\s+/g, " ");

export const cleanViewName = (name: string) =>
  normalizeName(name).slice(0, VIEW_NAME_MAX_LENGTH);

export function isViewNameTaken(views: SavedView[], name: string, exceptId?: string) {
  const wanted = normalizeName(name).toLocaleLowerCase();
  return views.some(
    (view) => view.id !== exceptId && normalizeName(view.name).toLocaleLowerCase() === wanted,
  );
}

export function filtersEqual(a: InventoryFilters, b: InventoryFilters) {
  return (
    a.search.trim() === b.search.trim() &&
    a.category === b.category &&
    a.stockStatus === b.stockStatus &&
    a.sortBy === b.sortBy &&
    a.sortOrder === b.sortOrder
  );
}

export const isDefaultFilters = (filters: InventoryFilters) =>
  filtersEqual(filters, DEFAULT_FILTERS);

export function createViewId() {
  return `view-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadSavedViews(): SavedView[] {
  try {
    const stored = window.localStorage.getItem(SAVED_VIEWS_STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored) as { views?: unknown };
    if (!parsed || !Array.isArray(parsed.views)) return [];
    const views: SavedView[] = [];
    for (const item of parsed.views) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      const filters = sanitizeFilters(entry.filters);
      const name = typeof entry.name === "string" ? cleanViewName(entry.name) : "";
      if (!filters || !name || typeof entry.id !== "string") continue;
      const createdAt = typeof entry.createdAt === "string" ? entry.createdAt : new Date().toISOString();
      views.push({
        id: entry.id,
        name,
        filters,
        createdAt,
        updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : createdAt,
      });
    }
    return views;
  } catch {
    // Private mode / corrupted JSON: start with no user views instead of breaking the page
    return [];
  }
}

/** Returns false when the browser refuses to store (quota, disabled storage) */
export function persistSavedViews(views: SavedView[]): boolean {
  try {
    window.localStorage.setItem(
      SAVED_VIEWS_STORAGE_KEY,
      JSON.stringify({ version: STORAGE_VERSION, views }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Short human summary, e.g. « vis » · Quincaillerie · Stock faible · Nom (A → Z) */
export function describeFilters(
  filters: InventoryFilters,
  categories: Category[],
  t: TFunction,
): string {
  const parts: string[] = [];
  const search = filters.search.trim();
  if (search) {
    parts.push(
      search.startsWith("@")
        ? t("views.summary.idSearch", { value: search.slice(1).replace(/[^0-9]/g, "") })
        : t("views.summary.search", { value: search }),
    );
  }
  if (filters.category !== "all") {
    const category = categories.find((c) => String(c.id) === filters.category);
    parts.push(category?.name ?? t("views.summary.deletedCategory"));
  }
  if (filters.stockStatus !== "all") {
    const option = STOCK_STATUS_OPTIONS.find((o) => o.value === filters.stockStatus);
    if (option) parts.push(t(option.labelKey));
  }
  if (sortValue(filters) !== sortValue(DEFAULT_FILTERS)) {
    const option = SORT_OPTIONS.find((o) => o.value === sortValue(filters));
    if (option) parts.push(t(option.labelKey));
  }
  return parts.length > 0 ? parts.join(" · ") : t("views.summary.allProducts");
}
