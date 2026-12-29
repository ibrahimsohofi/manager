const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const multer = require("multer");
const {v4: uuidv4} = require("uuid");
const path = require("path");
const fs = require("fs").promises;
const mysql = require("mysql2/promise");
// Atomic + idempotent multi-line checkout (POST /api/integration/sale/batch), shared with the sales_manager mirror
const {createSaleBatchHandler, ensureIntegrationTables} = require("./integration/saleBatch");
// Row mapping / query parsing for GET /api/integration/stock-changes (pure, unit-tested)
const {parseSince, parseLimit, toStockChanges, summarizeChanges} = require("./integration/stockChanges");
// Admin session shared with sales_manager / finance_manager / launcher (see shared/auth/index.cjs)
const {createAuth, mountAuth} = require("../../shared/auth/index.cjs");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());
app.use("/uploads", express.static("uploads"));

// MySQL setup
let pool;
let useDatabase = false;

// Initialize MySQL connection pool
try {
    pool = mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'products_manager',
        port: process.env.DB_PORT || 3306,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0
    });
    console.log('MySQL connection pool created');
    useDatabase = true;
} catch (error) {
    console.error("Failed to create MySQL connection pool:", error);
    useDatabase = false;
}



// Initialize database tables
const initializeDatabase = async () => {
    try { // Create suppliers table (from sales system)
        await pool.execute(`
      CREATE TABLE IF NOT EXISTS suppliers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        contact_person VARCHAR(255),
        email VARCHAR(255),
        phone VARCHAR(50),
        address TEXT,
        city VARCHAR(100),
        postal_code VARCHAR(20),
        payment_terms VARCHAR(100) DEFAULT 'Net 30',
        notes TEXT,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_suppliers_name (name)
      ) ENGINE=InnoDB CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

        // Create customers table (from sales system)
        await pool.execute(`
      CREATE TABLE IF NOT EXISTS customers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) UNIQUE,
        phone VARCHAR(50),
        address TEXT,
        city VARCHAR(100),
        postal_code VARCHAR(20),
        customer_type ENUM('retail', 'wholesale', 'commercial') DEFAULT 'retail',
        credit_limit DECIMAL(12,2) DEFAULT 0,
        notes TEXT,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_customers_name (name),
        INDEX idx_customers_email (email)
      ) ENGINE=InnoDB CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

        // Create categories table (enhanced for multi-language)
        await pool.execute(`
      CREATE TABLE IF NOT EXISTS categories (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL UNIQUE,
        name_ar VARCHAR(255),
        name_fr VARCHAR(255),
        description TEXT,
        description_ar TEXT,
        description_fr TEXT,
        icon VARCHAR(50),
        color VARCHAR(7) DEFAULT '#0f766e',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_category_name (name)
      ) ENGINE=InnoDB CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

        // Create unified products table (combines both systems)
        await pool.execute(`
      CREATE TABLE IF NOT EXISTS products (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        name_ar VARCHAR(255),
        name_fr VARCHAR(255),
        description TEXT,
        description_ar TEXT,
        description_fr TEXT,
        sku VARCHAR(100) UNIQUE,
        barcode VARCHAR(100) UNIQUE,
        category VARCHAR(100) NOT NULL,
        category_id INT,
        price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        cost DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        purchase_price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        selling_price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        stock_quantity INT DEFAULT 0,
        remaining_stock INT DEFAULT 0,
        min_stock_level INT DEFAULT 10,
        max_stock_level INT DEFAULT 1000,
        unit VARCHAR(50) DEFAULT 'unité',
        brand VARCHAR(100),
        supplier_id INT,
        location VARCHAR(255),
        weight DECIMAL(8,2),
        dimensions VARCHAR(100),
        image_url VARCHAR(500),
        warranty_months INT DEFAULT 0,
        is_active BOOLEAN DEFAULT 1,
        is_featured BOOLEAN DEFAULT 0,
        tags TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
        FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL,
        INDEX idx_product_name (name),
        INDEX idx_product_category (category),
        INDEX idx_product_category_id (category_id),
        INDEX idx_product_sku (sku),
        INDEX idx_product_barcode (barcode),
        INDEX idx_stock_level (remaining_stock, min_stock_level),
        INDEX idx_stock_quantity (stock_quantity),
        FULLTEXT KEY idx_search_fulltext (name, description)
      ) ENGINE=InnoDB CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

        // NOTE: Sales table is managed by products_manager system
        // ProductsManager only manages products, categories, and inventory
        // Sales are recorded by procuvs_manager and inventory is updated via API calls

        // Create enhanced stock_movements table
        await pool.execute(`
      CREATE TABLE IF NOT EXISTS stock_movements (
        id INT AUTO_INCREMENT PRIMARY KEY,
        product_id INT NOT NULL,
        movement_type ENUM('in', 'out', 'adjustment', 'IN', 'OUT', 'ADJUSTMENT') NOT NULL,
        quantity INT NOT NULL,
        reason VARCHAR(255),
        reference_type VARCHAR(50),
        reference_id INT,
        reference_number VARCHAR(100),
        notes TEXT,
        created_by VARCHAR(100) DEFAULT 'system',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        INDEX idx_product_movement (product_id),
        INDEX idx_movement_type (movement_type),
        INDEX idx_movement_date (created_at)
      ) ENGINE=InnoDB CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

        // Create users table for authentication
        await pool.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(100) UNIQUE NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        first_name VARCHAR(100),
        last_name VARCHAR(100),
        role ENUM('admin', 'manager', 'employee') DEFAULT 'employee',
        is_active BOOLEAN DEFAULT TRUE,
        last_login TIMESTAMP NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_users_username (username),
        INDEX idx_users_email (email)
      ) ENGINE=InnoDB CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

        // Create price_history table to track price changes
        await pool.execute(`
      CREATE TABLE IF NOT EXISTS price_history (
        id INT AUTO_INCREMENT PRIMARY KEY,
        product_id INT NOT NULL,
        price_type ENUM('selling', 'purchase') NOT NULL,
        old_price DECIMAL(10,2) NOT NULL,
        new_price DECIMAL(10,2) NOT NULL,
        price_difference DECIMAL(10,2) AS (new_price - old_price) STORED,
        percentage_change DECIMAL(10,2) AS (
          CASE WHEN old_price > 0 THEN ROUND((new_price - old_price) / old_price * 100, 2) ELSE 0 END
        ) STORED,
        changed_by VARCHAR(100) DEFAULT 'system',
        notes TEXT,
        changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        INDEX idx_price_history_product (product_id),
        INDEX idx_price_history_type (price_type),
        INDEX idx_price_history_date (changed_at)
      ) ENGINE=InnoDB CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);


        // Supplier link of the products (non-blocking)
        try {
            await ensureProductSupplierLink();
        } catch (supplierLinkError) {
            console.error('Supplier link setup failed:', supplierLinkError.message);
        }

        // Recently viewed products of the dashboard (non-blocking)
        try {
            await ensureRecentlyViewedTable();
        } catch (recentError) {
            console.error('Recently viewed setup failed:', recentError.message);
        }

        // Purchase spending log (non-blocking: a failure here must not stop the API)
        try {
            await ensurePurchaseTracking();
        } catch (purchaseError) {
            console.error('Purchase tracking setup failed:', purchaseError.message);
        }

        // Idempotency log of the batch checkout (non-blocking: requests without a key still work)
        try {
            await ensureIntegrationTables(pool);
        } catch (integrationError) {
            console.error('integration_requests setup failed:', integrationError.message);
        }

        console.log('Database initialized successfully');
    } catch (error) {
        console.error('Error initializing database:', error);
        throw error;
    }
};

// =============================================================================
// SUPPLIER LINK OF A PRODUCT
// A product added from the sales_manager supplier page (POST /api/products with supplier_id)
// keeps the supplier of the sales database: `products.supplier` holds the name (shown everywhere),
// `products.supplier_id` the id of that supplier so a supplier can list its own products
// (GET /api/products?supplierId=<id>). Added once, never throws (the API still starts without it).
const ensureProductSupplierLink = async () => {
    try {
        const [columns] = await pool.execute(
            `SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'supplier_id'`
        );
        if (Number(columns[0]?.n) === 0) {
            await pool.execute("ALTER TABLE products ADD COLUMN supplier_id INT NULL AFTER supplier");
            console.log('products.supplier_id column added');
        }
        const [indexes] = await pool.execute(
            `SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND INDEX_NAME = 'idx_products_supplier_id'`
        );
        if (Number(indexes[0]?.n) === 0) {
            await pool.execute("CREATE INDEX idx_products_supplier_id ON products (supplier_id)");
        }
    } catch (error) {
        console.error('products.supplier_id setup failed:', error.message);
    }
};

// =============================================================================
// RECENTLY VIEWED PRODUCTS (dashboard "Récemment consultés")
// One row per product (the last time its page was opened), stored in the database so the list
// is the same on every device of the shop. The list expires every week on Monday 00:00:01
// (local time of the server): rows older than the start of the current week are deleted
// whenever the list is read or written.
// =============================================================================
const ensureRecentlyViewedTable = async () => {
    try {
        await pool.execute(`
      CREATE TABLE IF NOT EXISTS recently_viewed (
        product_id INT NOT NULL PRIMARY KEY,
        viewed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        view_count INT NOT NULL DEFAULT 1,
        CONSTRAINT fk_recently_viewed_product FOREIGN KEY (product_id)
          REFERENCES products(id) ON DELETE CASCADE,
        INDEX idx_recently_viewed_at (viewed_at)
      ) ENGINE=InnoDB CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    } catch (error) {
        console.error('recently_viewed table setup failed:', error.message);
    }
};

// Start of the current week: the most recent Monday at 00:00:01 (local time) — Monday 12:00:01 AM,
// one second after midnight. A list entry viewed before this instant is expired.
// Change hour/minute/second here (and RECENT_WEEK_RESET in src/lib/recentlyViewed.ts) to move the reset.
const RECENT_WEEK_RESET = {weekday: 1, hour: 0, minute: 0, second: 1}; // Monday 00:00:01 (12:00:01 AM)
const weekStart = (now = new Date()) => {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(),
        RECENT_WEEK_RESET.hour, RECENT_WEEK_RESET.minute, RECENT_WEEK_RESET.second, 0);
    const daysSinceMonday = (now.getDay() - RECENT_WEEK_RESET.weekday + 7) % 7;
    start.setDate(start.getDate() - daysSinceMonday);
    // On Monday before 00:00:01 (i.e. Sunday night technically impossible) the start jumps back a week
    if (start.getTime() > now.getTime()) start.setDate(start.getDate() - 7);
    return start;
};
const toSqlDateTime = (date) => {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
        + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

// Delete the entries of the previous weeks, then return the current-week list
const purgeExpiredRecentlyViewed = async () => {
    const result = await dbQuery.execute("DELETE FROM recently_viewed WHERE viewed_at < ?", [toSqlDateTime(weekStart())]);
    return result?.changes || 0;
};

const recentlyViewedRows = async () => {
    const rows = await dbQuery.execute(`
      SELECT r.product_id, r.viewed_at, r.view_count,
             p.name, p.sku, p.barcode, p.image_url, p.remaining_stock, p.min_stock_level,
             c.name AS category_name
      FROM recently_viewed r
      JOIN products p ON p.id = r.product_id
      LEFT JOIN categories c ON c.id = p.category_id
      ORDER BY r.viewed_at DESC, r.product_id DESC
    `);
    const list = Array.isArray(rows) ? rows : [];
    return {
        items: list.map((row) => ({
            id: Number(row.product_id),
            name: row.name,
            sku: row.sku,
            barcode: row.barcode,
            categoryName: row.category_name,
            imageUrl: row.image_url,
            remainingStock: Number(row.remaining_stock) || 0,
            minStockLevel: Number(row.min_stock_level) || 0,
            viewedAt: new Date(row.viewed_at).toISOString(),
        })),
        weekStart: weekStart().toISOString(),
        weekReset: RECENT_WEEK_RESET,
    };
};

// =============================================================================
// PURCHASE SPENDING TRACKING
// One row each time stock is bought: a product created with stock, or an edit
// that increases remaining_stock. total_cost is frozen when the row is written,
// so later sales (remaining_stock going down) or purchase price edits never
// change what was already spent. No FK to products on purpose: deleting a
// product must not erase money that was really spent.
// =============================================================================
const roundMoney = (value) => Math.round((Number(value) || 0) * 100) / 100;
// Cost of one unit sold, sent back to sales_manager so each sale line keeps the purchase price
// of the day it was sold (FINANCE_PLAN.md §5.3). 0 is the column default ("not entered"), so it
// is sent as null (unknown cost) rather than as a free item.
const unitCostOf = (purchasePrice) => {
    const cost = Number(purchasePrice);
    return Number.isFinite(cost) && cost > 0 ? roundMoney(cost) : null;
};
const ensurePurchaseTracking = async () => {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS stock_purchases (
        id INT AUTO_INCREMENT PRIMARY KEY,
        product_id INT NULL,
        product_name VARCHAR(255),
        quantity INT NOT NULL,
        unit_cost DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        total_cost DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        source VARCHAR(20) NOT NULL DEFAULT 'restock',
        purchased_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_stock_purchases_date (purchased_at),
        INDEX idx_stock_purchases_product (product_id)
      ) ENGINE=InnoDB CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // First run only (empty log): record the stock that already exists as an
    // "opening" purchase (purchase_price x remaining_stock) dated on the day the
    // product was created, so the spending report does not start at zero.
    const [countRows] = await pool.execute("SELECT COUNT(*) AS total FROM stock_purchases");
    if (Number(countRows[0].total) === 0) {
        const [result] = await pool.execute(`
          INSERT INTO stock_purchases (product_id, product_name, quantity, unit_cost, total_cost, source, purchased_at)
          SELECT id, name, remaining_stock, purchase_price, ROUND(purchase_price * remaining_stock, 2), 'opening', COALESCE(created_at, NOW())
          FROM products
          WHERE remaining_stock > 0
        `);
        console.log(`Purchase tracking: opening stock recorded for ${result.affectedRows} products`);
    }
};

// Never throws: saving a product must still work if the log insert fails.
const recordStockPurchase = async ({productId, productName, quantity, unitCost, source}) => {
    const qty = Number.parseInt(quantity, 10);
    if (!Number.isSafeInteger(qty) || qty <= 0) return;
    const cost = roundMoney(unitCost);
    try {
        await pool.execute(
            `INSERT INTO stock_purchases (product_id, product_name, quantity, unit_cost, total_cost, source)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [productId ?? null, productName || null, qty, cost, roundMoney(cost * qty), source]
        );
    } catch (error) {
        console.error("Failed to record stock purchase:", error.message);
    }
};

// Database operations helper
const dbQuery = {
    async execute(query, params = []) {
        try {
            const [rows, fields] = await pool.execute(query, params);

            // For INSERT queries, return insertId and affectedRows
            if (query.trim().toUpperCase().startsWith('INSERT')) {
                return {insertId: rows.insertId, changes: rows.affectedRows};
            }

            // For UPDATE/DELETE queries, return changes/affectedRows
            if (query.trim().toUpperCase().startsWith('UPDATE') || query.trim().toUpperCase().startsWith('DELETE')) {
                return {changes: rows.affectedRows};
            }

            // For SELECT queries, return the rows
            return rows;
        } catch (error) {
            console.error("Database query error:", error);
            throw error;
        }
    }
};

// ---------------------------------------------------------------- admin session --
// One cookie for the whole suite (`sohofi_session`), account rows in bricojamal.users
// (AUTH_DB_NAME overrides the database). Mounted here so the UI can call /api/auth/* on its
// own origin: Vite proxies /api to this API.
const authUsersTable = `${(process.env.AUTH_DB_NAME || "bricojamal").replace(/[^A-Za-z0-9_]/g, "")}.users`;
const auth = createAuth({
    query: (sql, params = []) => pool.execute(sql, params),
    usersTable: authUsersTable,
    secret: process.env.AUTH_SECRET,
    log: (message) => console.log(message),
});
mountAuth(app, {auth});

// Sanitise the values sent by the inventory form (strings, empty inputs): optional text
// columns must become NULL instead of '' and numbers must fall back to a safe default.
const cleanText = (value) => {
    if (value === undefined || value === null) return null;
    const trimmed = String(value).trim();
    return trimmed === "" ? null : trimmed;
};
const cleanInt = (value, fallback = null) => {
    const parsed = Number.parseInt(value, 10);
    return Number.isSafeInteger(parsed) ? parsed : fallback;
};
const cleanNumber = (value, fallback = 0) => {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

// Ensure uploads directory exists
async function ensureUploadsDir() {
    try {
        await fs.access("uploads");
    } catch {
        await fs.mkdir("uploads", {recursive: true});
    }}

// File upload configuration
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, `../public/uploads/`);
    },
    filename: (req, file, cb) => {
        const uniqueName = uuidv4() + path.extname(file.originalname);
        cb(null, uniqueName);
    }
});

const upload = multer({
    storage,
    limits: {
        fileSize: parseInt(process.env.MAX_FILE_SIZE) || 5000000, // 5MB default
    },
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith("image/")) {
            cb(null, true);
        } else {
            cb(new Error("Only image files are allowed!"), false);
        }
    }
});

// API Routes

// =============================================================================
// RECENTLY VIEWED PRODUCTS API
// GET    /api/recently-viewed          -> { success, items, weekStart, weekReset }
// POST   /api/recently-viewed          -> body { productId } : records a view (upsert)
// DELETE /api/recently-viewed/:id      -> removes one product from the list
// DELETE /api/recently-viewed          -> clears the list
// The list is stored in the database and expires every Monday at 00:00:01.
// =============================================================================
app.get("/api/recently-viewed", async (req, res) => {
    try {
        await purgeExpiredRecentlyViewed();
        const data = await recentlyViewedRows();
        res.json({success: true, ...data});
    } catch (error) {
        console.error("Error fetching recently viewed:", error);
        res.status(500).json({success: false, error: error.message});
    }
});

app.post("/api/recently-viewed", async (req, res) => {
    try {
        const productId = cleanInt(req.body?.productId ?? req.body?.id);
        if (productId === null || productId <= 0) {
            return res.status(400).json({success: false, error: "productId is required"});
        }
        const rows = await dbQuery.execute("SELECT id FROM products WHERE id = ?", [productId]);
        if (!Array.isArray(rows) || rows.length === 0) {
            return res.status(404).json({success: false, error: "Product not found"});
        }
        await purgeExpiredRecentlyViewed();
        await dbQuery.execute(`
          INSERT INTO recently_viewed (product_id, viewed_at, view_count)
          VALUES (?, NOW(), 1)
          ON DUPLICATE KEY UPDATE viewed_at = NOW(), view_count = view_count + 1
        `, [productId]);
        const data = await recentlyViewedRows();
        res.json({success: true, ...data});
    } catch (error) {
        console.error("Error recording a product view:", error);
        res.status(500).json({success: false, error: error.message});
    }
});

app.delete("/api/recently-viewed/:productId", async (req, res) => {
    try {
        const productId = cleanInt(req.params.productId);
        if (productId === null) {
            return res.status(400).json({success: false, error: "Invalid product id"});
        }
        await dbQuery.execute("DELETE FROM recently_viewed WHERE product_id = ?", [productId]);
        const data = await recentlyViewedRows();
        res.json({success: true, ...data});
    } catch (error) {
        console.error("Error removing a recently viewed product:", error);
        res.status(500).json({success: false, error: error.message});
    }
});

app.delete("/api/recently-viewed", async (req, res) => {
    try {
        await dbQuery.execute("DELETE FROM recently_viewed");
        const data = await recentlyViewedRows();
        res.json({success: true, ...data});
    } catch (error) {
        console.error("Error clearing recently viewed:", error);
        res.status(500).json({success: false, error: error.message});
    }
});

// Get all categories
app.get("/api/categories", async (req, res) => {
    try {
        const rows = await dbQuery.execute("SELECT * FROM categories ORDER BY name");
        res.json({success: true, categories: rows});
    } catch (error) {
        res.status(500).json({success: false, error: error.message});
    }
});

// Get single product by ID
app.get("/api/products/:id", async (req, res) => {
    try {
        const {id} = req.params;
        const productId = parseInt(id);

        if (isNaN(productId)) {
            return res.status(400).json({success: false, error: "Invalid product ID"});
        }

        const rows = await dbQuery.execute(`
      SELECT p.*, c.name as category_name
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      WHERE p.id = ?
    `, [productId]);

        if (rows.length === 0) {
            return res.status(404).json({success: false, error: "Product not found"});
        }

        // Get the last price changes for this product
        const priceChanges = await dbQuery.execute(`
            SELECT price_type, old_price, new_price, changed_at
            FROM price_history
            WHERE product_id = ?
            ORDER BY changed_at DESC
            LIMIT 2
        `, [productId]);

        const product = rows[0];

        // Find the most recent selling and purchase price changes
        const lastSellingChange = priceChanges.find(p => p.price_type === 'selling');
        const lastPurchaseChange = priceChanges.find(p => p.price_type === 'purchase');

        // Add price change info to product
        if (lastSellingChange) {
            product.last_selling_price = parseFloat(lastSellingChange.old_price);
            product.last_price_change_date = lastSellingChange.changed_at;
            // Consider "recently" as within the last 7 days
            const changeDate = new Date(lastSellingChange.changed_at);
            const sevenDaysAgo = new Date();
            sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
            product.price_changed_recently = changeDate > sevenDaysAgo;
        }
        if (lastPurchaseChange) {
            product.last_purchase_price = parseFloat(lastPurchaseChange.old_price);
        }

        res.json({success: true, product});
    } catch (error) {
        console.error("Error fetching product:", error);
        res.status(500).json({success: false, error: error.message});
    }
});

// Get all products with optional filtering and pagination
app.get("/api/products", async (req, res) => {
    try {
        const {
            search = "",
            category = "all",
            page = "1",
            limit = "50",
            sortBy = "created_at",
            sortOrder = "DESC",
            stockStatus = "all",
            supplierId,
            supplier_id
        } = req.query;
        // Supplier filter: id of the supplier in the sales database (products.supplier_id)
        const supplierIdFilter = cleanInt(supplierId ?? supplier_id);

        const pageNum = Math.max(1, parseInt(page));
        const limitNum = Math.min(100, Math.max(1, parseInt(limit))); // Max 100 items per page
        const offset = (pageNum - 1) * limitNum;
        // Build the base query with price history subqueries
        let baseQuery = `
      SELECT p.*, c.name as category_name,
        (SELECT ph.old_price FROM price_history ph
         WHERE ph.product_id = p.id AND ph.price_type = 'selling'
         ORDER BY ph.changed_at DESC LIMIT 1) as last_selling_price,
        (SELECT ph.old_price FROM price_history ph
         WHERE ph.product_id = p.id AND ph.price_type = 'purchase'
         ORDER BY ph.changed_at DESC LIMIT 1) as last_purchase_price,
        (SELECT ph.changed_at FROM price_history ph
         WHERE ph.product_id = p.id
         ORDER BY ph.changed_at DESC LIMIT 1) as last_price_change_date,
        (SELECT CASE WHEN ph.changed_at > DATE_SUB(NOW(), INTERVAL 7 DAY) THEN 1 ELSE 0 END
         FROM price_history ph WHERE ph.product_id = p.id
         ORDER BY ph.changed_at DESC LIMIT 1) as price_changed_recently
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      WHERE 1=1
    `;

        // Build count query for pagination
        let countQuery = `
      SELECT COUNT(*) as total
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      WHERE 1=1
    `;

        const params = [];
        const countParams = [];

        // Add search filters with improved partial matching
        if (search) { // Split search terms and search for each word
            const searchTerms = search.toLowerCase().trim().split(/\s+/);
            const searchConditions = [];

            searchTerms.forEach(() => {
                searchConditions.push(`(
          CAST(p.id AS CHAR) LIKE ? OR
          LOWER(p.name) LIKE ? OR
          LOWER(p.description) LIKE ? OR
          LOWER(p.sku) LIKE ? OR
          LOWER(p.barcode) LIKE ? OR
          LOWER(p.brand) LIKE ? OR
          LOWER(c.name) LIKE ?
        )`);
            });

            const searchCondition = " AND (" + searchConditions.join(" AND ") + ")";
            baseQuery += searchCondition;
            countQuery += searchCondition;

            // Add parameters for each search term across all fields
            searchTerms.forEach(term => {
                const searchParam = `%${term}%`;
                // Add 7 parameters for each term (id, name, description, sku, barcode, brand, category)
                params.push(searchParam, searchParam, searchParam, searchParam, searchParam, searchParam, searchParam);
                countParams.push(searchParam, searchParam, searchParam, searchParam, searchParam, searchParam, searchParam);
            });
        }

        // Add supplier filter (a supplier page lists its own products)
        if (supplierIdFilter !== null) {
            baseQuery += " AND p.supplier_id = ?";
            countQuery += " AND p.supplier_id = ?";
            params.push(supplierIdFilter);
            countParams.push(supplierIdFilter);
        }

        // Add category filter
        if (category !== "all") {
            const categoryCondition = " AND p.category_id = ?";
            baseQuery += categoryCondition;
            countQuery += categoryCondition;
            params.push(category);
            countParams.push(category);
        }

        // Stock status filter (saved views / NF-09). Same rules as the status badge in the
        // product table: 0 = out of stock, otherwise <= min_stock_level = low stock.
        const stockConditions = {
            in_stock: " AND COALESCE(p.remaining_stock, 0) > COALESCE(p.min_stock_level, 0)",
            low: " AND COALESCE(p.remaining_stock, 0) <> 0 AND COALESCE(p.remaining_stock, 0) <= COALESCE(p.min_stock_level, 0)",
            out: " AND COALESCE(p.remaining_stock, 0) = 0"
        };
        if (Object.prototype.hasOwnProperty.call(stockConditions, stockStatus)) {
            baseQuery += stockConditions[stockStatus];
            countQuery += stockConditions[stockStatus];
        }

        // Add sorting and pagination
        const validSortColumns = [
            'name',
            'created_at',
            'updated_at',
            'remaining_stock',
            'selling_price'
        ];
        const sortColumn = validSortColumns.includes(sortBy) ? sortBy : 'created_at';
        const order = sortOrder.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

        baseQuery += ` ORDER BY p.${sortColumn} ${order} LIMIT ? OFFSET ?`;
        params.push(limitNum, offset);

        // Execute both queries
        const [products, countResult] = await Promise.all([
            dbQuery.execute(baseQuery, params),
            dbQuery.execute(countQuery, countParams)
        ]);


        const total = countResult[0].total;
        const totalPages = Math.ceil(total / limitNum);

        res.json({
            success: true,
            products,
            pagination: {
                currentPage: pageNum,
                totalPages,
                totalItems: total,
                itemsPerPage: limitNum,
                hasNextPage: pageNum < totalPages,
                hasPrevPage: pageNum > 1
            }
        });
    } catch (error) {
        console.error("Error fetching products:", error);
        res.status(500).json({success: false, error: error.message});
    }
});
app.get('/api/outofstock', async (req, res) => {
    try {
        const baseQuery = `SELECT * FROM products WHERE remaining_stock=0 ORDER BY updated_at`;
        const [outofstockproducts] = await Promise.all([
            dbQuery.execute(baseQuery),
        ])
        res.json({success: true, data:outofstockproducts});
    } catch (error) {
        console.error("Error fetching products:", error);
        res.status(500).json({success: false, error: error.message});
    }
})

// Add new product
app.post("/api/products", async (req, res) => {
    try {
        const {
            name,
            description,
            category_id,
            purchase_price,
            selling_price,
            remaining_stock,
            min_stock_level,
            image_url,
            supplier,
            supplier_id,
            sku,
            barcode,
            unit
        } = req.body;

        const nextName = cleanText(name);
        if (!nextName) {
            return res.status(400).json({success: false, error: "Product name is required"});
        }

        // Supplier of the sales database (suppliers page -> "Ajouter un produit"): the id links the
        // product to its supplier (GET /api/products?supplierId=), the name is what the UI shows.
        const nextSupplier = cleanText(supplier);
        const nextSupplierId = cleanInt(supplier_id);

        const result = await dbQuery.execute(`
      INSERT INTO products (name, description, category_id, purchase_price, selling_price, remaining_stock, min_stock_level, image_url, supplier, supplier_id, sku, barcode, unit)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
            nextName,
            description ?? null,
            cleanInt(category_id),
            cleanNumber(purchase_price),
            cleanNumber(selling_price),
            cleanInt(remaining_stock, 0),
            cleanInt(min_stock_level, 10),
            cleanText(image_url),
            nextSupplier,
            nextSupplierId,
            cleanText(sku),
            cleanText(barcode),
            cleanText(unit) || 'piece',
        ]);

        const insertId = result.insertId;

        // Initial stock counts as money spent (frozen at today's purchase price)
        await recordStockPurchase({
            productId: insertId,
            productName: nextName,
            quantity: cleanInt(remaining_stock, 0),
            unitCost: cleanNumber(purchase_price),
            source: 'initial'
        });

        res.json({success: true, id: insertId});
    } catch (error) {
        res.status(500).json({success: false, error: error.message});
    }
});

// Update product. Registered on PUT /api/products (id in the body, used by products_manager)
// and PUT /api/products/:id (the inventory page in sales_manager).
// `supplier` is the supplier name from the suppliers page (sales_manager), stored in the
// products.supplier text column; the product row returned by GET includes it as `supplier`.
const updateProduct = async (req, res) => {
    try {
        const id = req.params.id ?? req.body.id;
        const {
            name,
            description,
            category_id,
            purchase_price,
            selling_price,
            remaining_stock,
            min_stock_level,
            image_url,
            supplier,
            sku,
            barcode,
            previous_remaining_stock
        } = req.body;

        // Current row: prices + stock for the price history, and the fallback for every
        // field the client did not send (partial updates keep the existing value).
        const currentRows = await dbQuery.execute("SELECT * FROM products WHERE id = ?", [id]);
        const current = Array.isArray(currentRows) ? currentRows[0] : null;
        if (!current) {
            return res.status(404).json({success: false, error: "Product not found"});
        }

        const oldPurchasePrice = cleanNumber(current.purchase_price);
        const oldSellingPrice = cleanNumber(current.selling_price);

        const nextName = name !== undefined ? cleanText(name) : current.name;
        if (!nextName) {
            return res.status(400).json({success: false, error: "Product name is required"});
        }
        const nextDescription = description !== undefined ? description : current.description;
        const nextCategoryId = category_id !== undefined ? cleanInt(category_id) : current.category_id;
        const nextPurchasePrice = purchase_price !== undefined ? cleanNumber(purchase_price, oldPurchasePrice) : oldPurchasePrice;
        const nextSellingPrice = selling_price !== undefined ? cleanNumber(selling_price, oldSellingPrice) : oldSellingPrice;
        const nextRemainingStock = remaining_stock !== undefined ? cleanInt(remaining_stock, 0) : cleanInt(current.remaining_stock, 0);
        const nextMinStock = min_stock_level !== undefined ? cleanInt(min_stock_level, cleanInt(current.min_stock_level, 10)) : cleanInt(current.min_stock_level, 10);
        const nextImageUrl = image_url !== undefined ? cleanText(image_url) : current.image_url;
        const nextSupplier = supplier !== undefined ? cleanText(supplier) : current.supplier;
        const nextSku = sku !== undefined ? cleanText(sku) : current.sku;
        const nextBarcode = barcode !== undefined ? cleanText(barcode) : current.barcode;

        // Log purchase price change if different
        if (oldPurchasePrice !== nextPurchasePrice) {
            await dbQuery.execute(
                `INSERT INTO price_history (product_id, price_type, old_price, new_price, changed_by, notes)
                 VALUES (?, 'purchase', ?, ?, 'system', ?)`,
                [id, oldPurchasePrice, nextPurchasePrice, `Purchase price changed from ${oldPurchasePrice} to ${nextPurchasePrice}`]
            );
        }

        // Log selling price change if different
        if (oldSellingPrice !== nextSellingPrice) {
            await dbQuery.execute(
                `INSERT INTO price_history (product_id, price_type, old_price, new_price, changed_by, notes)
                 VALUES (?, 'selling', ?, ?, 'system', ?)`,
                [id, oldSellingPrice, nextSellingPrice, `Selling price changed from ${oldSellingPrice} to ${nextSellingPrice}`]
            );
        }

        const updateQuery = `UPDATE products SET name = ?, description = ?, category_id = ?, purchase_price = ?, selling_price = ?, remaining_stock = ?, min_stock_level = ?, image_url = ?, supplier = ?, sku = ?, barcode = ? WHERE id = ?`;

        await dbQuery.execute(updateQuery, [
            nextName,
            nextDescription,
            nextCategoryId,
            nextPurchasePrice,
            nextSellingPrice,
            nextRemainingStock,
            nextMinStock,
            nextImageUrl,
            nextSupplier,
            nextSku,
            nextBarcode,
            id,
        ]);

        // Stock increase = new purchase. Compare with the stock the user saw when the
        // form was opened (previous_remaining_stock), so a sale made meanwhile on
        // another device is not counted as a purchase. Fallback: stock in the DB.
        const formBaseline = Number.parseInt(previous_remaining_stock, 10);
        const baseline = Number.isSafeInteger(formBaseline)
            ? formBaseline
            : cleanInt(current.remaining_stock, 0);
        if (nextRemainingStock > baseline) {
            await recordStockPurchase({
                productId: id,
                productName: nextName,
                quantity: nextRemainingStock - baseline,
                unitCost: nextPurchasePrice,
                source: 'restock'
            });
        }

        res.json({success: true, product: {id: Number(id), supplier: nextSupplier}});
    } catch (error) {
        res.status(500).json({success: false, error: error.message});
    }
};
app.put("/api/products", updateProduct);
app.put("/api/products/:id", updateProduct);

// Delete product. Registered on DELETE /api/products?id= and DELETE /api/products/:id.
const deleteProduct = async (req, res) => {
    try {
        const id = req.params.id ?? req.query.id;

        // Get the product to check if it has an image
        const products = await dbQuery.execute("SELECT image_url FROM products WHERE id = ?", [id]);

        if (products.length > 0 && products[0].image_url) {
            try {
                const imagePath = path.join(`../public/`, products[0].image_url);
                await fs.unlink(imagePath);
                console.log(`Image deleted successfully,\n Image link : ${imagePath}`)
            } catch (unlinkError) {
                console.error("Error deleting image file:", unlinkError);
            }
        }

        await dbQuery.execute("DELETE FROM products WHERE id = ?", [id]);
        res.json({success: true});
    } catch (error) {
        res.status(500).json({success: false, error: error.message});
    }
};
app.delete("/api/products", deleteProduct);
app.delete("/api/products/:id", deleteProduct);

// Get price history for a product
app.get("/api/products/:id/price-history", async (req, res) => {
    try {
        const { id } = req.params;
        const productId = parseInt(id);

        if (isNaN(productId)) {
            return res.status(400).json({ success: false, error: "Invalid product ID" });
        }

        // Get product name for reference
        const productResult = await dbQuery.execute(
            "SELECT name FROM products WHERE id = ?",
            [productId]
        );

        if (productResult.length === 0) {
            return res.status(404).json({ success: false, error: "Product not found" });
        }

        // Get price history ordered by most recent first
        const priceHistory = await dbQuery.execute(
            `SELECT
                id,
                price_type,
                old_price,
                new_price,
                price_difference,
                percentage_change,
                changed_by,
                notes,
                changed_at
             FROM price_history
             WHERE product_id = ?
             ORDER BY changed_at DESC`,
            [productId]
        );

        // Get summary statistics
        const sellingChanges = priceHistory.filter(h => h.price_type === 'selling');
        const purchaseChanges = priceHistory.filter(h => h.price_type === 'purchase');

        res.json({
            success: true,
            product_id: productId,
            product_name: productResult[0].name,
            price_history: priceHistory,
            summary: {
                total_changes: priceHistory.length,
                selling_price_changes: sellingChanges.length,
                purchase_price_changes: purchaseChanges.length,
                last_change: priceHistory.length > 0 ? priceHistory[0].changed_at : null
            }
        });
    } catch (error) {
        console.error("Error fetching price history:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get all price history (for dashboard/reports)
app.get("/api/price-history", async (req, res) => {
    try {
        const { limit = "50", price_type = "all" } = req.query;
        const limitNum = Math.min(200, Math.max(1, parseInt(limit)));

        let query = `
            SELECT
                ph.id,
                ph.product_id,
                p.name as product_name,
                ph.price_type,
                ph.old_price,
                ph.new_price,
                ph.price_difference,
                ph.percentage_change,
                ph.changed_by,
                ph.notes,
                ph.changed_at
            FROM price_history ph
            JOIN products p ON ph.product_id = p.id
        `;

        const params = [];

        if (price_type !== "all") {
            query += " WHERE ph.price_type = ?";
            params.push(price_type);
        }

        query += " ORDER BY ph.changed_at DESC LIMIT ?";
        params.push(limitNum);

        const priceHistory = await dbQuery.execute(query, params);

        res.json({
            success: true,
            price_history: priceHistory,
            count: priceHistory.length
        });
    } catch (error) {
        console.error("Error fetching all price history:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get comprehensive stats for all products
app.get("/api/stats", async (req, res) => {
    try { // Get total products count
        const [totalProductsResult] = await dbQuery.execute("SELECT COUNT(*) as total FROM products");

        // Get total stock value for all products
        const [totalValueResult] = await dbQuery.execute("SELECT SUM(selling_price * remaining_stock) as total_value FROM products WHERE selling_price IS NOT NULL AND remaining_stock IS NOT NULL");

        // Get low stock products count: per-product threshold (remaining <= min_stock_level), the
        // same rule as the status badge, the page stat and the /api/integration/low-stock list
        const [lowStockResult] = await dbQuery.execute(
            "SELECT COUNT(*) as low_stock_count FROM products WHERE COALESCE(remaining_stock, 0) <= COALESCE(min_stock_level, 0)"
        );

        // Current stock valued at purchase price (changes when stock changes)
        const [stockCostResult] = await dbQuery.execute("SELECT COALESCE(SUM(purchase_price * remaining_stock), 0) AS stock_cost_value FROM products WHERE remaining_stock > 0");

        // Money spent on stock (frozen amounts, sales never reduce them)
        let spending = {this_month: 0, this_year: 0, all_time: 0};
        try {
            const [spendingResult] = await dbQuery.execute(`
                SELECT
                    COALESCE(SUM(total_cost), 0) AS all_time,
                    COALESCE(SUM(CASE WHEN purchased_at >= DATE_FORMAT(CURDATE(), '%Y-01-01') THEN total_cost ELSE 0 END), 0) AS this_year,
                    COALESCE(SUM(CASE WHEN purchased_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01') THEN total_cost ELSE 0 END), 0) AS this_month
                FROM stock_purchases
            `);
            spending = spendingResult;
        } catch (spendingError) {
            console.error("Error fetching spending stats:", spendingError.message);
        }

        const stats = {
            totalProducts: totalProductsResult.total || 0,
            totalStockValue: totalValueResult.total_value || 0,
            lowStockCount: lowStockResult.low_stock_count || 0,
            stockCostValue: roundMoney(stockCostResult.stock_cost_value),
            spentThisMonth: roundMoney(spending.this_month),
            spentThisYear: roundMoney(spending.this_year),
            spentAllTime: roundMoney(spending.all_time)
        };

        res.json({success: true, stats});
    } catch (error) {
        console.error("Error fetching stats:", error);
        res.status(500).json({success: false, error: error.message});
    }
});

// Spending report: totals per year + the 12 months of the requested year
app.get("/api/stats/spending", async (req, res) => {
    try {
        const currentYear = new Date().getFullYear();
        const requestedYear = Number.parseInt(req.query.year, 10);
        const year = Number.isSafeInteger(requestedYear) && requestedYear >= 2000 && requestedYear <= 2100
            ? requestedYear
            : currentYear;

        const [yearRows, monthRows] = await Promise.all([
            dbQuery.execute(`
                SELECT YEAR(purchased_at) AS year, SUM(total_cost) AS total, SUM(quantity) AS quantity, COUNT(*) AS entries
                FROM stock_purchases
                GROUP BY YEAR(purchased_at)
                ORDER BY YEAR(purchased_at) DESC
            `),
            dbQuery.execute(`
                SELECT
                    MONTH(purchased_at) AS month,
                    SUM(total_cost) AS total,
                    SUM(quantity) AS quantity,
                    COUNT(*) AS entries,
                    SUM(CASE WHEN source = 'opening' THEN total_cost ELSE 0 END) AS opening_total
                FROM stock_purchases
                WHERE purchased_at >= ? AND purchased_at < ?
                GROUP BY MONTH(purchased_at)
            `, [`${year}-01-01 00:00:00`, `${year + 1}-01-01 00:00:00`])
        ]);

        const months = Array.from({length: 12}, (_, index) => {
            const row = monthRows.find((m) => Number(m.month) === index + 1);
            return {
                month: index + 1,
                total: roundMoney(row?.total),
                quantity: Number(row?.quantity) || 0,
                entries: Number(row?.entries) || 0,
                openingTotal: roundMoney(row?.opening_total)
            };
        });

        const years = yearRows.map((row) => ({
            year: Number(row.year),
            total: roundMoney(row.total),
            quantity: Number(row.quantity) || 0,
            entries: Number(row.entries) || 0
        }));
        // Current and requested years are always selectable, even with no purchases
        for (const y of [currentYear, year]) {
            if (!years.some((item) => item.year === y)) {
                years.push({year: y, total: 0, quantity: 0, entries: 0});
            }
        }
        years.sort((a, b) => b.year - a.year);

        res.json({
            success: true,
            year,
            months,
            yearTotal: roundMoney(months.reduce((sum, m) => sum + m.total, 0)),
            allTimeTotal: roundMoney(years.reduce((sum, y) => sum + y.total, 0)),
            years
        });
    } catch (error) {
        console.error("Error fetching spending report:", error);
        res.status(500).json({success: false, error: error.message});
    }
});

// Spending detail for one month: every purchase line (frozen amounts) + totals.
// `summary` / `bySource` always cover the whole month; `filtered`, `entries`
// and `pagination` follow the `source` filter.
const SPENDING_SOURCES = ['restock', 'initial', 'opening'];

app.get("/api/stats/spending/entries", async (req, res) => {
    try {
        const now = new Date();
        const toInt = (value) => Number.parseInt(value, 10);

        const requestedYear = toInt(req.query.year);
        const year = Number.isSafeInteger(requestedYear) && requestedYear >= 2000 && requestedYear <= 2100
            ? requestedYear
            : now.getFullYear();
        const requestedMonth = toInt(req.query.month);
        const month = Number.isSafeInteger(requestedMonth) && requestedMonth >= 1 && requestedMonth <= 12
            ? requestedMonth
            : now.getMonth() + 1;
        const source = SPENDING_SOURCES.includes(req.query.source) ? req.query.source : 'all';
        const requestedLimit = toInt(req.query.limit);
        const limit = Number.isSafeInteger(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 20;
        const requestedPage = toInt(req.query.page);
        const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;

        const pad = (n) => String(n).padStart(2, '0');
        const monthStart = `${year}-${pad(month)}-01 00:00:00`;
        const monthEnd = month === 12 ? `${year + 1}-01-01 00:00:00` : `${year}-${pad(month + 1)}-01 00:00:00`;
        const range = [monthStart, monthEnd];
        const sourceClause = source === 'all' ? '' : ' AND sp.source = ?';
        const filterParams = source === 'all' ? range : [...range, source];

        const [summaryRows, sourceRows, filteredRows] = await Promise.all([
            dbQuery.execute(`
                SELECT
                    COALESCE(SUM(total_cost), 0) AS total,
                    COALESCE(SUM(quantity), 0) AS quantity,
                    COUNT(*) AS entries,
                    COUNT(DISTINCT product_id) AS products
                FROM stock_purchases
                WHERE purchased_at >= ? AND purchased_at < ?
            `, range),
            dbQuery.execute(`
                SELECT source, SUM(total_cost) AS total, SUM(quantity) AS quantity, COUNT(*) AS entries
                FROM stock_purchases
                WHERE purchased_at >= ? AND purchased_at < ?
                GROUP BY source
            `, range),
            dbQuery.execute(`
                SELECT COALESCE(SUM(sp.total_cost), 0) AS total, COALESCE(SUM(sp.quantity), 0) AS quantity, COUNT(*) AS entries
                FROM stock_purchases sp
                WHERE sp.purchased_at >= ? AND sp.purchased_at < ?${sourceClause}
            `, filterParams)
        ]);

        const filteredCount = Number(filteredRows[0]?.entries) || 0;
        const totalPages = Math.max(1, Math.ceil(filteredCount / limit));
        const currentPage = Math.min(page, totalPages);
        const offset = (currentPage - 1) * limit;

        // limit / offset are validated integers: inlined because some MySQL 8
        // versions reject numeric LIMIT placeholders in prepared statements
        const entryRows = await dbQuery.execute(`
            SELECT
                sp.id, sp.product_id, sp.product_name, sp.quantity, sp.unit_cost,
                sp.total_cost, sp.source, sp.purchased_at,
                p.name AS current_name,
                (p.id IS NOT NULL) AS product_exists
            FROM stock_purchases sp
            LEFT JOIN products p ON p.id = sp.product_id
            WHERE sp.purchased_at >= ? AND sp.purchased_at < ?${sourceClause}
            ORDER BY sp.purchased_at DESC, sp.id DESC
            LIMIT ${limit} OFFSET ${offset}
        `, filterParams);

        const summaryRow = summaryRows[0] || {};
        const bySource = SPENDING_SOURCES
            .map((key) => {
                const row = sourceRows.find((item) => item.source === key);
                return {
                    source: key,
                    total: roundMoney(row?.total),
                    quantity: Number(row?.quantity) || 0,
                    entries: Number(row?.entries) || 0
                };
            })
            .filter((item) => item.entries > 0);

        res.json({
            success: true,
            year,
            month,
            source,
            summary: {
                total: roundMoney(summaryRow.total),
                quantity: Number(summaryRow.quantity) || 0,
                entries: Number(summaryRow.entries) || 0,
                products: Number(summaryRow.products) || 0
            },
            bySource,
            filtered: {
                total: roundMoney(filteredRows[0]?.total),
                quantity: Number(filteredRows[0]?.quantity) || 0,
                entries: filteredCount
            },
            entries: entryRows.map((row) => ({
                id: Number(row.id),
                product_id: row.product_id === null ? null : Number(row.product_id),
                product_name: row.product_name,
                current_name: row.current_name ?? null,
                product_exists: Number(row.product_exists) === 1,
                quantity: Number(row.quantity) || 0,
                unit_cost: roundMoney(row.unit_cost),
                total_cost: roundMoney(row.total_cost),
                source: row.source,
                purchased_at: row.purchased_at
            })),
            pagination: {
                currentPage,
                totalPages,
                totalItems: filteredCount,
                itemsPerPage: limit,
                hasNextPage: currentPage < totalPages,
                hasPrevPage: currentPage > 1
            }
        });
    } catch (error) {
        console.error("Error fetching spending entries:", error);
        res.status(500).json({success: false, error: error.message});
    }
});

// File upload endpoint
app.post("/api/upload", upload.single("image"), (req, res) => {

    if (!req.file) {
        return res.status(400).json({success: false, error: "No file uploaded"});
    }

    imageUrl = `/uploads/${
        req.file.filename
    }`
    console.log(imageUrl)
    res.json({success: true, imageUrl});
});

// Delete uploaded image
app.delete("/api/upload", async (req, res) => {
    try {
        const {imageUrl} = req.body;

        if (imageUrl) {
            const imagePath = path.join(__dirname, imageUrl);
            await fs.unlink(imagePath);
        }

        res.json({success: true});
    } catch (error) {
        res.status(500).json({success: false, error: error.message});
    }
});

// =============================================================================
// INTEGRATION API ENDPOINTS FOR JAMALBRICO SALES SYSTEM
// =============================================================================

// Get product by ID or identifier (for sales system integration)
app.get("/api/integration/product/:identifier", async (req, res) => {
    try {
        const {identifier} = req.params;

        // Try to parse as integer for ID, otherwise search by name or SKU
        let query,
            params;

        if (req.query.by === "barcode") { // Exact barcode match (EAN-13 scans): never an ID or name search
            const code = String(identifier).trim();
            if (!code || code.length > 100) {
                return res.status(400).json({success: false, error: "Invalid barcode", identifier: identifier});
            }
            query = `
        SELECT p.*, c.name as category_name, c.name_fr as category_name_fr, c.name_ar as category_name_ar
        FROM products p
        LEFT JOIN categories c ON p.category_id = c.id
        WHERE p.barcode = ?
        LIMIT 1
      `;
            params = [code];
        } else if (!isNaN(identifier)) { // Search by ID
            query = `
        SELECT p.*, c.name as category_name, c.name_fr as category_name_fr, c.name_ar as category_name_ar
        FROM products p
        LEFT JOIN categories c ON p.category_id = c.id
        WHERE p.id = ?
      `;
            params = [parseInt(identifier)];
        } else { // Search by name or SKU
            query = `
        SELECT p.*, c.name as category_name, c.name_fr as category_name_fr, c.name_ar as category_name_ar
        FROM products p
        LEFT JOIN categories c ON p.category_id = c.id
        WHERE p.name LIKE ? OR p.sku = ? OR p.barcode = ?
        LIMIT 1
      `;
            params = [`%${identifier}%`, identifier, identifier];
        }

        const rows = await dbQuery.execute(query, params);

        if (rows.length === 0) {
            return res.status(404).json({success: false, error: "Product not found", identifier: identifier});
        }

        const product = rows[0];

        // Format product data for sales system
        const formattedProduct = {
            id: product.id,
            name: product.name,
            name_fr: product.name_fr || product.name,
            name_ar: product.name_ar || product.name,
            description: product.description,
            category: product.category_name || product.category,
            category_id: product.category_id,
            price: product.selling_price,
            selling_price: product.selling_price,
            purchase_price: product.purchase_price || product.cost,
            // `??` (not `||`): a product with remaining_stock = 0 must report 0,
            // not fall back to its legacy stock_quantity.
            stock_quantity: product.remaining_stock ?? product.stock_quantity ?? 0,
            remaining_stock: product.remaining_stock ?? product.stock_quantity ?? 0,
            min_stock_level: product.min_stock_level,
            unit: product.unit || 'piece',
            brand: product.brand,
            sku: product.sku,
            barcode: product.barcode,
            image_url: product.image_url,
            is_active: true,
            created_at: product.created_at,
            updated_at: product.updated_at
        };

        res.json({success: true, product: formattedProduct});
    } catch (error) {
        console.error("Error fetching product for integration:", error);
        res.status(500).json({success: false, error: error.message});
    }
});

// Check product availability (for sales system integration)
app.get("/api/integration/availability/:productId", async (req, res) => {
    try {
        const {productId} = req.params;
        const id = parseInt(productId);

        if (isNaN(id)) {
            return res.status(400).json({success: false, error: "Invalid product ID"});
        }

        const rows = await dbQuery.execute(`
      SELECT
        id,
        name,
        remaining_stock,
        min_stock_level,
        selling_price,
        CASE
          WHEN remaining_stock > 0 THEN true
          ELSE false
        END as is_available,
        CASE
          WHEN remaining_stock <= min_stock_level THEN true
          ELSE false
        END as is_low_stock,
        true as is_active
      FROM products
      WHERE id = ?
    `, [id]);

        if (rows.length === 0) {
            return res.status(404).json({success: false, error: "Product not found"});
        }

        const product = rows[0];

        const availability = {
            product_id: product.id,
            product_name: product.name,
            current_stock: product.remaining_stock,
            min_stock_level: product.min_stock_level,
            selling_price: product.selling_price,
            is_available: product.is_available,
            is_low_stock: product.is_low_stock,
            is_active: product.is_active,
            stock_status: product.remaining_stock > product.min_stock_level ? 'good' : product.remaining_stock > 0 ? 'low' : 'out_of_stock'
        };

        res.json({success: true, availability: availability});
    } catch (error) {
        console.error("Error checking product availability:", error);
        res.status(500).json({success: false, error: error.message});
    }
});

// Search products (for sales system integration)
app.get("/api/integration/search", async (req, res) => {
    try {
        const {
                q: rawQuery = "",
                limit = "10"
            } = req.query;
            const limitNum = Math.min(50, Math.max(1, parseInt(limit)));

            // Normalize query: trim and strip a leading "@" (ID search convention)
            let query = (rawQuery || "").trim();
            if (query.startsWith("@")) {
                query = query.slice(1).trim();
            }

            const isNumericId = /^\d+$/.test(query);

            // Require 2+ chars for text search, but allow single-digit numeric ID search
            if (!query || (query.length < 2 && !isNumericId)) {
                return res.json({success: true, products: []});
            }

            const searchQuery = `
      SELECT
        p.id,
        p.name,
        p.name_fr,
        p.name_ar,
        p.description,
        p.selling_price,
        p.remaining_stock,
        p.min_stock_level,
        p.unit,
        p.brand,
        p.sku,
        p.barcode,
        p.image_url,
        c.name as category_name,
        c.name_fr as category_name_fr,
        c.name_ar as category_name_ar,
        CASE
          WHEN p.remaining_stock > 0 THEN true
          ELSE false
        END as is_available
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      WHERE
        p.id = ? OR
        CAST(p.id AS CHAR) LIKE ? OR
        p.name LIKE ? OR
        p.name_fr LIKE ? OR
        p.name_ar LIKE ? OR
        p.description LIKE ? OR
        p.sku LIKE ? OR
        p.barcode LIKE ?
      ORDER BY
        CASE
          WHEN p.id = ? THEN 0
          WHEN p.name LIKE ? THEN 1
          WHEN p.name LIKE ? THEN 2
          ELSE 3
        END,
        p.name
      LIMIT ?
    `;

            const searchTerm = `%${query}%`;
            const exactTerm = `${query}%`;
            const exactId = isNumericId ? parseInt(query, 10) : -1;

            const params = [
                exactId,
                searchTerm,
                searchTerm,
                searchTerm,
                searchTerm,
                searchTerm,
                searchTerm,
                searchTerm,
                exactId,
                exactTerm,
                searchTerm,
                limitNum
            ];

            const rows = await dbQuery.execute(searchQuery, params);

            const products = rows.map(product => ({
                    id: product.id,
                    name: product.name,
                    name_fr: product.name_fr || product.name,
                    name_ar: product.name_ar || product.name,
                    description: product.description,
                    category: product.category_name || 'General',
                    category_fr: product.category_name_fr || product.category_name || 'General',
                    category_ar: product.category_name_ar || product.category_name || 'عام',
                    price: product.selling_price,
                    selling_price: product.selling_price,
                    stock_quantity: product.remaining_stock,
                    remaining_stock: product.remaining_stock,
                    min_stock_level: product.min_stock_level,
                    unit: product.unit || 'piece',
                    brand: product.brand,
                    sku: product.sku,
                    barcode: product.barcode,
                    image_url: product.image_url,
                    is_available: product.is_available,
                    is_low_stock: product.remaining_stock<= product.min_stock_level
    }));

    res.json({
      success: true, products: products, query: query, count: products.length
    });
  } catch (error) {
    console.error("Error searching products:", error);
    res.status(500).json({
      success: false, error: error.message
    });
  }
});

// Whole ticket in ONE transaction (all lines or none), replayed when the idempotency key was seen.
// Used by the sales_manager QR checkout; see integration/saleBatch.js for the body.
app.post("/api/integration/sale/batch", createSaleBatchHandler(() => pool));

// Record sale and update inventory (for sales system integration)
app.post("/api/integration/sale", async (req, res) => {
                        const connection = await pool.getConnection();

                        try {
                            await connection.beginTransaction();

                            const {
                                product_id,
                                quantity,
                                price,
                                date,
                                customer_id = null,
                                payment_method = 'cash',
                                notes = '',
                                discount = 0,
                                tax_amount = 0
                            } = req.body;

                            // Validate required fields
                            if (!product_id || !quantity || !price) {
                                await connection.rollback();
                                return res.status(400).json({success: false, error: "Missing required fields: product_id, quantity, price"});
                            }

                            // Get product details
                            const [productRows] = await connection.execute(`
      SELECT
        id, name, remaining_stock, selling_price, purchase_price, category_id,
        (SELECT name FROM categories WHERE id = category_id) as category_name
      FROM products
      WHERE id = ?
    `, [product_id]);

                            if (productRows.length === 0) {
                                await connection.rollback();
                                return res.status(404).json({success: false, error: "Product not found"});
                            }

                            const product = productRows[0];

                            // Check stock availability
                            if (product.remaining_stock<quantity) {
      await connection.rollback();
      return res.status(400).json({
        success: false, error: `Insufficient stock. Available: ${product.remaining_stock}, Requested: ${quantity}`
      });
    }

    // Generate sale number
    const saleNumber = `SALE-${Date.now()}-${product_id}`;
    const saleDate = date || new Date().toISOString().split('T')[0];
    const totalPrice = (price * quantity) - discount + tax_amount;

    // Insert sale record
    await connection.execute(`
      INSERT INTO sales (
        sale_number, date, customer_id, product_id, productName, price, quantity, category, totalPrice, discount, tax_amount, payment_method, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      saleNumber, saleDate, customer_id, product_id, product.name, price, quantity, product.category_name || 'General', totalPrice, discount, tax_amount, payment_method, notes
    ]);

    // Update product stock
    await connection.execute(`
      UPDATE products
      SET remaining_stock = remaining_stock - ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [quantity, product_id]);

    // Record stock movement
    await connection.execute(`
      INSERT INTO stock_movements (
        product_id, movement_type, quantity, reason, reference_type, reference_number, notes
      ) VALUES (?, 'out', ?, 'Sale', 'sale', ?, ?)
    `, [product_id, quantity, saleNumber, `Sale of ${quantity} units`]);

    await connection.commit();

    // Get updated product info
    const [updatedRows] = await connection.execute(`
      SELECT remaining_stock, CASE WHEN remaining_stock <= min_stock_level THEN true ELSE false END as is_low_stock
      FROM products WHERE id = ?
    `, [product_id]);

    const updatedProduct = updatedRows[0];

    res.json({
      success: true, message: "Sale recorded successfully", sale: {
        sale_number: saleNumber, product_id: product_id, product_name: product.name, quantity: quantity, price: price, total_price: totalPrice, date: saleDate,
        // Additive (Finances): purchase price at the time of the sale, null when unknown
        unit_cost: unitCostOf(product.purchase_price)
      }, inventory_update: {
        previous_stock: product.remaining_stock, new_stock: updatedProduct.remaining_stock, is_low_stock: updatedProduct.is_low_stock
      }
    });

  } catch (error) {
    await connection.rollback();
    console.error("Error recording sale:", error);
    res.status(500).json({
      success: false, error: error.message
    });
  } finally {
    connection.release();
  }
});

// Get low stock products (for sales system integration)
app.get("/api/integration/low-stock", async (req, res) => {
  try {
    const rows = await dbQuery.execute(`
      SELECT
        p.id, p.name, p.name_fr, p.name_ar, p.remaining_stock, p.min_stock_level, p.selling_price, p.unit, c.name as category_name, c.name_fr as category_name_fr, c.name_ar as category_name_ar
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      WHERE p.remaining_stock <= p.min_stock_level
      ORDER BY
        CASE
          WHEN p.remaining_stock = 0 THEN 1
          WHEN p.remaining_stock <= p.min_stock_level / 2 THEN 2
          ELSE 3
        END, p.remaining_stock ASC, p.name
    `);

    const lowStockProducts = rows.map(product => ({
      id: product.id, name: product.name, name_fr: product.name_fr || product.name, name_ar: product.name_ar || product.name, category: product.category_name || 'General', current_stock: product.remaining_stock, min_stock_level: product.min_stock_level, selling_price: product.selling_price, unit: product.unit || 'piece', status: product.remaining_stock === 0 ? 'out_of_stock' :
              product.remaining_stock <= product.min_stock_level / 2 ? 'critical' : 'low', stock_deficit: Math.max(0, product.min_stock_level - product.remaining_stock)
    }));

    res.json({
      success: true, low_stock_products: lowStockProducts, count: lowStockProducts.length, summary: {
        out_of_stock: lowStockProducts.filter(p => p.status === 'out_of_stock').length, critical: lowStockProducts.filter(p => p.status === 'critical').length, low: lowStockProducts.filter(p => p.status === 'low') .length





                        }
                    }
                );
            } catch(error) {
                console.error("Error fetching low stock products:", error);
                res.status(500).json({success: false, error: error.message});
            }
        }
    );

    // =============================================================================
    // GET /api/integration/stock-changes
    // Stock changes since a given time, polled by sales_manager's real-time sync
    // (STOCK_CHANGES in sales_manager/src/config/integration.js, stockSyncService.fetchStockChanges).
    // Source: the stock_movements log (till sales, integration stock updates, manual adjustments).
    //   ?since=<ISO 8601 | "YYYY-MM-DD HH:MM:SS">  only changes strictly after this moment
    //          (missing / unreadable -> last 24 hours)
    //   ?limit=<1..500>                            newest changes kept (default 100)
    // Each change carries the product's stock today as current_stock, the stock before that move
    // as previous_stock, and the low / out of stock flags the sales dashboard alerts on.
    app.get("/api/integration/stock-changes", async (req, res) => {
        try {
            const limitNum = parseLimit(req.query.limit);
            const effectiveSince = parseSince(req.query.since);

            // Newest first + LIMIT (a busy day keeps its latest changes); toStockChanges() puts
            // them back in chronological order
            const rows = await dbQuery.execute(`
              SELECT
                m.product_id, m.movement_type, m.quantity, m.reason, m.reference_number, m.notes, m.created_at,
                p.name, p.name_fr, p.name_ar, p.remaining_stock, p.min_stock_level, p.selling_price, p.unit,
                c.name AS category_name
              FROM stock_movements m
              JOIN products p ON p.id = m.product_id
              LEFT JOIN categories c ON c.id = p.category_id
              WHERE m.created_at > ?
              ORDER BY m.created_at DESC, m.id DESC
              LIMIT ?
            `, [effectiveSince, limitNum]);

            const changes = toStockChanges(rows);

            res.json({
                success: true,
                since: effectiveSince.toISOString(),
                generated_at: new Date().toISOString(),
                count: changes.length,
                changes,
                summary: summarizeChanges(changes)
            });
        } catch (error) {
            console.error("Error fetching stock changes:", error);
            res.status(500).json({success: false, error: error.message});
        }
    });

    // =============================================================================

    // Health check endpoint
    app.get("/api/health", async (req, res) => {
        try {
            const connection = await pool.getConnection();
            connection.release();
            res.json({
                success: true,
                message: "MySQL database connected successfully",
                database: "MySQL",
                config: {
                    host: process.env.DB_HOST || "localhost",
                    database: process.env.DB_NAME || "products_manager",
                    port: process.env.DB_PORT || 3306
                }
            });
        } catch (error) {
            res.status(500).json({success: false, error: "Database connection failed", details: error.message});
        }
    });

    // Test MySQL connection
    async function testConnection() {
        try {
            const connection = await pool.getConnection();
            await connection.ping();
            connection.release();
            console.log('✅ MySQL connection successful');
            return true;
        } catch (error) {
            console.error('❌ MySQL connection failed:', error.message);
            console.error('\n📋 MySQL Setup Required:');
            console.error('1. Install MySQL server');
            console.error('2. Start MySQL service');
            console.error('3. Create database: CREATE DATABASE products_manager;');
            console.error('4. Update .env file with correct MySQL credentials');
            console.error('5. Restart the application\n');
            return false;
        }
    }

    // Start server
    async function startServer() {
        try {
            await ensureUploadsDir();

            // Test MySQL connection first
            const isConnected = await testConnection();
            if (! isConnected) {
                console.log('⚠️  MySQL connection failed - Running without database');
                useDatabase = false;
            }

            if (useDatabase) {
                await initializeDatabase();
                // First boot only: create the admin account (password from ADMIN_PASSWORD, or a random
                // one printed once in the log — never a hard-coded default)
                await auth.ensureAdmin({password: process.env.ADMIN_PASSWORD || undefined});
            }

            // Health check: single route registered above (`/api/health`).

            // =================================================================
            // INTEGRATION API ENDPOINTS FOR JAMALBRICO SALES SYSTEM
            // =================================================================

            // Search products for sales integration (simplified response)
            app.get("/api/integration/products/search", async (req, res) => {
                try {
                    const {
                        query = "",
                        limit = "20"
                    } = req.query;
                    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));

                    if (!query || query.trim().length < 2) {
                        return res.json({success: true, products: []});
                    }

                    const searchQuery = `
          SELECT
            p.id,
            p.name,
            p.name_ar,
            p.name_fr,
            p.description,
            p.selling_price as price,
            p.remaining_stock,
            p.unit,
            p.sku,
            p.barcode,
            p.image_url,
            c.name as category,
            c.name_ar as category_ar,
            c.name_fr as category_fr
          FROM products p
          LEFT JOIN categories c ON p.category_id = c.id
          WHERE p.is_active = TRUE
            AND p.remaining_stock > 0
            AND (
              p.name LIKE ? OR
              p.name_ar LIKE ? OR
              p.name_fr LIKE ? OR
              p.description LIKE ? OR
              p.sku LIKE ? OR
              p.barcode LIKE ?
            )
          ORDER BY
            CASE
              WHEN p.name LIKE ? THEN 1
              WHEN p.sku = ? THEN 2
              WHEN p.barcode = ? THEN 3
              ELSE 4
            END,
            p.name ASC
          LIMIT ?
        `;

                    const searchTerm = `%${
                        query.trim()
                    }%`;
                    const exactQuery = query.trim();

                    const products = await dbQuery.execute(searchQuery, [
                        searchTerm,
                        searchTerm,
                        searchTerm,
                        searchTerm,
                        searchTerm,
                        searchTerm,
                        searchTerm,
                        exactQuery,
                        exactQuery,
                        limitNum
                    ]);

                    res.json({success: true, products});
                } catch (error) {
                    console.error("Error searching products for sales:", error);
                    res.status(500).json({success: false, error: error.message});
                }
            });

            // Get product by ID for sales integration
            app.get("/api/integration/products/:id", async (req, res) => {
                try {
                    const {id} = req.params;
                    const productId = parseInt(id);

                    if (isNaN(productId)) {
                        return res.status(400).json({success: false, error: "Invalid product ID"});
                    }

                    const productQuery = `
          SELECT
            p.id,
            p.name,
            p.name_ar,
            p.name_fr,
            p.description,
            p.selling_price as price,
            p.remaining_stock,
            p.unit,
            p.sku,
            p.barcode,
            c.name as category,
            c.name_ar as category_ar,
            c.name_fr as category_fr,
            p.image_url
          FROM products p
          LEFT JOIN categories c ON p.category_id = c.id
          WHERE p.id = ? AND p.is_active = TRUE
        `;

                    const products = await dbQuery.execute(productQuery, [productId]);

                    if (products.length === 0) {
                        return res.status(404).json({success: false, error: "Product not found or inactive"});
                    }

                    res.json({success: true, product: products[0]});
                } catch (error) {
                    console.error("Error fetching product for sales:", error);
                    res.status(500).json({success: false, error: error.message});
                }
            });

            // Update product stock after sale (called by sales system)
            app.post("/api/integration/products/:id/update-stock", async (req, res) => {
                try {
                    const {id} = req.params;
                    const {
                        quantity,
                        operation = 'subtract'
                    } = req.body;
                    const productId = parseInt(id);
                    const qty = parseInt(quantity);

                    if (isNaN(productId) || isNaN(qty) || qty <= 0) {
                        return res.status(400).json({success: false, error: "Invalid product ID or quantity"});
                    }

                    // Get current stock
                    const currentProduct = await dbQuery.execute("SELECT remaining_stock, name FROM products WHERE id = ? AND is_active = TRUE", [productId]);

                    if (currentProduct.length === 0) {
                        return res.status(404).json({success: false, error: "Product not found"});
                    }

                    const currentStock = currentProduct[0].remaining_stock;
                    let newStock;

                    if (operation === 'subtract') {
                        if (currentStock < qty) {
                            return res.status(400).json({success: false, error: `Insufficient stock. Available: ${currentStock}, Requested: ${qty}`});
                        }
                        newStock = currentStock - qty;
                    } else if (operation === 'add') {
                        newStock = currentStock + qty;
                    } else {
                        return res.status(400).json({success: false, error: "Invalid operation. Use 'add' or 'subtract'"});
                    }

                    // Update stock
                    await dbQuery.execute("UPDATE products SET remaining_stock = ?, updated_at = NOW() WHERE id = ?", [newStock, productId]);

                    // Log stock movement
                    await dbQuery.execute(`
          INSERT INTO stock_movements (product_id, movement_type, quantity, reason, notes, created_at)
          VALUES (?, ?, ?, ?, ?, NOW())
        `, [
                        productId,
                        operation === 'subtract' ? 'OUT' : 'IN',
                        qty,
                        operation === 'subtract' ? 'Sale transaction' : 'Stock adjustment',
                        `Stock ${
                            operation === 'subtract' ? 'reduced' : 'increased'
                        } via sales system integration`
                    ]);
                    res.json({
                        success: true,
                        previous_stock: currentStock,
                        new_stock: newStock,
                        quantity_changed: qty,
                        operation
                    });
                } catch (error) {
                    console.error("Error updating product stock:", error);
                    res.status(500).json({success: false, error: error.message});
                }
            });
            app.listen(PORT, () => {
                console.log(`🚀 Server running on port ${PORT}`);
                console.log(`🗄️  Database mode: MySQL`);
                console.log(`📊 MySQL Database: ${
                    process.env.DB_NAME || "products_manager"
                }`);
                console.log(`🌐 MySQL Host: ${
                    process.env.DB_HOST || "localhost"
                }:${
                    process.env.DB_PORT || 3306
                }`);
                console.log(`\n🔗 API Health Check: http://localhost:${PORT}/api/health`);
            });
        } catch (error) {
            console.error("Failed to start server:", error);
            process.exit(1);
        }
    }
    startServer();
