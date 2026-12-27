// Estimates (devis) live in localStorage only (no server table yet).
// Shared by Estimates.jsx (editor + saved list) and QrSale.jsx ("convert to sale").

export const ESTIMATES_KEY = "sales_manager_estimates";
// Estimate whose lines were sent to the till; QrSale marks it as sold when that cart is checked out.
export const ESTIMATE_LINK_KEY = "salesManager.qrEstimate";

const toNumber = (value) => Number(value) || 0;

export const readEstimates = () => {
  try {
    const data = JSON.parse(localStorage.getItem(ESTIMATES_KEY) || "[]");
    return Array.isArray(data) ? data.filter((item) => item && typeof item === "object" && item.number) : [];
  } catch {
    return [];
  }
};

export const writeEstimates = (list) => {
  try {
    localStorage.setItem(ESTIMATES_KEY, JSON.stringify(list));
  } catch {
    // storage full / blocked: the in-memory list still works for this session
  }
};

// Total = sum of the lines (no discount, no VAT on estimates).
// Old saved estimates may still carry `discount` / `tax` fields: they are ignored.
export const estimateTotals = (estimate) => {
  const items = Array.isArray(estimate?.items) ? estimate.items : [];
  const total = items.reduce((sum, item) => sum + toNumber(item.quantity) * toNumber(item.unitPrice), 0);
  return { total };
};

// DEV-<year>-<5 digits>. Highest existing sequence + 1, so deleting an estimate never
// hands out a number that is still in use (saving would overwrite that estimate).
export const nextEstimateNumber = (list, year = new Date().getFullYear()) => {
  const prefix = `DEV-${year}-`;
  const highest = list.reduce((max, item) => {
    const number = String(item?.number || "");
    if (!number.startsWith(prefix)) return max;
    const sequence = Number.parseInt(number.slice(prefix.length), 10);
    return Number.isSafeInteger(sequence) && sequence > max ? sequence : max;
  }, 0);
  return `${prefix}${String(highest + 1).padStart(5, "0")}`;
};

export const readEstimateLink = () => {
  try {
    const data = JSON.parse(localStorage.getItem(ESTIMATE_LINK_KEY) || "null");
    return data?.number ? { number: String(data.number) } : null;
  } catch {
    return null;
  }
};

export const writeEstimateLink = (number) => {
  try {
    localStorage.setItem(ESTIMATE_LINK_KEY, JSON.stringify({ number, at: new Date().toISOString() }));
  } catch {
    // ignore: the sale still works, the estimate just won't be marked as sold
  }
};

export const clearEstimateLink = () => {
  try {
    localStorage.removeItem(ESTIMATE_LINK_KEY);
  } catch {
    // ignore
  }
};

// ---------------------------------------------------------------------------------------------
// Estimate templates (NF-05): reusable line items for common jobs, in their own localStorage key.
// A template keeps only lines (product id, name, quantity, unit price): no client, dates, notes or
// number. Every write re-reads storage first, so a template saved in another tab is never lost.
export const TEMPLATES_KEY = "sales_manager_estimate_templates";
export const TEMPLATE_NAME_MAX = 60;

export const cleanTemplateName = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TEMPLATE_NAME_MAX);
const nameKey = (value) => cleanTemplateName(value).toLocaleLowerCase();

// One stored line: positive quantity, non-negative price, product id kept as it is.
const cleanLine = (item) => {
  const quantity = toNumber(item?.quantity);
  const unitPrice = toNumber(item?.unitPrice);
  return {
    productId: item?.productId ?? null,
    name: String(item?.name ?? ""),
    quantity: quantity > 0 ? quantity : 1,
    unitPrice: unitPrice >= 0 ? unitPrice : 0,
  };
};

const cleanTemplate = (item) => {
  if (!item || typeof item !== "object" || !item.id) return null;
  const name = cleanTemplateName(item.name);
  const items = Array.isArray(item.items)
    ? item.items.filter((line) => line && typeof line === "object").map(cleanLine)
    : [];
  if (!name || !items.length) return null;
  const createdAt = String(item.createdAt || "");
  return { id: String(item.id), name, createdAt, updatedAt: String(item.updatedAt || createdAt), items };
};

const newTemplateId = () => `tpl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const readTemplates = () => {
  try {
    const data = JSON.parse(localStorage.getItem(TEMPLATES_KEY) || "[]");
    return Array.isArray(data) ? data.map(cleanTemplate).filter(Boolean) : [];
  } catch {
    return [];
  }
};

const writeTemplates = (list) => {
  try {
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list));
  } catch {
    // storage full / blocked: the in-memory list still works for this session
  }
  return list;
};

/** Template with the same name (case and spaces ignored), other than `exceptId`. */
export const findTemplateByName = (list, name, exceptId = null) => {
  const key = nameKey(name);
  if (!key) return null;
  return list.find((item) => item.id !== exceptId && nameKey(item.name) === key) ?? null;
};

/** Save estimate lines under a name. An existing template with that name gets the new lines. */
export const saveTemplate = (name, items) => {
  const list = readTemplates();
  const now = new Date().toISOString();
  const lines = (Array.isArray(items) ? items : []).map(cleanLine);
  const existing = findTemplateByName(list, name);
  const template = existing
    ? { ...existing, name: cleanTemplateName(name), items: lines, updatedAt: now }
    : { id: newTemplateId(), name: cleanTemplateName(name), createdAt: now, updatedAt: now, items: lines };
  return {
    list: writeTemplates([template, ...list.filter((item) => item.id !== template.id)]),
    template,
    replaced: Boolean(existing),
  };
};

export const renameTemplate = (id, name) => {
  const now = new Date().toISOString();
  return writeTemplates(
    readTemplates().map((item) => (item.id === id ? { ...item, name: cleanTemplateName(name), updatedAt: now } : item)),
  );
};

export const deleteTemplate = (id) => writeTemplates(readTemplates().filter((item) => item.id !== id));

/** Lines for an estimate: fresh copies, so editing the estimate never changes the saved template. */
export const linesFromTemplate = (template) =>
  (Array.isArray(template?.items) ? template.items : []).map((item) => cleanLine(item));

// Called by the till after a successful checkout of a cart that came from an estimate.
export const markEstimateConverted = (number, ticketNumber) => {
  const list = readEstimates();
  if (!list.some((item) => item.number === number)) return;
  writeEstimates(
    list.map((item) =>
      item.number === number
        ? { ...item, convertedAt: new Date().toISOString(), ticketNumber: ticketNumber ? String(ticketNumber) : "" }
        : item,
    ),
  );
};
