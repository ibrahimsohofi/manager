# SOHOFI BRICO

Bilingual (French / Arabic) inventory and sales management suite for Moroccan hardware stores,
drugstores and DIY shops (*quincaillerie / droguerie*).

![React](https://img.shields.io/badge/React-18.3-149eca)
![Vite](https://img.shields.io/badge/Vite-6.3-646cff)
![Express](https://img.shields.io/badge/Express-4.x-303030)
![MySQL](https://img.shields.io/badge/MySQL-8.0-00758f)
![Bun](https://img.shields.io/badge/Bun-1.2-fbf0df)
![License](https://img.shields.io/badge/license-MIT-green)

---

## Overview

This repository is a monorepo containing three independent but connected applications that
share a product catalogue:

| Application | Purpose | Frontend | Backend API | Database |
| --- | --- | --- | --- | --- |
| [`products_manager`](./products_manager) | Product catalogue, stock levels, price history, QR codes, Excel export | React 18 + TypeScript + Vite | Express on **port 5000** | `products_manager` |
| [`sales_manager`](./sales_manager) | Sales entry, customers, credit tracking, wishlists, suppliers, reports | React 18 + JSX + Vite | Express on **port 3001** | `bricojamal` |
| [`finance_manager`](./finance_manager) | Expenses, real monthly / yearly profit, break-even, stock & purchases (PIN-locked) | React 18 + JSX + Vite + `framer-motion`, **port 5175** | Express on **port 3002** | `finance_manager` (+ reads `bricojamal`) |

All apps are French-first with full Arabic RTL support, use Tailwind CSS + shadcn/ui,
and display prices in **MAD (Moroccan Dirham)**. The full finance spec is in
[`FINANCE_PLAN.md`](./FINANCE_PLAN.md).

### Screens

| Products | Sales | Finances |
| --- | --- | --- |
| ![Products dashboard](./products_manager/docs/screenshots/dashboard.png) | ![Sales dashboard](./sales_manager/docs/screenshots/dashboard.png) | ![Finance overview](./finance_manager/docs/screenshots/overview.png) |
| ![Product detail](./products_manager/docs/screenshots/product-detail.png) | ![Nouvelle vente](./sales_manager/docs/screenshots/new-sale.png) | ![Expenses](./finance_manager/docs/screenshots/expenses.png) |
| ![Produit non trouvé](./products_manager/docs/screenshots/product-not-found.png) | ![Customer page](./sales_manager/docs/screenshots/customer.png) | ![Reports](./finance_manager/docs/screenshots/reports.png) |

More per package: [products](./products_manager/docs/screenshots/),
[sales](./sales_manager/docs/screenshots/), [finance](./finance_manager/docs/screenshots/),
[launcher](./launcher/docs/screenshots/).

A small [`launcher`](./launcher) page (port **5170**) is the single entry point: one button
per app (products, sales, finance), live online / offline status, FR / AR, and the keyboard
shortcuts `1` / `2` / `3`.

![Launcher home page with the three apps online](./launcher/docs/screenshots/home.png)

---

## Architecture

```mermaid
graph LR
    subgraph Browser
        PMUI["products_manager UI<br/>Vite :5173"]
        SMUI["sales_manager UI<br/>Vite :5174"]
        FMUI["finance_manager UI<br/>Vite :5175"]
    end

    subgraph "APIs (Express)"
        PMAPI["products_manager/backend<br/>:5000"]
        SMAPI["sales_manager/server<br/>:3001"]
        FMAPI["finance_manager/server<br/>:3002 (loopback)"]
    end

    subgraph MySQL
        DB1[("products_manager")]
        DB2[("bricojamal")]
        DB3[("finance_manager")]
    end

    PMUI -->|"/api proxy"| PMAPI
    SMUI --> SMAPI
    SMUI -->|"/api/integration/*<br/>stock lookup + decrement"| PMAPI
    FMUI -->|"/api proxy"| FMAPI
    PMAPI --> DB1
    SMAPI --> DB2
    FMAPI -->|"read / write"| DB3
    FMAPI -->|"SELECT only<br/>(read-only pool)"| DB2
    FMAPI -->|"HTTP /api/stats*"| PMAPI
```

The sales app never writes to the catalogue directly. It calls the
`/api/integration/*` endpoints exposed by `products_manager` to search products,
check availability and decrement stock when a sale is recorded.

The sales dashboard also polls `GET /api/integration/stock-changes?since=<ISO>&limit=<n>`
(`stockSyncService.fetchStockChanges`) to alert on low / out of stock moves. It reads the
`stock_movements` log since `since` (default: last 24 h, newest 100, max 500) and answers
`{ success, since, generated_at, count, changes: [{ product_id, product_name, movement_type,
quantity, previous_stock, current_stock, change, min_stock_level, is_low_stock,
is_out_of_stock, category, timestamp, … }], summary }`, oldest change first. The row mapping
lives in `products_manager/backend/integration/stockChanges.js` (unit tests in
`products_manager/backend/tests/`); the standalone API mirror `sales_manager/server.js`
serves the same endpoint.

The finance app never writes to the other two databases. It reads the sales from
`bricojamal` through a read-only pool, reads stock values and purchase spending from the
`products_manager` API over HTTP, and keeps expenses, categories and settings in its own
`finance_manager` database (created on first start).

---

## Quick start

### Prerequisites

- [Bun](https://bun.sh) 1.2+ (used as package manager and runner)
- Node.js 18+
- MySQL 8.0+ (or MariaDB 10.6+)
- Git

### 1. Install dependencies

Each package has its own lockfile, so install them separately:

```bash
bun install                                  # root tooling (concurrently)
cd launcher                && bun install && cd ..
cd products_manager        && bun install && cd ..
cd products_manager/backend && bun install && cd ../..
cd sales_manager           && bun install && cd ..
cd sales_manager/server    && bun install && cd ../..
cd finance_manager         && bun install && cd ..
```

> `finance_manager` needs `framer-motion` and the `launcher` needs `framer-motion`, `react` and
> `react-dom` for the animated loading logo (see [Loading indicators](#loading-indicators)).
> Run `bun install` in those folders after pulling if the logo loader fails to resolve.

### 2. Create the databases

```bash
mysql -u root -p -e "CREATE DATABASE products_manager CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql -u root -p -e "CREATE DATABASE bricojamal CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

mysql -u root -p products_manager < databases/products_manager.sql
mysql -u root -p bricojamal       < databases/bricojamal.sql
```

See [`databases/README.md`](./databases/README.md) for the full schema reference and
alternative dumps.

### 3. Configure the environment

```bash
cp products_manager/.env.example products_manager/backend/.env
cp sales_manager/.env.example    sales_manager/server/.env
```

Then edit each file with your MySQL credentials.

### 4. Run everything

```bash
bun run dev:all      # launcher + products + sales + finance
bun run dev          # products + sales + finance together behind the preview gateway (:5173)
```

Then open the launcher at **http://localhost:5170** and pick an app (click or press `1` / `2` / `3`).

> In the Same sandbox the root `bun run dev` starts the three APIs and three pages and puts
> [`scripts/preview-gateway.mjs`](scripts/preview-gateway.mjs) on the port Same forwards for the
> preview (`PORT`, currently 3000; 5173 when nothing is set): products API :5000, sales API :3001,
> finance API :3002, `products_manager` :5183, `sales_manager` :5184, `finance_manager` :5185.
> Before starting, `scripts/ensure-mysql.mjs` starts the local MySQL/MariaDB service if nothing
> listens on :3306.
> The gateway forwards every request (and the Vite HMR websocket) to the selected app and adds a
> small **Aperçu · Accueil / Produits / Ventes / Finances** pill to its pages, so the preview can
> switch between the launcher (`:5186`), `products_manager`, `sales_manager` and
> `finance_manager` (the choice is kept in the `same_preview_app` cookie, `GET
> /__switch/launcher`, `/__switch/products`, `/__switch/sales` or `/__switch/finance`; add
> `?to=/customers/12` to open a deep link). The preview opens on the **launcher**, which asks for
> the admin login (see [Admin login](#admin-login)). The finance app is still PIN-locked inside
> the preview: the first visit asks to create the PIN (4 to 8 digits). It expects MySQL/MariaDB
> on `localhost:3306` with the databases imported. On a shop machine use `bun run dev:all`
> (launcher + apps on their own ports).

Or start a single app:

```bash
cd launcher         && bun run dev     # entry page only (:5170)
cd products_manager && bun run dev     # catalogue app + its API
cd sales_manager    && bun run dev     # sales app + its API
```

Without the switcher: `bun run dev:products` runs `products_manager` alone on :5173 and
`bun run dev:sales` runs `sales_manager` alone on :5173.

---

## Admin login

All four pages (launcher, `products_manager`, `sales_manager`, `finance_manager`) ask for the
admin login before showing anything: opening any of them without a valid session shows the login
screen (`Connexion administrateur`) instead. One login opens everything — the session is a single
signed, `HttpOnly` cookie (`sohofi_session`) valid on every port of the host.

- **Account store**: the `users` table of the sales database (`bricojamal.users` by default,
  `AUTH_DB_NAME` overrides the database). Passwords are hashed with `scrypt` (per-user salt).
- **First boot**: the account `admin` is created when the table is empty. Its password comes from
  the `ADMIN_PASSWORD` environment variable; without it a random 16-character password is
  generated and **printed once in the API log** (`🔑 Generated admin password: …`). There is no
  hard-coded default password; write it down, then change it.
- **Change it**: next to *Déconnexion*, the **Mot de passe** button changes the password, and the
  **Identifiant et mot de passe** button (*Identifiant* in the launcher; a user icon in each app's
  header, products / sales / finance, also on the finance PIN screen) changes the login name and,
  optionally, the password in the same dialog (the current password is always required; the
  session is re-signed with the new name, so no re-login). Or from a terminal:

  ```bash
  bun scripts/set-admin-password.mjs                  # asks for the new password (hidden)
  bun scripts/set-admin-password.mjs --user admin     # another account
  echo "my-new-password" | bun scripts/set-admin-password.mjs
  ```

  Minimum 8 characters (login name: 3 to 50 characters, letters, digits, `.`, `_`, `@`, `-`).
  Existing sessions stay valid for 7 days.
- **Endpoints** (mounted on each of the three APIs, so `/api/auth/*` answers on every port):
  `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`,
  `POST /api/auth/password`, `POST /api/auth/credentials`.
  Failed logins are throttled (10 per IP per 10 minutes).
- **Session secret**: `AUTH_SECRET` on the APIs; without it a shared development fallback is used
  so the three APIs accept each other's cookies on a fresh checkout. Set a real secret on a shop
  machine.
- The finance app keeps its own PIN lock **after** the admin login (it protects the figures on a
  shared till). The module is [`shared/auth/index.cjs`](./shared/auth/index.cjs) (CommonJS, no
  dependency, used by the CommonJS products API and the two ESM APIs).
- The APIs themselves (product, sales, finance routes) are not protected by the cookie: the gate
  is in the pages. Keep the APIs on the shop LAN, behind a reverse proxy if they are exposed.
- Updates to this module (credentials from the login screen, no login flash, HTTPS iframe cookies)
  are listed in [`NEW_FEATURES.md`](./NEW_FEATURES.md).

---

## Launcher

`launcher/` is a small Vite page (vanilla JS for the UI, React + `framer-motion` only for the
animated logo on its startup screen) that links to the three apps.

- **Startup screen**: the animated SOHOFI BRICO logo (same animation as the apps' loaders) is shown
  over the pegboard while the first status check pings the three apps, for at least 1.8 s; a click
  or a key press skips it, and it never stays longer than 5 s.

- **URLs**: each button uses the hostname the launcher was opened with plus the app port, so it
  also works from another device on the shop network (`http://192.168.1.20:5170` opens
  `http://192.168.1.20:5174` for sales). Override any of them in `launcher/.env`:

  | Variable | Default |
  | --- | --- |
  | `VITE_PRODUCTS_URL` | `<protocol>//<host>:5173` |
  | `VITE_SALES_URL` | `<protocol>//<host>:5174` |
  | `VITE_FINANCE_URL` | `<protocol>//<host>:5175` |

- **Live status**: every 8 s (and when the tab becomes visible again) the page pings each app.
  Apps that do not answer are shown as *Hors ligne* with the command to start them.
- **Language**: FR / ع toggle (Arabic switches the page to RTL). The choice is remembered on this PC.
- **Keyboard**: `1`, `2`, `3` (top row or numpad) open products, sales, finance.
- **Admin session**: the launcher is the login screen of the suite (see
  [Admin login](#admin-login)). Once signed in, the top bar shows the account name with
  **Identifiant** (change the login name and the password), **Mot de passe** (password only) and
  **Déconnexion** (clears the shared cookie). In the
  hosted preview (`scripts/preview-gateway.mjs`) the app tags open `/__switch/<app>` instead of
  their own port, and the online check is skipped (the gateway serves every app on one port).

---

## Loading indicators

While data is loading, the three apps show the animated **SOHOFI BRICO** logo instead of a spinner or
pulsing skeleton blocks: product page, stock movements, price history, search results, dashboard
(`products_manager`); catalogue, reports, customers, sales list (`sales_manager`); PIN gate, overview,
expenses, reports, settings (`finance_manager`). Buttons, search fields and tiny sync badges keep a
small spinner so the logo only appears for real page loading. The launcher plays the same animation
on its startup screen.

The logo is a React component animated with `framer-motion`, synced from
[`ibrahimsohofi/animate_logo`](https://github.com/ibrahimsohofi/animate_logo) and kept as
`src/components/AnimatedLogo.tsx` in each app. That is why `finance_manager` lists `framer-motion` in
its dependencies, and the `launcher` lists `framer-motion`, `react` and `react-dom`. After pulling on a
machine that already had `node_modules`, run `bun install` in those two folders.

---

## Ports

| Service | Default port | Started by |
| --- | --- | --- |
| launcher (entry page) | 5170 | `launcher` -> `dev` |
| products_manager frontend | 5173 | `products_manager` -> `dev:frontend` |
| products_manager API | 5000 | `products_manager/backend/server.js` |
| sales_manager frontend | 5174 (5173 if free) | `sales_manager` -> `dev:frontend` |
| sales_manager API | 3001 | `sales_manager/server/server.js` |
| products API mirror | 5000 | `sales_manager/server.js` (`dev:products`) |

> **Port 5000 conflict.** `sales_manager/server.js` is a standalone copy of the products
> API kept for running the sales app on its own. It also defaults to port 5000, so it
> collides with `products_manager/backend` when both apps run together. When using the
> root `bun run dev`, start the sales app with `bun run dev:backend && bun run dev:frontend`
> instead of `dev:fullstack`, or give the mirror its own port with `PORT=5002`.

---

## Environment variables

**products_manager/backend/.env**

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5000` | API port |
| `DB_HOST` / `DB_PORT` | `localhost` / `3306` | MySQL host |
| `DB_USER` / `DB_PASSWORD` | `root` / empty | MySQL credentials |
| `DB_NAME` | `products_manager` | Catalogue database |
| `MAX_FILE_SIZE` | `5000000` | Max product image size in bytes |
| `CORS_ORIGINS` | `http://localhost:5173,...` | Comma-separated allowed origins |
| `ADMIN_PASSWORD` | _(random)_ | Password of the `admin` account created on the **first** boot (ignored once the account exists) |
| `AUTH_SECRET` | dev fallback | Signs the `sohofi_session` cookie. Use the **same** value on the three APIs; change it to log everyone out |
| `AUTH_DB_NAME` | `bricojamal` | Database holding the shared `users` table |

**sales_manager/server/.env**

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3001` | API port |
| `DB_HOST` / `DB_PORT` | `localhost` / `3306` | MySQL host |
| `DB_USER` / `DB_PASSWORD` | `root` / empty | MySQL credentials |
| `DB_NAME` | `bricojamal` | Sales database |
| `DB_AUTO_MIGRATE` | `true` | Apply pending `server/migrations` on API start. `false`: only list them, apply with `bun run db:migrate` |
| `VITE_PRODUCTS_MANAGER_URL` | `http://localhost:5000` | Catalogue API used for stock sync |
| `VITE_SALES_MANAGER_URL` | `http://localhost:3001` | Self reference for the frontend |
| `VITE_HEALTH_CHECK_INTERVAL` | `30000` | Connection health poll (ms) |
| `VITE_SYNC_POLL_INTERVAL` | `5000` | Real-time stock poll (ms) |
| `VITE_MAX_RETRIES` | `3` | Retry attempts with exponential backoff |
| `ADMIN_PASSWORD`, `AUTH_SECRET`, `AUTH_DB_NAME` | _(see products backend)_ | Same admin-login settings as above |

`finance_manager/server/.env` reads the same `ADMIN_PASSWORD`, `AUTH_SECRET` and `AUTH_DB_NAME`
variables (see [finance_manager/README.md](./finance_manager/README.md)). The root
`bun run dev` passes none of them: the shared development fallback secret and a random first-boot
password (printed in the API log) are used.

---

## Repository structure

```
sohofi_brico_v2/
├── launcher/                  Entry page: admin login + one button per app (Vite, :5170)
│   └── src/                   main.js, auth.js (login + password dialog), apps.js (URLs), i18n.js (fr / ar), style.css, splash.jsx
├── products_manager/          Catalogue app (React + TypeScript)
│   ├── src/                   Components, hooks, i18n, services, types
│   └── backend/               Express API + MySQL + image uploads
├── sales_manager/             Sales app (React + JSX)
│   ├── src/                   Components, i18n, integration services
│   ├── server/                Express API (MVC: routes/controllers/models)
│   │   └── migrations/        Versioned schema files (bills, purchase requests…)
│   ├── database/              Incremental SQL dumps
│   └── server.js              Standalone products API mirror
├── finance_manager/           Expenses / profit app (React + JSX, PIN lock)
├── shared/                    Code shared by the APIs
│   └── auth/index.cjs         Admin login: users table, scrypt hashes, signed session cookie, /api/auth/*
├── scripts/                   Workspace scripts (preview gateway, ensure-mysql, set-admin-password, locale check)
├── databases/                 Full MySQL dumps for both databases
└── package.json               Workspace scripts (concurrently)
```

Each package has its own README with its features, routes, environment variables and structure:

| Package | README |
| --- | --- |
| `products_manager` | [products_manager/README.md](./products_manager/README.md) |
| `sales_manager` | [sales_manager/README.md](./sales_manager/README.md) |
| `finance_manager` | [finance_manager/README.md](./finance_manager/README.md) |
| `launcher` | [launcher/README.md](./launcher/README.md) |

Contributing rules (locale parity check, lint, tests, builds) are in
[`CONTRIBUTING.md`](./CONTRIBUTING.md).

---

## Scripts

Run from the repository root:

| Script | Description |
| --- | --- |
| `bun run dev` | Start products + sales + finance behind the preview gateway (:5173) with the Produits / Ventes / Finances switcher |
| `bun run dev:products` | Start `products_manager` alone (page :5173 + API :5000) |
| `bun run dev:sales` | Start `sales_manager` alone (page :5173 + API :3001, catalogue API on :5000) |
| `bun run dev:all` | Start the launcher; it starts all applications too |
| `bun run dev:launcher` | Start only the launcher (no apps), on :5173 in the sandbox |
| `bun scripts/set-admin-password.mjs` | Set / reset the password of an admin account (reads it hidden, or from `NEW_ADMIN_PASSWORD` / `--password` / stdin) |
| `bun scripts/check-locales.js` → `node scripts/check-locales.js` | FR / AR key parity check of the four apps |

Run inside `products_manager/` or `sales_manager/`:

| Script | Description |
| --- | --- |
| `bun run dev` | Frontend + backend (fullstack) |
| `bun run dev:frontend` | Vite dev server only, bound to `0.0.0.0` |
| `bun run dev:backend` | Express API only |
| `bun run build` | Production build into `dist/` |
| `bun run preview` | Serve the production build |
| `bun run lint` | Biome lint with autofix |
| `bun run format` | Biome formatter |

Run inside `sales_manager/server/` (schema migrations, see below):

| Script | Description |
| --- | --- |
| `bun run db:status` | Read only: applied and pending versions from `server/migrations` |
| `bun run db:migrate` | Start-up schema setup, then apply the pending versions (back up first) |
| `bun run costs:backfill` | Dry run: cost of past sales from the purchase price history (FINANCE_PLAN.md §5.3). Add `-- --apply` to write it (back up first). Needs MySQL + the products_manager API |
| `bun run test` | Server unit tests (`node --test`) |

### Schema migrations (sales_manager)

Schema changes go in `sales_manager/server/migrations/NNNN_name.sql` (4-digit version, lowercase
name), with an optional `NNNN_name.js` step exporting `async up({ query })` that runs after the SQL.
Each version runs once, in order, inside a transaction, and is recorded in the `schema_migrations`
table. Never edit an applied file: add a new version. There is no rollback: back up first
(`mysqldump -u root -p bricojamal > bricojamal_backup.sql`).

---

## Features at a glance

**Catalogue (products_manager)**
- Product CRUD with image upload, categories, SKU, barcode and QR codes
- Search by name, SKU, barcode or numeric ID (`@42` syntax)
- Stock levels with min/max thresholds and low-stock alerts
- Automatic price history tracking
- Excel export, virtualised tables, dark mode, PWA / Capacitor Android build
- **Récemment consultés**: swipeable carousel (Embla) of the products whose page was opened, stored
  in the `recently_viewed` table (`GET`/`POST`/`DELETE /api/recently-viewed`, `?supplierId=` filter on
  `/api/products` too). The list is emptied every **Monday at 00:00:01** (local time, i.e. 12:00:01
  AM): older entries are purged on read/write and hidden in the UI. Set the moment with
  `RECENT_WEEK_RESET` in `products_manager/backend/server.js` and `src/lib/recentlyViewed.ts`.

**Admin login (whole suite)**
- One account (`bricojamal.users`, `scrypt`) and one signed cookie (`sohofi_session`): the launcher
  and all three apps show the login screen until signed in. See [Admin login](#admin-login).

**Sales (sales_manager)**
- Dashboard with daily and period sales statistics
- Sales entry with live product lookup against the catalogue
- Customers with credit limit, payments, balance and purchase history
- Customer wishlists convertible into sales
- Suppliers, out-of-stock list and reporting
- **Bons** (`/bills`): a document given to the client — logo, date, optional client name, product
  lines, prices, total and, under the table, the two counters **Articles** (sum of quantities:
  10 × A + 5 × B = 15) and **Lignes** (number of product lines: 2). Numbered `BON-<year>-00001`,
  saved in `bills` / `bill_items`, A4 print in FR / AR.
- **Demandes d'achat** (`/purchase-requests`): the products to buy and their quantities, exported as an
  Excel workbook (`.xlsx`, exceljs) where the supplier fills the highlighted **Prix unitaire**
  column — line totals and grand total are live formulas. Re-importing the filled file recalculates
  everything (`DA-<year>-00001`, status *Chiffrée par le fournisseur*) and can post the purchase to
  the supplier ledger.
- **Produits du fournisseur** on `/suppliers/:id/notes`: lists the supplier's products and adds a
  product to the catalogue (`supplier` + `supplier_id` attached automatically).

---

## Troubleshooting

**`ER_ACCESS_DENIED_ERROR` / API cannot reach MySQL**
```bash
sudo systemctl status mysql
mysql -u root -p -e "SHOW DATABASES;"
```
Confirm `DB_USER`, `DB_PASSWORD` and `DB_NAME` in the relevant `.env`.

**`EADDRINUSE :5000`**
Another process (usually the sales app's products mirror) already owns the port:
```bash
lsof -i :5000
PORT=5002 node sales_manager/server.js
```

**Sales app shows "disconnected" in the integration widget**
The catalogue API is not reachable. Check `http://localhost:5000/api/health` and the
`VITE_PRODUCTS_MANAGER_URL` value.

**Stale dependencies after pulling**
```bash
rm -rf node_modules bun.lock && bun install
```

---

## Security notes

- `.env` files are ignored by git (`.gitignore`): keep only the `.env.example` templates tracked
  and never commit real credentials.
- **Admin login** guards the pages (launcher, products, sales, finance): no session cookie, no
  page. The API routes themselves are not behind the cookie — keep the APIs on the shop LAN or in
  front of a reverse proxy if they are exposed. The finance app keeps its own PIN lock on top.
- Set `AUTH_SECRET` (same value on the three APIs) and `ADMIN_PASSWORD` (first boot only) in the
  environment on a shop machine; the first-boot password is random otherwise and printed once in
  the API log. Change your login name and password from the launcher or any app header
  (**Mot de passe** / **Identifiant et mot de passe**) or with `bun scripts/set-admin-password.mjs`.
- `sales_manager/server` CORS is set to `origin: '*'` for development convenience.
  Restrict it in production.

---

## Author

**Ibrahim Sohofi** — [@ibrahimsohofi](https://github.com/ibrahimsohofi)

Licensed under the MIT License.
# manager
# manager
# manager
# manager
# manager
# manager
# manager
# manager
# manager
# manager
# manager
# manager
# manager
# manager
# manager
