// Pure helpers for GET /api/integration/stock-changes (no database access, so they can be
// tested without MySQL). The route in server.js runs the query and maps its rows with these.
//
// Contract (sales_manager/src/services/stockSyncService.js, fetchStockChanges):
//   GET /api/integration/stock-changes?since=<ISO>&limit=<n>  ->  { success, changes: [...] }
// Each change is one stock movement (till sale, integration stock update, manual adjustment)
// joined with the product's stock today.

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
// No `since` (first sync) or an unreadable one: the last 24 hours
const DEFAULT_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * `since` query value: ISO 8601 ("2026-01-31T20:00:00.000Z") or a MySQL datetime
 * ("2026-01-31 20:00:00"). Anything missing or unreadable falls back to `now` minus 24 hours.
 */
const parseSince = (value, now = new Date()) => {
    if (typeof value === "string" && value.trim()) {
        const parsed = new Date(value);
        if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return new Date(now.getTime() - DEFAULT_WINDOW_MS);
};

/** `limit` query value: 1..500, default 100 (0, negative, text -> default). */
const parseLimit = (value) => {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
    return Math.min(MAX_LIMIT, parsed);
};

/** One movement row (joined with its product) -> API change object. */
const toStockChange = (row) => {
    const movementType = String(row.movement_type || "").toUpperCase();
    const quantity = Number(row.quantity) || 0;
    // OUT takes stock away; IN and ADJUSTMENT carry a (signed) positive move
    const delta = movementType === "OUT" ? -quantity : quantity;
    const currentStock = Number(row.remaining_stock) || 0;
    const minStockLevel = Number(row.min_stock_level) || 0;

    return {
        product_id: row.product_id,
        product_name: row.name,
        product_name_fr: row.name_fr || row.name,
        product_name_ar: row.name_ar || row.name,
        category: row.category_name || "General",
        movement_type: movementType,
        quantity,
        previous_stock: Math.max(0, currentStock - delta),
        current_stock: currentStock,
        change: delta,
        min_stock_level: minStockLevel,
        selling_price: row.selling_price,
        unit: row.unit || "piece",
        is_low_stock: currentStock <= minStockLevel,
        is_out_of_stock: currentStock === 0,
        reason: row.reason || null,
        reference_number: row.reference_number || null,
        notes: row.notes || null,
        timestamp: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at
    };
};

/**
 * Rows come newest first (ORDER BY created_at DESC ... LIMIT n, so a busy day keeps its latest
 * changes). The API lists them oldest first, the order they happened.
 */
const toStockChanges = (rows = []) => [...rows].reverse().map(toStockChange);

/** Counts shown next to the sales dashboard integration widget. */
const summarizeChanges = (changes = []) => ({
    stock_in: changes.filter(change => change.change > 0).length,
    stock_out: changes.filter(change => change.change < 0).length,
    low_stock: changes.filter(change => change.is_low_stock).length,
    out_of_stock: changes.filter(change => change.is_out_of_stock).length
});

module.exports = {
    DEFAULT_LIMIT,
    MAX_LIMIT,
    DEFAULT_WINDOW_MS,
    parseSince,
    parseLimit,
    toStockChange,
    toStockChanges,
    summarizeChanges
};
