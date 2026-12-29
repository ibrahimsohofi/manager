// "Bon" (bill) documents: logo, date, optional client, product lines, prices, total, and the two
// counters under the table (items = sum of quantities, lines = number of product lines).
// errorHandler.js ignores err.status, so every handler sends its own status / code.
import Bill from '../models/Bill.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_LINES = 300;
const MAX_QUANTITY = 100000;

const sendError = (res, error, fallbackMessage, status = 500) => {
  if (status >= 500) console.error(`${fallbackMessage}:`, error);
  res.status(status).json({ success: false, error: status >= 500 ? fallbackMessage : error.message });
};

/** Validate and clean the body of POST / PUT. Returns { data } or { error }. */
const cleanPayload = (body = {}) => {
  const billDate = String(body.bill_date ?? '').slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const date = DATE_RE.test(billDate) ? billDate : today;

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
    const unitPrice = Number.parseFloat(raw?.unit_price ?? raw?.unitPrice ?? 0);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      return { error: `Invalid price for "${name}"` };
    }
    const productId = Number.parseInt(raw?.product_id ?? raw?.productId, 10);
    items.push({
      product_id: Number.isSafeInteger(productId) && productId > 0 ? productId : null,
      name: name.slice(0, 255),
      quantity,
      unit_price: unitPrice,
    });
  }
  return {
    data: {
      bill_date: date,
      client_name: String(body.client_name ?? body.clientName ?? '').trim().slice(0, 255),
      notes: String(body.notes ?? '').slice(0, 2000),
      items,
    },
  };
};

// GET /api/bills -> { success, bills: [...] }
export const listBills = async (req, res) => {
  try {
    const bills = await Bill.list();
    res.json({ success: true, bills });
  } catch (error) {
    sendError(res, error, 'Failed to load bills');
  }
};

// GET /api/bills/:id -> { success, bill: { ...bill, items: [...] } }
export const getBill = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid bill id' });
    }
    const bill = await Bill.get(id);
    if (!bill) return res.status(404).json({ success: false, error: 'Bill not found' });
    res.json({ success: true, bill });
  } catch (error) {
    sendError(res, error, 'Failed to load the bill');
  }
};

// POST /api/bills -> { success, bill }
export const createBill = async (req, res) => {
  try {
    const { data, error } = cleanPayload(req.body);
    if (error) return res.status(400).json({ success: false, error });
    if (!data.items.length) {
      return res.status(400).json({ success: false, error: 'A bill needs at least one line' });
    }
    const bill = await Bill.create(data);
    res.status(201).json({ success: true, bill });
  } catch (error) {
    sendError(res, error, 'Failed to save the bill');
  }
};

// PUT /api/bills/:id -> { success, bill }
export const updateBill = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid bill id' });
    }
    const { data, error } = cleanPayload(req.body);
    if (error) return res.status(400).json({ success: false, error });
    if (!data.items.length) {
      return res.status(400).json({ success: false, error: 'A bill needs at least one line' });
    }
    const bill = await Bill.update(id, data);
    if (!bill) return res.status(404).json({ success: false, error: 'Bill not found' });
    res.json({ success: true, bill });
  } catch (error) {
    sendError(res, error, 'Failed to save the bill');
  }
};

// DELETE /api/bills/:id -> { success, deleted: true }
export const deleteBill = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid bill id' });
    }
    const deleted = await Bill.delete(id);
    if (!deleted) return res.status(404).json({ success: false, error: 'Bill not found' });
    res.json({ success: true, deleted: true });
  } catch (error) {
    sendError(res, error, 'Failed to delete the bill');
  }
};
