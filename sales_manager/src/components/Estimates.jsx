import {
  AlertTriangle,
  BookmarkPlus,
  CalendarDays,
  Check,
  CopyPlus,
  FileText,
  LayoutTemplate,
  Pencil,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  TEMPLATES_KEY,
  TEMPLATE_NAME_MAX,
  cleanTemplateName,
  deleteTemplate,
  estimateTotals,
  findTemplateByName,
  linesFromTemplate,
  nextEstimateNumber,
  readEstimates,
  readTemplates,
  renameTemplate,
  saveTemplate,
  writeEstimateLink,
  writeEstimates,
} from "../lib/estimates.js";
import { escapeHtml, formatAmount, printHtml } from "../lib/print.js";
import inventoryService from "../services/inventoryIntegration.js";
import CustomerPicker from "./CustomerPicker.jsx";
import { InlineLogoLoader } from "./LogoLoader.jsx";

// Same keys as QrSale.jsx: "convert to sale" fills the till cart + client, then opens /qr-sale.
const QR_CART_KEY = "salesManager.qrCart";
const QR_CUSTOMER_KEY = "salesManager.qrCustomer";
// Wait for a short typing pause before calling the catalogue search.
const SEARCH_DEBOUNCE_MS = 200;
// Templates offered as one-click chips in an empty new estimate (all of them are in the side card).
const QUICK_TEMPLATES = 6;

const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (date, days) => {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + days);
  return value.toISOString().slice(0, 10);
};
const toNumber = (value) => Number(value) || 0;
// "2026-11-26" -> "26/11/2026" (same day format as the invoices, in both languages)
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

const emptyDraft = (estimates) => ({
  number: nextEstimateNumber(estimates),
  issueDate: today(),
  validUntil: plusDays(today(), 30),
  customer: null,
  customerText: "",
  notes: "",
  items: [],
});

const customerName = (estimate) => estimate.customer?.name || estimate.customerText || "";

// What the user typed, without bookkeeping fields (savedAt, convertedAt…): tells whether the
// estimate in the editor differs from its saved copy before a template opens a new one.
const draftSnapshot = (estimate) =>
  JSON.stringify([
    estimate.issueDate || "",
    estimate.validUntil || "",
    estimate.customer?.id ?? null,
    estimate.customerText || estimate.customer?.name || "",
    estimate.notes || "",
    (estimate.items || []).map((item) => [
      String(item.productId ?? ""),
      String(item.name ?? ""),
      String(item.quantity ?? ""),
      String(item.unitPrice ?? ""),
    ]),
  ]);
const hasContent = (estimate) =>
  Boolean(
    estimate.items?.length || estimate.customer || estimate.customerText?.trim() || estimate.notes?.trim(),
  );
// ISO timestamp -> "26/11/2026" in the shop's local time
const formatStamp = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("fr-FR");
};

const matchesQuery = (estimate, query) => {
  if (!query) return true;
  const haystack = [
    estimate.number,
    estimate.customer?.name,
    estimate.customer?.phone,
    estimate.customer?.code,
    estimate.customerText,
    estimate.ticketNumber,
    ...(estimate.items || []).map((item) => item.name),
  ]
    .map(fold)
    .join(" ");
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
};

const readTillCartCount = () => {
  try {
    const data = JSON.parse(localStorage.getItem(QR_CART_KEY) || "[]");
    return Array.isArray(data) ? data.length : 0;
  } catch {
    return 0;
  }
};

// One till line per product (the till keys its lines by product_id).
const tillLinesFrom = (estimate) => {
  const lines = new Map();
  for (const item of estimate.items || []) {
    const id = Number(item.productId);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const quantity = toNumber(item.quantity) || 1;
    const existing = lines.get(id);
    if (existing) {
      existing.quantity += quantity;
    } else {
      lines.set(id, {
        product_id: id,
        productName: String(item.name || `#${id}`),
        price: toNumber(item.unitPrice).toFixed(2),
        quantity,
      });
    }
  }
  return [...lines.values()];
};

// Client stored the way QrSale.readCustomer expects it.
const tillCustomerFrom = (estimate) => {
  const text = String(estimate.customerText || "");
  const picked = estimate.customer;
  if (picked && Number.isSafeInteger(Number(picked.id))) {
    return {
      text,
      selected: {
        id: Number(picked.id),
        name: String(picked.name || ""),
        code: picked.code ?? null,
        phone: picked.phone ?? null,
        is_vip: picked.is_vip === true || Number(picked.is_vip) === 1,
      },
      autoOff: true,
    };
  }
  if (text.trim()) return { text: text.trim(), selected: null, autoOff: true };
  // No client on the estimate -> the till keeps its default ("N° auto")
  return { text: "", selected: null, autoOff: false };
};

// Printed at the bottom of every estimate.
const STORE_ADDRESS = "Résidence Al Manar Square, Anassi, Sidi Moumen, Casablanca 20630";

const buildEstimateHtml = (estimate, { lang, currency, storeName, storeSubtitle, labels }) => {
  const rtl = lang === "ar";
  const totals = estimateTotals(estimate);
  // <bdi> keeps "1 250,00" in one piece inside Arabic text
  const money = (value) => `<bdi dir="ltr">${formatAmount(value)}</bdi> <span class="cur">${escapeHtml(currency)}</span>`;
  const rows = (estimate.items || [])
    .map(
      (item) => `<tr>
    <td>${escapeHtml(item.name)}</td><td class="num"><bdi dir="ltr">${escapeHtml(item.quantity)}</bdi></td>
    <td class="num">${money(item.unitPrice)}</td><td class="num">${money(toNumber(item.quantity) * toNumber(item.unitPrice))}</td>
  </tr>`,
    )
    .join("");
  const customer = estimate.customer || {};
  // Optional client: empty name -> the box stays, left blank (can be filled by hand)
  const name = customerName(estimate).trim();
  return `<!doctype html><html lang="${lang}" dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"/><title>${escapeHtml(estimate.number)}</title>
  <style>
    @page{size:A4;margin:14mm}*{box-sizing:border-box}
    html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{font-family:${rtl ? "Tahoma,'Segoe UI',Arial,sans-serif" : "'Segoe UI',Arial,sans-serif"};color:#172235;margin:0;font-size:12px}
    .page{min-height:262mm;display:flex;flex-direction:column}
    .top{border-top:3px solid #f76b03;padding-top:16px;display:flex;justify-content:space-between;gap:30px}
    .brand{font-size:25px;font-weight:800;color:#07294d}.muted{color:#5f6b7a}.end{text-align:end}
    .title{margin:30px 0 18px;color:#172235;font-size:25px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}
    .meta{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:24px}
    .box{background:#f6f8fa;border:1px solid #e3e8ef;border-inline-start:3px solid #07294d;padding:12px}
    .label{font-size:10px;color:#5f6b7a;text-transform:uppercase;letter-spacing:.08em;font-weight:700;margin-bottom:5px}.value{font-weight:700;min-height:16px}
    table{width:100%;border-collapse:collapse;margin-top:14px;border:1px solid #07294d}
    th,td{border:1px solid #b8c3d1}
    th{background:#f1f4f8;color:#3b4859;text-align:start;padding:9px 10px;font-size:10px;text-transform:uppercase;letter-spacing:.08em;border-bottom:1.5px solid #07294d}
    td{padding:10px}.num{text-align:end;white-space:nowrap}
    tfoot td{border-top:2px solid #07294d;background:#f6f8fa;color:#07294d;font-size:15px;font-weight:800;padding:11px 10px}
    tfoot .total-label{text-align:end;text-transform:uppercase;letter-spacing:.08em;font-size:12px}
    .notes{margin-top:22px;padding:12px;background:#f6f8fa;border:1px solid #e3e8ef;border-inline-start:3px solid #f76b03}
    .closing{margin-top:50px;color:#667085;display:flex;justify-content:space-between;gap:20px}
    .sign{min-width:200px;text-align:center;padding-bottom:60px;border-bottom:1px dashed #b8c3d1}
    .footer{margin-top:auto;padding-top:28px}
    .address{border-top:1px solid #d8dee7;padding-top:10px;text-align:center;color:#3b4859;font-size:11px}
    [dir="rtl"] .title,[dir="rtl"] .label,[dir="rtl"] th,[dir="rtl"] tfoot .total-label{letter-spacing:0}
  </style></head><body><div class="page">
  <div class="top"><div><div class="brand">${escapeHtml(storeName)}</div><div class="muted">${escapeHtml(storeSubtitle)}</div></div>
  <div class="end"><b><bdi dir="ltr">${escapeHtml(estimate.number)}</bdi></b><br/><span class="muted">${escapeHtml(labels.issued).replace("{date}", `<bdi dir="ltr">${escapeHtml(formatDay(estimate.issueDate))}</bdi>`)}</span></div></div>
  <div class="title">${escapeHtml(labels.title)}</div>
  <div class="meta"><div class="box"><div class="label">${escapeHtml(labels.customer)}</div><div class="value">${escapeHtml(name)}</div>${name && customer.phone ? `<div><bdi dir="ltr">${escapeHtml(customer.phone)}</bdi></div>` : ""}${name && customer.address ? `<div>${escapeHtml(customer.address)}</div>` : ""}</div></div>
  <table><thead><tr><th>${escapeHtml(labels.item)}</th><th class="num">${escapeHtml(labels.qty)}</th><th class="num">${escapeHtml(labels.unitPrice)}</th><th class="num">${escapeHtml(labels.total)}</th></tr></thead>
  <tbody>${rows}</tbody>
  <tfoot><tr><td colspan="3" class="total-label">${escapeHtml(labels.total)}</td><td class="num">${money(totals.total)}</td></tr></tfoot></table>
  ${estimate.notes ? `<div class="notes"><b>${escapeHtml(labels.notes)}</b><br/>${escapeHtml(estimate.notes).replace(/\n/g, "<br/>")}</div>` : ""}
  <div class="closing"><span>${escapeHtml(labels.thanks)}</span><span class="sign">${escapeHtml(labels.signature)}</span></div>
  <div class="footer"><div class="address"><bdi dir="ltr">${escapeHtml(STORE_ADDRESS)}</bdi></div></div>
  </div></body></html>`;
};

// Amount + currency. <bdi dir="ltr"> keeps the digits (and the minus sign) together in Arabic.
const Money = ({ value, currency, sign = "" }) => (
  <span className="whitespace-nowrap">
    <bdi dir="ltr" className="tabular-nums">
      {sign}
      {formatAmount(value)}
    </bdi>{" "}
    {currency}
  </span>
);

const inputBase =
  "rounded-md border border-input bg-background px-2 py-1.5 font-normal outline-none transition-shadow focus:border-brand focus:ring-2 focus:ring-brand/25";

export default function Estimates() {
  const { t, i18n } = useTranslation();
  const tr = (key, options) => t(`estimates.${key}`, options);
  const navigate = useNavigate();
  const lang = i18n.language === "ar" ? "ar" : "fr";
  const currency = t("currency");

  const [saved, setSaved] = useState(readEstimates);
  const [draft, setDraft] = useState(() => emptyDraft(readEstimates()));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState("");
  const [listQuery, setListQuery] = useState("");
  // Inline confirmation on one saved row: { number, kind: "delete" | "convert" }
  const [pending, setPending] = useState(null);
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState("");
  // Templates (NF-05): null until storage has been read (loading state), then the stored list.
  const [templates, setTemplates] = useState(null);
  // "Save as template" form under the summary: null = closed, else { name, error }
  const [templateForm, setTemplateForm] = useState(null);
  // Inline step on one template row: { id, kind: "rename" | "delete" | "unsaved", name?, error? }
  const [templateAction, setTemplateAction] = useState(null);
  const searchTimer = useRef(0);
  const searchSeq = useRef(0);
  // Side "Modèles" card: the quick-start chips scroll to it when there are more templates than chips.
  const templatesCard = useRef(null);

  useEffect(() => () => window.clearTimeout(searchTimer.current), []);
  // Read after the first paint, and follow changes made in another tab.
  useEffect(() => {
    setTemplates(readTemplates());
    const onStorage = (event) => {
      if (event.key === null || event.key === TEMPLATES_KEY) setTemplates(readTemplates());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const totals = useMemo(() => estimateTotals(draft), [draft]);
  const savedDraft = saved.find((item) => item.number === draft.number) ?? null;
  const isSaved = Boolean(savedDraft);
  // Unsaved work in the editor: changes since the last save, or a new estimate with something typed.
  const unsaved = savedDraft ? draftSnapshot(savedDraft) !== draftSnapshot(draft) : hasContent(draft);
  const formDuplicate = templateForm && templates ? findTemplateByName(templates, templateForm.name) : null;
  const filtered = useMemo(() => saved.filter((item) => matchesQuery(item, listQuery.trim())), [saved, listQuery]);
  const todayIso = today();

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

  const persist = (next) => {
    setSaved(next);
    writeEstimates(next);
  };
  // Returns the new list, so a caller can pick the next number right away (see applyTemplate).
  const save = () => {
    if (!draft.items.length) return saved;
    const entry = { ...draft, savedAt: new Date().toISOString() };
    const next = [entry, ...saved.filter((item) => item.number !== draft.number)];
    persist(next);
    setNotice(tr("savedNotice", { number: draft.number }));
    return next;
  };
  // A template step tied to the estimate in the editor ends when another estimate is opened.
  const closeTemplateSteps = () => {
    setTemplateForm(null);
    setTemplateAction((current) => (current?.kind === "unsaved" ? null : current));
  };
  const newEstimate = () => {
    setNotice("");
    closeTemplateSteps();
    setDraft(emptyDraft(saved));
  };
  const loadEstimate = (estimate) => {
    setNotice("");
    setPending(null);
    closeTemplateSteps();
    setDraft({ ...estimate, customerText: estimate.customerText || estimate.customer?.name || "" });
  };

  // ------------------------------------------------ templates (NF-05)
  const toggleTemplateForm = () => {
    setNotice("");
    setTemplateAction(null);
    setTemplateForm((current) => (current ? null : { name: "", error: "" }));
  };
  const submitTemplate = (event) => {
    event.preventDefault();
    if (!templateForm || !draft.items.length) return;
    const name = cleanTemplateName(templateForm.name);
    if (!name) {
      setTemplateForm({ ...templateForm, error: tr("templates.nameRequired") });
      return;
    }
    const result = saveTemplate(name, draft.items);
    setTemplates(result.list);
    setTemplateForm(null);
    setNotice(tr(result.replaced ? "templates.replacedNotice" : "templates.savedNotice", { name: result.template.name }));
  };

  // Template -> estimate lines, without ever overwriting the work in the editor:
  // - a new estimate that has no lines yet receives them (its client, dates and notes are kept);
  // - otherwise a new estimate (next number) opens, after asking first if the current one has unsaved changes.
  // mode: "auto" (Use button), "save" (save the current estimate first), "discard" (drop its unsaved changes).
  const applyTemplate = (template, mode = "auto") => {
    const items = linesFromTemplate(template);
    if (!items.length) return;
    setPending(null);
    setTemplateForm(null);
    if (mode === "auto" && !isSaved && !draft.items.length) {
      setTemplateAction(null);
      setDraft((current) => ({ ...current, items }));
      setNotice(tr("templates.applied", { name: template.name, number: draft.number }));
      return;
    }
    if (mode === "auto" && unsaved) {
      setNotice("");
      setTemplateAction({ id: template.id, kind: "unsaved" });
      return;
    }
    const list = mode === "save" ? save() : saved;
    const next = { ...emptyDraft(list), items };
    setTemplateAction(null);
    setDraft(next);
    setNotice(
      list !== saved
        ? tr("templates.appliedAfterSave", { saved: draft.number, name: template.name, number: next.number })
        : tr("templates.appliedNew", { name: template.name, number: next.number }),
    );
  };

  const askTemplate = (template, kind) => {
    setTemplateForm(null);
    setTemplateAction((current) =>
      current?.id === template.id && current.kind === kind
        ? null
        : { id: template.id, kind, name: kind === "rename" ? template.name : "", error: "" },
    );
  };
  const submitRename = (event, template) => {
    event.preventDefault();
    const name = cleanTemplateName(templateAction?.name);
    // Checked against storage, so a name taken in another tab is caught too.
    const error = !name
      ? tr("templates.nameRequired")
      : findTemplateByName(readTemplates(), name, template.id)
        ? tr("templates.nameTaken")
        : "";
    if (error) {
      setTemplateAction((current) => ({ ...current, error }));
      return;
    }
    setTemplates(renameTemplate(template.id, name));
    setTemplateAction(null);
  };
  const removeTemplate = (template) => {
    setTemplates(deleteTemplate(template.id));
    setTemplateAction(null);
  };

  const askFor = (number, kind) => {
    setConvertError("");
    setPending((current) => (current?.number === number && current.kind === kind ? null : { number, kind }));
  };
  const deleteEstimate = (number) => {
    const next = saved.filter((item) => item.number !== number);
    persist(next);
    setPending(null);
    // The estimate open in the editor is gone -> start a fresh one (keeps numbers unique)
    if (draft.number === number) newEstimate();
  };

  const sendToTill = async (estimate) => {
    const lines = tillLinesFrom(estimate);
    if (!lines.length) {
      setConvertError(tr("convert.noLines"));
      return;
    }
    setConverting(true);
    setConvertError("");
    // Fresh stock / catalogue price, so the till flags lines that can't be sold right away.
    const lookups = await Promise.allSettled(lines.map((line) => inventoryService.getProduct(line.product_id, false)));
    setConverting(false);
    const isMissing = (result) => result.status === "rejected" && /HTTP 404/.test(String(result.reason?.message));
    if (lookups.every((result) => result.status === "rejected" && !isMissing(result))) {
      setConvertError(tr("convert.offline"));
      return;
    }
    const cart = lines.map((line, index) => {
      const product = lookups[index].status === "fulfilled" ? lookups[index].value : null;
      const inactive = product && (product.is_active === false || product.is_active === 0);
      const catalogPrice = Number(product?.selling_price ?? product?.price);
      return {
        ...line,
        productName: String(product?.name || line.productName),
        category: product?.category_name || product?.category || "Autre",
        catalogPrice: Number.isFinite(catalogPrice) && catalogPrice > 0 ? catalogPrice : toNumber(line.price),
        stock: !product || inactive ? 0 : toNumber(product.stock_quantity),
      };
    });
    try {
      localStorage.setItem(QR_CART_KEY, JSON.stringify(cart));
      localStorage.setItem(QR_CUSTOMER_KEY, JSON.stringify(tillCustomerFrom(estimate)));
    } catch {
      setConvertError(tr("convert.offline"));
      return;
    }
    writeEstimateLink(estimate.number);
    navigate("/qr-sale");
  };

  const print = (estimate = draft) => {
    printHtml(
      buildEstimateHtml(estimate, {
        lang,
        currency,
        storeName: t("app.title"),
        storeSubtitle: t("app.subtitle"),
        labels: {
          title: tr("doc.title"),
          issued: tr("doc.issued", { date: "{date}" }),
          customer: tr("doc.customer"),
          notes: tr("doc.notes"),
          thanks: tr("doc.thanks"),
          signature: tr("doc.signature"),
          item: tr("table.item"),
          qty: tr("table.qty"),
          unitPrice: tr("table.unitPrice"),
          total: tr("table.total"),
        },
      }),
    );
  };

  // Secondary actions: paper button, orange only as a hover hint (same as Customers).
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
            {t("nav.estimates")}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">{tr("subtitle")}</p>
        </div>
        <button type="button" onClick={newEstimate} className={`h-11 px-4 text-sm ${quietButton}`}>
          <Plus className="h-4 w-4 text-brand" strokeWidth={2.6} />
          {tr("new")}
        </button>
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
            <div className="grid grid-cols-2 gap-2 text-sm">
              <label className="font-medium">
                {tr("issueDate")}
                <input
                  type="date"
                  value={draft.issueDate}
                  onChange={(e) => update("issueDate", e.target.value)}
                  className={`mt-1 block w-full ${inputBase}`}
                />
              </label>
              <label className="font-medium">
                {tr("validUntil")}
                <input
                  type="date"
                  value={draft.validUntil}
                  onChange={(e) => update("validUntil", e.target.value)}
                  className={`mt-1 block w-full ${inputBase}`}
                />
              </label>
            </div>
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
            <label htmlFor="estimate-product-search" className="mb-2 block text-sm font-semibold">
              {tr("addProduct")}
            </label>
            <div className="flex items-center gap-2 rounded-lg border border-input bg-background px-3 py-2 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                id="estimate-product-search"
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
                {/* Quick start (NF-05): only in a new estimate, where a template fills the lines in place. */}
                {!isSaved && templates?.length > 0 && (
                  <div className="mx-auto mt-5 max-w-xl border-t border-dashed border-rule pt-4">
                    <p className="eyebrow flex items-center justify-center gap-1.5">
                      <LayoutTemplate className="h-3.5 w-3.5" />
                      {tr("templates.quickTitle")}
                    </p>
                    <div className="mt-3 flex flex-wrap justify-center gap-2">
                      {templates.slice(0, QUICK_TEMPLATES).map((template) => (
                        <button
                          type="button"
                          key={template.id}
                          onClick={() => applyTemplate(template)}
                          aria-label={tr("templates.useTitle", { name: template.name })}
                          title={tr("templates.useTitle", { name: template.name })}
                          className={`max-w-full px-3 py-1.5 text-xs ${quietButton}`}
                        >
                          <CopyPlus className="h-3.5 w-3.5 shrink-0 text-brand" />
                          <span className="min-w-0 truncate">{template.name}</span>
                          <span className="shrink-0 font-normal text-muted-foreground">
                            {tr("templates.lines", { count: template.items.length })}
                          </span>
                        </button>
                      ))}
                    </div>
                    {templates.length > QUICK_TEMPLATES && (
                      <button
                        type="button"
                        onClick={() => templatesCard.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
                        className="mt-3 text-xs font-semibold text-brand underline-offset-4 hover:underline"
                      >
                        {tr("templates.more", { count: templates.length - QUICK_TEMPLATES })}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mt-5">
            <label className="block text-sm font-semibold">
              {tr("notes")}
              <textarea
                value={draft.notes}
                onChange={(e) => update("notes", e.target.value)}
                rows="4"
                placeholder={tr("notesPlaceholder")}
                className={`mt-1 w-full p-2 ${inputBase}`}
              />
            </label>
          </div>
        </section>

        {/* ------------------------------------------------ side */}
        <aside className="min-w-0 space-y-4">
          <div className="paper-card p-5">
            <p className="eyebrow">{tr("summary")}</p>
            <div className="mt-4 space-y-3 text-sm">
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
                disabled={!draft.items.length}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-brand px-4 py-2.5 font-semibold text-brand-foreground shadow-[inset_0_-2px_0_rgba(0,0,0,0.18)] transition-[filter,transform] hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FileText className="h-4 w-4" />
                {isSaved ? tr("update") : tr("save")}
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
              <button
                type="button"
                onClick={toggleTemplateForm}
                disabled={!draft.items.length}
                aria-expanded={Boolean(templateForm)}
                aria-controls={templateForm ? "estimate-template-form" : undefined}
                className={`px-4 py-2.5 ${quietButton} ${templateForm ? "border-brand/50 bg-brand-soft" : ""}`}
              >
                <BookmarkPlus className="h-4 w-4 text-muted-foreground" />
                {tr("templates.saveAs")}
              </button>
              {templateForm && (
                <form
                  id="estimate-template-form"
                  onSubmit={submitTemplate}
                  className="rounded-md border border-rule bg-secondary/60 p-3 text-sm"
                >
                  <label htmlFor="estimate-template-name" className="block font-semibold text-foreground">
                    {tr("templates.nameLabel")}
                  </label>
                  <input
                    id="estimate-template-name"
                    autoFocus
                    value={templateForm.name}
                    maxLength={TEMPLATE_NAME_MAX}
                    onChange={(e) => setTemplateForm({ name: e.target.value, error: "" })}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setTemplateForm(null);
                    }}
                    placeholder={tr("templates.namePlaceholder")}
                    aria-invalid={Boolean(templateForm.error)}
                    aria-describedby="estimate-template-help"
                    autoComplete="off"
                    className={`mt-1.5 w-full ${inputBase}`}
                  />
                  <div id="estimate-template-help" className="mt-1.5 text-xs">
                    {templateForm.error ? (
                      <p role="alert" className="font-medium text-destructive">
                        {templateForm.error}
                      </p>
                    ) : formDuplicate ? (
                      <p className="flex gap-1.5 text-due">
                        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                        {tr("templates.replaceWarning", { name: formDuplicate.name })}
                      </p>
                    ) : (
                      <p className="text-muted-foreground">{tr("templates.saveContent")}</p>
                    )}
                  </div>
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="submit"
                      disabled={!draft.items.length}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-brand px-2 py-1.5 text-xs font-semibold text-brand-foreground hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {formDuplicate ? tr("templates.replace") : tr("templates.save")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplateForm(null)}
                      className="flex-1 rounded-md border border-border bg-paper px-2 py-1.5 text-xs font-semibold hover:bg-secondary"
                    >
                      {tr("templates.cancel")}
                    </button>
                  </div>
                </form>
              )}
              {notice && (
                <output className="block text-center text-xs font-medium text-gain">{notice}</output>
              )}
            </div>
          </div>

          {/* ------------------------------------------------ templates (NF-05) */}
          <div ref={templatesCard} className="paper-card scroll-mt-6 p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="eyebrow">{tr("templates.title")}</p>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                {templates?.length > 0 && (
                  <bdi dir="ltr" className="tabular-nums">
                    {templates.length}
                  </bdi>
                )}
                <LayoutTemplate className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{tr("templates.hint")}</p>

            {templates === null ? (
              <output className="mt-3 block space-y-2">
                <span className="sr-only">{tr("templates.loading")}</span>
                <span className="block h-[4.5rem] animate-pulse rounded-lg bg-muted" />
                <span className="block h-[4.5rem] animate-pulse rounded-lg bg-muted/60" />
              </output>
            ) : !templates.length ? (
              <div className="mt-3 rounded-lg border border-dashed border-rule px-4 py-5 text-center">
                <LayoutTemplate className="mx-auto h-6 w-6 text-muted-foreground/70" strokeWidth={1.6} />
                <p className="mt-2 text-sm font-semibold text-foreground">{tr("templates.empty")}</p>
                <p className="mt-1 text-xs text-muted-foreground">{tr("templates.emptyHint")}</p>
              </div>
            ) : (
              <ul className="-me-2 mt-3 max-h-[26rem] space-y-2 overflow-y-auto pe-2">
                {templates.map((template) => {
                  const action = templateAction?.id === template.id ? templateAction.kind : null;
                  return (
                    <li
                      key={template.id}
                      className="rounded-lg border border-border p-2.5 text-sm transition-colors hover:border-rule hover:bg-muted/30"
                    >
                      {action === "rename" ? (
                        <form onSubmit={(e) => submitRename(e, template)}>
                          <label
                            htmlFor={`estimate-template-rename-${template.id}`}
                            className="block text-xs font-semibold text-muted-foreground"
                          >
                            {tr("templates.renameLabel", { name: template.name })}
                          </label>
                          <input
                            id={`estimate-template-rename-${template.id}`}
                            autoFocus
                            value={templateAction.name}
                            maxLength={TEMPLATE_NAME_MAX}
                            onChange={(e) => setTemplateAction({ ...templateAction, name: e.target.value, error: "" })}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") setTemplateAction(null);
                            }}
                            aria-invalid={Boolean(templateAction.error)}
                            autoComplete="off"
                            className={`mt-1 w-full ${inputBase}`}
                          />
                          {templateAction.error && (
                            <p role="alert" className="mt-1 text-xs font-medium text-destructive">
                              {templateAction.error}
                            </p>
                          )}
                          <div className="mt-2 flex gap-2">
                            <button
                              type="submit"
                              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-brand px-2 py-1.5 text-xs font-semibold text-brand-foreground hover:brightness-110"
                            >
                              <Check className="h-3.5 w-3.5" />
                              {tr("templates.renameSave")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setTemplateAction(null)}
                              className="flex-1 rounded-md border border-border bg-paper px-2 py-1.5 text-xs font-semibold hover:bg-secondary"
                            >
                              {tr("templates.cancel")}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div className="min-w-0">
                            <b className="block truncate text-foreground" title={template.name}>
                              {template.name}
                            </b>
                            <span className="mt-0.5 flex items-center justify-between gap-2 text-xs">
                              <span className="text-muted-foreground">
                                {tr("templates.lines", { count: template.items.length })}
                              </span>
                              <b className="text-foreground">
                                <Money value={estimateTotals(template).total} currency={currency} />
                              </b>
                            </span>
                            {formatStamp(template.updatedAt) && (
                              <span className="mt-0.5 block text-xs text-muted-foreground">
                                {tr("templates.updated")}{" "}
                                <bdi dir="ltr">{formatStamp(template.updatedAt)}</bdi>
                              </span>
                            )}
                          </div>

                          {action === "delete" ? (
                            <div role="alert" className="mt-2 rounded-md border border-destructive/30 bg-loss-soft p-2.5">
                              <p className="font-semibold text-destructive">
                                {tr("templates.confirmDelete.title", { name: template.name })}
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {tr("templates.confirmDelete.text")}
                              </p>
                              <div className="mt-2 flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => removeTemplate(template)}
                                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-destructive px-2 py-1.5 text-xs font-semibold text-destructive-foreground hover:brightness-110"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  {tr("templates.confirmDelete.confirm")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setTemplateAction(null)}
                                  className="flex-1 rounded-md border border-border bg-paper px-2 py-1.5 text-xs font-semibold hover:bg-secondary"
                                >
                                  {tr("templates.confirmDelete.cancel")}
                                </button>
                              </div>
                            </div>
                          ) : action === "unsaved" && unsaved ? (
                            <div role="alert" className="mt-2 rounded-md border border-due/40 bg-due-soft p-2.5">
                              <p className="flex gap-1.5 font-semibold text-foreground">
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-due" />
                                <span>
                                  {isSaved
                                    ? tr("templates.unsaved.titleChanged", { number: draft.number })
                                    : tr("templates.unsaved.titleNew", { number: draft.number })}
                                </span>
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">{tr("templates.unsaved.text")}</p>
                              <div className="mt-2 grid gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => applyTemplate(template, "save")}
                                  disabled={!draft.items.length}
                                  className="inline-flex items-center justify-center gap-1.5 rounded-md bg-brand px-2 py-1.5 text-xs font-semibold text-brand-foreground hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <FileText className="h-3.5 w-3.5" />
                                  {tr("templates.unsaved.save")}
                                </button>
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => applyTemplate(template, "discard")}
                                    className="flex-1 rounded-md border border-border bg-paper px-2 py-1.5 text-xs font-semibold text-destructive hover:bg-loss-soft"
                                  >
                                    {isSaved ? tr("templates.unsaved.discard") : tr("templates.unsaved.discardNew")}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setTemplateAction(null)}
                                    className="flex-1 rounded-md border border-border bg-paper px-2 py-1.5 text-xs font-semibold hover:bg-secondary"
                                  >
                                    {tr("templates.unsaved.cancel")}
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-2 flex items-center gap-1 border-t border-border pt-2">
                              <button
                                type="button"
                                onClick={() => applyTemplate(template)}
                                aria-label={tr("templates.useTitle", { name: template.name })}
                                title={tr("templates.useTitle", { name: template.name })}
                                className={`flex-1 px-2 py-1.5 text-xs ${quietButton}`}
                              >
                                <CopyPlus className="h-3.5 w-3.5 text-brand" />
                                {tr("templates.use")}
                              </button>
                              <button
                                type="button"
                                onClick={() => askTemplate(template, "rename")}
                                aria-label={`${tr("templates.rename")} — ${template.name}`}
                                title={tr("templates.rename")}
                                className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => askTemplate(template, "delete")}
                                aria-label={`${tr("templates.delete")} — ${template.name}`}
                                title={tr("templates.delete")}
                                className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-loss-soft hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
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
                    setPending(null);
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
              {filtered.map((estimate) => {
                const sums = estimateTotals(estimate);
                const sold = Boolean(estimate.convertedAt);
                const expired = !sold && estimate.validUntil && estimate.validUntil < todayIso;
                const editing = estimate.number === draft.number;
                const confirming = pending?.number === estimate.number ? pending.kind : null;
                const tillCount = confirming === "convert" ? readTillCartCount() : 0;
                return (
                  <li
                    key={estimate.number}
                    className={`rounded-lg border p-2.5 text-sm transition-colors ${
                      editing ? "border-foreground/30 bg-secondary/70" : "border-border hover:border-rule hover:bg-muted/30"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => loadEstimate(estimate)}
                      aria-label={tr("list.open", { number: estimate.number })}
                      className="block w-full min-w-0 text-start"
                    >
                      <span className="flex flex-wrap items-center gap-1.5">
                        <b className="figure truncate text-foreground">
                          <bdi dir="ltr">{estimate.number}</bdi>
                        </b>
                        {editing && (
                          <span className="rounded-full bg-foreground px-1.5 py-px text-[0.65rem] font-semibold text-background">
                            {tr("list.editing")}
                          </span>
                        )}
                        {sold && (
                          <span className="rounded-full bg-gain-soft px-1.5 py-px text-[0.65rem] font-semibold text-gain">
                            {estimate.ticketNumber ? (
                              <>
                                {tr("list.soldNoTicket")} · <bdi dir="ltr">{estimate.ticketNumber}</bdi>
                              </>
                            ) : (
                              tr("list.soldNoTicket")
                            )}
                          </span>
                        )}
                        {expired && (
                          <span className="rounded-full bg-due-soft px-1.5 py-px text-[0.65rem] font-semibold text-due">
                            {tr("list.expired")}
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {customerName(estimate) || tr("list.noCustomer")}
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2 text-xs">
                        <bdi dir="ltr" className="text-muted-foreground">
                          {formatDay(estimate.issueDate)}
                        </bdi>
                        <b className="text-foreground">
                          <Money value={sums.total} currency={currency} />
                        </b>
                      </span>
                    </button>

                    {!confirming && (
                      <div className="mt-2 flex items-center gap-1 border-t border-border pt-2">
                        <button
                          type="button"
                          onClick={() => askFor(estimate.number, "convert")}
                          className={`flex-1 px-2 py-1.5 text-xs ${quietButton}`}
                        >
                          <ShoppingCart className="h-3.5 w-3.5 text-brand" />
                          {tr("list.convert")}
                        </button>
                        <button
                          type="button"
                          onClick={() => print(estimate)}
                          aria-label={tr("list.print")}
                          title={tr("list.print")}
                          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        >
                          <Printer className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => askFor(estimate.number, "delete")}
                          aria-label={tr("list.delete")}
                          title={tr("list.delete")}
                          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-loss-soft hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}

                    {confirming === "delete" && (
                      <div role="alert" className="mt-2 rounded-md border border-destructive/30 bg-loss-soft p-2.5">
                        <p className="font-semibold text-destructive">
                          {tr("confirmDelete.title", { number: estimate.number })}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{tr("confirmDelete.text")}</p>
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            onClick={() => deleteEstimate(estimate.number)}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-destructive px-2 py-1.5 text-xs font-semibold text-destructive-foreground hover:brightness-110"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {tr("confirmDelete.confirm")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPending(null)}
                            className="flex-1 rounded-md border border-border bg-paper px-2 py-1.5 text-xs font-semibold hover:bg-secondary"
                          >
                            {tr("confirmDelete.cancel")}
                          </button>
                        </div>
                      </div>
                    )}

                    {confirming === "convert" && (
                      <div className="mt-2 rounded-md border border-rule bg-secondary/60 p-2.5">
                        <p className="font-semibold text-foreground">{tr("convert.title", { number: estimate.number })}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{tr("convert.text")}</p>
                        <ul className="mt-2 space-y-1 text-xs">
                          {sold && (
                            <li className="flex gap-1.5 text-due">
                              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                              {estimate.ticketNumber
                                ? tr("convert.alreadySold", { ticket: estimate.ticketNumber })
                                : tr("convert.alreadySoldNoTicket")}
                            </li>
                          )}
                          {tillCount > 0 && (
                            <li className="flex gap-1.5 text-due">
                              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                              {tr("convert.replaceCart", { count: tillCount })}
                            </li>
                          )}
                        </ul>
                        {convertError && (
                          <p role="alert" className="mt-2 text-xs font-medium text-destructive">
                            {convertError}
                          </p>
                        )}
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            onClick={() => sendToTill(estimate)}
                            disabled={converting}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-brand px-2 py-1.5 text-xs font-semibold text-brand-foreground hover:brightness-110 disabled:cursor-wait disabled:opacity-70"
                          >
                            {converting ? (
                              <InlineLogoLoader width={34} />
                            ) : (
                              <ShoppingCart className="h-3.5 w-3.5" />
                            )}
                            {converting ? tr("convert.checking") : tr("convert.confirm")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPending(null)}
                            disabled={converting}
                            className="flex-1 rounded-md border border-border bg-paper px-2 py-1.5 text-xs font-semibold hover:bg-secondary disabled:opacity-50"
                          >
                            {tr("convert.cancel")}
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
    </div>
  );
}
