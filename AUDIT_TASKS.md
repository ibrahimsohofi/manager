# SOHOFI BRICO — Audit tasks

Work items taken from `PROJECT_AUDIT.docx` (audit dated 2026-12-08), checked against this repository
on 2026-12-08 by reading the code. No MySQL or browser run was possible in this environment.

The audit's main conclusion: the UI features are largely done (NF-01 to NF-10 are in the code). The
missing work is production safety: tests and CI, security defaults, backups, a single products API,
and the older checkout / customer / Carnet roadmap.

Legend: `[ ]` not done · `[~]` partial · `[x]` done · Size: S (under a day) · M (1 to 3 days) · L (more than 3 days)

---

## Scope rules

- This file only lists **new** work. Audit recommendations that are already tracked in `ROADMAP.md`,
  `ROADMAP_V2.md`, `ROADMAP_V2_STATUS.md`, `PHONE_SCANNER_PLAN.md`, `FINANCE_PLAN.md` or
  `VIP_INVOICE_PLAN.md` are listed in [Already tracked elsewhere](#already-tracked-elsewhere) with a
  pointer, not repeated.
- P0 items come first. The audit advises against starting P3 features before P0 and P1 are done.
- Every UI change must support French and Arabic, RTL, light mode, dark mode and mobile layouts.
- Never edit an applied migration; add a new version (see `README.md`, "Schema migrations").

---

## Summary

| Priority | Theme | Items | Done |
| --- | --- | --- | --- |
| P0 | Production safety: tests, CI, security, backups | AU-01 to AU-11 | 0 / 11 |
| P1 | Quality and maintainability | AU-12 to AU-20 | 0 / 9 |
| P2 | Operations | AU-21 to AU-26 | 0 / 6 |
| P3 | New feature ideas (need the owner's go-ahead) | AU-27 to AU-32 | 0 / 6 |

---

## P0 — Production safety

### Tests and CI

| ID | Item | Files | Size | Status |
| --- | --- | --- | --- | --- |
| AU-01 | Root test command. Replace the placeholder `test` script (`echo "Error: no test specified" && exit 1`) with one that runs the finance and sales server suites and fails if either fails | `package.json` | S | [ ] |
| AU-02 | Supported runtime matrix. Pin Bun, Node and MySQL versions (`engines`, `packageManager`, `.nvmrc` or `.bun-version`) and document them in the README "Prerequisites" | `package.json` files, `README.md` | S | [ ] |
| AU-03 | Locale parity check. A script that compares the `fr` and `ar` keys of every app (launcher, products, sales, finance) and exits with an error on any missing key | `scripts/check-locales.js`, `*/src/i18n/**` | S | [ ] |
| AU-04 | CI workflow. On every push and pull request: install each package, run AU-01, `tsc --noEmit` for `products_manager`, Biome lint for every app, `vite build` for every frontend, and AU-03. Needs GitHub access | `.github/workflows/ci.yml` | M | [ ] |
| AU-05 | Migration smoke test in CI. Start a MySQL 8 service, import `databases/*.sql`, run `db:status` and `db:migrate` on an empty database and on the dump, and check that the finance schema creates itself on first start | `.github/workflows/ci.yml`, `sales_manager/server/scripts/migrate.js` | M | [ ] |

### Security

| ID | Item | Files | Size | Status |
| --- | --- | --- | --- | --- |
| AU-06 | Secrets check. Scan the git history for real credentials and rotate any that are found. Check that every `.env.example` only holds placeholder values. Fix the README "Security notes", which still says `.env` files are committed (they are untracked and ignored) | `README.md`, `*/.env.example` | S | [ ] |
| AU-07 | Product image upload hardening. Today the upload has a 5 MB limit and a `mimetype.startsWith("image/")` filter, but the type is sent by the client. Add: magic-byte check, an extension allowlist (`jpg`, `png`, `webp`), an absolute upload path instead of `../public/uploads/`, deletion of the old file when an image is replaced or a product is deleted, and an orphan clean-up script | `products_manager/backend/server.js`, `products_manager/backend/scripts/` | M | [ ] |
| AU-08 | Finance session hardening. PIN lockout already exists (5 wrong PINs, then `429 TOO_MANY_ATTEMPTS`, in `utils/sessions.js`). Still to do: document how the session token is stored and when it expires, add guidance for PIN and secret rotation, and serve over TLS when used off the shop PC | `finance_manager/server/utils/sessions.js`, `finance_manager/server/routes/session.js`, `README.md` | S | [ ] |
| AU-09 | Single-origin reverse proxy. Example Caddy or nginx config that serves the launcher, the three UIs and the three APIs from one origin with TLS. This removes the cross-port CORS calls and keeps the APIs off the open network | `deploy/Caddyfile` or `deploy/nginx.conf`, `README.md` | M | [ ] |

### Backups

| ID | Item | Files | Size | Status |
| --- | --- | --- | --- | --- |
| AU-10 | Automated backups. Script that dumps `products_manager`, `bricojamal` and `finance_manager` (`mysqldump`, gzip, optional encryption, dated files, keep the last N) plus the product images folder. Document how to schedule it on the shop PC | `scripts/backup.sh`, `README.md` | M | [ ] |
| AU-11 | Restore drill. Script that restores the latest backup into scratch databases and compares row counts for the main tables, and a short procedure to repeat before each release | `scripts/restore-check.sh`, `README.md` | S | [ ] |

---

## P1 — Quality and maintainability

| ID | Item | Files | Size | Status |
| --- | --- | --- | --- | --- |
| AU-12 | Remove the products API mirror. `sales_manager/server.js` is a full copy of the products API (port 5000 via `PRODUCTS_MIRROR_PORT`, own `/api/health`). Point the sales app at `products_manager/backend` only, remove `dev:products` from `dev:fullstack`, delete the mirror and update the README ports table. Do this before ROADMAP_V2 P-01 so the batch route is registered in one server only | `sales_manager/server.js`, `sales_manager/package.json`, `README.md` | M | [ ] |
| AU-13 | Integration API contract. Write request and response schemas for `/api/integration/*` (product lookup, availability, sale, sale batch) and the `/api/stats*` endpoints read by finance. Validate them in the products backend and test them from the sales and finance sides | `products_manager/backend/`, `sales_manager/server/tests/`, `finance_manager/server/tests/` | M | [ ] |
| AU-14 | Products API tests. The products backend has no tests. Add `node --test` coverage for product CRUD, stock status, 404 behaviour and the sale batch handler | `products_manager/backend/tests/`, `products_manager/backend/package.json` | M | [ ] |
| AU-15 | Frontend unit tests. Add a test runner to `products_manager` and `finance_manager` for the pure modules (`products_manager/src/lib/savedViews.ts`, `recentlyViewed.ts`; `finance_manager/src/lib/period.js`, `format.js`, `csv.js`). The sales `src/lib` tests are part of ROADMAP_V2 P-07 | `products_manager/src/lib/*.test.ts`, `finance_manager/src/lib/*.test.js` | M | [ ] |
| AU-16 | Browser smoke tests (Playwright). Launcher: cards, FR / AR switch, keys `1` / `2` / `3`. Products: create, copy ID, saved views, recently viewed. Sales: QR sale with a client, credit sale, estimate template, label preset. Finance: PIN, report share link restore, comparison mode. Run in French and Arabic at 360 px and desktop. Needs the demo seed (ROADMAP_V2 P-08) | `e2e/`, `playwright.config.ts` | L | [ ] |
| AU-17 | Launcher tests and route manifest. Unit tests for URL building in `apps.js` and a manifest of every quick-link route, checked against the routes each app actually declares | `launcher/src/apps.js`, `launcher/tests/` | S | [ ] |
| AU-18 | Launcher diagnostics. Show the last status code or error per app, add a "copy diagnostic info" action, and make the health-check timeout and back-off configurable instead of the fixed 8 s poll | `launcher/src/main.js`, `launcher/src/i18n.js` | S | [ ] |
| AU-19 | Package manager policy. `sales_manager` has both `bun.lock` and `package-lock.json`: keep Bun, delete `package-lock.json`, and document the rule. Delete the leftover `sales_manager/tmp_biomecheck/` folder | `sales_manager/`, `README.md` | S | [ ] |
| AU-20 | Code-split `products_manager`. The production build warns about a large JavaScript chunk; load the `view` and `edit` product routes with `React.lazy` and split heavy libraries (`xlsx`, `qrcode.react`, `qrcode-generator`) | `products_manager/src/App.tsx`, `products_manager/vite.config.ts` | S | [ ] |

---

## P2 — Operations

| ID | Item | Files | Size | Status |
| --- | --- | --- | --- | --- |
| AU-21 | Audit log. Record before / after values for price, stock, customer credit, payments, customer merge, invoices, expenses and settings changes, with a read-only screen to browse them. The "who" field depends on authentication (ROADMAP.md Phase 5) | new migration per database, models in each API | L | [ ] |
| AU-22 | Structured logs and request IDs. Replace the `console.log` request middleware with JSON lines carrying an `x-request-id`, and forward that ID on sales → products and finance → products calls. Never log secrets, PINs or customer amounts | `sales_manager/server/server.js`, `products_manager/backend/server.js`, `finance_manager/server/app.js` | M | [ ] |
| AU-23 | Readiness endpoints. `/api/health` already exists on all three APIs. Add `/api/ready` that reports database reachability, latency and pending migrations, for the launcher and AU-32 | the three API servers | S | [ ] |
| AU-24 | Frontend error reporting. An error boundary in each app that shows a translated fallback and sends the error to a local API log endpoint. No third-party service by default | `*/src/App.*`, API log route | M | [ ] |
| AU-25 | Data freshness indicators. Finance reports show when the sales source is unavailable and when stock data was last read; the sales integration widget shows the last successful sync time | `finance_manager/src/pages/Reports.jsx`, `finance_manager/src/pages/Overview.jsx`, `sales_manager/src/components/ConnectionStatus.jsx` | S | [ ] |
| AU-26 | Local preferences safety. Export / import of browser-stored data (saved views, estimate templates, label presets, recently viewed), recovery from corrupted values in every store (as `recentlyViewed.ts` already does), and a note in the UI that this data stays on this device | `products_manager/src/lib/`, `sales_manager/src/lib/` | M | [ ] |

---

## P3 — New feature ideas

Not to be started before P0 and P1. Each needs a short plan file and the owner's go-ahead first.

| ID | Item | Size | Status |
| --- | --- | --- | --- |
| AU-27 | Purchase orders and restocking: build a supplier order from the low-stock / out-of-stock views, then receive it into stock | L | [ ] |
| AU-28 | Label jobs: saved print profiles, reprint history and labels generated from a stock reception (extends NF-07) | M | [ ] |
| AU-29 | Customer messages: WhatsApp-ready payment and Carnet reminders, statement and invoice templates, and consent tracking. Builds on ROADMAP_V2 B-10, C-12 and C-14 | L | [ ] |
| AU-30 | Multi-store: store-level permissions, stock per location, transfers and combined finance reports | L | [ ] |
| AU-31 | Analytics: margin by category and product, dead-stock age, ABC analysis and a restock forecast | L | [ ] |
| AU-32 | Admin diagnostics page: API health, database latency, migration status, reconciliation errors and a downloadable support bundle (uses AU-23) | M | [ ] |

---

## Already tracked elsewhere

Audit recommendations that already have an item in another file. Do them there; the last column adds
what this check found.

| Audit recommendation | Tracked in | Found in this check |
| --- | --- | --- |
| Atomic checkout across both databases | `ROADMAP.md` Phase 3, `ROADMAP_V2.md` P-01 | `products_manager/backend/integration/saleBatch.js` exists but is still not registered as a route |
| Idempotency key on checkout | `ROADMAP.md` Phase 3, `ROADMAP_V2.md` P-02 | Server side is in `saleBatch.js`; `QrSale.jsx` does not send a key yet |
| Ticket table and ticket linkage | `ROADMAP_V2.md` P-05, `ROADMAP.md` Phase 4 | |
| Shared frontend API helper | `ROADMAP_V2.md` P-06 | |
| Server pure-function tests | `ROADMAP_V2.md` P-07 | Sales has 4 server test files, finance has 2; no frontend tests anywhere |
| Demo seed database | `ROADMAP_V2.md` P-08 | Needed by AU-16 |
| Authentication and roles | `ROADMAP.md` Phase 5 | The audit also asks for `finance` and `admin` roles next to cashier and manager |
| Restrict CORS in production | `ROADMAP.md` Phase 5 | `sales_manager/server/utils/corsOrigins.js` exists and is tested but is **not used**: `server/server.js` still sets `origin: '*'`. Both products servers call bare `cors()`. Finance already restricts origins |
| Offline sale queue | `ROADMAP.md` Phase 5 | |
| Ticket reprint | `ROADMAP.md` Phase 4, `ROADMAP_V2.md` B-08 | |
| Customer profile and Carnet gaps | `ROADMAP_V2_STATUS.md` "Open work found so far" | |
| Phone scanner verification | `PHONE_SCANNER_PLAN.md` chunks 5 and 6, `ROADMAP_V2.md` M4 | |

---

## Audit vs. this repository

Points where the audit does not match the code in this repository:

- **Finance PIN:** already rate-limited (5 wrong PINs, then a lockout), so only the items in AU-08 remain.
- **Environment files:** `.env` files are not tracked and are ignored by `.gitignore`. `.env.example`
  exists in `products_manager/`, `sales_manager/` and `finance_manager/server/`.
- **Image upload:** it already has a size limit and an image type filter; AU-07 covers what is missing.
- **Health endpoints:** `/api/health` already exists on all three APIs; only readiness is missing (AU-23).
- **Port 5000:** the mirror reads `PRODUCTS_MIRROR_PORT` and exits quietly on `EADDRINUSE`, so the
  clash no longer crashes the start. The duplicated code remains (AU-12).
- **NF-03 file names:** the files are `src/lib/recentlyViewed.ts` and `src/hooks/useRecentlyViewed.ts`,
  not `src/lib/recentProducts.ts`. The behaviour matches (8 items, deleted products removed).
- **Progress notes:** `.same/nf07-progress.md`, `nf08-progress.md` and `nf09-progress.md` are cited
  as evidence but are not in this repository.
- **Old task list:** `.same/todos.md` already marks NF-01 to NF-10 as done.

---

## Definition of done (from the audit)

- Every app has start, build, test and lint commands that work in CI.
- The root test command runs every suite and fails if any app fails.
- Browser smoke tests cover the main cashier, catalogue and finance flows in French and Arabic (RTL).
- Migrations are run on an empty database and on a realistic copy before release.
- Checkout is atomic and safe to retry across both databases.
- APIs are authenticated, rate-limited where needed, and served from one controlled origin with TLS.
- Backups are automatic and a restore has been tested recently.
- Logs, errors and audit events are available without leaking secrets or customer amounts.
- Status files match the code and say clearly what has not been checked in a browser or on MySQL.
- When an item here is done, set it to `[x]` with the date, and update the summary table.
