// Supplier purchase request ("Demande d'achat") — the list of products I want to buy and how many.
// Exported as an Excel workbook (real .xlsx): the supplier types the prices in the highlighted
// "Prix unitaire" column, Excel recalculates the line totals and the grand total, then the file
// is imported back here: prices are stored, totals recalculated, and the request becomes
// "Chiffrée par le fournisseur". The purchase can then be sent to the supplier's ledger.
import {
  AlertTriangle,
  Check,
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SALES_MANAGER_API, buildUrl } from "../config/integration.js";
import {
  emptyRequest,
  fileToBase64,
  formatDay,
  purchaseRequestsApi,
  requestFromApi,
  requestToPayload,
  requestTotals,
  saveBlob,
  toNumber,
} from "../lib/purchaseRequests.js";
import { formatAmount } from "../lib/print.js";
import inventoryService from "../services/inventoryIntegration.js";

const SUPPLIERS_URL = buildUrl(SALES_MANAGER_API.BASE_URL, SALES_MANAGER_API.SUPPLIERS);
const SEARCH_DEBOUNCE_MS = 200;

const inputBase =
  "rounded-md border border-input bg-background px-2 py-1.5 font-normal outline-none transition-shadow focus:border-brand focus:ring-2 focus:ring-brand/25";
const quietButton =
  "inline-flex items-center justify-center gap-2 rounded-md border border-border bg-paper font-semibold text-foreground transition-colors hover:border-brand/50 hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-50";

const STATUS_TONE = {
  draft: "bg-secondary text-muted-foreground ring-border",
  sent: "bg-navy/10 text-navy ring-navy/30",
  priced: "bg-gain-soft text-gain ring-gain/30",
  cancelled: "bg-loss-soft text-destructive ring-destructive/30",
};

const Money = ({ value, currency }) => (
  <span className="whitespace-nowrap">
    <bdi dir="ltr" className="tabular-nums">
      {formatAmount(value)}
    </bdi>{" "}
    {currency}
  </span>
);

export default function PurchaseRequests() {
  const { t, i18n } = useTranslation();
  const tr = useCallback((key, options) => t(`purchaseRequests.${key}`, options), [t]);
  void i18n;

  const [draft, setDraft] = useState(emptyRequest);
  const [saved, setSaved] = useState({ status: "loading", items: [], error: "" });
  const [suppliers, setSuppliers] = useState([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [listQuery, setListQuery] = useState("");
  const searchTimer = useRef(0);
  const searchSeq = useRef(0);
  const importInput = useRef(null);
  // Target of the file picker. A ref (not state): the change event of the hidden input reads
  // it in the same tick as the click that opened the picker, so it can never be stale.
  const importTarget = useRef(null);

  const currency = t("currency");
  const totals = useMemo(() => requestTotals(draft), [draft]);
  const isSaved = Boolean(draft.id);

  useEffect(() => () => window.clearTimeout(searchTimer.current), []);

  const loadRequests = useCallback(async () => {
    setSaved((prev) => ({ ...prev, status: "loading", error: "" }));
    try {
      const data = await purchaseRequestsApi.list();
      setSaved({ status: "ready", items: data.requests || [], error: "" });
    } catch (err) {
      setSaved({
        status: "error",
        items: [],
        error: err?.code === "network" ? tr("errors.network") : tr("errors.load"),
      });
    }
  }, [tr]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    let cancelled = false;
    fetch(SUPPLIERS_URL)
      .then((response) => (response.ok ? response.json() : []))
      .then((data) => {
        if (!cancelled) setSuppliers(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setSuppliers([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const update = (key, value) => {
    setNotice("");
    setError("");
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const pickSupplier = (id) => {
    setNotice("");
    setError("");
    if (!id) {
      setDraft((current) => ({ ...current, supplierId: null, supplierName: "" }));
      return;
    }
    const supplier = suppliers.find((item) => String(item.id) === String(id));
    setDraft((current) => ({
      ...current,
      supplierId: supplier ? supplier.id : null,
      supplierName: supplier ? supplier.name : "",
    }));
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
            sku: product.sku || "",
            name: product.displayName || product.name,
            quantity: 1,
            unit: product.unit || "",
            unitPrice: 0,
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
      items: [...current.items, { productId: null, sku: "", name: "", quantity: 1, unit: "", unitPrice: 0 }],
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

  const newRequest = () => {
    setNotice("");
    setError("");
    setDraft(emptyRequest());
  };

  const validate = () => {
    if (!draft.items.length) return tr("errors.empty");
    for (const item of draft.items) {
      if (!String(item.name || "").trim()) return tr("errors.name");
      const qty = Number.parseInt(item.quantity, 10);
      if (!Number.isFinite(qty) || qty <= 0) return tr("errors.quantity");
    }
    return "";
  };

  const save = async () => {
    if (busy) return;
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setBusy("save");
    setError("");
    setNotice("");
    try {
      const payload = requestToPayload(draft);
      const data = isSaved
        ? await purchaseRequestsApi.update(draft.id, payload)
        : await purchaseRequestsApi.create(payload);
      const next = requestFromApi(data.request);
      setDraft(next);
      setNotice(tr("savedNotice", { reference: next.reference }));
      await loadRequests();
    } catch (err) {
      setError(err?.code === "network" ? tr("errors.network") : tr("errors.save"));
    }
    setBusy("");
  };

  const openRequest = async (id) => {
    setError("");
    setNotice("");
    try {
      const data = await purchaseRequestsApi.get(id);
      setDraft(requestFromApi(data.request));
    } catch (err) {
      setError(err?.code === "network" ? tr("errors.network") : tr("errors.load"));
    }
  };

  const deleteRequest = async (id) => {
    setError("");
    try {
      await purchaseRequestsApi.remove(id);
      setPendingDelete(null);
      if (draft.id === id) setDraft(emptyRequest());
      await loadRequests();
    } catch (err) {
      setError(err?.code === "network" ? tr("errors.network") : tr("errors.save"));
    }
  };

  /** Excel texts: written in the file so the supplier reads their own language. */
  const excelLabels = () => ({
    sheet: tr("excel.sheet"),
    title: tr("excel.title"),
    reference: tr("excel.reference"),
    date: tr("excel.date"),
    supplier: tr("excel.supplier"),
    fillHint: tr("excel.fillHint"),
    total: tr("excel.total"),
    items: tr("excel.items"),
    lines: tr("excel.lines"),
    notes: tr("excel.notes"),
    header: {
      position: tr("excel.header.position"),
      sku: tr("excel.header.sku"),
      name: tr("excel.header.name"),
      quantity: tr("excel.header.quantity"),
      unit: tr("excel.header.unit"),
      unitPrice: tr("excel.header.unitPrice"),
      lineTotal: tr("excel.header.lineTotal"),
    },
  });

  const download = async (requestId, reference) => {
    if (!requestId) return;
    setBusy("download");
    setError("");
    try {
      const blob = await purchaseRequestsApi.downloadXlsx(requestId, excelLabels());
      saveBlob(blob, `${reference || "demande-achat"}.xlsx`);
    } catch (err) {
      setError(
        err?.code === "network"
          ? tr("errors.network")
          : tr("exportError", { message: err?.message || "HTTP" }),
      );
    }
    setBusy("");
  };

  const markSent = async (requestId) => {
    if (!requestId) return;
    setBusy("sent");
    setError("");
    try {
      const data = await purchaseRequestsApi.setStatus(requestId, "sent");
      const next = requestFromApi(data.request);
      if (draft.id === requestId) setDraft((current) => ({ ...current, status: next.status }));
      await loadRequests();
    } catch (err) {
      setError(err?.code === "network" ? tr("errors.network") : tr("errors.save"));
    }
    setBusy("");
  };

  const askImport = (requestId) => {
    if (!requestId) return;
    importTarget.current = requestId;
    if (importInput.current) {
      importInput.current.value = "";
      importInput.current.click();
    }
  };

  const runImport = async (file) => {
    const targetId = importTarget.current;
    importTarget.current = null;
    // No file = the picker was cancelled: nothing to do
    if (!file || !targetId) return;
    setBusy("import");
    setError("");
    setNotice("");
    try {
      const base64 = await fileToBase64(file);
      const data = await purchaseRequestsApi.importXlsx(targetId, base64);
      const next = requestFromApi(data.request);
      setDraft(next);
      setNotice(tr("importDone", { priced: data.priced, total: `${formatAmount(next.totalAmount)} ${currency}` }));
      await loadRequests();
    } catch (err) {
      if (err?.code === "NO_PRICES") setError(tr("importNoPrices"));
      else if (err?.code === "network") setError(tr("errors.network"));
      else setError(tr("importError", { message: err?.message || "HTTP" }));
    }
    setBusy("");
  };

  const toLedger = async () => {
    if (!draft.id) return;
    setBusy("ledger");
    setError("");
    setNotice("");
    try {
      const data = await purchaseRequestsApi.toLedger(draft.id);
      const next = requestFromApi(data.request);
      setDraft(next);
      setNotice(tr("toLedgerDone", { amount: `${formatAmount(next.totalAmount)} ${currency}` }));
      await loadRequests();
    } catch (err) {
      if (err?.code === "NO_SUPPLIER") setError(tr("toLedgerNeedsSupplier"));
      else if (err?.code === "NO_TOTAL") setError(tr("importHint"));
      else if (err?.code === "network") setError(tr("errors.network"));
      else setError(tr("errors.save"));
    }
    setBusy("");
  };

  const filtered = useMemo(() => {
    const needle = listQuery.trim().toLowerCase();
    if (!needle) return saved.items;
    return saved.items.filter((item) =>
      [item.reference, item.supplier_name, formatDay(item.request_date)]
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
        <button type="button" onClick={newRequest} className={`h-11 px-4 text-sm ${quietButton}`}>
          <Plus className="h-4 w-4 text-brand" strokeWidth={2.6} />
          {tr("new")}
        </button>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* ------------------------------------------------ editor */}
        <section className="paper-card min-w-0 p-5">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="eyebrow">{tr("reference")}</p>
              <h3 className="figure mt-1 text-xl font-semibold text-foreground">
                <bdi dir="ltr">{draft.reference || tr("new")}</bdi>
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
                {tr("supplier")}
                <select
                  value={draft.supplierId ?? ""}
                  onChange={(e) => pickSupplier(e.target.value)}
                  className={`mt-1 block w-full ${inputBase}`}
                >
                  <option value="">{tr("supplierOptional")}</option>
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="relative mb-5">
            <label htmlFor="pr-product-search" className="mb-2 block text-sm font-semibold">
              {tr("addProduct")}
            </label>
            <div className="flex items-center gap-2 rounded-lg border border-input bg-background px-3 py-2 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                id="pr-product-search"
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
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {product.unit || ""}
                      </span>
                    </button>
                  ))
                ) : (
                  <p className="p-3 text-sm text-muted-foreground">{tr("noProduct")}</p>
                )}
              </div>
            )}
            {!query && (
              <button type="button" onClick={addFreeLine} className={`mt-2 h-9 px-3 text-xs ${quietButton}`}>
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
                  <th className="px-3 py-2.5 text-start font-semibold">{tr("table.unit")}</th>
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
                        <>
                          <span className="block">{item.name}</span>
                          {item.sku ? (
                            <bdi dir="ltr" className="block text-xs text-muted-foreground">
                              {item.sku}
                            </bdi>
                          ) : null}
                        </>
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
                    <td className="px-3 py-2">
                      <input
                        value={item.unit}
                        onChange={(e) => updateItem(index, "unit", e.target.value)}
                        aria-label={`${tr("table.unit")} — ${item.name}`}
                        placeholder="—"
                        className={`w-24 ${inputBase} py-1`}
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
                        placeholder="0,00"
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

            {totals.pendingPrices > 0 && draft.items.length > 0 && (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-due-soft px-2.5 py-1.5 text-xs font-semibold text-due">
                <AlertTriangle className="h-3.5 w-3.5" />
                {tr("summary.pending")} · <bdi dir="ltr">{totals.pendingPrices}</bdi>
              </p>
            )}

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
                disabled={!draft.items.length || busy === "save"}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-brand px-4 py-2.5 font-semibold text-brand-foreground shadow-[inset_0_-2px_0_rgba(0,0,0,0.18)] transition-[filter,transform] hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {busy === "save" ? tr("saving") : isSaved ? tr("update") : tr("save")}
              </button>

              <button
                type="button"
                onClick={() => download(draft.id, draft.reference)}
                disabled={!isSaved || busy === "download"}
                className={`px-4 py-2.5 ${quietButton}`}
              >
                <Download className="h-4 w-4 text-brand" />
                {tr("actions.download")}
              </button>

              <button
                type="button"
                onClick={() => askImport(draft.id)}
                disabled={!isSaved || busy === "import"}
                className={`px-4 py-2.5 ${quietButton}`}
              >
                <Upload className="h-4 w-4 text-brand" />
                {busy === "import" ? tr("saving") : tr("actions.importFile")}
              </button>

              {isSaved && draft.status === "draft" && (
                <button
                  type="button"
                  onClick={() => markSent(draft.id)}
                  disabled={busy === "sent"}
                  className={`px-4 py-2.5 ${quietButton}`}
                >
                  <Send className="h-4 w-4 text-muted-foreground" />
                  {tr("actions.markSent")}
                </button>
              )}

              {isSaved && draft.totalAmount > 0 && !draft.ledgerEntryId && (
                <button
                  type="button"
                  onClick={toLedger}
                  disabled={busy === "ledger"}
                  className={`px-4 py-2.5 ${quietButton}`}
                >
                  <FileSpreadsheet className="h-4 w-4 text-gain" />
                  {tr("actions.toLedger")}
                </button>
              )}

              {notice && (
                <output className="block text-center text-xs font-medium text-gain">{notice}</output>
              )}
              <p className="text-center text-[0.7rem] leading-relaxed text-muted-foreground">
                {tr("importHint")}
              </p>
            </div>
          </div>

          {/* ------------------------------------------------ saved requests */}
          <div className="paper-card p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="eyebrow">{tr("list.title")}</p>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                {saved.items.length > 0 && (
                  <bdi dir="ltr" className="tabular-nums">
                    {saved.items.length}
                  </bdi>
                )}
                <FileSpreadsheet className="h-4 w-4" />
              </span>
            </div>

            {saved.status === "error" ? (
              <div className="mt-3 rounded-md border border-destructive/30 bg-loss-soft px-3 py-2.5 text-sm text-destructive">
                <p>{saved.error}</p>
                <button
                  type="button"
                  onClick={loadRequests}
                  className="mt-2 text-xs font-semibold underline underline-offset-2"
                >
                  {t("common.retry") || tr("actions.retry")}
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
                  {filtered.map((item) => (
                    <li key={item.id} className="py-3">
                      <div className="flex items-start justify-between gap-2">
                        <button type="button" onClick={() => openRequest(item.id)} className="min-w-0 text-start">
                          <span className="figure block font-semibold text-foreground underline-offset-4 hover:text-brand hover:underline">
                            <bdi dir="ltr">{item.reference}</bdi>
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            <bdi dir="ltr">{formatDay(item.request_date)}</bdi>
                            {item.supplier_name ? ` · ${item.supplier_name}` : ""}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[0.65rem] font-semibold ring-1 ring-inset ${STATUS_TONE[item.status] || STATUS_TONE.draft}`}
                            >
                              {tr(`status.${item.status}`)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {tr("list.linesItems", { lines: item.lines_count, items: item.items_count })}
                            </span>
                          </span>
                        </button>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className="figure text-sm font-semibold text-foreground">
                            <Money value={item.total_amount} currency={currency} />
                          </span>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => download(item.id, item.reference)}
                              className="rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                              aria-label={`${tr("actions.download")} — ${item.reference}`}
                              title={tr("actions.download")}
                            >
                              <Download className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => askImport(item.id)}
                              className="rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                              aria-label={`${tr("actions.importFile")} — ${item.reference}`}
                              title={tr("actions.importFile")}
                            >
                              <Upload className="h-4 w-4" />
                            </button>
                            {pendingDelete === item.id ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => deleteRequest(item.id)}
                                  className="rounded bg-destructive px-2 py-1 text-xs font-semibold text-destructive-foreground"
                                >
                                  {tr("confirmDelete.confirm")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDelete(null)}
                                  className="rounded px-2 py-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
                                >
                                  {tr("confirmDelete.cancel")}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPendingDelete(item.id)}
                                className="rounded p-1 text-muted-foreground transition-colors hover:bg-loss-soft hover:text-destructive"
                                aria-label={tr("confirmDelete.title", { reference: item.reference })}
                                title={tr("actions.delete")}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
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

      {/* Hidden file input: the workbook sent back by the supplier */}
      <input
        ref={importInput}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => runImport(e.target.files?.[0])}
      />
    </div>
  );
}
