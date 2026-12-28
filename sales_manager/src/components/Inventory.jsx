import {
  AlertTriangle,
  CheckSquare,
  Edit,
  Eye,
  Hash,
  HelpCircle,
  History,
  ImageIcon,
  Search,
  Square,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PRODUCTS_MANAGER_API, SALES_MANAGER_API } from "../config/integration.js";
import LogoLoader from "./LogoLoader";
import ProductForm from "./ProductForm";
import PriceHistory from "./PriceHistory";
import { Notice } from "./SupplierLedgerShared.jsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";
import { InlineSpinner } from "./ui/Spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./ui/tooltip";

const API_BASE_URL = PRODUCTS_MANAGER_API.BASE_URL;

// Helper to detect if input is an ID search (starts with @)
const parseSearchInput = (input) => {
  const trimmed = (input || "").trim();

  // Check for @ID pattern (@ followed by numbers)
  if (trimmed.startsWith("@")) {
    const idPart = trimmed.slice(1).trim();
    // Extract only numeric part after @
    const numericId = idPart.replace(/[^0-9]/g, "");
    return { mode: "id", value: numericId };
  }

  return { mode: "text", value: trimmed };
};

// One KPI card of the Stock page. The label sits next to the icon on the first row and the
// value gets the full width below it, so a long amount ("1 234 567,89 MAD") wraps inside the
// card instead of overflowing it. The currency is kept whole (never split mid-word) and the
// break happens between the amount and the currency; the amount itself may only break when
// even its own figures do not fit.
const splitCurrency = (value) => {
  const text = String(value ?? "");
  const match = text.match(/^(.*\S)[\s\u00A0\u202F\u2009]+(\S+)$/);
  return match ? { amount: match[1], unit: match[2] } : { amount: text, unit: "" };
};

const StatCard = ({ icon, tone, label, value }) => {
  const { amount, unit } = splitCurrency(value);
  return (
    <div className="min-w-0 rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800">
      <div className="flex items-center gap-3">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${tone}`}>
          {icon}
        </div>
        <h3 className="min-w-0 text-sm font-medium leading-snug text-gray-500 dark:text-gray-400">
          {label}
        </h3>
      </div>
      <p className="mt-3 min-w-0 whitespace-normal text-xl font-bold leading-tight text-gray-900 tabular-nums dark:text-white 2xl:text-2xl">
        <bdi dir="ltr">
          <span className="break-words [overflow-wrap:anywhere]">{amount}</span>
          {unit ? (
            <>
              {" "}
              <span className="whitespace-nowrap">{unit}</span>
            </>
          ) : null}
        </bdi>
      </p>
    </div>
  );
};

const Inventory = () => {
  const { t } = useTranslation();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [showLowStock, setShowLowStock] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [stats, setStats] = useState({});
  const [categories, setCategories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const debounceTimerRef = useRef(null);
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("");
  const [priceHistoryProduct, setPriceHistoryProduct] = useState(null);
  // Delete confirmation dialog (replaces window.confirm / alert)
  const [productToDelete, setProductToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  // Feedback banner for save / delete (replaces the browser alert boxes)
  const [notice, setNotice] = useState(null);
  const dismissNotice = useCallback(() => setNotice(null), []);

  // Parse search input to detect @ID mode
  const searchParsed = useMemo(() => parseSearchInput(searchTerm), [searchTerm]);
  const isIdMode = searchParsed.mode === "id";

  // Debounce search term (500ms delay)
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 500);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [searchTerm]);

  const fetchProducts = useCallback(async () => {
    try {
      setLoading(true);

      // Parse the debounced search term
      const parsed = parseSearchInput(debouncedSearchTerm);

      // Handle ID search mode
      if (parsed.mode === "id" && parsed.value) {
        const productId = Number.parseInt(parsed.value, 10);
        if (!Number.isNaN(productId) && productId > 0) {
          // Fetch single product by ID
          const response = await fetch(`${API_BASE_URL}/api/products/${productId}`);
          if (response.ok) {
            const data = await response.json();
            if (data.product) {
              setProducts([data.product]);
            } else {
              setProducts([]);
            }
          } else {
            setProducts([]);
          }
          return;
        }
      }

      // Regular text search
      const url = `${API_BASE_URL}/api/products?`;
      const params = new URLSearchParams();

      if (parsed.value) params.append("search", parsed.value);

      if (categoryFilter) params.append("category", categoryFilter);

      if (showLowStock) params.append("low_stock", "true");

      const response = await fetch(url + params.toString());
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      const data = await response.json();
      setProducts(data.products);
    } catch (error) {
      console.error("Error fetching products:", error);
      setError("Failed to fetch products");
    } finally {
      setLoading(false);
    }
  }, [debouncedSearchTerm, categoryFilter, showLowStock]);

  // Initial load
  useEffect(() => {
    fetchStats();
    fetchCategories();
    fetchSuppliers();
  }, []);

  // Refetch products when filters change
  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const fetchStats = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/stats`);
      if (response.ok) {
        const data = await response.json();
        setStats(data.stats);
      }
    } catch (error) {
      console.error("Error fetching stats:", error);
    }
  };

  const fetchCategories = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/categories`);
      if (response.ok) {
        const data = await response.json();
        setCategories(data.categories);
      }
    } catch (error) {
      console.error("Error fetching categories:", error);
    }
  };

  // Suppliers come from the suppliers page (GET /api/suppliers on the sales API): editing a
  // product picks its supplier name, which is stored in the product's `supplier` column.
  const fetchSuppliers = async () => {
    try {
      const response = await fetch(`${SALES_MANAGER_API.BASE_URL}/api/suppliers?`);
      if (response.ok) {
        const data = await response.json();
        const list = Array.isArray(data) ? data : data?.suppliers;
        setSuppliers(Array.isArray(list) ? list : []);
      }
    } catch (error) {
      console.error("Error fetching suppliers:", error);
    }
  };

  const openDeleteDialog = (product) => {
    setDeleteFailed(false);
    setProductToDelete(product);
  };

  const closeDeleteDialog = () => {
    if (deleting) return;
    setProductToDelete(null);
    setDeleteFailed(false);
  };

  // Confirmation dialog "Supprimer": the product is removed only after the API answered ok.
  // event.preventDefault() keeps the Radix action from closing the dialog while the request runs.
  const confirmDeleteProduct = async (event) => {
    event?.preventDefault();
    if (!productToDelete || deleting) return;

    setDeleting(true);
    setDeleteFailed(false);
    try {
      const response = await fetch(`${API_BASE_URL}/api/products/${productToDelete.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw new Error(`Failed to delete product (HTTP ${response.status})`);
      }

      setProductToDelete(null);
      setNotice({ tone: "ok", text: t("common.productDeleted") });
      fetchProducts();
      fetchStats();
    } catch (error) {
      console.error("Error deleting product:", error);
      setDeleteFailed(true);
    } finally {
      setDeleting(false);
    }
  };

  const formatCurrency = (amount) => {
    if (!amount && amount !== 0) return "N/A";

    return new Intl.NumberFormat("fr-MA", {
      style: "currency",
      currency: "MAD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  };

  const getStockStatusColor = (product) => {
    if (product.remaining_stock <= product.min_stock_level)
      return "text-red-600 bg-red-100";

    if (product.remaining_stock <= product.min_stock_level * 1.5)
      return "text-yellow-600 bg-yellow-100";

    return "text-green-600 bg-green-100";
  };

  const handleSaveProduct = async (formData) => {
    try {
      const url = editingProduct
        ? `${API_BASE_URL}/api/products/${editingProduct.id}`
        : `${API_BASE_URL}/api/products`;

      const method = editingProduct ? "PUT" : "POST";

      // Map the form fields to the products API contract (remaining_stock, category_id,
      // supplier name + optional sku / barcode). previous_remaining_stock lets the API tell a
      // restock from a sale made while the form was open.
      const payload = {
        name: formData.name,
        description: formData.description,
        category_id: formData.category_id || null,
        purchase_price: formData.purchase_price,
        selling_price: formData.selling_price,
        remaining_stock: formData.remaining_stock,
        min_stock_level: formData.min_stock_level || 10,
        supplier: formData.supplier || null,
        sku: formData.sku || null,
        barcode: formData.barcode || null,
        image_url: formData.image_url || null,
      };
      if (editingProduct) {
        payload.id = editingProduct.id;
        payload.previous_remaining_stock = editingProduct.remaining_stock;
      }

      const response = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        fetchProducts();
        fetchStats();
        setShowAddForm(false);
        setNotice({
          tone: "ok",
          text: editingProduct
            ? t("inventory.productUpdated")
            : t("inventory.productAdded"),
        });
        setEditingProduct(null);
      } else {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || "Failed to save product");
      }
    } catch (error) {
      console.error("Error saving product:", error);
      setNotice({
        tone: "error",
        text: `${t("common.error")} : ${error.message || "Error saving product"}`,
      });
    }
  };

  const handleEditProduct = (product) => {
    setEditingProduct(product);
    setShowAddForm(true);
  };

  const handleCancelForm = () => {
    setShowAddForm(false);
    setEditingProduct(null);
  };

  if (loading && products.length === 0) {
    return (
      <div className="flex h-96 items-center justify-center">
        <LogoLoader width={380} label={t("common.loading")} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
            {t("inventory.title")}
          </h2>
        </div>
        <button
          onClick={() => setShowAddForm(true)}
          className="mt-4 sm:mt-0 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-medium transition-colors duration-200"
        >
          {t("inventory.addProduct")}
        </button>
      </div>

      <Notice notice={notice} onDismiss={dismissNotice} />

      {/* Stats Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 xl:grid-cols-4">
        <StatCard
          tone="bg-blue-100 dark:bg-blue-900/30"
          label={t("inventoryPage.totalProducts")}
          value={stats.totalProducts || 0}
          icon={
            <svg
              className="h-6 w-6 text-blue-600 dark:text-blue-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
              />
            </svg>
          }
        />

        <StatCard
          tone="bg-green-100 dark:bg-green-900/30"
          label={t("inventoryPage.stockValue")}
          value={formatCurrency(stats.totalStockValue || 0)}
          icon={
            <svg
              className="h-6 w-6 text-green-600 dark:text-green-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1"
              />
            </svg>
          }
        />

        <StatCard
          tone="bg-purple-100 dark:bg-purple-900/30"
          label={t("inventoryPage.costValue")}
          value={formatCurrency(stats.stockCostValue || stats.totalCost || 0)}
          icon={
            <svg
              className="h-6 w-6 text-purple-600 dark:text-purple-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
              />
            </svg>
          }
        />

        <StatCard
          tone="bg-red-100 dark:bg-red-900/30"
          label={t("inventoryPage.lowStockItems")}
          value={stats.lowStockCount || 0}
          icon={
            <svg
              className="h-6 w-6 text-red-600 dark:text-red-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.966-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z"
              />
            </svg>
          }
        />
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t("inventoryPage.searchProducts")}
            </label>
            <TooltipProvider>
              <div className="relative flex items-center gap-2">
                <div className="relative flex-1">
                  {/* Dynamic icon based on search mode */}
                  {isIdMode ? (
                    <Hash className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-amber-600 dark:text-amber-400 pointer-events-none" />
                  ) : (
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                  )}
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={t("inventoryPage.searchPlaceholder", "Rechercher par nom ou @ID...")}
                    className={`w-full pl-10 pr-20 py-2 border rounded-md shadow-sm focus:outline-none transition-all duration-200 dark:text-white ${
                      isIdMode
                        ? "border-amber-300 focus:ring-amber-400 focus:border-amber-400 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-700"
                        : "border-gray-300 dark:border-gray-600 focus:ring-blue-500 focus:border-blue-500 dark:bg-gray-700"
                    }`}
                  />
                  {/* ID mode indicator badge */}
                  {isIdMode && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 px-2 py-0.5 text-xs font-medium rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 border border-amber-300 dark:border-amber-700">
                      ID: {searchParsed.value || "..."}
                    </div>
                  )}
                </div>

                {/* Help Tooltip */}
                <Tooltip delayDuration={300}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="flex-shrink-0 p-2 text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 transition-colors"
                    >
                      <HelpCircle className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-xs">
                    <div className="space-y-2 p-1">
                      <p className="font-semibold">{t('search.helpTitle', 'Astuce de recherche')}</p>
                      <div className="space-y-1 text-xs">
                        <p>
                          <span className="font-mono bg-gray-100 dark:bg-gray-800 px-1 rounded">@123</span>
                          {' '}{t('search.helpIdSearch', '→ Rechercher par ID produit')}
                        </p>
                        <p>
                          <span className="font-mono bg-gray-100 dark:bg-gray-800 px-1 rounded">texte</span>
                          {' '}{t('search.helpTextSearch', '→ Rechercher par nom')}
                        </p>
                      </div>
                    </div>
                  </TooltipContent>
                </Tooltip>
              </div>
            </TooltipProvider>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Category
            </label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm focus:outline-none focus:ring-blue-500 focus:border-blue-500 dark:bg-gray-700 dark:text-white"
            >
              <option value="">{t("inventoryPage.allCategories")}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <label className="flex items-start h-1/2">
              <input
                type="checkbox"
                checked={showLowStock}
                onChange={(e) => setShowLowStock(e.target.checked)}
                className="rounded border-gray-300 text-blue-600 shadow-sm focus:border-blue-300 focus:ring focus:ring-blue-200 focus:ring-opacity-50"
              />
              <span className="ml-2 text-sm text-gray-700 dark:text-gray-300">
                {t('inventoryPage.showLowStock')}
              </span>
            </label>
          </div>

          <div className="flex items-end">
            <button
              onClick={() => {
                setSearchTerm("");
                setCategoryFilter("");
                setShowLowStock(false);
              }}
              className="w-full bg-gray-100 hover:bg-gray-200 dark:bg-gray-600 dark:hover:bg-gray-500 text-gray-700 dark:text-gray-300 px-4 py-2 rounded-md transition-colors duration-200"
            >
               {t('inventoryPage.clearFilters')}
            </button>
          </div>
        </div>
      </div>

      {/* Products Table */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700 table-fixed">
            <thead className="bg-gray-50 dark:bg-gray-700 ">
              <tr>
                <th className="px-6 py-3 text-center text-sm font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                   {t('inventoryPage.image')}
                </th>
                <th className="px-6 py-3 text-center text-sm font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                  Product
                </th>
                {/* <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                    SKU/Barcode
                                </th> */}
                <th className="px-6 py-3 text-center text-sm font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                   {t('inventoryPage.category')}
                </th>
                <th className="px-6 py-3 text-right text-sm font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider min-w-[120px]">
                 {t('inventoryPage.price')}
                </th>
                <th className="px-6 py-3 text-center text-sm font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                {t('inventoryPage.stock')}
                </th>
                <th className="px-6 py-3 text-center text-sm font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                 {t('inventoryPage.supplier')}
                </th>
                <th className="px-6 py-3 text-right text-sm font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                 {t('inventoryPage.actions')}
                </th>
              </tr>
            </thead>
            <tbody className="bg-white text-left dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
              {products.map((product) => (
                <tr
                  key={product.id}
                  className="hover:bg-gray-50 dark:hover:bg-gray-700"
                >
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="text-sm font-medium text-gray-900 dark:text-white">
                      <img
                        className="rounded-md h-14 bg-white w-14"
                        src={
                          product.image_url
                            ? product.image_url
                            : "./placeholder.png"
                        }
                        alt={product.name}
                      />
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div>
                      <div className="text-sm font-medium text-gray-900 dark:text-white">
                        {product.name}
                      </div>

                      {product.description && (
                        <div className="text-sm text-gray-500 dark:text-gray-400">
                          {product.description}
                        </div>
                      )}
                    </div>
                  </td>
                  {/* <td className="px-6 py-4 whitespace-nowrap">
                                        <div className="text-sm text-gray-900 dark:text-white">
                                            {
                                            product.sku && <div>SKU: {
                                                product.sku
                                            }</div>
                                        }
                                            {
                                            product.barcode && <div className="text-gray-500">BC: {
                                                product.barcode
                                            }</div>
                                        } </div>
                                    </td> */}
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className="inline-flex px-2 py-1 text-xs font-semibold rounded-full bg-blue-100 text-blue-800">
                      {product.category_name}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white text-right min-w-[120px]">
                    <div className="font-medium">
                      {formatCurrency(product.selling_price)}
                    </div>
                    {product.cost && (
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        Cost: {formatCurrency(product.cost)}
                      </div>
                    )}
                  </td>
                  <td className="px-6 py-2 whitespace-nowrap">
                    <span
                      className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${getStockStatusColor(product)}`}
                    >
                      {product.remaining_stock}
                      {product.unit}
                    </span>
                    <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      Min: {product.min_stock_level}
                    </div>
                  </td>
                  <td className="px-6 py-2 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                    {product.supplier_name || product.supplier || t("inventoryPage.noSupplier")}
                  </td>
                  <td className="px-6 py-2 whitespace-nowrap text-right text-sm font-medium">
                    <div className=" flex gap-2 justify-center items-center">
                      <Button
                        className="text-purple-700 hover:bg-purple-100 hover:text-purple-800 border border-gray-300 dark:border dark:border-gray-700"
                        variant="outline"
                        size="sm"
                        onClick={() => setPriceHistoryProduct(product)}
                        title={t("priceHistory.title", "Price History")}
                      >
                        <History className="h-4 w-4" />
                      </Button>
                      <Button
                        className="text-blue-700 hover:bg-blue-100  hover:text-blue-800  border border-gray-300 dark:border dark:border-gray-700"
                        variant="outline"
                        size="sm"
                        onClick={() => handleEditProduct(product)}
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button
                        key={product.id}
                        className="text-[#D32F2F] hover:bg-red-50  hover:text-red-700  border border-gray-300 dark:border dark:border-gray-700"
                        variant="outline"
                        size="sm"
                        onClick={() => openDeleteDialog(product)}
                      >
                        <Trash2 className="h-10 w-10" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {products.length === 0 && !loading && (
          <div className="text-center py-12">
            <svg
              className="mx-auto h-12 w-12 text-gray-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
              />
            </svg>
            <h3 className="mt-2 text-sm font-medium text-gray-900 dark:text-white">
              No products found
            </h3>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {searchTerm || categoryFilter || showLowStock
                ? "Try adjusting your filters"
                : "Get started by adding your first product"}
            </p>
          </div>
        )}{" "}
      </div>

      {error && (
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded">
          {error}
        </div>
      )}

      {/* Product Form Modal */}
      {showAddForm && (
        <ProductForm
          product={editingProduct}
          onSave={handleSaveProduct}
          onCancel={handleCancelForm}
          suppliers={suppliers}
          categories={categories}
        />
      )}

      {/* Delete confirmation dialog (replaces the browser prompt) */}
      <AlertDialog
        open={productToDelete !== null}
        onOpenChange={(open) => {
          if (!open) closeDeleteDialog();
        }}
      >
        <AlertDialogContent className="max-w-md gap-5 rounded-xl border-gray-200 bg-white p-6 text-gray-900 shadow-2xl dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100">
          <AlertDialogHeader className="gap-2 text-start">
            <AlertDialogTitle className="flex items-center gap-3 text-lg font-semibold text-gray-900 dark:text-white">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </span>
              {t("inventory.deleteDialog.title")}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-gray-600 dark:text-gray-300">
              {t("inventory.deleteDialog.text")}
              {productToDelete?.name && (
                <span className="mt-1 block font-medium text-gray-900 dark:text-gray-100">
                  {productToDelete.name}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {deleteFailed && (
            <p
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300"
            >
              {t("common.productDeleteError")}
            </p>
          )}

          <AlertDialogFooter className="gap-2 sm:gap-3 sm:space-x-0">
            <AlertDialogCancel
              type="button"
              onClick={closeDeleteDialog}
              disabled={deleting}
              className="mt-0 border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              {t("inventory.deleteDialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              type="button"
              onClick={confirmDeleteProduct}
              disabled={deleting}
              className="bg-red-600 text-white shadow-sm hover:bg-red-700 focus-visible:ring-red-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deleting ? (
                <>
                  <InlineSpinner size="xs" />
                  {t("common.loading")}
                </>
              ) : (
                t("inventory.deleteDialog.confirm")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Price History Modal */}
      {priceHistoryProduct && (
        <PriceHistory
          productId={priceHistoryProduct.id}
          productName={priceHistoryProduct.name}
          isVisible={!!priceHistoryProduct}
          onClose={() => setPriceHistoryProduct(null)}
        />
      )}
    </div>
  );
};

export default Inventory;
