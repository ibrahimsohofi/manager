import type { Product, Category, PriceHistoryResponse, PriceHistoryItem, DashboardStats } from '@/types';

const API_BASE_URL = '/api';

// Detect if running in mobile app (Capacitor)
const isCapacitor = () => {
  return !!(window as typeof window & { Capacitor?: unknown }).Capacitor;
};

export const api = {
  // Stats
  getStats: async (): Promise<{
    success: boolean;
    stats: DashboardStats;
  }> => {
    const response = await fetch(`${API_BASE_URL}/stats`);
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  // Categories
  getCategories: async (): Promise<{ success: boolean; categories: Category[] }> => {
    const response = await fetch(`${API_BASE_URL}/categories`);
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  // Products
  getProducts: async (
    search = '',
    category = 'all',
    page = 1,
    limit = 50,
    sortBy = 'created_at',
    sortOrder = 'DESC',
    stockStatus = 'all'
  ): Promise<{
    success: boolean;
    products: Product[];
    // Shape returned by GET /api/products (backend/server.js)
    pagination?: {
      currentPage: number;
      totalPages: number;
      totalItems: number;
      itemsPerPage: number;
      hasNextPage: boolean;
      hasPrevPage: boolean;
    };
  }> => {
    const params = new URLSearchParams({
      search,
      category,
      page: page.toString(),
      limit: limit.toString(),
      sortBy,
      sortOrder,
      stockStatus,
    });

    const response = await fetch(`${API_BASE_URL}/products?${params}`);
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  // 404 resolves with notFound: true (the product was deleted); other failures still throw,
  // so a server / network problem is never mistaken for a missing product
  getProductById: async (id: number): Promise<{ success: boolean; product?: Product; error?: string; notFound?: boolean }> => {
    const response = await fetch(`${API_BASE_URL}/products/${id}`);
    if (response.status === 404) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      return { success: false, notFound: true, error: body?.error || 'Product not found' };
    }
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  createProduct: async (productData: Omit<Product, 'id' | 'created_at' | 'updated_at' | 'category_name'>): Promise<{ success: boolean; id?: number; error?: string }> => {
    const response = await fetch(`${API_BASE_URL}/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(productData),
    });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  // previous_remaining_stock = stock shown when the form was opened, used by the API
  // to record only the real stock increase as a purchase
  updateProduct: async (productData: Omit<Product, 'created_at' | 'updated_at' | 'category_name'> & { previous_remaining_stock?: number }): Promise<{ success: boolean; error?: string }> => {
    const response = await fetch(`${API_BASE_URL}/products`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(productData),
    });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  deleteProduct: async (id: number): Promise<{ success: boolean; error?: string }> => {
    const response = await fetch(`${API_BASE_URL}/products?id=${id}`, {
      method: 'DELETE',
    });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  uploadImage: async (file: File): Promise<{ success: boolean; imageUrl?: string; error?: string }> => {
    const formData = new FormData();
    formData.append('image', file);

    const response = await fetch(`${API_BASE_URL}/upload`, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    return response.json();
  },

  deleteImage: async (imageUrl: string): Promise<{ success: boolean; error?: string }> => {
    const response = await fetch(`${API_BASE_URL}/delete-image`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ imageUrl }),
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    return response.json();
  },

  // Price History
  getProductPriceHistory: async (productId: number): Promise<PriceHistoryResponse> => {
    const response = await fetch(`${API_BASE_URL}/products/${productId}/price-history`);
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  getAllPriceHistory: async (
    limit = 50,
    priceType: 'all' | 'selling' | 'purchase' = 'all'
  ): Promise<{ success: boolean; price_history: PriceHistoryItem[]; count: number }> => {
    const params = new URLSearchParams({
      limit: limit.toString(),
      price_type: priceType,
    });
    const response = await fetch(`${API_BASE_URL}/price-history?${params}`);
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  // Recently viewed products (dashboard, stored in the database, expires every Monday 00:00:01)
  getRecentlyViewed: async (): Promise<{
    success: boolean;
    items: Array<{
      id: number;
      name: string;
      sku?: string;
      barcode?: string;
      categoryName?: string;
      imageUrl?: string;
      remainingStock: number;
      minStockLevel: number;
      viewedAt: string;
    }>;
    weekStart?: string;
  }> => {
    const response = await fetch(`${API_BASE_URL}/recently-viewed`, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  recordRecentlyViewed: async (productId: number) => {
    const response = await fetch(`${API_BASE_URL}/recently-viewed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId }),
    });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  removeRecentlyViewed: async (productId: number) => {
    const response = await fetch(`${API_BASE_URL}/recently-viewed/${productId}`, { method: 'DELETE' });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },

  clearRecentlyViewed: async () => {
    const response = await fetch(`${API_BASE_URL}/recently-viewed`, { method: 'DELETE' });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  },
};
