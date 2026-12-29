// "Bon" (bill) documents, saved in the sales database.
// One `bills` row per document + one `bill_items` row per product line. The two counters shown
// under the table are stored on the bill: items_count = sum of the quantities (10 of A + 5 of B
// -> 15), lines_count = number of product lines (A + B -> 2).
//
// Number: BON-<year>-00001 from app_counters (row "bill_<year>", locked FOR UPDATE until the
// transaction commits, like the invoices), so two tills never get the same one; UNIQUE
// (bill_number) backs it up.
import { getDatabase, pool } from '../config/database.js';

const COUNTER_PREFIX = 'bill_';
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const formatBillNumber = (year, sequence) =>
  `BON-${year}-${String(sequence).padStart(5, '0')}`;

const normalizeLine = (row = {}) => {
  const quantity = Math.max(0, Number.parseInt(row.quantity, 10) || 0);
  const unitPrice = Math.max(0, round2(row.unit_price ?? row.unitPrice));
  return {
    productId: Number.isSafeInteger(Number(row.product_id ?? row.productId)) && Number(row.product_id ?? row.productId) > 0
      ? Number(row.product_id ?? row.productId)
      : null,
    name: String(row.name ?? '').trim(),
    quantity,
    unitPrice,
    lineTotal: round2(quantity * unitPrice),
  };
};

const summarize = (lines) => ({
  linesCount: lines.length,
  itemsCount: lines.reduce((sum, line) => sum + line.quantity, 0),
  totalAmount: round2(lines.reduce((sum, line) => sum + line.lineTotal, 0)),
});

const mapBillRow = (row) => ({
  id: row.id,
  bill_number: row.bill_number,
  bill_date: row.bill_date instanceof Date ? row.bill_date.toISOString().slice(0, 10) : String(row.bill_date).slice(0, 10),
  client_name: row.client_name || '',
  notes: row.notes || '',
  lines_count: Number(row.lines_count) || 0,
  items_count: Number(row.items_count) || 0,
  total_amount: round2(row.total_amount),
  created_at: row.created_at,
  updated_at: row.updated_at,
});

const mapItemRow = (row) => ({
  id: row.id,
  bill_id: row.bill_id,
  line_no: Number(row.line_no) || 0,
  product_id: row.product_id,
  name: row.name,
  quantity: Number(row.quantity) || 0,
  unit_price: round2(row.unit_price),
  line_total: round2(row.line_total),
});

class Bill {
  /** All bills, newest first (no lines: the list only needs the counters and the total). */
  static async list() {
    const db = getDatabase();
    const rows = await db.all(
      `SELECT id, bill_number, bill_date, client_name, notes, lines_count, items_count, total_amount, created_at, updated_at
       FROM bills ORDER BY bill_date DESC, id DESC`
    );
    return rows.map(mapBillRow);
  }

  /** One bill with its lines ordered as on the paper document. */
  static async get(id) {
    const db = getDatabase();
    const row = await db.get('SELECT * FROM bills WHERE id = ?', [id]);
    if (!row) return null;
    const items = await db.all(
      'SELECT * FROM bill_items WHERE bill_id = ? ORDER BY line_no ASC, id ASC',
      [id]
    );
    return { ...mapBillRow(row), items: items.map(mapItemRow) };
  }

  // Next free BON-<year>-NNNNN while holding the counter lock (connection in a transaction).
  static async nextNumberOn(connection, now = new Date()) {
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
      const [taken] = await connection.query('SELECT id FROM bills WHERE bill_number = ? LIMIT 1', [
        formatBillNumber(year, next),
      ]);
      if (taken.length === 0) break;
      next += 1;
    }
    await connection.query('UPDATE app_counters SET value = ? WHERE name = ?', [next, counter]);
    return formatBillNumber(year, next);
  }

  /** Create a bill with its lines. `data` = { bill_date, client_name, notes, items: [...] } */
  static async create(data) {
    const lines = (Array.isArray(data.items) ? data.items : []).map(normalizeLine).filter((line) => line.name && line.quantity > 0);
    const summary = summarize(lines);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const billNumber = data.bill_number || (await this.nextNumberOn(connection));
      const [result] = await connection.query(
        `INSERT INTO bills (bill_number, bill_date, client_name, notes, lines_count, items_count, total_amount)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          billNumber,
          data.bill_date,
          data.client_name ? String(data.client_name).trim().slice(0, 255) : null,
          data.notes ? String(data.notes) : null,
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

  /** Update a bill: its fields and all its lines are replaced. */
  static async update(id, data) {
    const existing = await this.get(id);
    if (!existing) return null;
    const lines = (Array.isArray(data.items) ? data.items : []).map(normalizeLine).filter((line) => line.name && line.quantity > 0);
    const summary = summarize(lines);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query(
        `UPDATE bills SET bill_date = ?, client_name = ?, notes = ?, lines_count = ?, items_count = ?, total_amount = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          data.bill_date ?? existing.bill_date,
          data.client_name !== undefined
            ? (data.client_name ? String(data.client_name).trim().slice(0, 255) : null)
            : existing.client_name || null,
          data.notes !== undefined ? (data.notes ? String(data.notes) : null) : existing.notes || null,
          summary.linesCount,
          summary.itemsCount,
          summary.totalAmount,
          id,
        ]
      );
      if (Array.isArray(data.items)) {
        await connection.query('DELETE FROM bill_items WHERE bill_id = ?', [id]);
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

  static async insertLines(connection, billId, lines) {
    if (lines.length === 0) return;
    const placeholders = lines.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ');
    const values = lines.flatMap((line, index) => [
      billId,
      index + 1,
      line.productId,
      line.name,
      line.quantity,
      line.unitPrice,
      line.lineTotal,
    ]);
    await connection.query(
      `INSERT INTO bill_items (bill_id, line_no, product_id, name, quantity, unit_price, line_total) VALUES ${placeholders}`,
      values
    );
  }

  static async delete(id) {
    const db = getDatabase();
    const result = await db.run('DELETE FROM bills WHERE id = ?', [id]);
    return result.changes > 0;
  }
}

export { normalizeLine, summarize, formatBillNumber };
export default Bill;
