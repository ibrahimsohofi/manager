// Manual invoices ("Factures") live in localStorage only, like the estimates (devis):
// no server table. The printed / PDF document is the A4 invoice of "Paramètres facture"
// (buildInvoiceHtml in print.js), with the shop details from GET /api/settings/invoice.
//
// Numbers are FAC-<year>-<5 digits> — the same format as the VIP invoices the till issues
// (server/utils/invoice.js formatInvoiceNumber). The server counter does not know about these
// local invoices, so Invoices.jsx checks a candidate number against GET /api/invoices/:number
// before saving it and takes the next one when a VIP invoice already uses it.

export const INVOICES_KEY = "sales_manager_invoices";
const SEQUENCE_DIGITS = 5;

const toNumber = (value) => Number(value) || 0;

export const readInvoices = () => {
  try {
    const data = JSON.parse(localStorage.getItem(INVOICES_KEY) || "[]");
    return Array.isArray(data) ? data.filter((item) => item && typeof item === "object" && item.number) : [];
  } catch {
    return [];
  }
};

export const writeInvoices = (list) => {
  try {
    localStorage.setItem(INVOICES_KEY, JSON.stringify(list));
  } catch {
    // storage full / blocked: the in-memory list still works for this session
  }
};

// Totals of one invoice: `total` is money (sum of the lines), `units` the quantity count
// ("Articles" on the printed invoice), `lines` the number of lines.
export const invoiceTotals = (invoice) => {
  const items = Array.isArray(invoice?.items) ? invoice.items : [];
  return {
    total: items.reduce((sum, item) => sum + toNumber(item.quantity) * toNumber(item.unitPrice), 0),
    units: items.reduce((sum, item) => sum + toNumber(item.quantity), 0),
    lines: items.length,
  };
};

// FAC-<year>-00001 (same as the server: minimum 5 digits, more after 99 999 invoices a year)
export const invoiceNumberFor = (year, sequence) => `FAC-${year}-${String(sequence).padStart(SEQUENCE_DIGITS, "0")}`;

/**
 * Next free number of the year: highest local sequence + 1, skipping any number in `taken`
 * (invoices the server already issued: FAC-2026-00001, ...). Deleting an invoice never hands
 * out a number that is still in use, because the sequence comes from the highest one left.
 */
export const nextInvoiceNumber = (list, year = new Date().getFullYear(), taken = []) => {
  const prefix = `FAC-${year}-`;
  const blocked = new Set(
    (Array.isArray(taken) ? taken : []).map((number) => String(number ?? "").trim().toUpperCase()),
  );
  let sequence =
    list.reduce((max, item) => {
      const number = String(item?.number || "");
      if (!number.startsWith(prefix)) return max;
      const parsed = Number.parseInt(number.slice(prefix.length), 10);
      return Number.isSafeInteger(parsed) && parsed > max ? parsed : max;
    }, 0) + 1;
  while (blocked.has(invoiceNumberFor(year, sequence))) sequence += 1;
  return invoiceNumberFor(year, sequence);
};
