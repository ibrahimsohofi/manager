import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Package, TrendingUp, AlertTriangle, ArrowLeft, Edit, Download, CheckSquare, Square, FileSpreadsheet, BarChart3, BarChart3Icon, RotateCcw, SearchX } from "lucide-react";
import * as XLSX from 'xlsx';
import { Navbar } from "./components/Navbar";
import { ProductTable } from "./components/ProductTable";
import { ProductForm } from "./components/ProductForm";
import { SearchBar, type SearchMode, parseSearchInput } from "./components/SearchBar";
import { CategoryFilter } from "./components/CategoryFilter";
import { StockStatusFilter } from "./components/StockStatusFilter";
import { SortSelect } from "./components/SortSelect";
import { SavedViewsMenu } from "./components/SavedViewsMenu";
import {
  DEFAULT_FILTERS,
  type InventoryFilters,
  type SortField,
  type SortOrder,
  type StockStatusFilter as StockStatusValue,
  isDefaultFilters,
} from "./lib/savedViews";
import { isFromRecentlyViewed, recordProductView, removeRecentProduct } from "./lib/recentlyViewed";
import { RecentlyViewedProducts } from "./components/RecentlyViewedProducts";
import { cn } from "./lib/utils";
import { ProductTableSkeleton } from "./components/ProductTableSkeleton";
import { StatsCardsSkeleton } from "./components/StatsCardsSkeleton";
import { PageLoading } from "./components/ui/Spinner";
import { Pagination } from "./components/ui/Pagination";
import { Card, CardContent, CardHeader, CardTitle } from "./components/ui/card";
import { Button } from "./components/ui/button";
import { Toaster, toast } from "sonner";
import type { Product, Category, DashboardStats } from "./types";
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { ViewProduct } from "./components/ViewProduct";
import { ProductNotFound } from "./components/ProductNotFound";
import { useDebounce } from "./hooks/useDebounce";
import { useGoBack } from "./hooks/useGoBack";
import { api } from "./services/api";

function ViewProductPage({
  categories,
}: {
  products: Product[];
  categories: Category[];
}) {
  const { id } = useParams();
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchProduct = async () => {
      if (!id) return;

      try {
        setLoading(true);
        setError(null);
        const productId = Number(id);

        if (Number.isNaN(productId)) {
          setError("Invalid product ID");
          return;
        }

        const response = await api.getProductById(productId);

        if (response.success && response.product) {
          setProduct(response.product);
        } else {
          setError(response.error || "Product not found");
        }
      } catch (err) {
        console.error("Error fetching product:", err);
        setError("Failed to load product");
      } finally {
        setLoading(false);
      }
    };

    fetchProduct();
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800">
        <Navbar />
        <div className="flex items-center justify-center py-20">
          <PageLoading />
        </div>
      </div>
    );
  }

  if (error || !product) {
    return <ProductNotFound productId={id} />;
  }

  return <ViewProduct product={product} categories={categories} />;
}

// MySQL DECIMAL sums can arrive as strings: coerce every stat to a number
function toDashboardStats(raw: Partial<DashboardStats>): DashboardStats {
  const num = (value: unknown) => Number(value) || 0;
  return {
    totalProducts: num(raw.totalProducts),
    lowStockCount: num(raw.lowStockCount),
  };
}

function Dashboard() {
  const { i18n, t } = useTranslation();
  const [searchTerm, setSearchTerm] = useState("");
  // Raw text of the search box ("@12" or plain text): what a saved view stores
  const [searchInput, setSearchInput] = useState(DEFAULT_FILTERS.search);
  const [searchMode, setSearchMode] = useState<SearchMode>("text");
  const [selectedCategory, setSelectedCategory] = useState<string>(DEFAULT_FILTERS.category);
  const [stockStatus, setStockStatus] = useState<StockStatusValue>(DEFAULT_FILTERS.stockStatus);
  const [sortBy, setSortBy] = useState<SortField>(DEFAULT_FILTERS.sortBy);
  const [sortOrder, setSortOrder] = useState<SortOrder>(DEFAULT_FILTERS.sortOrder);
  const [currentPage, setCurrentPage] = useState(1);
  // Only the latest product request may update the table (several controls can change at once)
  const productsRequestId = useRef(0);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [showStats,setShowStats]=useState(false);

  // Export functionality states
  const [isExportMode, setIsExportMode] = useState(false);
  const [selectedProducts, setSelectedProducts] = useState<Set<number>>(new Set());
  const [isExporting, setIsExporting] = useState(false);

  // Real data state for MySQL
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [stats, setStats] = useState<DashboardStats>({
    totalProducts: 0,
    lowStockCount: 0
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pagination state
  const [pagination, setPagination] = useState({
    currentPage: 1,
    totalPages: 1,
    totalItems: 0,
    itemsPerPage: 50,
    hasNextPage: false,
    hasPrevPage: false
  });

  // Add page statistics calculation after all state declarations
  const pageStats = useMemo(() => {
    const pageProducts = products || [];
    const totalPageProducts = pageProducts.length;
    const totalPageStockValue = pageProducts.reduce((sum, product) => {
      return sum + (Number(product.selling_price) || 0) * (Number(product.remaining_stock) || 0);
    }, 0);
    const lowPageStockCount = pageProducts.filter(product =>
      (product.remaining_stock || 0) <= (product.min_stock_level || 0)
    ).length;

    return {
      totalPageProducts,
      totalPageStockValue,
      lowPageStockCount
    };
  }, [products]);

  // Initialize data from MySQL API
  // biome-ignore lint/correctness/useExhaustiveDependencies: load once on mount (t is only used for the error message)
  useEffect(() => {
    const initializeData = async () => {
      try {
        setError(null);
        const [productsResult, categoriesResult, statsResult] = await Promise.all([
          api.getProducts("", "all", 1, 50),
          api.getCategories(),
          api.getStats()
        ]);

        if (productsResult.success) {
          setProducts(productsResult.products);
          if (productsResult.pagination) {
            setPagination(productsResult.pagination);
          }
        } else {
          throw new Error('Failed to fetch products');
        }

        if (categoriesResult.success) {
          setCategories(categoriesResult.categories);
        } else {
          throw new Error('Failed to fetch categories');
        }

        if (statsResult.success) {
          setStats(toDashboardStats(statsResult.stats));
        } else {
          throw new Error('Failed to fetch stats');
        }

        setIsInitialLoad(false);
      } catch (error) {
        console.error('Error initializing data:', error);
        setError(error instanceof Error ? error.message : t('toast.failedToConnectDatabase'));
        setIsInitialLoad(false);
      }
    };

    initializeData();
  }, []);

  // Debounce search term to avoid excessive API calls. Kept as state so that applying a
  // saved view can set it at once (one request with every restored control).
  const [debouncedSearch, setDebouncedSearch] = useState(searchTerm);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Fetch data when search, category, stock status, sort, or page changes
  useEffect(() => {
    const fetchData = async () => {
      if (isInitialLoad) return;

      const requestId = ++productsRequestId.current;
      const isStale = () => requestId !== productsRequestId.current;
      setIsLoading(true);
      try {
        // Handle ID search mode
        if (searchMode === 'id' && debouncedSearch) {
          const productId = Number.parseInt(debouncedSearch, 10);
          if (!Number.isNaN(productId) && productId > 0) {
            const result = await api.getProductById(productId);
            if (isStale()) return;
            if (result.success && result.product) {
              setProducts([result.product]);
              setPagination({
                currentPage: 1,
                totalPages: 1,
                totalItems: 1,
                itemsPerPage: 1,
                hasNextPage: false,
                hasPrevPage: false
              });
            } else {
              setProducts([]);
              setPagination({
                currentPage: 1,
                totalPages: 0,
                totalItems: 0,
                itemsPerPage: 50,
                hasNextPage: false,
                hasPrevPage: false
              });
              toast.error(t('products.notFoundById', 'Produit non trouvé avec cet ID'));
            }
          } else {
            // Empty search in ID mode - show all products
            const result = await api.getProducts('', selectedCategory, currentPage, 50, sortBy, sortOrder, stockStatus);
            if (isStale()) return;
            if (result.success) {
              setProducts(result.products);
              if (result.pagination) {
                setPagination(result.pagination);
              }
            }
          }
        } else {
          // Regular text search
          const result = await api.getProducts(debouncedSearch, selectedCategory, currentPage, 50, sortBy, sortOrder, stockStatus);
          if (isStale()) return;
          if (result.success) {
            setProducts(result.products);
            if (result.pagination) {
              setPagination(result.pagination);
            }
          }
        }
      } catch (error) {
        if (isStale()) return;
        console.error('Error fetching data:', error);
        toast.error('Failed to fetch products');
      } finally {
        if (!isStale()) setIsLoading(false);
      }
    };

    fetchData();
  }, [debouncedSearch, selectedCategory, stockStatus, sortBy, sortOrder, currentPage, isInitialLoad, searchMode, t]);

  // Reset to first page when search, category, or search mode changes
  // biome-ignore lint/correctness/useExhaustiveDependencies: the dependencies are the triggers of this reset
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, selectedCategory, searchMode]);

  // Current dashboard controls, as stored by a saved view (raw search text, "@12" included)
  const currentFilters = useMemo<InventoryFilters>(
    () => ({
      search: searchInput,
      category: selectedCategory,
      stockStatus,
      sortBy,
      sortOrder,
    }),
    [searchInput, selectedCategory, stockStatus, sortBy, sortOrder]
  );
  const hasActiveFilters = !isDefaultFilters(currentFilters);

  // Filter / sort changes go back to page 1 in the same render: one request, never a
  // request for a page that may not exist with the new filters
  const handleCategoryChange = useCallback((value: string) => {
    setSelectedCategory(value);
    setCurrentPage(1);
  }, []);

  const handleStockStatusChange = useCallback((value: StockStatusValue) => {
    setStockStatus(value);
    setCurrentPage(1);
  }, []);

  const handleSortChange = useCallback(
    (value: Pick<InventoryFilters, "sortBy" | "sortOrder">) => {
      setSortBy(value.sortBy);
      setSortOrder(value.sortOrder);
      setCurrentPage(1);
    },
    []
  );

  // Restore every control of a saved view (or the defaults) at once, so the table makes a
  // single request with all of them. The search skips both debounces: the box shows the
  // restored text and the request starts immediately.
  const applyFilters = useCallback(
    (next: InventoryFilters) => {
      const parsed = parseSearchInput(next.search);
      let category = next.category;
      // A view can outlive its category: fall back to every category instead of an empty table
      if (category !== "all" && !categories.some((c) => String(c.id) === category)) {
        category = "all";
        toast.warning(t("views.toast.categoryMissing"));
      }
      setSearchInput(next.search);
      setSearchTerm(parsed.value);
      setDebouncedSearch(parsed.value);
      setSearchMode(parsed.mode);
      setSelectedCategory(category);
      setStockStatus(next.stockStatus);
      setSortBy(next.sortBy);
      setSortOrder(next.sortOrder);
      setCurrentPage(1);
    },
    [categories, t]
  );

  // Re-read the current page with every active control (after a save / delete). Takes the
  // request slot so an older in-flight filter request cannot overwrite the fresh data.
  const reloadCurrentPage = async () => {
    const requestId = ++productsRequestId.current;
    try {
      const result = await api.getProducts(debouncedSearch, selectedCategory, currentPage, 50, sortBy, sortOrder, stockStatus);
      if (requestId !== productsRequestId.current) return; // a newer request owns the table
      if (!result.success) {
        throw new Error("Failed to refresh products");
      }
      setProducts(result.products);
      if (result.pagination) {
        setPagination(result.pagination);
      }
    } finally {
      if (requestId === productsRequestId.current) setIsLoading(false);
    }
  };

  // Initialize RTL support based on current language
  useEffect(() => {
    const currentLang = i18n.language;
    document.dir = currentLang === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = currentLang;
    if (currentLang === "ar") {
      document.body.classList.add("rtl");
    } else {
      document.body.classList.remove("rtl");
    }
  }, [i18n.language]);

  // Refresh stats after product changes
  const refreshStats = async () => {
    try {
      const statsResult = await api.getStats();
      if (statsResult.success) {
        setStats(toDashboardStats(statsResult.stats));
      }
    } catch (error) {
      console.error('Error refreshing stats:', error);
    }
  };

  // Product management handlers
  const handleProductSave = async (
    productData: Omit<Product, "id" | "created_at" | "updated_at" | "category_name">
  ) => {
    const isEdit = Boolean(editingProduct);

    // 1) Save. Failures are rethrown: ProductForm only resets + closes after
    //    onSave resolves, so the dialog stays open with the user's changes.
    let result: { success: boolean; error?: string };
    try {
      result = editingProduct
        ? await api.updateProduct({
            ...productData,
            id: editingProduct.id,
            // Stock seen when the form opened: the API records only the increase as a purchase
            previous_remaining_stock: Number(editingProduct.remaining_stock) || 0
          })
        : await api.createProduct(productData);
    } catch (error) {
      console.error("Error saving product:", error);
      toast.error(t("messages.errorSaving"));
      throw error;
    }

    if (!result.success) {
      toast.error(result.error || t("messages.errorSaving"));
      throw new Error(result.error || "Failed to save product");
    }

    // 2) Saved: close and confirm now, so a refresh problem below can neither
    //    keep the dialog open nor be reported as a failed save.
    setIsFormOpen(false);
    setEditingProduct(null);
    toast.success(t(isEdit ? "messages.productUpdated" : "messages.productAdded"));

    // 3) Refresh the list (own message) and the stats (refreshStats logs its own errors)
    try {
      await reloadCurrentPage();
    } catch (error) {
      console.error("Product saved, but refreshing the list failed:", error);
      toast.warning(t("messages.savedRefreshFailed"));
    }
    await refreshStats();
  };

  const handleProductDelete = async (productId: number) => {
    try {
      const result = await api.deleteProduct(productId);
      if (result.success) {
        removeRecentProduct(productId);
        // Refresh data after successful delete (keeps the active filters and sort)
        await reloadCurrentPage();

        await refreshStats();
        toast.success('Product deleted!');
      } else {
        toast.error(result.error || 'Failed to delete product');
      }
    } catch (error) {
      console.error("Error deleting product:", error);
      toast.error('Failed to delete product');
    }
  };

  const handleEditProduct = (product: Product) => {
    try {
      console.log("Editing product:", product);

      if (!product || !product.id) {
        console.error("Invalid product data:", product);
        toast.error(t("messages.errorLoading"));
        return;
      }

      setEditingProduct(product);
      setIsFormOpen(true);
    } catch (error) {
      console.error("Error in handleEditProduct:", error);
      toast.error(t("messages.errorLoading"));
    }
  };

  const handleAddProduct = () => {
    setEditingProduct(null);
    setIsFormOpen(true);
  };

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Enhanced export functionality handlers
  const handleToggleExportMode = () => {
    setIsExportMode(!isExportMode);
    setSelectedProducts(new Set()); // Clear selections when toggling
  };

  const handleSelectProduct = (productId: number) => {
    const newSelected = new Set(selectedProducts);
    if (newSelected.has(productId)) {
      newSelected.delete(productId);
    } else {
      newSelected.add(productId);
    }
    setSelectedProducts(newSelected);
  };

  // Enhanced Select All with two modes
  const handleSelectAllVisible = () => {
    if (selectedProducts.size > 0 && products.every(p => selectedProducts.has(p.id))) {
      // If all visible are selected, deselect all visible
      const newSelected = new Set(selectedProducts);
      for (const p of products) newSelected.delete(p.id);
      setSelectedProducts(newSelected);
    } else {
      // Select all visible products
      const newSelected = new Set(selectedProducts);
      for (const p of products) newSelected.add(p.id);
      setSelectedProducts(newSelected);
    }
  };

  const handleSelectAllProducts = async () => {
    try {
      // Fetch all products to get complete list
      const allProductsResult = await api.getProducts("", "all", 1, 10000); // Large limit to get all products
      if (allProductsResult.success) {
        if (selectedProducts.size === allProductsResult.products.length) {
          // If all products are selected, deselect all
          setSelectedProducts(new Set());
        } else {
          // Select ALL products from database
          setSelectedProducts(new Set(allProductsResult.products.map(p => p.id)));
        }
      }
    } catch (error) {
      console.error('Error fetching all products:', error);
      toast.error('Failed to fetch all products');
    }
  };

  // Enhanced export function that works with all products
  const handleExportToExcel = async () => {
    if (selectedProducts.size === 0) {
      toast.error(t('toast.selectAtLeastOneProduct'));
      return;
    }

    setIsExporting(true);
    try {
      // Get all products from database to find selected ones
      const allProductsResult = await api.getProducts("", "all", 1, 10000);
      if (!allProductsResult.success) {
        throw new Error('Failed to fetch products for export');
      }

      // Filter selected products from complete database
      const selectedProductsData = allProductsResult.products.filter(p => selectedProducts.has(p.id));

      // Prepare data for Excel export
      const exportData = selectedProductsData.map(product => ({
        [t('export.fields.name')]: product.name,
        [t('export.fields.description')]: product.description || '',
        [t('export.fields.category')]: product.category_name || '',
        [t('export.fields.sellingPrice')]: product.selling_price,
        [t('export.fields.purchasePrice')]: product.purchase_price,
        [t('export.fields.stock')]: product.remaining_stock,
        [t('export.fields.minStockLevel')]: product.min_stock_level,
        [t('export.fields.supplier')]: product.supplier || '',
        [t('export.fields.location')]: product.location || '',
        [t('export.fields.stockValue')]: (Number(product.selling_price) || 0) * (Number(product.remaining_stock) || 0),
        [t('export.fields.createdAt')]: new Date(product.created_at).toLocaleDateString(),
        [t('export.fields.updatedAt')]: new Date(product.updated_at).toLocaleDateString()
      }));

      // Create workbook and worksheet
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(exportData);

      // Auto-size columns
      const colWidths = Object.keys(exportData[0] || {}).map(() => ({ wch: 20 }));
      ws['!cols'] = colWidths;

      // Add worksheet to workbook
      XLSX.utils.book_append_sheet(wb, ws, 'Products');

      // Generate filename with current date
      const now = new Date();
      const filename = `products_export_${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}-${now.getDate().toString().padStart(2, '0')}.xlsx`;

      // Download the file
      XLSX.writeFile(wb, filename);

      toast.success(t('toast.exportSuccess', { count: selectedProducts.size }));

      // Exit export mode
      setIsExportMode(false);
      setSelectedProducts(new Set());
    } catch (error) {
      console.error('Export error:', error);
      toast.error(t('toast.exportFailed'));
    } finally {
      setIsExporting(false);
    }
  };

  // New inventory export function with specific format
  const handleExportInventoryToExcel = async () => {
    if (selectedProducts.size === 0) {
      toast.error(t('toast.selectAtLeastOneProduct'));
      return;
    }

    setIsExporting(true);
    try {
      // Get all products from database to find selected ones
      const allProductsResult = await api.getProducts("", "all", 1, 10000);
      if (!allProductsResult.success) {
        throw new Error('Failed to fetch products for export');
      }

      // Filter selected products from complete database
      const selectedProductsData = allProductsResult.products.filter(p => selectedProducts.has(p.id));

      // Prepare data for Excel export with specific format (manual entry columns left empty)
      const exportData = selectedProductsData.map(product => ({
        [t('export.inventoryFields.id')]: product.id,
        [t('export.inventoryFields.name')]: product.name,
        [t('export.inventoryFields.quantity')]: '', // Empty for manual entry
        [t('export.inventoryFields.unitPrice')]: Number(product.selling_price) || 0,
        [t('export.inventoryFields.totalPrice')]: '' // Empty for manual entry
      }));

      // Add total row at the bottom (empty for manual entry)
      const totalRow = {
        [t('export.inventoryFields.id')]: '',
        [t('export.inventoryFields.name')]: t('export.inventoryFields.total'),
        [t('export.inventoryFields.quantity')]: '',
        [t('export.inventoryFields.unitPrice')]: '',
        [t('export.inventoryFields.totalPrice')]: '' // Empty for manual entry
      };

      // Combine data with total row
      const finalData = [...exportData, totalRow];

      // Create workbook and worksheet
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(finalData);

      // Auto-size columns
      const colWidths = [
        { wch: 10 }, // ID column
        { wch: 30 }, // Name column
        { wch: 12 }, // Quantity column
        { wch: 15 }, // Unit Price column
        { wch: 15 }  // Total Price column
      ];
      ws['!cols'] = colWidths;

      // Style the total row (make it bold)
      const totalRowIndex = finalData.length;
      const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:E1');

      // Add bold formatting to the total row
      for (let col = range.s.c; col <= range.e.c; col++) {
        const cellAddress = XLSX.utils.encode_cell({ r: totalRowIndex - 1, c: col });
        if (ws[cellAddress]) {
          ws[cellAddress].s = {
            font: { bold: true },
            fill: { fgColor: { rgb: "FFFFCC" } }
          };
        }
      }

      // Add worksheet to workbook
      XLSX.utils.book_append_sheet(wb, ws, 'Inventaire');

      // Generate filename with current date
      const now = new Date();
      const filename = `inventaire_export_${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}-${now.getDate().toString().padStart(2, '0')}.xlsx`;

      // Download the file
      XLSX.writeFile(wb, filename);

      toast.success(t('export.inventoryExportSuccess'));

      // Exit export mode
      setIsExportMode(false);
      setSelectedProducts(new Set());
    } catch (error) {
      console.error('Inventory export error:', error);
      toast.error(t('toast.exportFailed'));
    } finally {
      setIsExporting(false);
    }
  };

  // Helper functions for UI indicators
  const getSelectedFromVisible = () => {
    return products.filter(p => selectedProducts.has(p.id)).length;
  };

  const getAllVisibleSelected = () => {
    return products.length > 0 && products.every(p => selectedProducts.has(p.id));
  };

  // Show error state if database connection failed
  if (error) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900">
        <Navbar />
        <main className="container mx-auto px-4 py-8">
          <Card className="border-2 border-red-200 bg-red-50 dark:bg-red-900/20">
            <CardHeader>
              <CardTitle className="text-red-800 dark:text-red-400 flex items-center gap-2">
                <AlertTriangle className="h-5 w-5" />
                {t('error.databaseConnection')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-red-700 dark:text-red-300 mb-4">
                {error}
              </p>
              <div className="text-sm text-red-600 dark:text-red-400">
                <p className="font-semibold mb-2">{t('error.ensureFollowing')}</p>
                <ul className="list-disc list-inside space-y-1">
                  <li>{t('error.mysqlServerNotRunning')}</li>
                  <li>{t('error.databaseCredentials')}</li>
                  <li>{t('error.databaseExists')}</li>
                  <li>{t('error.backendServerRunning')}</li>
                </ul>
              </div>
              <Button
                onClick={() => window.location.reload()}
                className="mt-4"
                variant="outline"
              >
                Retry Connection
              </Button>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  // Show loading state only on initial load, not during search
  if (isInitialLoad) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900">
        <Navbar />
        <main className="container mx-auto px-4 py-8">
          {/* Page Header */}
          <div className="flex justify-between items-center mb-8">
            <div>
              <h1 className="text-3xl font-bold text-blue-800 dark:text-blue-400">
                {t("dashboard.title")}
              </h1>
            </div>
            <Button
              disabled
              className="text-white shadow-lg bg-blue-800 dark:bg-blue-600"
            >
              <Plus className="mr-2 h-4 w-4" />
              {t("products.add")}
            </Button>
          </div>

          {/* Stats Cards Skeleton */}
          <StatsCardsSkeleton />

          {/* Filters Skeleton */}
          <div className="flex flex-col md:flex-row gap-4 mb-6">
            <div className="flex-1">
              <div className="h-10 bg-gray-200 dark:bg-gray-700 rounded-md animate-pulse" />
            </div>
            <div className="md:w-64">
              <div className="h-10 bg-gray-200 dark:bg-gray-700 rounded-md animate-pulse" />
            </div>
          </div>

          {/* Products Table Skeleton */}
          <ProductTableSkeleton />
        </main>
      </div>
    );
  }
function handleShowStats(){
  setShowStats((current) => !current)
}
  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      <Navbar />

      <main className="container mx-auto px-4 py-8">
        {/* Page Header */}
        <div className="flex justify-between items-center mb-8">
          <div>
            <h1 className="text-3xl font-bold text-blue-800 dark:text-blue-400">
              {t("dashboard.title")}
            </h1>
          </div>
          <div className="flex gap-2">
            {/* Export Mode Controls */}
            {isExportMode && (
              <div className="flex gap-2 mr-2">
                <Button
                  onClick={handleSelectAllVisible}
                  variant="outline"
                  size="sm"
                  className="border-blue-600 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20"
                >
                  {getAllVisibleSelected() ? (
                    <Square className="mr-2 h-4 w-4" />
                  ) : (
                    <CheckSquare className="mr-2 h-4 w-4" />
                  )}
                  {getAllVisibleSelected() ? t('export.unselectVisible') : `${t('export.selectVisible')} (${products.length})`}
                </Button>

                {/* Select All Products Button */}
                <Button
                  onClick={handleSelectAllProducts}
                  variant="outline"
                  size="sm"
                  className="border-green-600 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20"
                >
                  {selectedProducts.size === stats.totalProducts ? (
                    <Square className="mr-2 h-4 w-4" />
                  ) : (
                    <CheckSquare className="mr-2 h-4 w-4" />
                  )}
                  {selectedProducts.size === stats.totalProducts ? t('export.unselectAll') : `${t('export.selectAll')} (${stats.totalProducts})`}
                </Button>

                {/* Export Button with enhanced info */}
                <Button
                  onClick={handleExportToExcel}
                  disabled={selectedProducts.size === 0 || isExporting}
                  className="bg-green-600 hover:bg-green-700 text-white"
                  size="sm"
                >
                  <Download className="mr-2 h-4 w-4" />
                  {isExporting ? t('export.exporting') : `${t('export.exportSelected')} (${getSelectedFromVisible()})`}
                </Button>

                {/* Inventory Export Button */}
                <Button
                  onClick={handleExportInventoryToExcel}
                  disabled={selectedProducts.size === 0 || isExporting}
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                  size="sm"
                >
                  <FileSpreadsheet className="mr-2 h-4 w-4" />
                  {isExporting ? t('export.exporting') : t('export.exportInventory')}
                </Button>
              </div>
            )}
            <Button
                onClick={handleShowStats}
                variant= "outline"
                className={showStats ? "border-blue-600 bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:border-blue-400 dark:text-blue-400" : "border-blue-600 text-blue-600 hover:bg-blue-50 dark:border-blue-400 dark:text-blue-400 dark:hover:bg-blue-900/20"}>
                 <BarChart3Icon className="mr-2 h-4 w-4" />

                {showStats ? t('stats.show') : t('stats.hide')}
            </Button>
            {/* Export Toggle Button */}
            <Button
              onClick={handleToggleExportMode}
              variant={isExportMode ? "destructive" : "outline"}
              className={isExportMode ? "" : "border-orange-600 text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-900/20"}
            >
              <Download className="mr-2 h-4 w-4" />
              {isExportMode ? t('export.cancelExport') : t('export.exportToExcel')}
            </Button>

            {/* Add Product Button */}
            <Button
              onClick={handleAddProduct}
              disabled={isExportMode}
              className="text-white shadow-lg transition-all duration-300 hover:shadow-xl transform hover:scale-105"
              style={{
                backgroundColor: "#1e40af",
              }}
            >
              <Plus className="mr-2 h-4 w-4" />
              {t("products.add")}
            </Button>
          </div>
        </div>

        <div className={showStats?"hidden":"visible"}>
          {/* Stats Cards (stock value, purchase-price value and purchase spending live in finance_manager) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-5">
          <Card className="border-2 shadow-lg border-blue-800 dark:border-blue-400 dark:bg-gray-800">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-blue-800 dark:text-blue-400">
                {t("stats.totalProducts")}
              </CardTitle>
              <Package className="h-4 w-4 text-blue-800 dark:text-blue-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-blue-800 dark:text-blue-400">
                {stats.totalProducts}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t("stats.totalProductsDesc")}
              </p>
            </CardContent>
          </Card>

          <Card className="border-2 shadow-lg border-orange-600 dark:border-orange-400 dark:bg-gray-800">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-orange-600 dark:text-orange-400">
                {t("stats.lowStock")}
              </CardTitle>
              <AlertTriangle className="h-4 w-4 text-orange-600 dark:text-orange-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-orange-600 dark:text-orange-400">
                {stats.lowStockCount}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t("stats.lowStockDesc")}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Per-Page Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-5">
          <Card className="border-2 shadow-lg border-green-600 dark:border-green-400 dark:bg-gray-800">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-green-600 dark:text-green-400">
                {t("stats.totalProducts")} - {t("stats.page")} {currentPage}
              </CardTitle>
              <Package className="h-4 w-4 text-green-600 dark:text-green-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-green-600 dark:text-green-400">
                {pageStats.totalPageProducts}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t('ui.productsOnCurrentPage')}
              </p>
            </CardContent>
          </Card>

          <Card className="border-2 shadow-lg border-green-600 dark:border-green-400 dark:bg-gray-800">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-green-600 dark:text-green-400">
                {t("stats.stockValue")} - {t("stats.page")} {currentPage}
              </CardTitle>
              <TrendingUp className="h-4 w-4 text-green-600 dark:text-green-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-green-600 dark:text-green-400">
                {Number.isNaN(pageStats.totalPageStockValue)
                  ? "0"
                  : pageStats.totalPageStockValue.toLocaleString()}{" "}
                {t("currency")}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t("stats.stockValueCurrentPageDesc")}
              </p>
            </CardContent>
          </Card>

          <Card className="border-2 shadow-lg border-yellow-600 dark:border-yellow-400 dark:bg-gray-800">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-yellow-600 dark:text-yellow-400">
                {t("stats.lowStock")} - {t("stats.page")} {currentPage}
              </CardTitle>
              <AlertTriangle className="h-4 w-4 text-yellow-600 dark:text-yellow-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-yellow-600 dark:text-yellow-400">
                {pageStats.lowPageStockCount}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t('ui.lowStockItemsOnCurrentPage')}
              </p>
            </CardContent>
          </Card>
        </div>
        </div>

        {/* Recently opened products of this device (NF-03) */}
        <RecentlyViewedProducts />

        {/* Filters + saved views (NF-09): search on its own row below xl, one row from xl */}
        <div className="mb-6 flex flex-col gap-3 xl:flex-row xl:items-center">
          <div className="min-w-0 xl:flex-1">
            <SearchBar
              value={searchTerm}
              onChange={setSearchTerm}
              searchMode={searchMode}
              onSearchModeChange={setSearchMode}
              inputValue={searchInput}
              onInputChange={setSearchInput}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:flex xl:items-center">
            <div className="min-w-0 xl:w-52">
              <CategoryFilter
                categories={categories}
                value={selectedCategory}
                onChange={handleCategoryChange}
              />
            </div>
            <div className="min-w-0 xl:w-44">
              <StockStatusFilter value={stockStatus} onChange={handleStockStatusChange} />
            </div>
            <div className="min-w-0 xl:w-52">
              <SortSelect value={{ sortBy, sortOrder }} onChange={handleSortChange} />
            </div>
            <div className="min-w-0">
              <SavedViewsMenu
                filters={currentFilters}
                categories={categories}
                onApply={applyFilters}
              />
            </div>
          </div>
        </div>

        {/* Products Table */}
        <Card className="border-2 shadow-lg border-blue-800 dark:border-blue-400 dark:bg-gray-800">
          <CardHeader>
            <CardTitle className="text-blue-800 dark:text-blue-400 flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-2">
                {t("products.list")}
                {hasActiveFilters && (
                  <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-blue-800 dark:bg-blue-900/50 dark:text-blue-300">
                    {t("filters.resultCount", { count: pagination.totalItems })}
                  </span>
                )}
              </span>
              {isExportMode && selectedProducts.size > 0 && (
                <span className="text-sm font-normal text-gray-600 dark:text-gray-400">
                  {getSelectedFromVisible()} of {products.length} visible selected | {selectedProducts.size} total selected
                </span>
              )}
              {hasActiveFilters && !isExportMode && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => applyFilters(DEFAULT_FILTERS)}
                  className="h-8 text-sm font-medium text-blue-800 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-900/30"
                >
                  <RotateCcw />
                  {t("filters.reset")}
                </Button>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className={cn("transition-opacity", isLoading && "opacity-60")} aria-busy={isLoading}>
            {products.length === 0 && hasActiveFilters && !isLoading ? (
              // Filtered empty state: explain why the table is empty and offer a way back
              <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-blue-200 px-4 py-10 text-center dark:border-gray-700">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                  <SearchX className="h-5 w-5" />
                </span>
                <div className="max-w-sm space-y-1">
                  <p className="font-semibold text-gray-900 dark:text-gray-100">{t("filters.noResults")}</p>
                  <p className="text-sm text-muted-foreground">{t("filters.noResultsHint")}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => applyFilters(DEFAULT_FILTERS)}
                  className="border-blue-300 text-blue-800 hover:bg-blue-50 dark:border-blue-700 dark:text-blue-300 dark:hover:bg-blue-900/30"
                >
                  <RotateCcw />
                  {t("views.reset")}
                </Button>
              </div>
            ) : (
              <ProductTable
                products={products}
                categories={categories}
                onEdit={handleEditProduct}
                onDelete={handleProductDelete}
                isExportMode={isExportMode}
                selectedProducts={selectedProducts}
                onSelectProduct={handleSelectProduct}
                onSelectAllVisible={handleSelectAllVisible}
                allVisibleSelected={getAllVisibleSelected()}
              />
            )}

            {/* Pagination */}
            {pagination.totalPages > 1 && (
              <div className="mt-6">
                <Pagination
                  currentPage={pagination.currentPage}
                  totalPages={pagination.totalPages}
                  totalItems={pagination.totalItems}
                  itemsPerPage={pagination.itemsPerPage}
                  onPageChange={handlePageChange}
                  showInfo={true}
                  showFirstLast={true}
                />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Product Form Dialog */}
        <ProductForm
          isOpen={isFormOpen}
          onClose={() => {
            setIsFormOpen(false);
            setEditingProduct(null);
          }}
          onSave={handleProductSave}
          categories={categories}
          editingProduct={editingProduct}
        />
      </main>
    </div>
  );
}

function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/view/product/:id" element={<ViewProductPageWrapper />} />
        <Route path="/edit/product/:id" element={<EditProductPageWrapper />} />
        {/* Unknown URL: back to the dashboard (same behaviour as the sales app) */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {/* Single toaster for every route: toasts from the view / edit pages are shown,
          and a toast fired just before navigating (save -> back) stays visible */}
      <Toaster />
    </>
  );
}

function ViewProductPageWrapper() {
  const [product, setProduct] = useState<Product | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { id } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  // Opened from a "Recently viewed" card: a deleted product goes back to the dashboard
  const openedFromRecent = isFromRecentlyViewed(location.state);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reload only when the product id changes
  useEffect(() => {
    // Ignore the answer of a previous id (fast navigation between products)
    let cancelled = false;
    const fetchData = async () => {
      if (!id) return;

      let redirected = false;
      try {
        setLoading(true);
        setError(null);
        const productId = Number(id);

        if (Number.isNaN(productId)) {
          setError("Invalid product ID");
          return;
        }

        // Fetch product by ID directly (not from paginated list)
        const [productResult, categoriesResult] = await Promise.all([
          api.getProductById(productId),
          api.getCategories()
        ]);
        if (cancelled) return;

        if (productResult.success && productResult.product) {
          setProduct(productResult.product);
          recordProductView(productResult.product);
        } else {
          // Deleted product: drop it from "Recently viewed" (network errors throw and keep it)
          const removed = productResult.notFound ? removeRecentProduct(productId) : null;
          if (removed && openedFromRecent) {
            redirected = true;
            toast.info(t("recent.toast.removedMissing", { name: removed.name }));
            navigate("/", { replace: true });
            return;
          }
          setError(productResult.error || "Product not found");
        }

        if (categoriesResult.success) {
          setCategories(categoriesResult.categories);
        }
      } catch (err) {
        if (cancelled) return;
        console.error("Error fetching product:", err);
        setError("Failed to load product");
      } finally {
        if (!cancelled && !redirected) setLoading(false);
      }
    };

    fetchData();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800">
        <Navbar />
        <div className="flex items-center justify-center py-20">
          <PageLoading />
        </div>
      </div>
    );
  }

  if (error || !product) {
    return <ProductNotFound productId={id} />;
  }

  return <ViewProduct product={product} categories={categories} />;
}

function EditProductPageWrapper() {
  const { id } = useParams();
  // Back once (cancel, back button, or after a successful save); on a direct
  // link / new tab there is no in-app history, so fall back to the product page
  const goBack = useGoBack(id ? `/view/product/${id}` : "/");
  const { t } = useTranslation();
  const [product, setProduct] = useState<Product | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      if (!id) return;

      try {
        setLoading(true);
        setError(null);
        const productId = Number(id);

        if (Number.isNaN(productId)) {
          setError("Invalid product ID");
          return;
        }

        // Fetch product by ID directly (not from paginated list)
        const [productResult, categoriesResult] = await Promise.all([
          api.getProductById(productId),
          api.getCategories()
        ]);

        if (productResult.success && productResult.product) {
          setProduct(productResult.product);
        } else {
          setError(productResult.error || "Product not found");
        }

        if (categoriesResult.success) {
          setCategories(categoriesResult.categories);
        }
      } catch (err) {
        console.error("Error fetching product:", err);
        setError("Failed to load product");
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-blue-900/20 dark:to-indigo-900/20">
        <Navbar />
        <div className="container mx-auto px-6 py-8">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto" />
            <p className="text-sm text-gray-500 mt-2">{t('ui.loadingProduct')}</p>
          </div>
        </div>
      </div>
    );
  }

  if (error || !product) {
    return <ProductNotFound productId={id} />;
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-blue-900/20 dark:to-indigo-900/20">
      <Navbar />
      <div className="container mx-auto px-6 py-8">
        <div className="flex items-center gap-4 mb-6">
          <Button
            variant="outline"
            onClick={goBack}
            className="border-blue-200 text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:text-blue-400 dark:hover:bg-blue-900/20 shadow-sm"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t("actions.goBack")}
          </Button>
          <div className="flex items-center gap-2">
            <Edit className="h-5 w-5 text-blue-600" />
            <span className="text-lg font-semibold text-gray-700 dark:text-gray-300">
              {t('product.editPrefix')} {product.name}
            </span>
          </div>
        </div>

        <ProductForm
          isOpen={true}
          categories={categories}
          editingProduct={product}
          // Also called by ProductForm after a successful onSave: the only navigation
          onClose={goBack}
          onSave={async (formData) => {
            let result: { success: boolean; error?: string };
            try {
              result = await api.updateProduct({
                ...formData,
                id: product.id,
                // Stock shown when the page loaded: the API records only the increase as a purchase
                previous_remaining_stock: Number(product.remaining_stock) || 0,
              });
            } catch (err) {
              console.error("Error updating product:", err);
              toast.error(t("messages.errorSaving"));
              throw err; // keeps the form open with the user's changes
            }

            if (!result.success) {
              toast.error(result.error || t("messages.errorSaving"));
              throw new Error(result.error || "Failed to update product");
            }

            toast.success(t("messages.productUpdated"));
          }}
        />
      </div>
    </div>
  );
}

export default App;
