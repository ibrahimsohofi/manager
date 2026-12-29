// Supplier purchase requests ("Demande d'achat"): a list of products to buy with quantities,
// exported as an Excel file the supplier fills with the unit prices, then imported back.
//
// Reference: DA-<year>-00001 from app_counters (row "purchase_request_<year>", locked FOR UPDATE
// until the transaction commits, like the invoices and the bills).
//
// Status: draft -> sent (exported / given to the supplier) -> priced (the filled file was
// imported back: line totals and grand total recalculated from the supplier prices).
import { getDatabase, pool } from '../config/database.js';

const COUNTER_PREFIX = 'purchase_request_';
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const formatReference = (year, sequence) => `DA-${year}-${String(sequence).padStart(5, '0')}`;

const normalizeLine = (row = {}) => {
  const quantity = Math.max(0, Number.parseInt(row.quantity, 10) || 0);
  const unitPrice = Math.max(0, round2(row.unit_price ?? row.unitPrice));
  const productId = Number.parseInt(row.product_id ?? row.productId, 10);
  return {
    productId: Number.isSafeInteger(productId) && productId > 0 ? productId : null,
    sku: row.sku ? String(row.sku).trim().slice(0, 100) : null,
    name: String(row.name ?? '').trim().slice(0, 255),
    quantity,
    unit: row.unit ? String(row.unit).trim().slice(0, 50) : null,
    unitPrice,
    lineTotal: round2(quantity * unitPrice),
  };
};

const summarize = (lines) => ({
  linesCount: lines.length,
  itemsCount: lines.reduce((sum, line) => sum + line.quantity, 0),
  totalAmount: round2(lines.reduce((sum, line) => sum + line.lineTotal, 0)),
});

const mapRequestRow = (row) => ({
  id: row.id,
  reference: row.reference,
  request_date: row.request_date instanceof Date ? row.request_date.toISOString().slice(0, 10) : String(row.request_date).slice(0, 10),
  supplier_id: row.supplier_id,
  supplier_name: row.supplier_name || '',
  notes: row.notes || '',
  status: row.status,
  lines_count: Number(row.lines_count) || 0,
  items_count: Number(row.items_count) || 0,
  total_amount: round2(row.total_amount),
  priced_at: row.priced_at || null,
  ledger_entry_id: row.ledger_entry_id || null,
  created_at: row.created_at,
  updated_at: row.updated_at,
});

const mapItemRow = (row) => ({
  id: row.id,
  request_id: row.request_id,
  line_no: Number(row.line_no) || 0,
  product_id: row.product_id,
  sku: row.sku,
  name: row.name,
  quantity: Number(row.quantity) || 0,
  unit: row.unit,
  unit_price: round2(row.unit_price),
  line_total: round2(row.line_total),
});

class PurchaseRequest {
  static async list() {
    const db = getDatabase();
    const rows = await db.all(
      `SELECT id, reference, request_date, supplier_id, supplier_name, notes, status,
              lines_count, items_count, total_amount, priced_at, ledger_entry_id, created_at, updated_at
       FROM purchase_requests
       ORDER BY request_date DESC, id DESC`
    );
    return rows.map(mapRequestRow);
  }

  static async get(id) {
    const db = getDatabase();
    const row = await db.get('SELECT * FROM purchase_requests WHERE id = ?', [id]);
    if (!row) return null;
    const items = await db.all(
      'SELECT * FROM purchase_request_items WHERE request_id = ? ORDER BY line_no ASC, id ASC',
      [id]
    );
    return { ...mapRequestRow(row), items: items.map(mapItemRow) };
  }

  static async nextReferenceOn(connection, now = new Date()) {
    const year = now.getFullYear();
    const counter = `${COUNTER_PREFIX}${year}`;
    const [locked] = await connection.query('SELECT value FROM app_counters WHERE name = ? FOR UPDATE', [counter]);
    if (locked.length === 0) {
      await connection.query('INSERT IGNORE INTO app_counters (name, value) VALUES (?, 0)', [counter]);
      const [created] = await connection.query('SELECT value FROM app_counters WHERE name = ? FOR UPDATE', [counter]);
      locked[0] = created[0];
    }
    let next = (Number(locked[0]?.value) || 0) + 1;
    for (let attempt = 0; attempt < 1000; attempt++) {
      const [taken] = await connection.query('SELECT id FROM purchase_requests WHERE reference = ? LIMIT 1', [
        formatReference(year, next),
      ]);
      if (taken.length === 0) break;
      next += 1;
    }
    await connection.query('UPDATE app_counters SET value = ? WHERE name = ?', [next, counter]);
    return formatReference(year, next);
  }

  static async insertLines(connection, requestId, lines) {
    if (lines.length === 0) return;
    const placeholders = lines.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
    const values = lines.flatMap((line, index) => [
      requestId,
      index + 1,
      line.productId,
      line.sku,
      line.name,
      line.quantity,
      line.unit,
      line.unitPrice,
      line.lineTotal,
    ]);
    await connection.query(
      `INSERT INTO purchase_request_items
         (request_id, line_no, product_id, sku, name, quantity, unit, unit_price, line_total)
       VALUES ${placeholders}`,
      values
    );
  }

  /** Create a request with its lines: { request_date, supplier_id, supplier_name, notes, items } */
  static async create(data) {
    const lines = (Array.isArray(data.items) ? data.items : [])
      .map(normalizeLine)
      .filter((line) => line.name && line.quantity > 0);
    const summary = summarize(lines);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const reference = await this.nextReferenceOn(connection);
      const [result] = await connection.query(
        `INSERT INTO purchase_requests
           (reference, request_date, supplier_id, supplier_name, notes, status, lines_count, items_count, total_amount)
         VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?)`,
        [
          reference,
          data.request_date,
          data.supplier_id ?? null,
          data.supplier_name ? String(data.supplier_name).trim().slice(0, 255) : null,
          data.notes ? String(data.notes).slice(0, 2000) : null,
          summary.linesCount,
          summary.itemsCount,
          summary.totalAmount,
        ]
      );
      await this.insertLines(connection, result.insertId, lines);
      await connection.commit();
      return this.get(result.insertId);
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
  }

  /** Update the request fields and replace its lines (status back to draft unless already priced). */
  static async update(id, data) {
    const existing = await this.get(id);
    if (!existing) return null;
    const lines = (Array.isArray(data.items) ? data.items : [])
      .map(normalizeLine)
      .filter((line) => line.name && line.quantity > 0);
    const summary = summarize(lines);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const nextStatus = data.status || (existing.status === 'priced' && summary.totalAmount > 0 ? existing.status : 'draft');
      await connection.query(
        `UPDATE purchase_requests
         SET request_date = ?, supplier_id = ?, supplier_name = ?, notes = ?, status = ?,
             lines_count = ?, items_count = ?, total_amount = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          data.request_date ?? existing.request_date,
          data.supplier_id !== undefined ? (data.supplier_id ?? null) : existing.supplier_id,
          data.supplier_name !== undefined
            ? (data.supplier_name ? String(data.supplier_name).trim().slice(0, 255) : null)
            : existing.supplier_name || null,
          data.notes !== undefined ? (data.notes ? String(data.notes).slice(0, 2000) : null) : existing.notes || null,
          nextStatus,
          summary.linesCount,
          summary.itemsCount,
          summary.totalAmount,
          id,
        ]
      );
      if (Array.isArray(data.items)) {
        await connection.query('DELETE FROM purchase_request_items WHERE request_id = ?', [id]);
        await this.insertLines(connection, id, lines);
      }
      await connection.commit();
      return this.get(id);
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
  }

  /** Only the status changes (e.g. "mark as sent"). */
  static async setStatus(id, status) {
    const db = getDatabase();
    const result = await db.run(
      'UPDATE purchase_requests SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [status, id]
    );
    if (!result.changes) return null;
    return this.get(id);
  }

  /**
   * Apply the prices of the file the supplier sent back.
   * @param {number} id
   * @param {Map<number, number>} prices - line number (1-based) -> unit price
   */
  static async applyPrices(id, prices) {
    const existing = await this.get(id);
    if (!existing) return null;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const lines = existing.items.map((item) => {
        const price = prices.get(Number(item.line_no));
        const unitPrice = price !== undefined ? round2(price) : round2(item.unit_price);
        return { ...item, unit_price: unitPrice, line_total: round2(unitPrice * Number(item.quantity)) };
      });
      for (const line of lines) {
        await connection.query(
          'UPDATE purchase_request_items SET unit_price = ?, line_total = ? WHERE id = ?',
          [line.unit_price, line.line_total, line.id]
        );
      }
      const summary = summarize(
        lines.map((line) => ({ quantity: Number(line.quantity) || 0, lineTotal: line.line_total }))
      );
      const nextStatus = summary.totalAmount > 0 ? 'priced' : existing.status;
      await connection.query(
        `UPDATE purchase_requests
         SET lines_count = ?, items_count = ?, total_amount = ?, status = ?,
             priced_at = CASE WHEN ? = 'priced' THEN NOW() ELSE priced_at END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [summary.linesCount, summary.itemsCount, summary.totalAmount, nextStatus, nextStatus, id]
      );
      await connection.commit();
      return this.get(id);
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
  }

  /** Remember which supplier ledger entry (purchase) was created from this request. */
  static async linkLedgerEntry(id, entryId) {
    const db = getDatabase();
    await db.run(
      'UPDATE purchase_requests SET ledger_entry_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [entryId, id]
    );
    return this.get(id);
  }

  static async delete(id) {
    const db = getDatabase();
    const result = await db.run('DELETE FROM purchase_requests WHERE id = ?', [id]);
    return result.changes > 0;
  }
}

export { normalizeLine, summarize, formatReference };
export default PurchaseRequest;
