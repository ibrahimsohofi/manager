// Supplier purchase requests ("Demande d'achat"): Excel export the supplier fills with prices,
// import back to recalculate the totals, and optional creation of the supplier ledger purchase.
// errorHandler.js ignores err.status, so every handler sends its own status / code.
import PurchaseRequest from '../models/PurchaseRequest.js';
import SupplierLedger from '../models/SupplierLedger.js';
import { localToday, round2 } from '../utils/supplierLedger.js';
import {
  buildPurchaseRequestWorkbook,
  readSupplierPrices,
} from '../utils/purchaseRequestExcel.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_LINES = 300;
const MAX_QUANTITY = 100000;

const sendError = (res, error, fallbackMessage, status = 500) => {
  if (status >= 500) console.error(`${fallbackMessage}:`, error);
  res.status(status).json({ success: false, error: status >= 500 ? fallbackMessage : error.message });
};

const cleanPayload = (body = {}) => {
  const rawDate = String(body.request_date ?? '').slice(0, 10);
  const requestDate = DATE_RE.test(rawDate) ? rawDate : localToday();

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length > MAX_LINES) return { error: `Too many lines (max ${MAX_LINES})` };
  const items = [];
  for (const raw of rawItems) {
    const name = String(raw?.name ?? '').trim();
    if (!name) continue;
    const quantity = Number.parseInt(raw?.quantity, 10);
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > MAX_QUANTITY) {
      return { error: `Invalid quantity for "${name}"` };
    }
    const unitPriceRaw = Number.parseFloat(raw?.unit_price ?? raw?.unitPrice ?? 0);
    const unitPrice = Number.isFinite(unitPriceRaw) && unitPriceRaw >= 0 ? unitPriceRaw : 0;
    const productId = Number.parseInt(raw?.product_id ?? raw?.productId, 10);
    items.push({
      product_id: Number.isSafeInteger(productId) && productId > 0 ? productId : null,
      sku: raw?.sku ? String(raw.sku).trim().slice(0, 100) : null,
      name: name.slice(0, 255),
      quantity,
      unit: raw?.unit ? String(raw.unit).trim().slice(0, 50) : null,
      unit_price: unitPrice,
    });
  }
  const supplierId = Number.parseInt(body.supplier_id ?? body.supplierId, 10);
  return {
    data: {
      request_date: requestDate,
      supplier_id: Number.isSafeInteger(supplierId) && supplierId > 0 ? supplierId : null,
      supplier_name: String(body.supplier_name ?? body.supplierName ?? '').trim().slice(0, 255),
      notes: String(body.notes ?? '').slice(0, 2000),
      status: ['draft', 'sent', 'priced', 'cancelled'].includes(body.status) ? body.status : undefined,
      items,
    },
  };
};

const labelsFrom = (body = {}) => {
  const labels = body && typeof body.labels === 'object' ? body.labels : {};
  const safe = (value, fallback) => (typeof value === 'string' && value.trim() ? value : fallback);
  return {
    sheet: safe(labels.sheet, 'Demande d’achat'),
    title: safe(labels.title, 'DEMANDE D’ACHAT'),
    reference: safe(labels.reference, 'Référence'),
    date: safe(labels.date, 'Date'),
    supplier: safe(labels.supplier, 'Fournisseur'),
    fillHint: safe(labels.fillHint, 'Colonne à remplir par le fournisseur'),
    total: safe(labels.total, 'TOTAL GÉNÉRAL'),
    items: safe(labels.items, 'Articles'),
    lines: safe(labels.lines, 'Lignes'),
    notes: safe(labels.notes, 'Notes'),
    header: {
      position: safe(labels.header?.position, 'N°'),
      sku: safe(labels.header?.sku, 'Réf.'),
      name: safe(labels.header?.name, 'Désignation'),
      quantity: safe(labels.header?.quantity, 'Quantité'),
      unit: safe(labels.header?.unit, 'Unité'),
      unitPrice: safe(labels.header?.unitPrice, 'Prix unitaire (MAD)'),
      lineTotal: safe(labels.header?.lineTotal, 'Total (MAD)'),
    },
  };
};

// GET /api/purchase-requests -> { success, requests: [...] }
export const listPurchaseRequests = async (req, res) => {
  try {
    const requests = await PurchaseRequest.list();
    res.json({ success: true, requests });
  } catch (error) {
    sendError(res, error, 'Failed to load purchase requests');
  }
};

// GET /api/purchase-requests/:id -> { success, request: { ...request, items } }
export const getPurchaseRequest = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid request id' });
    }
    const request = await PurchaseRequest.get(id);
    if (!request) return res.status(404).json({ success: false, error: 'Purchase request not found' });
    res.json({ success: true, request });
  } catch (error) {
    sendError(res, error, 'Failed to load the purchase request');
  }
};

// POST /api/purchase-requests -> { success, request }
export const createPurchaseRequest = async (req, res) => {
  try {
    const { data, error } = cleanPayload(req.body);
    if (error) return res.status(400).json({ success: false, error });
    if (!data.items.length) {
      return res.status(400).json({ success: false, error: 'A purchase request needs at least one line' });
    }
    const request = await PurchaseRequest.create(data);
    res.status(201).json({ success: true, request });
  } catch (error) {
    sendError(res, error, 'Failed to save the purchase request');
  }
};

// PUT /api/purchase-requests/:id -> { success, request }
export const updatePurchaseRequest = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid request id' });
    }
    const { data, error } = cleanPayload(req.body);
    if (error) return res.status(400).json({ success: false, error });
    if (!data.items.length) {
      return res.status(400).json({ success: false, error: 'A purchase request needs at least one line' });
    }
    const request = await PurchaseRequest.update(id, data);
    if (!request) return res.status(404).json({ success: false, error: 'Purchase request not found' });
    res.json({ success: true, request });
  } catch (error) {
    sendError(res, error, 'Failed to save the purchase request');
  }
};

// POST /api/purchase-requests/:id/status { status: "sent" } -> { success, request }
export const setPurchaseRequestStatus = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const status = String(req.body?.status || '');
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid request id' });
    }
    if (!['draft', 'sent', 'priced', 'cancelled'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Invalid status' });
    }
    const request = await PurchaseRequest.setStatus(id, status);
    if (!request) return res.status(404).json({ success: false, error: 'Purchase request not found' });
    res.json({ success: true, request });
  } catch (error) {
    sendError(res, error, 'Failed to update the purchase request status');
  }
};

// DELETE /api/purchase-requests/:id -> { success, deleted: true }
export const deletePurchaseRequest = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid request id' });
    }
    const deleted = await PurchaseRequest.delete(id);
    if (!deleted) return res.status(404).json({ success: false, error: 'Purchase request not found' });
    res.json({ success: true, deleted: true });
  } catch (error) {
    sendError(res, error, 'Failed to delete the purchase request');
  }
};

// GET /api/purchase-requests/:id/xlsx -> the Excel workbook (attachment)
export const downloadPurchaseRequestXlsx = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid request id' });
    }
    const request = await PurchaseRequest.get(id);
    if (!request) return res.status(404).json({ success: false, error: 'Purchase request not found' });
    let queryLabels = {};
    try {
      queryLabels = req.query.labels ? JSON.parse(String(req.query.labels)) : {};
    } catch {
      queryLabels = {};
    }
    const buffer = await buildPurchaseRequestWorkbook(request, labelsFrom(queryLabels));
    const filename = `${request.reference}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  } catch (error) {
    sendError(res, error, 'Failed to build the Excel file');
  }
};

// POST /api/purchase-requests/:id/import { fileBase64 } -> { success, request, priced, message? }
// Reads the filled-in workbook, stores the supplier's prices and recalculates every total.
export const importPurchaseRequestXlsx = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid request id' });
    }
    const existing = await PurchaseRequest.get(id);
    if (!existing) return res.status(404).json({ success: false, error: 'Purchase request not found' });

    const base64 = String(req.body?.fileBase64 || '').replace(/^data:[^,]*,/, '');
    if (!base64) return res.status(400).json({ success: false, error: 'No file received' });
    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length) return res.status(400).json({ success: false, error: 'Empty file' });

    const prices = await readSupplierPrices(buffer);
    if (prices.size === 0) {
      return res.status(400).json({
        success: false,
        error: 'No price found in the file: fill the "Prix unitaire" column first',
        code: 'NO_PRICES',
      });
    }
    // Only the lines of this request count (the file may carry extra rows)
    const knownLines = new Set(existing.items.map((item) => Number(item.line_no)));
    const matching = new Map([...prices].filter(([lineNo]) => knownLines.has(lineNo)));
    if (matching.size === 0) {
      return res.status(400).json({
        success: false,
        error: 'No line of this request has a price in the file',
        code: 'NO_PRICES',
      });
    }
    const request = await PurchaseRequest.applyPrices(id, matching);
    res.json({ success: true, request, priced: matching.size });
  } catch (error) {
    sendError(res, error, 'Failed to import the Excel file', 400);
  }
};

// POST /api/purchase-requests/:id/to-ledger -> creates the supplier ledger purchase
// { success, request, entry }
export const purchaseRequestToLedger = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid request id' });
    }
    const request = await PurchaseRequest.get(id);
    if (!request) return res.status(404).json({ success: false, error: 'Purchase request not found' });
    if (!request.supplier_id) {
      return res.status(400).json({ success: false, error: 'The request has no supplier', code: 'NO_SUPPLIER' });
    }
    if (round2(request.total_amount) <= 0) {
      return res.status(400).json({ success: false, error: 'No total yet: import the priced file first', code: 'NO_TOTAL' });
    }
    const entry = await SupplierLedger.create(request.supplier_id, {
      type: 'purchase',
      amount: round2(request.total_amount),
      transaction_date: localToday(),
      due_date: null,
      reference: request.reference,
      payment_method: null,
      description: `Demande d'achat ${request.reference} (${request.lines_count} lignes, ${request.items_count} articles)`,
      notes: request.notes || null,
    });
    const updated = await PurchaseRequest.linkLedgerEntry(id, entry.id);
    res.status(201).json({ success: true, request: updated, entry });
  } catch (error) {
    sendError(res, error, 'Failed to create the supplier purchase');
  }
};
