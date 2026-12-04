# NF-09 — Inventory saved views (progress)

Already in repo (unused before this task): `lib/savedViews.ts`, `hooks/useSavedViews.ts`,
`components/SavedViewsMenu.tsx`, `components/StockStatusFilter.tsx`, `components/SortSelect.tsx`.

- [ ] Backend `/api/products`: `stockStatus` filter (all | in_stock | low | out), same rules as the table badge
- [ ] `services/api.ts`: send `stockStatus`
- [ ] `SearchBar`: export `parseSearchInput`, report raw text, accept external value (restore a view)
- [ ] `App.tsx`: stock/sort state, pass to every list fetch, render controls + SavedViewsMenu, apply view, stale-response guard
- [ ] `CategoryFilter`: aria-label + dark border to match the new controls
- [ ] FR + AR translations for `filters.*` and `views.*`
- [ ] Lint touched files, typecheck, build
