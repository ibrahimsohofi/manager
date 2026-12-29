# Products Manager

Product catalogue and inventory module of the **SOHOFI BRICO** suite.
React 18 + TypeScript frontend with an Express + MySQL API, built for hardware stores
and drugstores in Morocco.

![React](https://img.shields.io/badge/React-18.3.1-149eca)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178c6)
![Vite](https://img.shields.io/badge/Vite-6.3-646cff)
![Tailwind](https://img.shields.io/badge/Tailwind-3.4-38bdf8)

> Part of a monorepo. See the [root README](../README.md) for the full setup, and
> [API endpoints](#api-endpoints) below for the Express API reference.

![Dashboard — light theme](docs/screenshots/dashboard.png)

| Product detail | Produit non trouvé (with search retry) |
| --- | --- |
| ![Product detail page](docs/screenshots/product-detail.png) | ![Produit non trouvé page](docs/screenshots/product-not-found.png) |

![Dashboard — dark theme](docs/screenshots/dashboard-dark.png)

---

## Features

### Catalogue
- Create, edit, duplicate and delete products
- Categories with French and Arabic names
- Purchase price, selling price, unit, brand, supplier, shelf location
- **Supplier link**: `supplier` (name, shown everywhere) and `supplier_id` (id of the supplier in
  the sales database). A product created from the supplier page of `sales_manager`
  (`/suppliers/:id/notes`, *Produits du fournisseur*) arrives with both fields set, and
  `GET /api/products?supplierId=<id>` lists the products of one supplier
- SKU, barcode, weight, dimensions, warranty and tags
- Product image upload served from the API `uploads/` folder

### Search and filtering
- Debounced full-text search on name, SKU and barcode
- Direct lookup by numeric ID using the `@` prefix (for example `@42`)
- Category filter, sortable columns and server-side pagination (max 100 rows per page)
- Virtualised table for large catalogues

### Stock
- `remaining_stock` with `min_stock_level` / `max_stock_level` thresholds
- Low-stock and out-of-stock views
- Stock decremented automatically when the sales app records a sale

### Prices
- Every price change is written to the `price_history` table
- Per-product price history dialog with previous values and change dates

### Reporting and tools
- Dashboard statistics: total products, categories, inventory value, alerts
- Excel export (`xlsx`) of the current filtered view
- QR code generation per product for shelf labels
- Light / dark theme, toast notifications, animated SOHOFI BRICO loading logo

### Recent and not-found screens
- **Récemment consultés**: the product pages opened, shown on the dashboard as a **swipeable
  carousel** (Embla: drag / touch swipe + prev / next arrows, card widths adapted to the screen).
  Each card links to `/view/product/:id` (routing state `from: "recently-viewed"`), shows stock
  status and "viewed … ago", and can be removed with its ✕; **Effacer** clears the list
  (confirmation dialog). Behaviour:

  | Aspect | Detail |
  | --- | --- |
  | Storage | database table `recently_viewed` (`product_id` PK, `viewed_at`, `view_count`, FK to `products` ON DELETE CASCADE), created at API start like the other tables. `localStorage` (`products_manager.recentlyViewed`) is only an offline mirror of the last known list |
  | Recording | opening `/view/product/:id` calls `POST /api/recently-viewed` (upsert: `viewed_at = NOW()`, `view_count + 1`); the list is refreshed from the server on mount, so every device of the shop sees the same list |
  | Weekly reset | entries disappear at the **start of the week: Monday 00:00:01** local time (12:00:01 AM). `GET`/`POST`/`DELETE /api/recently-viewed` first delete rows with `viewed_at < start of the current week`; the dashboard also hides expired entries and the hook re-syncs when the week turns while the page is open. The header shows the next reset ("Se vide le lundi 4 janvier à 00:00:01"). Move the moment with `RECENT_WEEK_RESET` in `backend/server.js` and `src/lib/recentlyViewed.ts` |
  | Offline | if the API does not answer, the list of the last consultation is shown with a "Base injoignable" notice |
  | Counters | count pill in the header, "consulté à l'instant" / "consulté il y a N minutes" (date-fns, `fr` / `ar-MA`) |
- **Produit non trouvé**: a restyled 404 page with a **Rechercher un autre produit** box — type a
  name to list up to 6 matches, or an `@ID` to jump straight to that product; loading, no-match
  and server-error states are handled
- Unknown URLs redirect to the dashboard instead of rendering a blank page

### Admin login
- The whole app sits behind the admin session of the suite (`shared/auth/index.cjs` at the repo
  root, cookie `sohofi_session`): `AuthGate.tsx` wraps `<App />` in `src/main.tsx` and renders
  nothing of the catalogue until `GET /api/auth/me` answers `authenticated: true`. Without a
  session the login card is shown (`POST /api/auth/login` -> HttpOnly cookie, 7 days) with the
  SOHOFI BRICO logo
- Once signed in, the navbar adds a **Mot de passe** button (change the password of the logged-in
  account: `POST /api/auth/password`, current / new / confirm, 8 characters minimum, FR / AR), an
  **Identifiant et mot de passe** button (login name + optional new password:
  `POST /api/auth/credentials`, FR / AR) and a **Déconnexion** button (`POST /api/auth/logout`)
- The auth routes are mounted on the products API (`/api/auth/*`), so the Vite proxy keeps the
  cookie first-party. Accounts live in `bricojamal.users` (`AUTH_DB_NAME` overrides); first boot
  creates `admin` with `ADMIN_PASSWORD` or a random password printed once in the API log; reset
  with `bun scripts/set-admin-password.mjs` at the repo root. The API routes themselves do not
  check the cookie (keep the API on the shop LAN)

### Internationalisation
- French (default) and Arabic with full RTL layout
- Language detection and persistence via `i18next-browser-languagedetector`
- Prices formatted in MAD

---

## Tech stack

| Layer | Technology |
| --- | --- |
| UI | React 18.3, React Router 7, Tailwind CSS 3.4, shadcn/ui + Radix UI, Lucide icons |
| Data | TanStack Query, TanStack Virtual, React Hook Form + Zod |
| Motion | `framer-motion` (animated loading logo only) |
| i18n | i18next, react-i18next |
| Build | Vite 6, TypeScript 5.6, Biome 1.9 |
| API | Express 4, mysql2, Multer, dotenv |
| Carousel | `embla-carousel-react` (Récemment consultés) |
| Mobile | Capacitor 7 (Android, app id `com.drogueriejamal.inventory`) |

---

## Getting started

```bash
# from this directory
bun install
cd backend && bun install && cd ..

cp .env.example backend/.env      # then edit the MySQL credentials

bun run dev                       # frontend + API
```

| URL | Description |
| --- | --- |
| http://localhost:5173 | Frontend |
| http://localhost:5000/api/health | API health check |

The Vite dev server proxies every `/api` request to `http://localhost:5000`, so the
frontend can use relative URLs in development.

### Database

```bash
mysql -u root -p -e "CREATE DATABASE products_manager CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql -u root -p products_manager < ../databases/products_manager.sql
```

A minimal schema (`categories` + `products` only) is also available in
[`backend/database.sql`](./backend/database.sql), and a full schema with the 6 default
categories (no sample products) in `backend/setup-mysql-droguerie.sql`.

---

## Scripts

| Script | Description |
| --- | --- |
| `bun run dev` | Backend + frontend via `concurrently` |
| `bun run dev:frontend` | Vite only, bound to `0.0.0.0` |
| `bun run dev:backend` | Express API only (nodemon) |
| `bun run build` | Production build into `dist/` |
| `bun run preview` | Serve the production build |
| `bun run lint` | `biome lint --write` |
| `bun run format` | `biome format --write` |

---

## Project structure

```
products_manager/
├── src/
│   ├── components/
│   │   ├── ui/                    shadcn/ui primitives + LazyImage, Pagination,
│   │   │                          Spinner, VirtualizedTable
│   │   ├── Navbar.tsx             Top bar, search, language / theme / password / logout buttons
│   │   ├── AuthGate.tsx           Admin login screen, useAuth(), Password/Account buttons + dialogs, LogoutButton
│   │   ├── ProductTable.tsx       Main listing with sorting and bulk selection
│   │   ├── ProductForm.tsx        Create / edit form (React Hook Form + Zod)
│   │   ├── ProductHoverModal.tsx  Quick preview on hover
│   │   ├── ViewProduct.tsx        Full product page
│   │   ├── ProductNotFound.tsx    404 page + "Rechercher un autre produit" retry box
│   │   ├── RecentlyViewedProducts.tsx  Récemment consultés: Embla carousel of recent products
│   │   ├── LogoLoader.tsx         Animated SOHOFI BRICO loading logo
│   │   ├── AnimatedLogo.tsx       Logo animation (same source as the other apps)
│   │   ├── PriceHistory.tsx       Price change timeline
│   │   ├── QRCodeComponent.tsx    Shelf-label QR codes
│   │   ├── CategoryFilter.tsx     Category dropdown
│   │   └── theme-provider.tsx     next-themes wrapper
│   ├── hooks/                     useProducts, useDebounce, useRecentlyViewed (DB sync + weekly reset)
│   ├── lib/recentlyViewed.ts      weekly reset helpers (recentWeekStart, nextRecentWeekReset), local mirror, API sync
│   ├── i18n/locales/              fr.json, ar.json
│   ├── services/api.ts            Typed API client
│   ├── types/index.ts             Product, Category, API response types
│   └── App.tsx                    Routes and dashboard state
├── backend/                       Express API (see [API endpoints](#api-endpoints)); database.sql,
│                                  integration/saleBatch.js + stockChanges.js, tests/
├── vite.config.ts                 Alias `@` -> ./src, /api proxy to :5000
├── tailwind.config.js
├── capacitor.config.ts
└── netlify.toml
```

### Routes

| Path | View |
| --- | --- |
| `/` | Dashboard with statistics, recent products and the product table |
| `/view/product/:id` | Read-only product detail ("Produit non trouvé" page if missing) |
| `/edit/product/:id` | Edit form for a single product |
| `*` | Redirects to `/` |

---

## API endpoints

The Express API in [`backend/server.js`](./backend/server.js) listens on **http://localhost:5000**
(`PORT` in `backend/.env`). Every route is `/api/*`, JSON in / JSON out, mostly `{ success, ... }`.
There is no authentication layer (keep it on a private network). Uploaded product images are
served statically from `/uploads/<file>`.

### Catalogue

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Database connection status |
| `GET` | `/api/products` | Paginated list. Query: `search` (name, SKU, barcode or `@id`), `category` (id or `all`), `stockStatus` (`in_stock\|low\|out`), `supplierId` (products attached to that supplier, `products.supplier_id`), `page`, `limit` (≤ 100), `sortBy`, `sortOrder` → `{ products, pagination: { currentPage, totalPages, totalItems, itemsPerPage, hasNextPage, hasPrevPage } }` |
| `GET` | `/api/products/:id` | One product with category name and its last price changes |
| `POST` | `/api/products` | Create. Body: `name`, `category_id`, `purchase_price`, `selling_price`, `remaining_stock`, `min_stock_level`, `max_stock_level`, `sku`, `barcode`, `unit`, `image_url`, `supplier` (name), `supplier_id` (supplier of the sales database), ... |
| `PUT` | `/api/products/:id` | Update (the id can also travel in the body of `PUT /api/products`) |
| `DELETE` | `/api/products/:id` | Delete (or `DELETE /api/products` with the id in the query string) |
| `GET` | `/api/categories` | Categories with French and Arabic names |
| `GET` | `/api/outofstock` | Products with `remaining_stock = 0` |

### Prices, statistics and images

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/products/:id/price-history` | Price change timeline of one product (purchase / selling) |
| `GET` | `/api/price-history` | Latest changes across the catalogue. Query: `limit` (≤ 200), `price_type` (`all\|purchase\|selling`) |
| `GET` | `/api/stats` | Totals: `totalProducts`, `totalStockValue`, `lowStockCount`, `stockCostValue`, `spentThisMonth`, `spentThisYear`, `spentAllTime` |
| `GET` | `/api/stats/spending` | Money spent on stock: totals per year and the 12 months of `?year=YYYY` |
| `GET` | `/api/stats/spending/entries` | Purchase lines. Query: `year`, `month`, `source`, `page`, `limit` |
| `POST` | `/api/upload` | Upload a product image (`multipart/form-data`, field `image`, ≤ 5 MB) → `{ imageUrl }` |
| `DELETE` | `/api/upload` | Remove an uploaded image. Body: `{ imageUrl }` |

### Integration (used by `sales_manager` and `finance_manager`)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/integration/product/:identifier` | Look up one product: numeric id, name or SKU; `?by=barcode` forces an exact barcode match |
| `GET` | `/api/integration/availability/:productId` | Stock and availability flags (`is_available`, `is_low_stock`) |
| `GET` | `/api/integration/search` | Till / wishlist search. Query: `q` (name or `@id`), `limit` (≤ 50) → `{ products }` |
| `GET` | `/api/integration/products/search` | Same search with `query` and `limit` (≤ 50) |
| `GET` | `/api/integration/products/:id` | Product record for the sales app |
| `POST` | `/api/integration/sale` | Record a single-line sale and decrement stock. Body: `product_id`, `quantity`, `price`, `date`, `customer_id`, `payment_method`, `discount`, `tax_amount`, `notes` |
| `POST` | `/api/integration/sale/batch` | Multi-line ticket in one call. Body: `ticket_number` (required), `idempotency_key`, `items[] { product_id, quantity, price, discount }`, `date`, `payment_method`, `customer_id`, `notes` |
| `POST` | `/api/integration/products/:id/update-stock` | Adjust stock directly. Body: `quantity`, `operation` (`subtract\|add`) |
| `GET` | `/api/integration/low-stock` | Low / out-of-stock list with `status` (`out_of_stock\|critical\|low`) and `stock_deficit` |
| `GET` | `/api/integration/stock-changes` | Stock movements for the sales alert widget. Query: `since` (ISO date, default last 24 h), `limit` (1–500, default 100) → `{ changes, summary }` |

Sale recording and stock updates run in a transaction: stock is decremented, a `stock_movements`
row is written and the product's `price_history` is updated when a price differs. The logic of
the batch and stock-changes helpers is unit-tested (`node --test tests/stockChanges.test.js`).

### Recently viewed — `/api/recently-viewed`

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/recently-viewed` | Purges the entries older than Monday 00:00:01 of the current week, then `{ success, items, weekStart, weekReset }`. Item: `{ id, name, sku, barcode, categoryName, imageUrl, remainingStock, minStockLevel, viewedAt }`, newest first |
| `POST` | `/api/recently-viewed` | Body `{ productId }` (404 when the product does not exist): upsert viewed now, `view_count + 1`, returns the refreshed list |
| `DELETE` | `/api/recently-viewed/:productId` | Removes one product from the list |
| `DELETE` | `/api/recently-viewed` | Clears the list (all products) |

`weekReset` is `{ weekday: 1, hour: 0, minute: 0, second: 1 }` (Monday 00:00:01, local time).

### Admin login — `/api/auth` (shared module `shared/auth/index.cjs`)

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/login` | `{ username, password }` -> `{ authenticated, user }` + `Set-Cookie: sohofi_session` (HttpOnly, 7 days) |
| `GET` | `/api/auth/me` | `{ authenticated, user? }` (`cache-control: no-store`) |
| `POST` | `/api/auth/logout` | Clears the cookie |
| `POST` | `/api/auth/password` | `{ currentPassword, newPassword }` -> `{ success }` (session required, 8 characters minimum) |
| `POST` | `/api/auth/credentials` | `{ currentPassword, username?, newPassword? }` -> `{ success, user }` + fresh cookie (session required; login name 3-50 chars `A-Za-z0-9._@-`; optional new password, 8 chars minimum) |

Environment: `ADMIN_PASSWORD` (first boot only), `AUTH_SECRET` (cookie signature, same value on
the three APIs), `AUTH_DB_NAME` (database of the shared `users` table, default `bricojamal`).

---

## Loading indicator

While data loads, the app shows the animated **SOHOFI BRICO** logo instead of a spinner or grey
skeleton blocks (`LogoLoader`, `ui/Spinner`'s `Loading` / `PageLoading`): dashboard, product page,
stock movements, price history, product search results and image placeholders. Buttons, search
fields and tiny sync badges keep a small spinner so the logo only marks real page loading.

The animation comes from [`ibrahimsohofi/animate_logo`](https://github.com/ibrahimsohofi/animate_logo)
and is animated with `framer-motion` (already a dependency). `LogoLoader` puts the logo on a soft
plate that turns white in dark mode so the navy letters stay readable, and is centred in both LTR
and RTL.

---

## Android build (Capacitor)

```bash
bun run build
bunx cap add android      # first time only
bunx cap sync
bunx cap open android     # build the APK from Android Studio
```

The web assets are taken from `dist/` (`webDir` in `capacitor.config.ts`).
Point the app to a reachable API host before building a release, since
`localhost` on a device refers to the device itself.

---

## Deployment

`netlify.toml` builds with `bun run build`, publishes `dist/`, and rewrites
all unknown paths to `index.html` for client-side routing. The `/api/*` redirect
targets a Netlify function; if you keep the Express backend, host it separately
and point the frontend at its public URL instead.

```bash
bun run build
netlify deploy --prod --dir=dist
```

---

## Notes

- The API exposes `PUT /api/products` and `DELETE /api/products` without an `:id`
  segment: the id travels in the JSON body and the query string respectively.
- Uploaded images are stored on the API filesystem under `uploads/`. Use a volume
  or object storage in production so images survive redeploys.
