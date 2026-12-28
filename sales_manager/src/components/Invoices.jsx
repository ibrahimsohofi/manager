import {
  CalendarDays,
  Check,
  FileCheck2,
  FileCog,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SALES_MANAGER_API, buildUrl } from "../config/integration.js";
import {
  DEFAULT_INVOICE_NOTE,
  buildInvoiceHtml,
  formatAmount,
  localizeInvoiceNote,
  printHtml,
} from "../lib/print.js";
import {
  INVOICES_KEY,
  invoiceTotals,
  nextInvoiceNumber,
  readInvoices,
  writeInvoices,
} from "../lib/invoices.js";
import inventoryService from "../services/inventoryIntegration.js";
import CustomerPicker from "./CustomerPicker.jsx";
import InvoiceSettingsDialog from "./InvoiceSettingsDialog.jsx";
import { InlineSpinner } from "./ui/Spinner";

// Manual invoices ("Factures"): same editor as the estimates (devis), but the printed / PDF
// document is the A4 invoice of "Paramètres facture" (buildInvoiceHtml + GET /api/settings/invoice),
// i.e. exactly what a VIP client gets at the till.
const SETTINGS_URL = buildUrl(SALES_MANAGER_API.BASE_URL, SALES_MANAGER_API.INVOICE_SETTINGS);
// Same defaults as QrSale.jsx when the settings cannot be loaded (offline).
const FALLBACK_SETTINGS = {
  store_name: "",
  store_subtitle: "",
  logo_url: "/sohofibrico_logo.svg",
  store_address: "",
  store_phone: "",
  thank_you_note: DEFAULT_INVOICE_NOTE,
};
// Wait for a short typing pause before calling the catalogue search.
const SEARCH_DEBOUNCE_MS = 200;
// How many numbers are tried against the server before keeping the local one.
const MAX_NUMBER_ATTEMPTS = 100;

const today = () => new Date().toISOString().slice(0, 10);
const toNumber = (value) => Number(value) || 0;
// "2026-11-26" -> "26/11/2026" (same day format as the printed invoice, in both languages)
const formatDay = (value) => {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? String(value || "") : date.toLocaleDateString("fr-FR");
};
// Lowercase, no accents: "Électricité" matches "electricite"
const fold = (value) =>
  String(value ?? "")
    .normalize("NFD")
    // biome-ignore lint/suspicious/noMisleadingCharacterClass: after NFD the Latin accents are standalone marks, removed on purpose
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

// Product reference printed in the "Réf." column: at least 3 digits ("001"), dash when none
// (same rule as formatProductRef in lib/print.js).
const productRef = (productId) => {
  const id = Number.parseInt(productId, 10);
  return Number.isInteger(id) && id > 0 ? String(id).padStart(3, "0") : "—";
};

const emptyDraft = (invoices) => ({
  number: nextInvoiceNumber(invoices),
  issueDate: today(),
  customer: null,
  customerText: "",
  items: [],
});

const customerName = (invoice) => invoice.customer?.name || invoice.customerText || "";

// What the user typed, without bookkeeping fields (savedAt…): tells whether the invoice in
// the editor differs from its saved copy.
const draftSnapshot = (invoice) =>
  JSON.stringify([
    invoice.issueDate || "",
    invoice.customer?.id ?? null,
    invoice.customerText || invoice.customer?.name || "",
    (invoice.items || []).map((item) => [
      String(item.productId ?? ""),
      String(item.name ?? ""),
      String(item.quantity ?? ""),
      String(item.unitPrice ?? ""),
    ]),
  ]);
const hasContent = (invoice) =>
  Boolean(invoice.items?.length || invoice.customer || invoice.customerText?.trim());

// ISO timestamp -> "26/11/2026" in the shop's local time
const formatStamp = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("fr-FR");
};

const matchesQuery = (invoice, query) => {
  if (!query) return true;
  const haystack = [
    invoice.number,
    invoice.customer?.name,
    invoice.customer?.phone,
    invoice.customer?.code,
    invoice.customerText,
    ...(invoice.items || []).map((item) => item.name),
  ]
    .map(fold)
    .join(" ");
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
};

// Amount + currency. <bdi dir="ltr"> keeps the digits (and the minus sign) together in Arabic.
const Money = ({ value, currency }) => (
  <span className="whitespace-nowrap">
    <bdi dir="ltr" className="tabular-nums">
      {formatAmount(value)}
    </bdi>{" "}
    {currency}
  </span>
);

const inputBase =
  "rounded-md border border-input bg-background px-2 py-1.5 font-normal outline-none transition-shadow focus:border-brand focus:ring-2 focus:ring-brand/25";

// Candidate number -> first one that no VIP invoice of the till uses (GET /api/invoices/:number).
// Offline (or any answer other than 200) keeps the candidate: local invoices must work without
// the server, like the estimates.
const freeOfServerInvoices = async (candidate) => {
  let number = candidate;
  for (let attempt = 0; attempt < MAX_NUMBER_ATTEMPTS; attempt++) {
    let taken = false;
    try {
      const response = await fetch(
        buildUrl(SALES_MANAGER_API.BASE_URL, SALES_MANAGER_API.INVOICE_BY_NUMBER(number)),
      );
      taken = response.ok;
    } catch {
      taken = false;
    }
    if (!taken) return number;
    number = nextInvoiceNumber([{ number }]);
  }
  return number;
};

export default function Invoices() {
  const { t, i18n } = useTranslation();
  const tr = (key, options) => t(`invoices.${key}`, options);
  const label = (key) => t(`qrSale.invoice.${key}`);
  const lang = i18n.language === "ar" ? "ar" : "fr";
  const currency = t("currency");

  const [saved, setSaved] = useState(readInvoices);
  const [draft, setDraft] = useState(() => emptyDraft(readInvoices()));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [listQuery, setListQuery] = useState("");
  // Inline confirmation on one saved row: the invoice number waiting for "delete"
  const [pendingDelete, setPendingDelete] = useState(null);
  // Shop details printed on the invoice are cached in a ref; null until loaded / unreachable
  const [settingsOffline, setSettingsOffline] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const searchTimer = useRef(0);
  const searchSeq = useRef(0);
  const settingsRef = useRef(null);

  useEffect(() => () => window.clearTimeout(searchTimer.current), []);

  const loadSettings = useCallback(async () => {
    if (settingsRef.current) return settingsRef.current;
    try {
      const response = await fetch(SETTINGS_URL);
      if (response.ok) {
        const data = await response.json();
        if (data && typeof data === "object" && !Array.isArray(data)) {
          const values = { ...FALLBACK_SETTINGS, ...data };
          settingsRef.current = values;
          setSettingsOffline(false);
          return values;
        }
      }
    } catch {
      // offline: the invoice prints with the default shop details
    }
    setSettingsOffline(true);
    return FALLBACK_SETTINGS;
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // "Paramètres facture" was edited (or closed): print with the values just saved.
  const onSettingsClose = () => {
    setSettingsOpen(false);
    settingsRef.current = null;
    loadSettings();
  };

  const totals = useMemo(() => invoiceTotals(draft), [draft]);
  const savedDraft = saved.find((item) => item.number === draft.number) ?? null;
  const isSaved = Boolean(savedDraft);
  // Unsaved work in the editor: changes since the last save, or a new invoice with something typed.
  const unsaved = savedDraft ? draftSnapshot(savedDraft) !== draftSnapshot(draft) : hasContent(draft);
  const filtered = useMemo(() => saved.filter((item) => matchesQuery(item, listQuery.trim())), [saved, listQuery]);

  const update = (key, value) => {
    setNotice("");
    setDraft((current) => ({ ...current, [key]: value }));
  };

  // Debounced search with a stale-response guard: only the latest request may update the list.
  const searchProducts = (value) => {
    setQuery(value);
    window.clearTimeout(searchTimer.current);
    searchSeq.current += 1;
    if (value.trim().length < 2) {
      setSearching(false);
      setResults([]);
      return;
    }
    const seq = searchSeq.current;
    setSearching(true);
    searchTimer.current = window.setTimeout(async () => {
      let found = [];
      try {
        found = await inventoryService.searchProducts(value, 8);
      } catch {
        found = [];
      }
      if (seq !== searchSeq.current) return;
      setResults(Array.isArray(found) ? found : []);
      setSearching(false);
    }, SEARCH_DEBOUNCE_MS);
  };
  const addProduct = (product) => {
    setNotice("");
    setDraft((current) => {
      const existing = current.items.find((item) => String(item.productId) === String(product.id));
      if (existing) {
        return {
          ...current,
          items: current.items.map((item) =>
            item === existing ? { ...item, quantity: toNumber(item.quantity) + 1 } : item,
          ),
        };
      }
      return {
        ...current,
        items: [
          ...current.items,
          {
            productId: product.id,
            name: product.displayName || product.name,
            quantity: 1,
            unitPrice: toNumber(product.price),
          },
        ],
      };
    });
    window.clearTimeout(searchTimer.current);
    searchSeq.current += 1;
    setSearching(false);
    setQuery("");
    setResults([]);
  };
  const updateItem = (index, key, value) => {
    setNotice("");
    setDraft((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => (itemIndex === index ? { ...item, [key]: value } : item)),
    }));
  };
  const removeItem = (index) => {
    setNotice("");
    setDraft((current) => ({ ...current, items: current.items.filter((_, itemIndex) => itemIndex !== index) }));
  };

  const newInvoice = () => {
    setNotice("");
    setPendingDelete(null);
    setDraft(emptyDraft(saved));
  };
  const loadInvoice = (invoice) => {
    setNotice("");
    setPendingDelete(null);
    setDraft({ ...invoice, customerText: invoice.customerText || invoice.customer?.name || "" });
  };
  const deleteInvoice = (number) => {
    const next = saved.filter((item) => item.number !== number);
    setSaved(next);
    writeInvoices(next);
    setPendingDelete(null);
    // The invoice open in the editor is gone -> start a fresh one (keeps numbers unique)
    if (draft.number === number) newInvoice();
  };

  // Save the invoice in the browser (localStorage). A new invoice gets a number no VIP invoice
  // of the till uses: the server counter does not know about these local invoices.
  const save = async () => {
    if (!draft.items.length || saving) return;
    setSaving(true);
    setNotice("");
    let number = draft.number;
    if (!isSaved) number = await freeOfServerInvoices(number);
    const entry = { ...draft, number, savedAt: new Date().toISOString() };
    const next = [entry, ...saved.filter((item) => item.number !== number)];
    setSaved(next);
    writeInvoices(next);
    setDraft((current) => ({ ...current, number }));
    setNotice(tr("savedNotice", { number }));
    setSaving(false);
  };

  // Print / "Save as PDF" with the A4 invoice template of "Paramètres facture".
  const print = async (invoice = draft) => {
    const shop = (await loadSettings()) || FALLBACK_SETTINGS;
    const sums = invoiceTotals(invoice);
    printHtml(
      buildInvoiceHtml(
        {
          invoice_number: invoice.number,
          issued_at: `${invoice.issueDate || today()}T12:00:00`,
          customer_name: customerName(invoice).trim(),
          customer_phone: invoice.customer?.phone || "",
          customer_code: invoice.customer?.code || "",
          items: (invoice.items || []).map((item) => ({
            product_id: item.productId,
            productName: item.name,
            price: toNumber(item.unitPrice),
            quantity: toNumber(item.quantity),
            totalPrice: toNumber(item.quantity) * toNumber(item.unitPrice),
          })),
          total_units: sums.units,
          total_amount: sums.total,
        },
        {
          lang,
          currency: label("currency"),
          settings: {
            ...shop,
            store_name: String(shop.store_name || "").trim() || t("app.title"),
            store_subtitle: String(shop.store_subtitle || "").trim() || t("app.subtitle"),
            thank_you_note: localizeInvoiceNote(shop.thank_you_note, label("thanks")),
          },
          labels: {
            number: label("number"),
            date: label("date"),
            phone: label("phone"),
            customerNumber: label("customerNumber"),
            colRef: label("colRef"),
            colName: label("colName"),
            colUnitPrice: label("colUnitPrice"),
            colQty: label("colQty"),
            colTotal: label("colTotal"),
            items: label("items"),
            total: label("total"),
          },
        },
      ),
    );
  };

  // Secondary actions: paper button, orange only as a hover hint (same as Estimates / Customers).
  const quietButton =
    "inline-flex items-center justify-center gap-2 rounded-md border border-border bg-paper font-semibold text-foreground transition-colors hover:border-brand/50 hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-rule/70 pb-6">
        <div>
          <p className="eyebrow flex items-center gap-2 text-brand">
            <span className="h-px w-5 bg-brand/60" aria-hidden="true" />
            {tr("eyebrow")}
          </p>
          <h2 className="mt-2 font-display text-[2.4rem] italic leading-none text-foreground sm:text-5xl">
            {t("nav.invoices")}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">{tr("subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Shop details printed on the invoice (logo, name, address, phone, thank-you note) */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className={`h-11 px-4 text-sm ${quietButton}`}
          >
            <FileCog className="h-4 w-4 text-brand" aria-hidden="true" />
            {t("invoiceSettings.open")}
          </button>
          <button type="button" onClick={newInvoice} className={`h-11 px-4 text-sm ${quietButton}`}>
            <Plus className="h-4 w-4 text-brand" strokeWidth={2.6} />
            {tr("new")}
          </button>
        </div>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* ------------------------------------------------ editor */}
        <section className="paper-card min-w-0 p-5">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="eyebrow">{tr("document")}</p>
              <h3 className="figure mt-1 text-xl font-semibold text-foreground">
                <bdi dir="ltr">{draft.number}</bdi>
              </h3>
            </div>
            <label className="text-sm font-medium">
              {tr("issueDate")}
              <input
                type="date"
                value={draft.issueDate}
                onChange={(e) => update("issueDate", e.target.value)}
                className={`mt-1 block w-full ${inputBase}`}
              />
            </label>
          </div>

          <div className="mb-5">
            <span className="mb-2 block text-sm font-semibold">{tr("customer")}</span>
            <CustomerPicker
              text={draft.customerText}
              selected={draft.customer}
              onTextChange={(value) => update("customerText", value)}
              onSelect={(customer) => update("customer", customer)}
            />
          </div>

          <div className="relative mb-5">
            <label htmlFor="invoice-product-search" className="mb-2 block text-sm font-semibold">
              {tr("addProduct")}
            </label>
            <div className="flex items-center gap-2 rounded-lg border border-input bg-background px-3 py-2 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                id="invoice-product-search"
                value={query}
                onChange={(e) => searchProducts(e.target.value)}
                placeholder={tr("searchPlaceholder")}
                autoComplete="off"
                className="w-full bg-transparent outline-none"
              />
            </div>
            {query.length > 1 && (
              <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl">
                {searching ? (
                  <p className="p-3 text-sm text-muted-foreground">{tr("searching")}</p>
                ) : results.length ? (
                  results.map((product) => (
                    <button
                      type="button"
                      key={product.id}
                      onClick={() => addProduct(product)}
                      className="flex w-full items-center justify-between gap-3 border-b border-border/60 px-3 py-2 text-start text-sm last:border-0 hover:bg-secondary"
                    >
                      <span className="min-w-0">
                        <b>{product.displayName || product.name}</b>
                        <bdi dir="ltr" className="ms-2 text-muted-foreground">
                          #{product.id}
                        </bdi>
                      </span>
                      <span className="shrink-0 font-semibold">
                        <Money value={product.price} currency={currency} />
                      </span>
                    </button>
                  ))
                ) : (
                  <p className="p-3 text-sm text-muted-foreground">{tr("noProduct")}</p>
                )}
              </div>
            )}
          </div>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-secondary/70 text-[0.7rem] uppercase tracking-wider text-muted-foreground rtl:text-xs rtl:tracking-normal">
                <tr>
                  <th className="px-3 py-2.5 text-start font-semibold">{tr("table.ref")}</th>
                  <th className="px-3 py-2.5 text-start font-semibold">{tr("table.item")}</th>
                  <th className="px-3 py-2.5 text-end font-semibold">{tr("table.qty")}</th>
                  <th className="px-3 py-2.5 text-end font-semibold">{tr("table.unitPrice")}</th>
                  <th className="px-3 py-2.5 text-end font-semibold">{tr("table.total")}</th>
                  <th className="px-3 py-2.5">
                    <span className="sr-only">{tr("table.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {draft.items.map((item, index) => (
                  <tr
                    key={`${item.productId}-${index}`}
                    className="border-b border-border transition-colors last:border-0 hover:bg-muted/40"
                  >
                    <td className="px-3 py-2 align-middle">
                      <bdi dir="ltr" className="figure text-xs text-muted-foreground">
                        {productRef(item.productId)}
                      </bdi>
                    </td>
                    <td className="px-3 py-2 font-medium">{item.name}</td>
                    <td className="px-3 py-2 text-end">
                      <input
                        type="number"
                        min="1"
                        dir="ltr"
                        aria-label={`${tr("table.qty")} — ${item.name}`}
                        value={item.quantity}
                        onChange={(e) => updateItem(index, "quantity", e.target.value)}
                        className={`w-20 text-end ${inputBase} py-1`}
                      />
                    </td>
                    <td className="px-3 py-2 text-end">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        dir="ltr"
                        aria-label={`${tr("table.unitPrice")} — ${item.name}`}
                        value={item.unitPrice}
                        onChange={(e) => updateItem(index, "unitPrice", e.target.value)}
                        className={`w-28 text-end ${inputBase} py-1`}
                      />
                    </td>
                    <td className="px-3 py-2 text-end font-semibold text-foreground">
                      <Money value={toNumber(item.quantity) * toNumber(item.unitPrice)} currency={currency} />
                    </td>
                    <td className="px-3 py-2 text-end">
                      <button
                        type="button"
                        onClick={() => removeItem(index)}
                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-loss-soft hover:text-destructive"
                        aria-label={tr("removeLine")}
                        title={tr("removeLine")}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!draft.items.length && (
              <div className="px-4 py-8 text-center">
                <p className="text-sm text-muted-foreground">{tr("empty")}</p>
              </div>
            )}
          </div>
        </section>

        {/* ------------------------------------------------ side */}
        <aside className="min-w-0 space-y-4">
          <div className="paper-card p-5">
            <p className="eyebrow">{tr("summary")}</p>
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex items-baseline justify-between gap-3 text-muted-foreground">
                <span>{tr("items")}</span>
                <bdi dir="ltr" className="font-semibold tabular-nums text-foreground">
                  {totals.units}
                </bdi>
              </div>
              {/* Ledger-style total: double rule instead of a solid block */}
              <div className="flex items-baseline justify-between gap-3 border-y-[3px] border-double border-foreground/70 px-0.5 py-3 text-foreground">
                <span className="text-base font-semibold">{tr("total")}</span>
                <span className="figure text-xl font-semibold">
                  <Money value={totals.total} currency={currency} />
                </span>
              </div>
            </div>
            <div className="mt-4 grid gap-2">
              <button
                type="button"
                onClick={save}
                disabled={!draft.items.length || saving}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-brand px-4 py-2.5 font-semibold text-brand-foreground shadow-[inset_0_-2px_0_rgba(0,0,0,0.18)] transition-[filter,transform] hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? <InlineSpinner /> : <FileCheck2 className="h-4 w-4" />}
                {saving ? tr("saving") : isSaved ? tr("update") : tr("save")}
              </button>
              <button
                type="button"
                onClick={() => print()}
                disabled={!draft.items.length}
                className={`px-4 py-2.5 ${quietButton}`}
              >
                <Printer className="h-4 w-4 text-muted-foreground" />
                {tr("print")}
              </button>
              {notice && (
                <output className="block text-center text-xs font-medium text-gain">{notice}</output>
              )}
              {settingsOffline && (
                <p className="text-center text-xs text-due">{tr("settingsOffline")}</p>
              )}
            </div>
          </div>

          <div className="paper-card p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="eyebrow">{tr("list.title")}</p>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                {saved.length > 0 && (
                  <bdi dir="ltr" className="tabular-nums">
                    {listQuery.trim()
                      ? tr("list.results", { count: filtered.length, total: saved.length })
                      : saved.length}
                  </bdi>
                )}
                <CalendarDays className="h-4 w-4" />
              </span>
            </div>

            {saved.length > 0 && (
              <div className="relative mt-3">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={listQuery}
                  onChange={(e) => {
                    setListQuery(e.target.value);
                    setPendingDelete(null);
                  }}
                  placeholder={tr("list.search")}
                  aria-label={tr("list.searchLabel")}
                  className={`w-full py-2 pe-8 ps-9 text-sm ${inputBase} [&::-webkit-search-cancel-button]:hidden`}
                />
                {listQuery && (
                  <button
                    type="button"
                    onClick={() => setListQuery("")}
                    aria-label={tr("list.clearSearch")}
                    className="absolute end-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            <ul className="-me-2 mt-3 max-h-[32rem] space-y-2 overflow-y-auto pe-2">
              {!saved.length && <li className="text-sm text-muted-foreground">{tr("list.empty")}</li>}
              {saved.length > 0 && !filtered.length && (
                <li className="text-sm text-muted-foreground">{tr("list.noMatch", { query: listQuery.trim() })}</li>
              )}
              {filtered.map((invoice) => {
                const sums = invoiceTotals(invoice);
                const editing = invoice.number === draft.number;
                const confirming = pendingDelete === invoice.number;
                return (
                  <li
                    key={invoice.number}
                    className={`rounded-lg border p-2.5 text-sm transition-colors ${
                      editing ? "border-foreground/30 bg-secondary/70" : "border-border hover:border-rule hover:bg-muted/30"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => loadInvoice(invoice)}
                      aria-label={tr("list.open", { number: invoice.number })}
                      className="block w-full min-w-0 text-start"
                    >
                      <span className="flex flex-wrap items-center gap-1.5">
                        <b className="figure truncate text-foreground">
                          <bdi dir="ltr">{invoice.number}</bdi>
                        </b>
                        {editing && (
                          <span className="rounded-full bg-foreground px-1.5 py-px text-[0.65rem] font-semibold text-background">
                            {tr("list.editing")}
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {customerName(invoice) || tr("list.noCustomer")}
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2 text-xs">
                        <bdi dir="ltr" className="text-muted-foreground">
                          {formatDay(invoice.issueDate)}
                        </bdi>
                        <b className="text-foreground">
                          <Money value={sums.total} currency={currency} />
                        </b>
                      </span>
                    </button>

                    {!confirming && (
                      <div className="mt-2 flex items-center gap-1 border-t border-border pt-2">
                        <span className="flex-1 px-1 text-xs text-muted-foreground">
                          {savedAtLabel(invoice.savedAt, tr)}
                        </span>
                        <button
                          type="button"
                          onClick={() => print(invoice)}
                          aria-label={tr("list.print")}
                          title={tr("list.print")}
                          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        >
                          <Printer className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(invoice.number)}
                          aria-label={tr("list.delete")}
                          title={tr("list.delete")}
                          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-loss-soft hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}

                    {confirming && (
                      <div role="alert" className="mt-2 rounded-md border border-destructive/30 bg-loss-soft p-2.5">
                        <p className="font-semibold text-destructive">
                          {tr("confirmDelete.title", { number: invoice.number })}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{tr("confirmDelete.text")}</p>
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            onClick={() => deleteInvoice(invoice.number)}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-destructive px-2 py-1.5 text-xs font-semibold text-destructive-foreground hover:brightness-110"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {tr("confirmDelete.confirm")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(null)}
                            className="flex-1 rounded-md border border-border bg-paper px-2 py-1.5 text-xs font-semibold hover:bg-secondary"
                          >
                            {tr("confirmDelete.cancel")}
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>
      </div>

      {settingsOpen && <InvoiceSettingsDialog onClose={onSettingsClose} />}
    </div>
  );
}

// "Enregistrée le 26/11/2026" under the row, or nothing for an invoice without a stamp yet.
function savedAtLabel(savedAt, tr) {
  const date = formatStamp(savedAt);
  return date ? `${tr("list.saved")} ${date}` : "";
}
