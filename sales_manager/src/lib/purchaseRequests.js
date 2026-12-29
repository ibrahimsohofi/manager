// Supplier purchase requests ("Demande d'achat"): API client + helpers.
// The request lists the products I want to buy and how many; it is exported as an Excel workbook
// the supplier fills with the unit prices ("Prix unitaire"), then imported back: the line totals,
// the total and the items / lines counters are recalculated from the file.
import { SALES_MANAGER_API } from "../config/integration.js";

const BASE = `${SALES_MANAGER_API.BASE_URL}/api/purchase-requests`;

const request = async (path, options = {}) => {
  const headers = options.body ? { "Content-Type": "application/json" } : {};
  let response;
  try {
    response = await fetch(`${BASE}${path}`, { ...options, headers });
  } catch {
    throw Object.assign(new Error("network"), { code: "network" });
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok || data?.success === false) {
    const error = new Error(data?.error || `HTTP ${response.status}`);
    error.status = response.status;
    error.code = data?.code || (response.status === 404 ? "not_found" : "server");
    throw error;
  }
  return data;
};

export const purchaseRequestsApi = {
  list: () => request(""),
  get: (id) => request(`/${id}`),
  create: (payload) => request("", { method: "POST", body: JSON.stringify(payload) }),
  update: (id, payload) => request(`/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  remove: (id) => request(`/${id}`, { method: "DELETE" }),
  setStatus: (id, status) => request(`/${id}/status`, { method: "POST", body: JSON.stringify({ status }) }),
  toLedger: (id) => request(`/${id}/to-ledger`, { method: "POST" }),
  importXlsx: (id, fileBase64) =>
    request(`/${id}/import`, { method: "POST", body: JSON.stringify({ fileBase64 }) }),
  /** The Excel workbook of a request, as a Blob (labels = i18n texts written in the file). */
  downloadXlsx: async (id, labels) => {
    const query = labels ? `?labels=${encodeURIComponent(JSON.stringify(labels))}` : "";
    let response;
    try {
      response = await fetch(`${BASE}/${id}/xlsx${query}`);
    } catch {
      throw Object.assign(new Error("network"), { code: "network" });
    }
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response.blob();
  },
};

export const toNumber = (value) => Number(value) || 0;
export const round2 = (value) => Math.round(toNumber(value) * 100) / 100;

/** Local calendar date YYYY-MM-DD (toISOString would shift to UTC). */
export const todayISO = (date = new Date()) => {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** "2026-11-26" -> "26/11/2026" */
export const formatDay = (value) => {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? String(value || "") : date.toLocaleDateString("fr-FR");
};

/** Counters: lines = product lines, items = sum of quantities, total = sum(qty x price). */
export const requestTotals = (draft) => {
  const items = Array.isArray(draft?.items) ? draft.items : [];
  const itemCount = items.reduce((sum, item) => sum + Math.max(0, Number.parseInt(item.quantity, 10) || 0), 0);
  const total = round2(
    items.reduce((sum, item) => sum + toNumber(item.quantity) * toNumber(item.unitPrice), 0),
  );
  const pendingPrices = items.filter((item) => toNumber(item.unitPrice) <= 0).length;
  return { lines: items.length, items: itemCount, total, pendingPrices };
};

/** API request -> editor shape. */
export const requestFromApi = (item) => ({
  id: item.id,
  reference: item.reference,
  date: item.request_date,
  supplierId: item.supplier_id ?? null,
  supplierName: item.supplier_name || "",
  notes: item.notes || "",
  status: item.status || "draft",
  pricedAt: item.priced_at || null,
  ledgerEntryId: item.ledger_entry_id || null,
  linesCount: Number(item.lines_count) || 0,
  itemsCount: Number(item.items_count) || 0,
  totalAmount: toNumber(item.total_amount),
  items: (item.items || []).map((line) => ({
    productId: line.product_id ?? null,
    sku: line.sku || "",
    name: line.name,
    quantity: Number(line.quantity) || 1,
    unit: line.unit || "",
    unitPrice: toNumber(line.unit_price),
  })),
});

/** Editor shape -> payload of POST / PUT. */
export const requestToPayload = (draft) => ({
  request_date: draft.date || todayISO(),
  supplier_id: draft.supplierId ?? null,
  supplier_name: String(draft.supplierName || "").trim(),
  notes: String(draft.notes || ""),
  items: (draft.items || []).map((item) => ({
    product_id: item.productId ?? null,
    sku: item.sku || null,
    name: String(item.name || "").trim(),
    quantity: Number.parseInt(item.quantity, 10) || 0,
    unit: item.unit || null,
    unit_price: round2(item.unitPrice),
  })),
});

/** An empty request for the editor. */
export const emptyRequest = () => ({
  id: null,
  reference: "",
  date: todayISO(),
  supplierId: null,
  supplierName: "",
  notes: "",
  status: "draft",
  pricedAt: null,
  ledgerEntryId: null,
  linesCount: 0,
  itemsCount: 0,
  totalAmount: 0,
  items: [],
});

/** Reads a File as base64 (for the import of the priced workbook). */
export const fileToBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("unreadable"));
    reader.readAsDataURL(file);
  });

/** Saves a Blob under `filename` in the browser (download of the Excel workbook). */
export const saveBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
};
