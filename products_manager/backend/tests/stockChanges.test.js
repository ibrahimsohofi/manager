// integration/stockChanges.js: query parsing + movement row mapping for
// GET /api/integration/stock-changes (polled by sales_manager's stock sync).
const assert = require("node:assert/strict");
const {describe, test} = require("node:test");
const {
    DEFAULT_LIMIT,
    MAX_LIMIT,
    DEFAULT_WINDOW_MS,
    parseSince,
    parseLimit,
    toStockChange,
    toStockChanges,
    summarizeChanges
} = require("../integration/stockChanges.js");

const NOW = new Date("2026-12-28T10:00:00.000Z");

describe("parseSince", () => {
    test("missing, empty or unreadable -> 24 hours before now", () => {
        for (const raw of [undefined, null, "", "   ", "not-a-date", 42]) {
            assert.equal(parseSince(raw, NOW).getTime(), NOW.getTime() - DEFAULT_WINDOW_MS);
        }
    });

    test("ISO 8601 with milliseconds (what the sales app sends)", () => {
        assert.equal(parseSince("2026-01-31T19:54:32.000Z", NOW).toISOString(), "2026-01-31T19:54:32.000Z");
    });

    test("MySQL datetime format", () => {
        const parsed = parseSince("2026-01-31 20:00:00", NOW);
        assert.equal(Number.isNaN(parsed.getTime()), false);
        assert.equal(parsed.getFullYear(), 2026);
        assert.equal(parsed.getMonth(), 0);
        assert.equal(parsed.getDate(), 31);
        assert.equal(parsed.getHours(), 20);
    });
});

describe("parseLimit", () => {
    test("default 100 when missing, text, zero or negative", () => {
        for (const raw of [undefined, null, "", "abc", "0", "-5", 0]) {
            assert.equal(parseLimit(raw), DEFAULT_LIMIT);
        }
    });

    test("keeps a valid number, capped at 500", () => {
        assert.equal(parseLimit("25"), 25);
        assert.equal(parseLimit(500), 500);
        assert.equal(parseLimit("9999"), MAX_LIMIT);
    });
});

describe("toStockChange", () => {
    const row = {
        product_id: 1139,
        movement_type: "OUT",
        quantity: 8,
        reason: "Sale",
        reference_number: "SALE-1-1139",
        notes: "Sale of 8 units",
        created_at: new Date("2026-01-31T19:54:32.000Z"),
        name: "ATTACHE CABLE",
        name_fr: null,
        name_ar: null,
        remaining_stock: 2,
        min_stock_level: 2,
        selling_price: "0.30",
        unit: null,
        category_name: "Électricité"
    };

    test("OUT movement: stock went down, previous = current + quantity", () => {
        const change = toStockChange(row);
        assert.equal(change.change, -8);
        assert.equal(change.previous_stock, 10);
        assert.equal(change.current_stock, 2);
        assert.equal(change.movement_type, "OUT");
        assert.equal(change.is_low_stock, true);
        assert.equal(change.is_out_of_stock, false);
        assert.equal(change.product_name, "ATTACHE CABLE");
        assert.equal(change.product_name_fr, "ATTACHE CABLE"); // falls back to the main name
        assert.equal(change.category, "Électricité");
        assert.equal(change.unit, "piece");
        assert.equal(change.timestamp, "2026-01-31T19:54:32.000Z");
        assert.equal(change.reason, "Sale");
        assert.equal(change.reference_number, "SALE-1-1139");
    });

    test("IN movement: stock went up, previous = current - quantity", () => {
        const change = toStockChange({...row, movement_type: "IN", quantity: 5, remaining_stock: 12, min_stock_level: 2});
        assert.equal(change.change, 5);
        assert.equal(change.previous_stock, 7);
        assert.equal(change.is_low_stock, false);
    });

    test("out of stock: previous stock = stock before the sale", () => {
        const change = toStockChange({...row, quantity: 30, remaining_stock: 0, min_stock_level: 2});
        assert.equal(change.current_stock, 0);
        assert.equal(change.previous_stock, 30);
        assert.equal(change.is_out_of_stock, true);
        assert.equal(change.is_low_stock, true);
    });

    test("IN movement larger than the stock today: previous stock clamped at 0", () => {
        // The stock today is global: another product event may have lowered it since
        const change = toStockChange({...row, movement_type: "IN", quantity: 5, remaining_stock: 2, min_stock_level: 1});
        assert.equal(change.previous_stock, 0);
        assert.equal(change.current_stock, 2);
        assert.equal(change.change, 5);
    });

    test("lowercase movement type and unknown category", () => {
        const change = toStockChange({...row, movement_type: "out", category_name: null, name: "TEST", name_fr: "TEST FR", name_ar: "اختبار"});
        assert.equal(change.movement_type, "OUT");
        assert.equal(change.change, -8);
        assert.equal(change.category, "General");
        assert.equal(change.product_name_fr, "TEST FR");
        assert.equal(change.product_name_ar, "اختبار");
    });
});

describe("toStockChanges", () => {
    test("rows come newest first and are returned oldest first", () => {
        const rows = [
            {product_id: 3, movement_type: "OUT", quantity: 1, remaining_stock: 9, name: "C", created_at: "2026-01-31T20:00:58.000Z"},
            {product_id: 2, movement_type: "OUT", quantity: 2, remaining_stock: 5, name: "B", created_at: "2026-01-31T20:00:30.000Z"},
            {product_id: 1, movement_type: "IN", quantity: 4, remaining_stock: 7, name: "A", created_at: "2026-01-31T19:00:00.000Z"}
        ];
        const changes = toStockChanges(rows);
        assert.deepEqual(changes.map((change) => change.product_id), [1, 2, 3]);
        // the caller's array is left untouched
        assert.equal(rows[0].product_id, 3);
    });

    test("no rows -> no changes", () => {
        assert.deepEqual(toStockChanges([]), []);
        assert.deepEqual(toStockChanges(), []);
    });
});

describe("summarizeChanges", () => {
    test("counts stock in / out and low / out of stock", () => {
        const changes = [
            {change: -8, is_low_stock: true, is_out_of_stock: false},
            {change: -2, is_low_stock: true, is_out_of_stock: true},
            {change: 5, is_low_stock: false, is_out_of_stock: false}
        ];
        assert.deepEqual(summarizeChanges(changes), {
            stock_in: 1,
            stock_out: 2,
            low_stock: 2,
            out_of_stock: 1
        });
    });

    test("empty list", () => {
        assert.deepEqual(summarizeChanges([]), {stock_in: 0, stock_out: 0, low_stock: 0, out_of_stock: 0});
    });
});
