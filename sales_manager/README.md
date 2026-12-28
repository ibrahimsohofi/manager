# Sales Manager

Point of sale, customers, credit, suppliers and reports for the **SOHOFI BRICO** suite.
React 18 (JSX) frontend with an Express + MySQL API, linked to the catalogue of
`products_manager` for stock.

![React](https://img.shields.io/badge/React-18.3-149eca)
![Vite](https://img.shields.io/badge/Vite-6.3-646cff)
![Tailwind](https://img.shields.io/badge/Tailwind-3.4-38bdf8)
![Express](https://img.shields.io/badge/Express-4.19-303030)

> Part of a monorepo. See the [root README](../README.md) for the suite overview and setup.

![Dashboard](docs/screenshots/dashboard.png)

| Sales history | Nouvelle vente |
| --- | --- |
| ![Sales history](docs/screenshots/sales-list.png) | ![Nouvelle vente](docs/screenshots/new-sale.png) |

![Customer page](docs/screenshots/customer.png)

---

## Features

### Till and sales
- **Nouvelle vente** (`/add-sale`): product lookup by name, SKU, barcode or `@ID`, quantity, price
  override, customer and payment mode; edits an existing sale through the history
- **Vente QR** (`/qr-sale`): scan a product barcode with a USB camera, a phone camera or the
  paired phone page, and fill the till from it
- **Estimates** (`/estimates`) convertible into sales, **Invoices** (`/invoices`) with reprint and
  retry, **Sales history** (`/sales-list`) with filters, deletion and Excel export
- **Carnet** (`/carnet`): personal ledger of who owes what, with a settlement ("Compte réglé")
  checkbox that recalculates the running balance
- **QR labels** (`/qr-labels`) printed for shelf labels

### Customers
- Customer list, detail page (overview, purchases, payments, account statement, wishlist)
- Credit limit, balance, VIP badge, phone-based activity
- Wishlist (`/customers/:id/wishlist`): search the catalogue, add wishes, convert to a sale
- A **Client introuvable** card (accent strip, icon medallion, hint text) when an id does not exist

### Stock
- **Inventaire** (`/inventory`) and **Rupture** (`/outofstock`) lists from the catalogue
- Stock alert widget polling `GET /api/integration/stock-changes` (low / out-of-stock moves)
- The sales app never writes to the catalogue directly: it calls the
  `/api/integration/*` endpoints exposed by `products_manager`

### Suppliers and reports
- Suppliers, ledgers (purchase, payment, return), entry pages `/suppliers/:id/notes`
- Reports (`/reports`): daily, period and per-product figures
- Phone scanner pairing (`PairPhoneDialog`) served over HTTPS on port 3443

### Cross-cutting
- **Animated loading logo** (SOHOFI BRICO animation from
  [`ibrahimsohofi/animate_logo`](https://github.com/ibrahimsohofi/animate_logo)) instead of
  spinners for real data loading — sales list, catalogue / stock, reports, customers, dialogs,
  QR scanner start, phone pairing. Buttons, search fields and tiny sync badges keep a spinner
- French (default) and Arabic with full RTL layout, light / dark theme
- Prices in MAD (`1 234,56 MAD` / `1 234,56 درهم`)

---

## Tech stack

| Layer | Technology |
| --- | --- |
| UI | React 18.3, React Router 7, Tailwind CSS 3.4, Radix UI, Lucide icons |
| Motion | `framer-motion` (animated loading logo only) |
| Forms | React Hook Form + Zod |
| i18n | i18next, react-i18next (`src/i18n/locales/fr.json`, `ar.json`) |
| Build | Vite 6, Biome 1.9, Capacitor 7 (Android) |
| API | Express 4, mysql2, dotenv, cors, html5-qrcode, selfsigned |

---

## Getting started

```bash
# from this directory
bun install
cd server && bun install && cd ..

cp .env.example server/.env        # then edit the MySQL credentials and API URLs
bun run dev                        # sales API + products API mirror + frontend
```

| URL | Description |
| --- | --- |
| http://localhost:5174 | Frontend (fixed port, `strictPort` in `vite.config.js`) |
| http://localhost:3001 | Sales API |
| http://localhost:3443 | Phone scanner page (HTTPS, generated certificate) |

The Vite dev server proxies `/api` to the API. When the whole suite runs from the repository root
(`bun run dev` or `bun run dev:all`), the sales page is served on :5184 behind the preview gateway
and talks to the APIs by the same origin.

### Database

```bash
mysql -u root -p -e "CREATE DATABASE bricojamal CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql -u root -p bricojamal < ../databases/bricojamal.sql
```

Schema migrations live in `server/migrations/` (4-digit version, lowercase name) and are applied by
the API at start (`DB_AUTO_MIGRATE=true`) or manually with `bun run db:migrate` — see
[Schema migrations](../README.md#schema-migrations-sales_manager) in the root README.

---

## Scripts

Run inside `sales_manager/`:

| Script | Description |
| --- | --- |
| `bun run dev` | Sales API + products API mirror (`server.js`) + frontend |
| `bun run dev:frontend` | Vite only, bound to `0.0.0.0` |
| `bun run dev:backend` | Sales API only (`node --watch`) |
| `bun run dev:products` | Standalone catalogue API mirror (port 5000, conflicts with `products_manager/backend`) |
| `bun run dev:preview` | Sales API on :3001 + frontend on :5173 |
| `bun run build` | Production build into `dist/` |
| `bun run preview` | Serve the production build |
| `bun run lint` | Biome lint with write |
| `bun run format` | Biome formatter |

Run inside `sales_manager/server/`:

| Script | Description |
| --- | --- |
| `bun run db:status` | Read only: applied and pending migrations |
| `bun run db:migrate` | Apply pending migrations |
| `bun run costs:backfill` | Cost of past sales from the purchase price history |
| `bun run test` | Server unit tests (`node --test`) |

---

## Environment variables

`sales_manager/server/.env`:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3001` | Sales API port |
| `DB_HOST` / `DB_PORT` | `localhost` / `3306` | MySQL host and port |
| `DB_USER` / `DB_PASSWORD` | `root` / empty | MySQL credentials |
| `DB_NAME` | `bricojamal` | Sales database |
| `DB_AUTO_MIGRATE` | `true` | Apply pending migrations at API start (`false`: only list them) |
| `VITE_PRODUCTS_MANAGER_URL` | `http://localhost:5000` | Catalogue API used for stock sync |
| `VITE_SALES_MANAGER_URL` | `http://localhost:3001` | Self reference for the frontend |
| `VITE_HEALTH_CHECK_INTERVAL` | `30000` | Connection health poll (ms) |
| `VITE_SYNC_POLL_INTERVAL` | `5000` | Real-time stock poll (ms) |
| `VITE_MAX_RETRIES` | `3` | Retry attempts with exponential backoff |

---

## Project structure

```
sales_manager/
├── src/
│   ├── components/
│   │   ├── AppShell.jsx            Navy "account book" sidebar + navigation
│   │   ├── Dashboard.jsx           Today's sales, stock alerts, quick actions
│   │   ├── SalesForm.jsx           Till: new / edit a sale
│   │   ├── SalesList.jsx           Sales history, export, delete
│   │   ├── Inventory.jsx           Catalogue and stock
│   │   ├── OutOfStock.jsx          Out-of-stock list
│   │   ├── Customers.jsx           Customer list
│   │   ├── CustomerDetails.jsx     Customer page + "Client introuvable" card
│   │   ├── CustomerWishlist.jsx    Wishlist per customer
│   │   ├── CustomerActivity.jsx    Phone-linked activity
│   │   ├── CustomerPicker.jsx      Customer autocomplete
│   │   ├── Estimates.jsx           Estimates convertible into sales
│   │   ├── Invoices.jsx            Invoices, reprint / retry
│   │   ├── Suppliers.jsx           Suppliers + SupplierLedgerShared.jsx
│   │   ├── Carnet.jsx              Personal ledger (Carnet, CarnetPerson, CarnetShared)
│   │   ├── QrSale.jsx / QrScanner.jsx / QrLabels.jsx   QR flows
│   │   ├── PairPhoneDialog.jsx     Phone scanner pairing
│   │   ├── Reports.jsx             Reports
│   │   ├── IntegrationStatusWidget.jsx / ConnectionStatus.jsx   Stock sync status
│   │   ├── LogoLoader.jsx          Animated SOHOFI BRICO loading logo
│   │   ├── AnimatedLogo.tsx        Logo animation (same source as the other apps)
│   │   └── ui/                     Radix-based primitives + Spinner
│   ├── i18n/locales/               fr.json, ar.json
│   ├── services/                   API + integration clients
│   ├── App.jsx                     Routes
│   └── index.css                   Tailwind layers + theme tokens
├── server/
│   ├── server.js                   Express entry (HTTPS phone scanner on 3443)
│   ├── config/                     Database and env
│   ├── controllers/ models/        Customers, sales, suppliers, invoices, carnet, wishlist
│   ├── routes/                     sales, customers, products, suppliers, integration, ...
│   ├── middleware/                 Auth, validation, errors
│   ├── migrations/                 Incremental SQL/JS schema versions
│   ├── tests/                      Server unit tests (`node --test`)
│   └── scripts/                    migrate.js, backfillSaleCosts.js
├── server.js                       Standalone products API mirror (port 5000)
└── vite.config.js                  Port config, /api proxy
```

### UI routes

| Path | View |
| --- | --- |
| `/` , `/dashboard` | Dashboard |
| `/add-sale` | Till — new / edit a sale |
| `/sales-list` | Sales history |
| `/estimates` | Estimates |
| `/invoices` | Invoices |
| `/qr-sale` | QR sale (scanner) |
| `/qr-labels` | QR shelf labels |
| `/inventory` | Inventory |
| `/outofstock` | Out of stock |
| `/customers` , `/customers/:customerId` | Customers, customer page |
| `/customers/:customerId/wishlist` | Customer wishlist |
| `/suppliers` , `/suppliers/:supplierId/notes` | Suppliers, ledger entry |
| `/carnet` , `/carnet/:contactId` | Personal ledger |
| `/reports` | Reports |
| `*` | Redirects to `/` |

---

## API endpoints

The Express API in [`server/server.js`](./server/server.js) listens on **http://localhost:3001**
(`PORT`). Every route is `/api/*`, JSON in / JSON out. It is mounted per feature:

| Mount | Router file |
| --- | --- |
| `/api/sales` | `server/routes/sales.js` |
| `/api/products` | `server/routes/products.js` |
| `/api/customers` | `server/routes/customers.js` |
| `/api/suppliers` | `server/routes/suppliers.js` |
| `/api/integration` | `server/routes/integration.js` |
| `/api` (wishlist) | `server/routes/wishlist.js` |
| `/api/outofstock` | `server/routes/outofstock.js` |
| `/api/carnet` | `server/routes/carnet.js` |
| `/api/remote-scanner` | `server/routes/remoteScanner.js` |
| `/api/invoices` | `server/routes/invoices.js` |
| `/api/settings` | `server/routes/settings.js` |

There is no authentication layer on the API; the phone scanner uses its own pairing tokens.

### Sales — `/api/sales`

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/` | List sales. Query: `category`, `date`, `startDate`, `endDate`, `search`, `limit`, `offset` |
| `GET` | `/page` | Paged ticket list. Query: `month`, `date`, `category`, `search`, `page`, `pageSize` |
| `GET` | `/stats` | Dashboard totals (count, revenue, average, quantity) |
| `GET` | `/aggregated` | Sales grouped per ticket (for the history export) |
| `GET` | `/categories` | Categories that have sales |
| `GET` | `/months` | Months that have sales |
| `GET` | `/:id` | One sale |
| `POST` | `/` | Create a single-line sale |
| `POST` | `/checkout` | Multi-line ticket (QR checkout): one call per ticket |
| `PUT` | `/:id` | Edit a sale (stock is re-adjusted) |
| `DELETE` | `/:id` | Delete a sale |
| `DELETE` | `/admin/clear-all` | **Destructive:** wipe the sales table (dev / reset tool) |

### Products (catalogue mirror) — `/api/products`

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/` | List products. Query: `category`, `search`, `low_stock`, `supplier_id`, `limit`, `offset` |
| `GET` | `/search` · `/categories` · `/stats` · `/low-stock` | Lookups and statistics for the till |
| `GET` | `/price-history` · `/:id/price-history` | Price changes |
| `GET` | `/:id` · `/sku/:sku` · `/barcode/:barcode` | Single product lookups |
| `POST` | `/` · `PUT /:id` · `PUT /:id/stock` · `DELETE /:id` | Create, update, adjust stock, delete |

### Customers — `/api/customers`

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/` · `/search` · `/types` · `/top` · `/inactive` | Lists and lookups |
| `GET` | `/:id` · `/:id/overview` · `/:id/stats` · `/:id/history` | Customer page (overview, stats, purchase history) |
| `POST` | `/` · `PUT /:id` · `PATCH /:id` · `DELETE /:id` | Create, update, delete |
| `GET` | `/:id/payments` · `/:id/payments/total` | Payments received |
| `POST` | `/:id/payments` · `DELETE /:id/payments/:paymentId` | Add / remove a payment |
| `GET` | `/:id/products` · `/:id/products/total` | Items taken on credit |
| `POST` | `/:id/products` · `PUT /:id/products/:productId` · `DELETE /:id/products/:productId` | Add / edit / remove credit items |

### Suppliers — `/api/suppliers`

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/` · `/search` · `/top` · `/pending-orders` · `/ledger/balances` | Lists and balances |
| `GET` | `/:id` · `/:id/products` · `/:id/stats` · `/:id/history` · `/:id/categories` | Supplier page |
| `POST` | `/` · `PUT /:id` · `DELETE /:id` | Create, update, delete |
| `GET` | `/:id/ledger` | Ledger entries |
| `POST` | `/:id/ledger` · `PUT /:id/ledger/:entryId` · `DELETE /:id/ledger/:entryId` | Add / edit / delete a purchase, payment or return |

### Wishlist, carnet, invoices, stock, settings

| Route | Purpose |
| --- | --- |
| `GET /api/customers/:customerId/wishlist` · `/wishlist/stats` | Wishlist of a customer |
| `POST /api/customers/:customerId/wishlist` · `/wishlist/convert` | Add an item, convert the wishlist to a sale |
| `GET /api/wishlist/:id` · `PUT /api/wishlist/:id` · `DELETE /api/wishlist/:id` | Edit an item |
| `GET /api/carnet/contacts` · `/contacts/:id` | Personal ledger contacts and their account |
| `POST /api/carnet/contacts` · `PUT /api/carnet/contacts/:id` · `DELETE /api/carnet/contacts/:id` | Manage contacts |
| `POST /api/carnet/contacts/:id/entries` · `PUT /:entryId` · `DELETE /:entryId` | Ledger entries |
| `PUT /api/carnet/contacts/:id/entries/:entryId/returned` | Toggle the "Compte réglé" settlement flag |
| `POST /api/carnet/contacts/:id/settle` | Settle a contact's account |
| `GET /api/outofstock` | Out-of-stock products (from the catalogue) |
| `POST /api/invoices/issue` · `GET /api/invoices/:number` | Issue (or retry) an invoice; fetch it for reprint |
| `GET /api/settings/invoice` · `PUT /api/settings/invoice` | Invoice header / footer settings |

### Integration, phone scanner and health

| Route | Purpose |
| --- | --- |
| `GET /api/integration/products/search` | Catalogue search (`q` or `search`) for the wishlist / till |
| `GET /api/remote-scanner/info` · `/status` · `POST /pair` · `/scan` · `/result` · `/revoke` | Phone scanner pairing and scan relay (HTTPS :3443, `/phone`) |
| `GET /api/health` | Health check |

The sales app also calls the catalogue API directly (`/api/products`, `/api/categories`, `/api/stats`,
`/api/integration/*`, `/api/outofstock`, `/api/price-history`, `/uploads`) — in development the Vite
proxy forwards those to `products_manager` on :5000. See the
[products API endpoints](../products_manager/README.md#api-endpoints).

---

## Tests

```bash
cd server && bun run test     # node --test, no database needed
```

---

## Notes

- `bun run dev` starts the catalogue mirror (`server.js`, port 5000) as well; the root
  `bun run dev` starts the real `products_manager` backend instead, so do not run both at once.
- The sales app is the only writer of `bricojamal`: stock decrements go through
  `products_manager`'s `/api/integration/*` endpoints.
- `framer-motion` is required by the animated loading logo — run `bun install` in this folder
  after pulling if it is missing.
- The phone scanner serves a self-signed certificate on port 3443; open it once on the phone and
  accept the warning.

---

## License

MIT
