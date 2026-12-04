# New Fast Implementation Tasks

This file contains **new additive feature ideas** for SOHOFI BRICO. The tasks are selected to be small or medium-sized, closely related to the current code, and quick to implement.

## Scope rules

- These are feature enhancements, not bug fixes, refactors, migrations, or cleanup.

- Existing tasks already listed in `.same/todos.md`, `ROADMAP.md`, `ROADMAP_V2.md`, `ROADMAP_V2_STATUS.md`, `FINANCE_PLAN.md`, `PHONE_SCANNER_PLAN.md`, or `VIP_INVOICE_PLAN.md` are intentionally not repeated.

- The first tasks should work with the current APIs and browser storage where possible.

- Every UI task must support French and Arabic, RTL, light mode, dark mode, and mobile layouts.

- Do not add mock APIs, sample data, or database changes unless a task explicitly requires them.

## Priority order

| ID | Feature | App | Size | Why it is fast |
| --- | --- | --- | --- | --- |
| NF-01 | Copy product identifiers | `products_manager` | S | Frontend-only buttons using the existing product data and Clipboard API |
| NF-02 | Customer contact quick actions | `sales_manager` | S | Reuses existing customer phone data and browser APIs |
| NF-03 | Recently opened products | `products_manager` | S | Uses `localStorage`; no server or schema change |
| NF-04 | Dashboard quick-action tiles | `launcher` | S | Uses the existing `APPS` registry and current app links |
| NF-05 | Estimate templates | `sales_manager` | S | Builds on the existing localStorage-based Estimates page |
| NF-06 | Finance report share link | `finance_manager` | S | The report already stores its view in URL query parameters |
| NF-07 | Product label batch presets | `sales_manager` | M | Extends the existing QR-label screen and browser print flow |
| NF-08 | Customer profile activity timeline | `sales_manager` | M | Reuses existing overview/history API data and profile components |
| NF-09 | Inventory saved views | `products_manager` | M | Persists current search/filter/sort controls in localStorage |
| NF-10 | Finance report comparison mode | `finance_manager` | M | Reuses existing period endpoints and report tables |

---

## NF-01 — Copy product identifiers from the catalogue

**Goal:** Let a user copy a product ID, SKU, or barcode directly from the product table or product detail page.

**Likely files:**

- `products_manager/src/components/ProductTable.tsx`

- `products_manager/src/components/ViewProduct.tsx`

- `products_manager/src/i18n/locales/fr.json`

- `products_manager/src/i18n/locales/ar.json`

**Implementation:**

1. Add a small copy icon beside the product ID, SKU, and barcode when a value exists.

1. Use `navigator.clipboard.writeText()` with a visible fallback message when clipboard access is unavailable.

1. Show a short translated confirmation such as “Copié” / “تم النسخ”.

1. Stop click propagation so copying does not open the product row or detail view.

**Acceptance criteria:**

- Each available identifier can be copied with one click.

- The copied value is exactly the value shown to the user.

- French and Arabic labels, tooltips, and confirmation messages are translated.

- No API or database change is needed.

## NF-02 — Customer contact quick actions

**Goal:** Add one-click actions to copy a customer phone number, call the customer, or open a WhatsApp conversation from the customer profile.

**Likely files:**

- `sales_manager/src/components/CustomerDetails.jsx`

- `sales_manager/src/components/Customers.jsx`

- `sales_manager/src/i18n/locales/fr.json`

- `sales_manager/src/i18n/locales/ar.json`

**Implementation:**

1. Add `tel:` and `https://wa.me/` actions beside the existing customer contact information.

1. Add a copy-phone button with a short toast or inline confirmation.

1. Reuse the existing phone normalization helper instead of creating a second format.

1. Hide or disable actions when the customer has no phone number.

**Acceptance criteria:**

- Call, WhatsApp, and copy actions work from the customer profile.

- Missing phone numbers produce a clear translated disabled state.

- The action links work in both LTR and RTL layouts.

- No new endpoint is required.

## NF-03 — Recently opened products

**Goal:** Add a small “Recently viewed” section to the products dashboard so staff can reopen products they inspected recently.

**Likely files:**

- `products_manager/src/components/ViewProduct.tsx`

- `products_manager/src/App.tsx`

- `products_manager/src/services/api.ts`

- New component: `products_manager/src/components/RecentlyViewedProducts.tsx`

- Product-manager French and Arabic locale files

**Implementation:**

1. Store the last 8 viewed product IDs and compact display data in `localStorage`.

1. Update the list when `/view/product/:id` is opened.

1. Render the list as a compact horizontal or responsive card section on the dashboard.

1. Remove entries when a product is no longer available, without showing an error screen.

**Acceptance criteria:**

- Viewing a product adds it to the list and moves it to the front when revisited.

- The list survives a page refresh on the same device.

- A clear empty state is shown for a new device.

- The feature does not change product data or require a new table.

## NF-04 — Launcher dashboard quick-action tiles

**Goal:** Turn the launcher into a more useful starting dashboard by adding a quick action under each app card.

**Likely files:**

- `launcher/index.html`

- `launcher/src/apps.js`

- `launcher/src/help.js`

- `launcher/src/main.js`

- `launcher/src/i18n.js`

- `launcher/src/style.css`

**Implementation:**

1. Add optional `quickLinks` metadata to each entry in `APPS`.

1. Display one or two useful links, for example “Nouvelle vente”, “Produits”, “Dépenses”, or “Rapports”.

1. Keep the existing main app link and numeric keyboard shortcuts unchanged.

1. Hide quick links when an app is offline and show them again after the next status check.

**Acceptance criteria:**

- A user can open a common screen without first opening the app home page.

- Links use the existing app URLs and route paths.

- Quick-link labels are translated in French and Arabic.

- Offline status is respected.

## NF-05 — Estimate templates

**Goal:** Let staff save reusable estimate line-item templates for common jobs or customer requests.

**Likely files:**

- `sales_manager/src/components/Estimates.jsx`

- `sales_manager/src/lib/estimates.js`

- `sales_manager/src/i18n/locales/fr.json`

- `sales_manager/src/i18n/locales/ar.json`

**Implementation:**

1. Add “Save as template” to the existing estimate editor.

1. Store templates in a separate `localStorage` key with a name, date, and line items.

1. Add a template picker that inserts a template into a new estimate without overwriting an active estimate.

1. Add rename and delete actions with confirmation.

**Acceptance criteria:**

- A saved template can be reused to create more than one estimate.

- Product IDs, quantities, and prices are preserved in the template.

- Loading a template into a new estimate does not modify the saved template.

- Templates have empty, loading, and delete-confirmation states in both languages.

## NF-06 — Shareable finance report links

**Goal:** Add a “Copy link” action to finance reports so a selected tab and period can be reopened later.

**Likely files:**

- `finance_manager/src/pages/Reports.jsx`

- `finance_manager/src/i18n/locales/fr.json`

- `finance_manager/src/i18n/locales/ar.json`

**Implementation:**

1. Build a URL from the already-supported `p`, `tab`, and `page` query parameters.

1. Copy the URL with `navigator.clipboard` and provide a translated confirmation.

1. Add a text fallback when clipboard access is not available.

1. Keep the link local to the current host; do not introduce a public sharing service.

**Acceptance criteria:**

- Copying a link preserves the current report tab and period.

- Opening the copied link restores the same view.

- The link never contains financial data in the query string.

- The action is available in French and Arabic and works on mobile.

## NF-07 — Product label batch presets

**Goal:** Add presets to the existing QR-label screen for common print quantities and label layouts.

**Likely files:**

- `sales_manager/src/components/QrLabels.jsx`

- `sales_manager/src/lib/print.js`

- `sales_manager/src/i18n/locales/fr.json`

- `sales_manager/src/i18n/locales/ar.json`

**Implementation:**

1. Add presets such as “one per product”, “two per product”, and “one sheet of 24”.

1. Allow the user to preview the resulting label count before printing.

1. Keep the existing selected-product flow and browser print behavior.

1. Store the last selected preset locally for convenience.

**Acceptance criteria:**

- A preset changes only the generated label count, not product data.

- The preview shows the number of labels and products.

- Printing keeps the current QR content and bilingual behavior.

- The selected preset survives a refresh on the same device.

## NF-08 — Customer profile activity timeline

**Goal:** Give each customer profile a compact chronological timeline of purchases, payments, wishlist changes, and linked Carnet activity.

**Likely files:**

- `sales_manager/src/components/CustomerDetails.jsx`

- `sales_manager/src/components/CarnetPerson.jsx`

- `sales_manager/src/lib/carnet.js`

- `sales_manager/src/i18n/locales/fr.json`

- `sales_manager/src/i18n/locales/ar.json`

**Implementation:**

1. Add an “Activity” section or tab to the existing customer profile.

1. Convert the profile’s already-available history data into normalized timeline entries.

1. Add date grouping, event icons, and a compact “show more” control.

1. Link each event to the relevant ticket, payment, wishlist entry, or Carnet page when an ID exists.

**Acceptance criteria:**

- Activity is ordered newest first and displays translated event labels.

- Empty activity has a useful onboarding message.

- The timeline is readable in Arabic RTL and on a 360px-wide screen.

- The first version does not require a new database table.

## NF-09 — Inventory saved views

**Goal:** Let users save named combinations of search, category, stock-status, and sort controls in the products manager.

**Likely files:**

- `products_manager/src/App.tsx`

- `products_manager/src/components/SearchBar.tsx`

- `products_manager/src/components/CategoryFilter.tsx`

- `products_manager/src/components/ProductTable.tsx`

- Product-manager locale files

**Implementation:**

1. Serialize the current filter state into a named local view.

1. Add a small saved-view menu beside the existing search and category controls.

1. Support create, select, rename, and delete for saved views.

1. Add built-in read-only views for “Low stock” and “Out of stock”.

**Acceptance criteria:**

- Selecting a view restores all of its saved controls.

- The built-in views work without creating database records.

- User-created views persist per browser device.

- The current product table and pagination remain the source of truth.

## NF-10 — Finance report comparison mode
**Status:** Done — toggle beside the period switcher (year and daily tabs, `?cmp=prev|ly`), comparison panel with absolute and % changes, FR/AR strings, print layout.

**Goal:** Add an optional comparison column showing the previous month or previous year next to the selected finance period.

**Likely files:**

- `finance_manager/src/pages/Reports.jsx`

- `finance_manager/src/lib/api.js`

- `finance_manager/src/lib/period.js`

- Finance French and Arabic locale files

**Implementation:**

1. Add a comparison toggle next to the existing period switcher.

1. Load the matching previous period only when the toggle is enabled.

1. Show absolute and percentage changes for revenue, gross margin, expenses, and net profit.

1. Use neutral styling for unavailable comparisons instead of treating them as zero.

**Acceptance criteria:**

- The default report remains unchanged when comparison is off.

- Enabling comparison clearly identifies the reference period.

- Calculations use the same values and formatting as the existing report.

- The comparison works for French, Arabic, light mode, dark mode, and print layout.

## Suggested first implementation sequence

1. **NF-01** — Product identifier copy buttons.

1. **NF-02** — Customer contact quick actions.

1. **NF-06** — Finance report share link.

1. **NF-03** — Recently viewed products.

1. **NF-04** — Launcher quick-action tiles.

1. **NF-05** — Estimate templates.

1. **NF-07** — Label batch presets.

1. **NF-09** — Inventory saved views.

1. **NF-08** — Customer activity timeline.

1. **NF-10** — Finance report comparison mode.

The first six tasks are intentionally browser-side or metadata-only and should be the fastest to deliver. The final four provide more value but need broader UI coordination and additional verification.

## Definition of done for each task

- The feature has a clear empty, loading, success, and unavailable state where applicable.

- French and Arabic translations are added together.

- RTL, mobile, light, and dark layouts are checked.

- Existing APIs and workflows continue to work unchanged.

- The relevant app builds successfully and touched files pass the repository's lint command.

- The task is marked complete in this file with a short implementation note.