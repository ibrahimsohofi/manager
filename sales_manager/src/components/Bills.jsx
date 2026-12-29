// "Bon" (bill) — a document given to the client: logo, date, optional client name, products,
// prices, total, and under the table two counters: the number of items (sum of quantities,
// e.g. 10 of A + 5 of B = 15) and the number of lines (2 here).
// Saved in the sales database (/api/bills); each saved bill can be reopened, re-printed or
// deleted. Not a devis, not a facture: its own numbered series (BON-<year>-NNNNN).
import {
  AlertTriangle,
  Check,
  ClipboardList,
  Plus,
  Printer,
  Search,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { buildUrl, SALES_MANAGER_API } from "../config/integration.js";
import {
  billFromApi,
  billToPayload,
  billsApi,
  billTotals,
  emptyBill,
  formatDay,
  toNumber,
} from "../lib/bills.js";
import { escapeHtml, formatAmount, printHtml } from "../lib/print.js";
import inventoryService from "../services/inventoryIntegration.js";

const SETTINGS_URL = buildUrl(SALES_MANAGER_API.BASE_URL, SALES_MANAGER_API.INVOICE_SETTINGS);
const FALLBACK_LOGO = "/sohofibrico_logo.svg";
// Wait for a short typing pause before calling the catalogue search.
const SEARCH_DEBOUNCE_MS = 200;

const inputBase =
  "rounded-md border border-input bg-background px-2 py-1.5 font-normal outline-none transition-shadow focus:border-brand focus:ring-2 focus:ring-brand/25";
const quietButton =
  "inline-flex items-center justify-center gap-2 rounded-md border border-border bg-paper font-semibold text-foreground transition-colors hover:border-brand/50 hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-50";

// "/logo.svg" -> absolute URL: the print iframe has no base URL of its own.
const absoluteUrl = (value) => {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/^https?:\/\//i.test(text) || text.startsWith("data:")) return text;
  if (typeof window === "undefined") return text;
  return new URL(text, window.location.origin).href;
};

// Exported so the A4 template can be rendered/tested on its own (see the print check).
/** A4 print template of the bill: logo, date, optional client, table, total, items / lines. */
export const buildBillHtml = (bill, { lang, currency, settings, labels }) => {
  const rtl = lang === "ar";
  const totals = billTotals(bill);
  const money = (value) =>
    `<bdi dir="ltr">${formatAmount(value)}</bdi> <span class="cur">${escapeHtml(currency)}</span>`;
  const logoUrl = absoluteUrl(settings.logo_url || FALLBACK_LOGO);
  const rows = (bill.items || [])
    .map(
      (item) => `<tr>
    <td>${escapeHtml(item.name)}</td>
    <td class="num"><bdi dir="ltr">${escapeHtml(item.quantity)}</bdi></td>
    <td class="num">${money(item.unitPrice)}</td>
    <td class="num">${money(toNumber(item.quantity) * toNumber(item.unitPrice))}</td>
  </tr>`,
    )
    .join("");
  const clientName = String(bill.clientName || "").trim();

  return `<!doctype html><html lang="${lang}" dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"/>
  <title>${escapeHtml(bill.number || "BON")}</title>
  <style>
    @page{size:A4;margin:14mm}*{box-sizing:border-box}
    html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{font-family:${rtl ? "Tahoma,'Segoe UI',Arial,sans-serif" : "'Segoe UI',Arial,sans-serif"};color:#172235;margin:0;font-size:12px}
    .page{min-height:262mm;display:flex;flex-direction:column}
    .top{border-top:3px solid #f76b03;padding-top:16px;display:flex;justify-content:space-between;align-items:flex-start;gap:24px}
    .shop{display:flex;align-items:center;gap:14px;min-width:0}
    .logo{height:56px;width:auto;max-width:150px;object-fit:contain;flex-shrink:0}
    .brand{font-size:22px;font-weight:800;color:#07294d;line-height:1.1}
    .muted{color:#5f6b7a}
    .end{text-align:end;flex-shrink:0}
    .title{margin:26px 0 16px;display:flex;align-items:center;gap:12px}
    .title b{font-size:26px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#07294d}
    .title .rule{flex:1;height:1px;background:#d8dee7}
    .title .no{font-weight:700;color:#f76b03}
    .meta{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:18px}
    .box{background:#f6f8fa;border:1px solid #e3e8ef;border-inline-start:3px solid #07294d;padding:12px}
    .label{font-size:10px;color:#5f6b7a;text-transform:uppercase;letter-spacing:.08em;font-weight:700;margin-bottom:5px}
    .value{font-weight:700;min-height:16px}
    table{width:100%;border-collapse:collapse;margin-top:10px;border:1px solid #07294d}
    th,td{border:1px solid #b8c3d1}
    th{background:#f1f4f8;color:#3b4859;text-align:start;padding:9px 10px;font-size:10px;text-transform:uppercase;letter-spacing:.08em;border-bottom:1.5px solid #07294d}
    td{padding:10px}.num{text-align:end;white-space:nowrap}
    .cur{font-size:.85em;color:#5f6b7a}
    tfoot td{border-top:2px solid #07294d;background:#f6f8fa;color:#07294d;font-size:15px;font-weight:800;padding:11px 10px}
    tfoot .total-label{text-align:end;text-transform:uppercase;letter-spacing:.08em;font-size:12px}
    .counters{margin-top:14px;display:flex;flex-wrap:wrap;gap:10px}
    .counter{display:flex;align-items:baseline;gap:8px;border:1px solid #07294d;background:#fff;padding:8px 14px}
    .counter .k{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#5f6b7a}
    .counter .v{font-size:17px;font-weight:800;color:#07294d}
    .notes{margin-top:22px;padding:12px;background:#f6f8fa;border:1px solid #e3e8ef;border-inline-start:3px solid #f76b03}
    .closing{margin-top:44px;color:#667085;display:flex;justify-content:space-between;gap:20px}
    .sign{min-width:200px;text-align:center;padding-bottom:58px;border-bottom:1px dashed #b8c3d1}
    .footer{margin-top:auto;padding-top:26px}
    .address{border-top:1px solid #d8dee7;padding-top:10px;text-align:center;color:#3b4859;font-size:11px}
    [dir="rtl"] .title b,[dir="rtl"] .label,[dir="rtl"] th,[dir="rtl"] tfoot .total-label,[dir="rtl"] .counter .k{letter-spacing:0}
  </style></head><body><div class="page">
    <div class="top">
      <div class="shop">
        ${logoUrl ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="" onerror="this.style.display='none'"/>` : ""}
        <div>
          <div class="brand">${escapeHtml(settings.store_name || labels.shopFallback)}</div>
          <div class="muted">${escapeHtml(settings.store_subtitle || "")}</div>
          ${settings.store_phone ? `<div class="muted"><bdi dir="ltr">${escapeHtml(settings.store_phone)}</bdi></div>` : ""}
        </div>
      </div>
      <div class="end">
        <div class="muted">${escapeHtml(labels.number)}</div>
        <div style="font-weight:800;font-size:15px"><bdi dir="ltr">${escapeHtml(bill.number || "—")}</bdi></div>
      </div>
    </div>

    <div class="title"><b>${escapeHtml(labels.title)}</b><span class="rule"></span></div>

    <div class="meta">
      <div class="box">
        <div class="label">${escapeHtml(labels.date)}</div>
        <div class="value"><bdi dir="ltr">${escapeHtml(formatDay(bill.date))}</bdi></div>
      </div>
      <div class="box">
        <div class="label">${escapeHtml(labels.client)}</div>
        <div class="value">${escapeHtml(clientName)}</div>
      </div>
    </div>

    <table>
      <thead><tr>
        <th>${escapeHtml(labels.product)}</th>
        <th class="num">${escapeHtml(labels.quantity)}</th>
        <th class="num">${escapeHtml(labels.unitPrice)}</th>
        <th class="num">${escapeHtml(labels.lineTotal)}</th>
      </tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td colspan="3" class="total-label">${escapeHtml(labels.total)}</td><td class="num">${money(totals.total)}</td></tr></tfoot>
    </table>

    <div class="counters">
      <div class="counter"><span class="k">${escapeHtml(labels.items)}</span><span class="v"><bdi dir="ltr">${totals.items}</bdi></span></div>
      <div class="counter"><span class="k">${escapeHtml(labels.lines)}</span><span class="v"><bdi dir="ltr">${totals.lines}</bdi></span></div>
    </div>

    ${bill.notes ? `<div class="notes"><b>${escapeHtml(labels.notes)}</b><br/>${escapeHtml(bill.notes).replace(/\n/g, "<br/>")}</div>` : ""}

    <div class="closing"><span>${escapeHtml(labels.thankYou)}</span><span class="sign">${escapeHtml(labels.signature)}</span></div>
    ${settings.store_address ? `<div class="footer"><div class="address">${escapeHtml(settings.store_address)}</div></div>` : ""}
  </div></body></html>`;
};

const Money = ({ value, currency }) => (
  <span className="whitespace-nowrap">
    <bdi dir="ltr" className="tabular-nums">
      {formatAmount(value)}
    </bdi>{" "}
    {currency}
  </span>
);

export default function Bills() {
  const { t, i18n } = useTranslation();
  const tr = useCallback((key, options) => t(`bills.${key}`, options), [t]);
  const lang = i18n.language === "ar" ? "ar" : "fr";
  const currency = t("currency");

  const [draft, setDraft] = useState(emptyBill);
  const [saved, setSaved] = useState({ status: "loading", items: [], error: "" });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [listQuery, setListQuery] = useState("");
  const searchTimer = useRef(0);
  const searchSeq = useRef(0);
  const settingsRef = useRef(null);

  useEffect(() => () => window.clearTimeout(searchTimer.current), []);

  const loadSettings = useCallback(async () => {
    if (settingsRef.current) return settingsRef.current;
    const fallback = { store_name: "", store_subtitle: "", logo_url: FALLBACK_LOGO, store_address: "", store_phone: "" };
    try {
      const response = await fetch(SETTINGS_URL);
      if (response.ok) {
        const data = await response.json();
        if (data && typeof data === "object" && !Array.isArray(data)) {
          settingsRef.current = { ...fallback, ...data };
          return settingsRef.current;
        }
      }
    } catch {
      // offline: the document prints with the default shop details
    }
    return fallback;
  }, []);

  const loadBills = useCallback(async () => {
    setSaved((prev) => ({ ...prev, status: "loading", error: "" }));
    try {
      const data = await billsApi.list();
      setSaved({ status: "ready", items: data.bills || [], error: "" });
    } catch (err) {
      setSaved({
        status: "error",
        items: [],
        error: err?.code === "network" ? tr("errors.network") : tr("errors.load"),
      });
    }
  }, [tr]);

  useEffect(() => {
    loadBills();
  }, [loadBills]);

  const totals = useMemo(() => billTotals(draft), [draft]);
  const isSaved = Boolean(draft.id);

  const update = (key, value) => {
    setNotice("");
    setError("");
    setDraft((current) => ({ ...current, [key]: value }));
  };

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
    setError("");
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

  const addFreeLine = () => {
    setDraft((current) => ({
      ...current,
      items: [...current.items, { productId: null, name: "", quantity: 1, unitPrice: 0 }],
    }));
  };

  const updateItem = (index, key, value) => {
    setError("");
    setDraft((current) => ({
      ...current,
      items: current.items.map((item, i) => {
        if (i !== index) return item;
        if (key === "quantity") {
          const parsed = Number.parseInt(value, 10);
          return { ...item, quantity: Number.isFinite(parsed) && parsed > 0 ? parsed : "" };
        }
        if (key === "unitPrice") {
          const parsed = Number.parseFloat(String(value).replace(",", "."));
          return { ...item, unitPrice: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0 };
        }
        return { ...item, [key]: value };
      }),
    }));
  };

  const removeItem = (index) => {
    setDraft((current) => ({ ...current, items: current.items.filter((_, i) => i !== index) }));
  };

  const newBill = () => {
    setNotice("");
    setError("");
    setDraft(emptyBill());
  };

  const validate = () => {
    if (!draft.items.length) return tr("errors.empty");
    for (const item of draft.items) {
      if (!String(item.name || "").trim()) return tr("errors.name");
      const qty = Number.parseInt(item.quantity, 10);
      if (!Number.isFinite(qty) || qty <= 0) return tr("errors.quantity");
      if (!Number.isFinite(toNumber(item.unitPrice)) || toNumber(item.unitPrice) < 0) return tr("errors.price");
    }
    return "";
  };

  const save = async () => {
    if (saving) return;
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload = billToPayload(draft);
      const data = isSaved ? await billsApi.update(draft.id, payload) : await billsApi.create(payload);
      const savedBill = billFromApi(data.bill);
      setDraft(savedBill);
      setNotice(tr("savedNotice", { number: savedBill.number }));
      await loadBills();
    } catch (err) {
      setError(err?.code === "network" ? tr("errors.network") : tr("errors.save"));
    }
    setSaving(false);
  };

  const openBill = async (id) => {
    setError("");
    setNotice("");
    try {
      const data = await billsApi.get(id);
      setDraft(billFromApi(data.bill));
    } catch (err) {
      setError(err?.code === "network" ? tr("errors.network") : tr("errors.load"));
    }
  };

  const deleteBill = async (id) => {
    setError("");
    try {
      await billsApi.remove(id);
      setPendingDelete(null);
      if (draft.id === id) setDraft(emptyBill());
      await loadBills();
    } catch (err) {
      setError(err?.code === "network" ? tr("errors.network") : tr("errors.save"));
    }
  };

  const print = async () => {
    const shop = await loadSettings();
    printHtml(
      buildBillHtml(draft, {
        lang,
        currency,
        settings: {
          ...shop,
          store_name: String(shop.store_name || "").trim() || t("app.title"),
          store_subtitle: String(shop.store_subtitle || "").trim() || t("app.subtitle"),
        },
        labels: {
          title: tr("document"),
          number: tr("doc.number"),
          date: tr("date"),
          client: tr("client"),
          product: tr("table.product"),
          quantity: tr("table.quantity"),
          unitPrice: tr("table.unitPrice"),
          lineTotal: tr("table.lineTotal"),
          total: tr("summary.total"),
          items: tr("summary.items"),
          lines: tr("summary.lines"),
          notes: tr("notes"),
          signature: tr("doc.signature"),
          thankYou: tr("doc.thankYou"),
          shopFallback: tr("doc.shopFallback"),
        },
      }),
    );
  };

  const filtered = useMemo(() => {
    const needle = listQuery.trim().toLowerCase();
    if (!needle) return saved.items;
    return saved.items.filter((bill) =>
      [bill.bill_number, bill.client_name, formatDay(bill.bill_date)]
        .map((value) => String(value || "").toLowerCase())
        .join(" ")
        .includes(needle),
    );
  }, [saved.items, listQuery]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-rule/70 pb-6">
        <div>
          <p className="eyebrow flex items-center gap-2 text-brand">
            <span className="h-px w-5 bg-brand/60" aria-hidden="true" />
            {tr("eyebrow")}
          </p>
          <h2 className="mt-2 font-display text-[2.4rem] italic leading-none text-foreground sm:text-5xl">
            {tr("title")}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">{tr("subtitle")}</p>
        </div>
        <button type="button" onClick={newBill} className={`h-11 px-4 text-sm ${quietButton}`}>
          <Plus className="h-4 w-4 text-brand" strokeWidth={2.6} />
          {tr("new")}
        </button>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* ------------------------------------------------ editor */}
        <section className="paper-card min-w-0 p-5">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="eyebrow">{tr("document")}</p>
              <h3 className="figure mt-1 text-xl font-semibold text-foreground">
                <bdi dir="ltr">{draft.number || tr("new")}</bdi>
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <label className="font-medium">
                {tr("date")}
                <input
                  type="date"
                  value={draft.date}
                  onChange={(e) => update("date", e.target.value)}
                  className={`mt-1 block w-full ${inputBase}`}
                />
              </label>
              <label className="font-medium">
                {tr("client")}
                <input
                  value={draft.clientName}
                  maxLength={255}
                  onChange={(e) => update("clientName", e.target.value)}
                  placeholder={tr("clientPlaceholder")}
                  className={`mt-1 block w-full ${inputBase}`}
                />
              </label>
            </div>
          </div>

          <div className="relative mb-5">
            <label htmlFor="bill-product-search" className="mb-2 block text-sm font-semibold">
              {tr("addProduct")}
            </label>
            <div className="flex items-center gap-2 rounded-lg border border-input bg-background px-3 py-2 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                id="bill-product-search"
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
            {!query && (
              <button
                type="button"
                onClick={addFreeLine}
                className={`mt-2 h-9 px-3 text-xs ${quietButton}`}
              >
                <Plus className="h-3.5 w-3.5 text-brand" />
                {tr("freeLine")}
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-secondary/70 text-[0.7rem] uppercase tracking-wider text-muted-foreground rtl:text-xs rtl:tracking-normal">
                <tr>
                  <th className="px-3 py-2.5 text-start font-semibold">{tr("table.product")}</th>
                  <th className="px-3 py-2.5 text-end font-semibold">{tr("table.quantity")}</th>
                  <th className="px-3 py-2.5 text-end font-semibold">{tr("table.unitPrice")}</th>
                  <th className="px-3 py-2.5 text-end font-semibold">{tr("table.lineTotal")}</th>
                  <th className="px-3 py-2.5">
                    <span className="sr-only">{tr("table.remove")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {draft.items.map((item, index) => (
                  <tr
                    key={`${item.productId ?? "free"}-${index}`}
                    className="border-b border-border transition-colors last:border-0 hover:bg-muted/40"
                  >
                    <td className="px-3 py-2 font-medium">
                      {item.productId ? (
                        item.name
                      ) : (
                        <input
                          value={item.name}
                          onChange={(e) => updateItem(index, "name", e.target.value)}
                          placeholder={tr("lineNamePlaceholder")}
                          aria-label={tr("lineNamePlaceholder")}
                          className={`w-full min-w-40 ${inputBase} py-1`}
                        />
                      )}
                    </td>
                    <td className="px-3 py-2 text-end">
                      <input
                        type="number"
                        min="1"
                        dir="ltr"
                        aria-label={`${tr("table.quantity")} — ${item.name}`}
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
                        aria-label={tr("table.remove")}
                        title={tr("table.remove")}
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

          <div className="mt-5">
            <label className="block text-sm font-semibold">
              {tr("notes")}
              <textarea
                value={draft.notes}
                onChange={(e) => update("notes", e.target.value)}
                rows="3"
                placeholder={tr("notesPlaceholder")}
                className={`mt-1 w-full p-2 ${inputBase}`}
              />
            </label>
          </div>
        </section>

        {/* ------------------------------------------------ side */}
        <aside className="min-w-0 space-y-4">
          <div className="paper-card p-5">
            <p className="eyebrow">{tr("summary.total")}</p>
            <div className="mt-3 flex items-baseline justify-between gap-3 border-y-[3px] border-double border-foreground/70 px-0.5 py-3 text-foreground">
              <span className="text-base font-semibold">{tr("summary.total")}</span>
              <span className="figure text-xl font-semibold">
                <Money value={totals.total} currency={currency} />
              </span>
            </div>

            {/* The two counters printed under the table: items (sum of quantities) and lines */}
            <dl className="mt-4 grid grid-cols-2 gap-2">
              <div className="rounded-md border border-border bg-secondary/50 px-3 py-2.5">
                <dt className="text-[0.65rem] font-bold uppercase tracking-wider text-muted-foreground rtl:tracking-normal">
                  {tr("summary.items")}
                </dt>
                <dd className="figure mt-0.5 text-xl font-semibold text-foreground">
                  <bdi dir="ltr">{totals.items}</bdi>
                </dd>
              </div>
              <div className="rounded-md border border-border bg-secondary/50 px-3 py-2.5">
                <dt className="text-[0.65rem] font-bold uppercase tracking-wider text-muted-foreground rtl:tracking-normal">
                  {tr("summary.lines")}
                </dt>
                <dd className="figure mt-0.5 text-xl font-semibold text-foreground">
                  <bdi dir="ltr">{totals.lines}</bdi>
                </dd>
              </div>
            </dl>

            {error && (
              <p role="alert" className="mt-3 flex items-start gap-1.5 text-sm font-medium text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </p>
            )}

            <div className="mt-4 grid gap-2">
              <button
                type="button"
                onClick={save}
                disabled={!draft.items.length || saving}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-brand px-4 py-2.5 font-semibold text-brand-foreground shadow-[inset_0_-2px_0_rgba(0,0,0,0.18)] transition-[filter,transform] hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {saving ? tr("saving") : isSaved ? tr("update") : tr("save")}
              </button>
              <button
                type="button"
                onClick={print}
                disabled={!draft.items.length}
                className={`px-4 py-2.5 ${quietButton}`}
              >
                <Printer className="h-4 w-4 text-muted-foreground" />
                {tr("print")}
              </button>
              {notice && (
                <output className="block text-center text-xs font-medium text-gain">{notice}</output>
              )}
              {isSaved && (
                <p className="text-center text-[0.7rem] text-muted-foreground">
                  <bdi dir="ltr">{draft.number}</bdi>
                </p>
              )}
            </div>
          </div>

          {/* ------------------------------------------------ saved bills */}
          <div className="paper-card p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="eyebrow">{tr("list.title")}</p>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                {saved.items.length > 0 && (
                  <bdi dir="ltr" className="tabular-nums">
                    {saved.items.length}
                  </bdi>
                )}
                <ClipboardList className="h-4 w-4" />
              </span>
            </div>

            {saved.status === "error" ? (
              <div className="mt-3 rounded-md border border-destructive/30 bg-loss-soft px-3 py-2.5 text-sm text-destructive">
                <p>{saved.error}</p>
                <button
                  type="button"
                  onClick={loadBills}
                  className="mt-2 text-xs font-semibold underline underline-offset-2"
                >
                  {t("common.retry") || "Retry"}
                </button>
              </div>
            ) : saved.status === "loading" ? (
              <div className="mt-3 space-y-2" aria-busy="true">
                <div className="h-10 animate-pulse rounded-md bg-secondary" />
                <div className="h-10 animate-pulse rounded-md bg-secondary" />
              </div>
            ) : saved.items.length === 0 ? (
              <div className="mt-3 rounded-md border border-dashed border-rule px-3 py-5 text-center">
                <p className="text-sm font-medium text-foreground">{tr("list.empty")}</p>
                <p className="mt-1 text-xs text-muted-foreground">{tr("list.emptyHint")}</p>
              </div>
            ) : (
              <>
                <input
                  value={listQuery}
                  onChange={(e) => setListQuery(e.target.value)}
                  placeholder={tr("list.searchPlaceholder")}
                  aria-label={tr("list.searchPlaceholder")}
                  className={`mt-3 w-full ${inputBase}`}
                />
                <ul className="mt-3 divide-y divide-rule/70">
                  {filtered.map((bill) => (
                    <li key={bill.id} className="py-3">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => openBill(bill.id)}
                          className="min-w-0 text-start"
                        >
                          <span className="figure block font-semibold text-foreground underline-offset-4 hover:text-brand hover:underline">
                            <bdi dir="ltr">{bill.bill_number}</bdi>
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            <bdi dir="ltr">{formatDay(bill.bill_date)}</bdi>
                            {bill.client_name ? ` · ${bill.client_name}` : ""}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {tr("list.linesItems", { lines: bill.lines_count, items: bill.items_count })}
                          </span>
                        </button>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className="figure text-sm font-semibold text-foreground">
                            <Money value={bill.total_amount} currency={currency} />
                          </span>
                          {pendingDelete === bill.id ? (
                            <span className="flex items-center gap-1.5 text-xs">
                              <button
                                type="button"
                                onClick={() => deleteBill(bill.id)}
                                className="rounded bg-destructive px-2 py-1 font-semibold text-destructive-foreground"
                              >
                                {tr("confirmDelete.confirm")}
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDelete(null)}
                                className="rounded px-2 py-1 font-semibold text-muted-foreground hover:text-foreground"
                              >
                                {tr("confirmDelete.cancel")}
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPendingDelete(bill.id)}
                              className="rounded p-1 text-muted-foreground transition-colors hover:bg-loss-soft hover:text-destructive"
                              aria-label={tr("confirmDelete.title", { number: bill.bill_number })}
                              title={tr("list.delete")}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
