import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// https://vite.dev/config/

// Same-origin APIs (VITE_*_URL = "same-origin"): the page and both APIs share this origin, so
// only the Vite port has to be reachable (hosted preview, remote access). Catalogue + stock calls
// go to the products_manager API (:5000); every other /api call goes to the sales API (:3001).
const productsProxy = {
  target: "http://localhost:5000",
  changeOrigin: true,
  secure: false,
};
const salesProxy = {
  target: "http://localhost:3001",
  changeOrigin: true,
  secure: false,
};

export default defineConfig({
  plugins: [react()],
  // Fixed port so the till (/qr-sale) never swaps with products_manager (5173)
  server: {
    port: 5174,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      // products_manager API
      "/api/products": productsProxy,
      "/api/categories": productsProxy,
      "/api/stats": productsProxy,
      "/api/integration": productsProxy,
      "/api/outofstock": productsProxy,
      "/api/price-history": productsProxy,
      "/api/health": productsProxy,
      "/uploads": productsProxy,
      // sales_manager API (everything else under /api)
      "/api": salesProxy,
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  optimizeDeps: {
    exclude: [
      "same-runtime/dist/jsx-dev-runtime",
      "same-runtime/dist/jsx-runtime",
    ],
  },
});
