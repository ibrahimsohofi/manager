# Contributing

Working rules for the **SOHOFI BRICO** monorepo (products, sales, finance, launcher).

## Before you push

Run these from the repository root and fix anything that fails:

```bash
node scripts/check-locales.js                 # FR / AR key parity in every app
cd products_manager && bunx tsc --noEmit && bunx biome lint src
cd sales_manager                          && bunx biome lint src
cd finance_manager                        && bunx biome lint src &&
cd launcher                               && bunx biome lint src
```

Faster: each package also has `bun run lint` (Biome). Only run what you touched.

### 1. Locale parity — mandatory

Every user-facing string lives in **both** French and Arabic. Add the key to `fr.json` and `ar.json`
of the same app (products / sales / finance) or to `launcher/src/i18n.js` (`fr` + `ar` blocks), then:

```bash
node scripts/check-locales.js            # exit code 1 = missing key or type mismatch
node scripts/check-locales.js --verbose  # also lists empty values
```

Notes

- Arabic is RTL: use logical Tailwind classes (`ps-*`, `pe-*`, `ms-*`, `me-*`, `start-*`, `end-*`,
  `text-start`, `rtl:-scale-x-100` for arrows) — never `left` / `right` / `ml-*` / `mr-*`.
- Never letter-space Arabic text (`tracking-*` on `lang="ar"`); digits stay Latin.
- Check both themes: anything with a fixed colour needs a `dark:` variant.

### 2. Lint and type-check

- **Biome** is the linter/formatter for all four packages (`bunx biome lint src`, `bun run lint`
  fixes where the scripts allow it). Run it on the files you changed.
- `products_manager` is TypeScript: `bunx tsc --noEmit` must pass.
- Keep changes focused; do not reformat untouched files.

### 3. Tests and builds

```bash
cd finance_manager/server && bun run test          # API tests, in-memory, no DB
cd sales_manager/server   && bun run test          # server unit tests
node --test products_manager/backend/tests/stockChanges.test.js
cd products_manager && bun run build
cd sales_manager    && bun run build
cd finance_manager  && bun run build
cd launcher         && bun run build
```

### 4. Docs

- New user-facing feature or new env variable: update the package README
  (`products_manager/`, `sales_manager/`, `finance_manager/`, `launcher/`).
- New API endpoint (products / sales): add a row to the "API endpoints" table of that README.
- Screenshots live in `<package>/docs/screenshots/` and are referenced with relative Markdown paths.

### 5. Commits and versions

- Small, single-purpose commits with a plain title and a short bullet changelog.
- **Never commit `.env` files** or other secrets. Lockfiles (`bun.lock`) are committed only when
  dependencies actually change.
- `.same/private/` and `*.zip` stay local.

## Conventions worth knowing

| Area | Rule |
| --- | --- |
| Languages | French default, Arabic with full RTL. No English UI strings. |
| Currency | MAD (`1 234,56 MAD` / `1 234,56 درهم`), formatting through each app's helper. |
| Loading | Real page/data loading shows the animated SOHOFI BRICO logo (`LogoLoader`). Buttons, search inputs and tiny badges keep a spinner. |
| Icons | Lucide icons only; no emoji as icons. |
| Finance app | Everything is behind the PIN gate; `finance_manager` never writes to the other databases. |
| Sales ↔ catalogue | The sales app never writes to the catalogue directly: use `products_manager`'s `/api/integration/*`. |
| Schema changes (sales) | New file in `sales_manager/server/migrations/NNNN_name.sql`; never edit an applied version. |

## Local stack

```bash
bun run dev        # preview gateway on :3000 (or :5173) — products, sales, finance behind one pill
bun run dev:all    # launcher on :5170, starts the three apps on their own ports
```

See the [root README](./README.md) for setup, databases and ports.
