# AUDIT_TASKS.md progress (working notes)

Source of truth for status is `AUDIT_TASKS.md`. This file tracks the current session.

## Session 2026-12-11 — owner asked: start P1 and P3 (P0 / P2 not requested)
Constraints from the owner: no MySQL runs and no browser testing. Tests use fakes / in-memory data.

### P1 — Quality and maintainability
- [ ] AU-12 remove products API mirror (agent A)
- [ ] AU-13 integration API contract (agent A)
- [ ] AU-14 products API tests (agent A)
- [ ] AU-15 frontend unit tests, vitest (agent B)
- [ ] AU-16 Playwright smoke tests — SKIPPED this session (owner: no browser testing; also needs ROADMAP_V2 P-08 seed)
- [ ] AU-17 launcher tests + route manifest (agent C)
- [ ] AU-18 launcher diagnostics (agent C)
- [ ] AU-19 package manager policy (agent B)
- [ ] AU-20 code-split products_manager (agent B)
- [ ] Wire new suites into scripts/run-tests.js (me, after agents)

### P3 — New feature ideas
- [ ] Plan files for AU-27 to AU-32 in `plans/` (agent D), then owner go-ahead per item

## Baseline before this session (all green)
- Server tests: finance + sales pass (78 tests), products has none.
- Biome lint clean in all 4 apps, `tsc --noEmit` clean in products_manager, locale parity OK.
- `vite build` OK in all 4 frontends; products, sales and finance warn about chunks > 500 kB.

## Found along the way (earlier sessions)
- products_manager/bun.lock only listed the Windows Biome binary -> Biome crashed on Linux/macOS.
  Fixed by restoring the full cross-platform @biomejs entries (same 1.9.4, frozen install OK).
- Lint errors hidden by that: 3 in products_manager, 2 in sales_manager. Fixed (no behaviour change).
