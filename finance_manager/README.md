# Finance Manager

Expenses, real monthly / yearly profit, break-even and stock spending for the **SOHOFI BRICO**
suite. React 18 + JSX frontend with an Express + MySQL API, locked behind a PIN.

![React](https://img.shields.io/badge/React-18.3.1-149eca)
![Vite](https://img.shields.io/badge/Vite-6.3-646cff)
![Tailwind](https://img.shields.io/badge/Tailwind-3.4-38bdf8)
![Express](https://img.shields.io/badge/Express-4.21-303030)

> Part of a monorepo. See the [root README](../README.md) for the suite overview and the
> full specification in [`FINANCE_PLAN.md`](../FINANCE_PLAN.md).

![Overview — light theme](docs/screenshots/overview.png)

| PIN gate | Expenses (f° II) |
| --- | --- |
| ![PIN gate](docs/screenshots/pin-gate.png) | ![Expenses](docs/screenshots/expenses.png) |
| **Reports (f° III)** | **Settings (f° IV)** |
| ![Reports](docs/screenshots/reports.png) | ![Settings](docs/screenshots/settings.png) |

![Overview — dark theme](docs/screenshots/overview-dark.png)

> Screenshots: French, 1440 × 900, with a few demo expenses in the local database.

---

## Features

### Profit (overview — f° I)
- **Real profit** of the selected month or year: sales revenue, cost of goods, gross margin,
  business expenses, withdrawals and net profit
- **Break-even** and a projection of the current month from its daily average
- **Alerts**: unpaid bills, missing stock costs, months without records
- Twelve-month chart and "where the money goes" donut by category
- **Stock & purchases** card (live stock value at sale / purchase price + money spent on
  purchases for the period), read from the `products_manager` API

### Expenses (f° II)
- Add, edit, delete, restore and archive expenses and categories
- One-off, recurring and spread expenses (a spread expense only counts for its share of the period)
- Paid / to pay status, payment date, supplier invoices as attachments
- Filters (search, category, status) kept in the URL, grouped by day, paginated
- Bin view to restore deleted expenses

### Reports (f° III)
Four ledgers on one page, the tab lives in the URL (`?tab=`):
- `year` — the twelve months of a year plus the year total
- `years` — one line per year that has sales or expenses
- `daily` — day by day of a month: sales, cost, gross margin, expenses paid
- `unknown` — sale lines without a purchase price, costed with the default margin
- Comparison mode (`?cmp=prev|ly`) against the previous period or the same period last year
- CSV export and print-friendly layout

### Settings (f° IV)
- Expense categories (names FR / AR, colour, icon, monthly budget, personal or business)
- Default margin used for sale lines without a purchase price
- PIN (create, change), idle auto-lock, display preferences (theme, language)
- System card: API mode, sales database access, integration links

### Cross-cutting
- **Admin login** (shared with the other apps, `shared/auth/index.cjs`): `AuthGate.jsx` wraps the
  app and shows the login card (SOHOFI BRICO logo, `POST /api/auth/login` -> HttpOnly cookie
  `sohofi_session`) until `GET /api/auth/me` answers. The header (and the PIN screen's top bar,
  before the figures are unlocked) adds **Mot de passe** (`POST /api/auth/password`), **Identifiant
  et mot de passe** (`POST /api/auth/credentials`: login name + optional new password) and
  **Déconnexion** (`POST /api/auth/logout`)
- **PIN gate**: nothing is rendered before the PIN is accepted; wrong PINs are rate limited
- **Animated loading logo** (SOHOFI BRICO animation from
  [`ibrahimsohofi/animate_logo`](https://github.com/ibrahimsohofi/animate_logo)) instead of
  spinners or skeleton blocks — PIN check, overview, expenses, reports, settings, stock cards
  and the purchase report. Buttons keep a small spinner
- French (default) and Arabic with full RTL layout, light / dark theme
- Amounts in MAD (DH); "figure" digits use Latin numerals in both languages

---

## Tech stack

| Layer | Technology |
| --- | --- |
| UI | React 18.3, React Router 7, Tailwind CSS 3.4, Radix UI, Lucide icons, Recharts |
| Motion | `framer-motion` (animated loading logo only) |
| i18n | i18next, react-i18next (`src/i18n/locales/fr.json`, `ar.json`) |
| Build | Vite 6, Biome 1.9 |
| API | Express 4, mysql2, dotenv, cors |

---

## Getting started

```bash
# from this directory
bun install
cd server && bun install && cd ..

# create server/.env from the example and test both database logins
cd server && bun run setup-env --check && cd ..

bun run dev                 # API + frontend
```

| URL | Description |
| --- | --- |
| http://localhost:5175 | Frontend |
| http://localhost:3002/api/health | API health check (loopback) |

The Vite dev server proxies every `/api` request to the API, so the browser only ever talks to
Vite. `framer-motion` is required by the animated loading logo — run `bun install` in this folder
after pulling if it is missing.

The API listens on `127.0.0.1` only (`HOST`) and refuses every data route until the PIN session
is unlocked (`POST /api/session/unlock`).

### Database

The finance database (`finance_manager`) is created on first start. It only reads sales from the
sales database (`bricojamal`) through a **read-only** pool, and never writes to the catalogue.

```bash
mysql -u root -p -e "CREATE DATABASE finance_manager CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
# optional, production hardening: dedicated read-only user for the sales database
mysql -u root -p -e "GRANT SELECT ON bricojamal.* TO 'finance_ro'@'localhost';"
```

---

## Scripts

Run inside `finance_manager/`:

| Script | Description |
| --- | --- |
| `bun run dev` | API + frontend via `concurrently` |
| `bun run dev:frontend` | Vite only, bound to `0.0.0.0` |
| `bun run dev:backend` | API only (`node --watch`) |
| `bun run build` | Production build into `dist/` |
| `bun run preview` | Serve the production build |
| `bun run lint` | Biome lint |
| `bun run format` | Biome formatter |
| `bun run test` | API unit tests (`node --test`, no database needed) |

Run inside `finance_manager/server/`:

| Script | Description |
| --- | --- |
| `bun run setup-env` | Create `.env` from `.env.example` (`--check` tests both logins, `--force` replaces) |
| `bun run start` | Start the API (`node server.js`) |
| `bun run dev` | Start the API with `node --watch` |
| `bun run test` | API unit tests (`node --test`, no database needed) |

---

## Environment variables

`server/.env` (created by `cd server && bun run setup-env`; shell variables win over the file):

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3002` | API port |
| `HOST` | `127.0.0.1` | Bind address (loopback only) |
| `NODE_ENV` | `development` | Node environment |
| `DB_HOST` / `DB_PORT` | `localhost` / `3306` | Finance database (read / write) |
| `DB_USER` / `DB_PASSWORD` | `root` / empty | Finance database credentials |
| `DB_NAME` | `finance_manager` | Finance database name |
| `SALES_DB_HOST` / `SALES_DB_PORT` | falls back to `DB_*` | Sales database (read only) |
| `SALES_DB_USER` / `SALES_DB_PASSWORD` | falls back to `DB_*` | Read-only sales credentials |
| `SALES_DB_NAME` | `bricojamal` | Sales database name |
| `PRODUCTS_API_URL` | `http://localhost:5000` | Catalogue API used for stock value and purchases |
| `SALES_APP_URL` | `http://localhost:5174` | Link out to the sales app |
| `CORS_ORIGINS` | `http://localhost:5175,http://127.0.0.1:5175` | Allowed browser origins (never `*`) |
| `SESSION_IDLE_MINUTES` | `15` | Idle time before the PIN session locks again |

---

## Project structure

```
finance_manager/
├── src/
│   ├── components/
│   │   ├── AppShell.jsx            Navy sidebar + account-book layout
│   │   ├── PageHeader.jsx          Page head, paper cards, empty / error states
│   │   ├── PinGate.jsx             PIN setup / unlock screen (rendered before anything else)
│   │   ├── LogoLoader.jsx          Animated SOHOFI BRICO loading logo (+ LogoLoaderPlaceholder)
│   │   ├── AnimatedLogo.tsx        Logo animation (same source as the other apps)
│   │   ├── StockValueCards.jsx     Stock value + purchases of the period
│   │   ├── StockSpendingReport.jsx Year -> 12 months -> purchase lines dialog
│   │   ├── StockSpendingMonth.jsx  Purchase lines of one month
│   │   ├── ExpenseDialog.jsx       Add / edit an expense
│   │   ├── PayDialog.jsx           Mark an expense as paid
│   │   ├── PeriodSwitcher.jsx      Week / month / year switcher
│   │   ├── SalesBanner.jsx         Sales database availability notice
│   │   └── ui/                     Radix-based primitives (dialog, button, input, tooltip, segmented)
│   ├── pages/
│   │   ├── Overview.jsx            f° I — profit, break-even, charts, stock card
│   │   ├── Expenses.jsx            f° II — expenses ledger + bin
│   │   ├── Reports.jsx             f° III — year / years / daily / unknown ledgers
│   │   └── Settings.jsx            f° IV — categories, margin, PIN, preferences
│   ├── context/                    Preferences (theme, RTL) and session (PIN) contexts
│   ├── hooks/                      useResource, usePeriod, useThemeColors
│   ├── lib/                        API client, formatting (MAD, dates), periods, errors
│   ├── i18n/locales/               fr.json, ar.json
│   └── App.jsx                     Routes (PIN gate wraps everything)
├── server/
│   ├── server.js                   Entry point (loads `.env`, ensures the schema, then listens)
│   ├── app.js                      Express app, middleware, error handling
│   ├── config/                     env, finance schema, read-only sales pool
│   ├── models/                     Expense, ExpenseCategory, Finance, Settings, SalesSource, StockSource
│   ├── routes/                     api.js (settings, expenses, finance, stock), session.js (PIN)
│   ├── middleware/http.js          Session guard (401 LOCKED), CORS, no-store, errors
│   ├── utils/                      finance math, PIN hashing, sessions
│   ├── scripts/setup-env.js        Create / check `.env`
│   └── tests/                      Unit + API tests with an in-memory model stub
├── vite.config.js                  Port 5175, /api proxy to :3002
└── tailwind.config.js              Brand theme (navy #07294D, orange #F76B03)
```

### Routes

| Path | View |
| --- | --- |
| `/` | Overview — profit, break-even, charts, stock card |
| `/expenses` | Expenses ledger (filters and bin in the URL) |
| `/reports` | Reports — `?tab=year\|years\|daily\|unknown`, `?cmp=prev\|ly` |
| `/settings` | Categories, default margin, PIN, preferences |
| `*` | Redirects to `/` |

### API

All routes are `/api/*` and, except `/api/health` and `/api/session/*`, require the unlocked PIN
session (cookie). Only `GET` / `POST` / `PUT` / `DELETE` are used.

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Liveness + database status |
| `GET/POST/PUT /api/session/*` | PIN status, setup, unlock, lock, preferences |
| `GET/PUT /api/settings` | Default margin, PIN settings, idle timeout |
| `GET/POST/PUT/DELETE /api/expenses` | Expenses (list, pending bills, create, update, pay, delete, restore) |
| `/api/expenses/categories` | Category list, create, update, archive, delete |
| `GET /api/finance/*` | Summary, monthly ledger, daily ledger, by category, comparison |
| `GET /api/stock*` | Stock value + purchases (`?refresh=1` bypasses the fail-fast window) |

---

## Tests

```bash
bun run test     # server/tests/*.test.js with `node --test`, in-memory models, no MySQL needed
```

---

## Notes

- The API is loopback only by design: the browser reaches it through the Vite proxy. Do not
  expose it directly; put it behind the same host as the frontend or a private network.
- PINs are stored hashed; sessions are kept in memory and expire after `SESSION_IDLE_MINUTES`
  of inactivity (a restart of the API locks the app).
- Purchases are cash movements, not expenses: they never enter the profit (§2 of the plan).
- The production build is a static `dist/` (Vite); serve it behind any static host and reverse
  proxy `/api` to the Express server.
