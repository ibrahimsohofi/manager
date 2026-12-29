// Supplier products: products of the catalogue (products_manager database) attached to a supplier.
// A product created from the supplier page is written to the catalogue through the products API
// with `supplier` (name) and `supplier_id` (id of the supplier in this app's database), so it shows
// in products_manager with its supplier and a supplier can list its own products
// (GET /api/products?supplierId=<id>).
import { PRODUCTS_MANAGER_API, buildUrl } from "../config/integration.js";

const base = () => PRODUCTS_MANAGER_API.BASE_URL || "";

const request = async (path, options = {}) => {
  const headers = options.body ? { "Content-Type": "application/json" } : {};
  let response;
  try {
    response = await fetch(`${base()}${path}`, { ...options, headers });
  } catch {
    const error = new Error("network");
    error.code = "network";
    throw error;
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

/** Products of the catalogue attached to one supplier (newest first). */
export const listSupplierProducts = async (supplierId) => {
  const data = await request(`/api/products?supplierId=${encodeURIComponent(supplierId)}&limit=100&sortBy=created_at&sortOrder=DESC`);
  return data?.products || [];
};

/** Categories of the catalogue (for the category select). */
export const listCatalogueCategories = async () => {
  const data = await request("/api/categories");
  return data?.categories || [];
};

/**
 * Adds a product to the catalogue (products_manager database), attached to the supplier.
 * @param {{supplierId: number, supplierName: string}} supplier
 * @param {object} product - name, category_id, purchase_price, selling_price, remaining_stock,
 *   min_stock_level, unit, sku, barcode
 */
export const createSupplierProduct = async (supplier, product) => {
  const payload = {
    name: product.name,
    category_id: product.category_id ?? null,
    purchase_price: Number(product.purchase_price) || 0,
    selling_price: Number(product.selling_price) || 0,
    remaining_stock: Number.parseInt(product.remaining_stock, 10) || 0,
    min_stock_level: Number.parseInt(product.min_stock_level, 10) || 0,
    unit: product.unit || "piece",
    sku: product.sku || null,
    barcode: product.barcode || null,
    // The supplier is attached automatically: this form always belongs to one supplier.
    supplier: supplier.supplierName || null,
    supplier_id: Number(supplier.supplierId) || null,
  };
  const data = await request("/api/products", { method: "POST", body: JSON.stringify(payload) });
  return { id: data?.id, ...payload };
};

export const productApiUrl = (path = "") => buildUrl(base(), path);
