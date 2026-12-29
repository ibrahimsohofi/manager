// "Bon" (bill) documents: API client + pure helpers (totals, counters, formatting).
// Stored in the sales database (`bills` + `bill_items` tables, routes /api/bills).
// Under the table the document shows two counters: the number of items (sum of the quantities:
// 10 of A + 5 of B -> 15) and the number of lines (2 here).
import { SALES_MANAGER_API } from "../config/integration.js";

const BASE = `${SALES_MANAGER_API.BASE_URL}/api/bills`;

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
    error.code = response.status === 404 ? "not_found" : "server";
    throw error;
  }
  return data;
};

export const billsApi = {
  list: () => request(""),
  get: (id) => request(`/${id}`),
  create: (payload) => request("", { method: "POST", body: JSON.stringify(payload) }),
  update: (id, payload) => request(`/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  remove: (id) => request(`/${id}`, { method: "DELETE" }),
};

export const toNumber = (value) => Number(value) || 0;
export const round2 = (value) => Math.round(toNumber(value) * 100) / 100;

/** Local calendar date YYYY-MM-DD (toISOString would shift to UTC). */
export const todayISO = (date = new Date()) => {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** "2026-11-26" -> "26/11/2026" (same day format as the printed documents, in both languages) */
export const formatDay = (value) => {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? String(value || "") : date.toLocaleDateString("fr-FR");
};

/**
 * Counters of a bill: `lines` = number of product lines, `items` = sum of the quantities,
 * `total` = sum of quantity x unit price.
 * @param {{items?: Array<{quantity: number, unitPrice?: number, unit_price?: number}>}} bill
 */
export const billTotals = (bill) => {
  const lines = Array.isArray(bill?.items) ? bill.items : [];
  const items = lines.reduce((sum, line) => sum + Math.max(0, Number.parseInt(line.quantity, 10) || 0), 0);
  const total = round2(
    lines.reduce(
      (sum, line) => sum + toNumber(line.quantity) * toNumber(line.unitPrice ?? line.unit_price),
      0,
    ),
  );
  return { lines: lines.length, items, total };
};

/** A bill from the API -> the editor shape (camelCase, numeric fields). */
export const billFromApi = (bill) => ({
  id: bill.id,
  number: bill.bill_number,
  date: bill.bill_date,
  clientName: bill.client_name || "",
  notes: bill.notes || "",
  items: (bill.items || []).map((item) => ({
    productId: item.product_id ?? null,
    name: item.name,
    quantity: Number(item.quantity) || 1,
    unitPrice: toNumber(item.unit_price),
  })),
});

/** The editor shape -> the payload of POST / PUT /api/bills. */
export const billToPayload = (bill) => ({
  bill_date: bill.date || todayISO(),
  client_name: String(bill.clientName || "").trim(),
  notes: String(bill.notes || ""),
  items: (bill.items || []).map((item) => ({
    product_id: item.productId ?? null,
    name: String(item.name || "").trim(),
    quantity: Number.parseInt(item.quantity, 10) || 0,
    unit_price: round2(item.unitPrice),
  })),
});

/** An empty bill for the editor. */
export const emptyBill = () => ({
  id: null,
  number: "",
  date: todayISO(),
  clientName: "",
  notes: "",
  items: [],
});

/** What the user typed (tells whether the editor differs from its saved copy). */
export const billSnapshot = (bill) =>
  JSON.stringify([
    bill.date || "",
    String(bill.clientName || "").trim(),
    String(bill.notes || ""),
    (bill.items || []).map((item) => [
      String(item.productId ?? ""),
      String(item.name ?? ""),
      String(item.quantity ?? ""),
      String(item.unitPrice ?? ""),
    ]),
  ]);
