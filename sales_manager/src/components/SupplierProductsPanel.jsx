// Supplier products panel, shown on the supplier page (/suppliers/:supplierId/notes) under the
// ledger entry form: the products of the catalogue (products_manager) attached to this supplier,
// and a form that adds a new product to the catalogue — the supplier is attached automatically
// (`supplier` name + `supplier_id`), so it shows up in products_manager with its supplier and in
// the list below.
import { AlertTriangle, CheckCircle2, PackagePlus, Plus, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  createSupplierProduct,
  listCatalogueCategories,
  listSupplierProducts,
} from "../lib/supplierProducts.js";
import { InlineSpinner } from "./ui/Spinner";

const UNITS = ["piece", "kg", "litre", "metre", "boite", "sac"];

const emptyForm = {
  name: "",
  category_id: "",
  purchase_price: "",
  selling_price: "",
  remaining_stock: "",
  min_stock_level: "10",
  unit: "piece",
  sku: "",
  barcode: "",
};

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100";
const labelClass =
  "mb-1.5 block text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400";

const toNumber = (value) => {
  const parsed = Number.parseFloat(String(value ?? "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
};

const money = (value) => `${toNumber(value).toFixed(2)}`;

function ProductsSkeleton() {
  return (
    <div className="space-y-2" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-12 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-700/60" />
      ))}
    </div>
  );
}

/**
 * @param {{supplier: {id: number|string, name: string}}} props
 */
export default function SupplierProductsPanel({ supplier }) {
  const { t, i18n } = useTranslation();
  const tr = useCallback((key, options) => t(`supplierProducts.${key}`, options), [t]);
  const isAr = i18n.language === "ar";
  const categoryLabel = (category) =>
    isAr ? category.name_ar || category.name : category.name_fr || category.name;

  const [list, setList] = useState({ status: "loading", items: [], error: "" });
  const [categories, setCategories] = useState([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  // Products attached to this supplier + catalogue categories (for the select)
  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadKey is a deliberate refetch trigger
  useEffect(() => {
    let cancelled = false;
    setList((prev) => ({ ...prev, status: "loading", error: "" }));
    listSupplierProducts(supplier.id)
      .then((items) => {
        if (cancelled) return;
        setList({ status: "ready", items, error: "" });
      })
      .catch((err) => {
        if (cancelled) return;
        const error = err?.code === "network" ? tr("errors.network") : tr("errors.load");
        setList({ status: "error", items: [], error });
      });
    return () => {
      cancelled = true;
    };
  }, [supplier.id, reloadKey, tr]);

  useEffect(() => {
    let cancelled = false;
    listCatalogueCategories()
      .then((rows) => {
        if (!cancelled) setCategories(rows);
      })
      .catch(() => {
        if (!cancelled) setCategories([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const id = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(id);
  }, [notice]);

  const setField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
    setServerError("");
  };

  const totalStock = useMemo(
    () => list.items.reduce((sum, item) => sum + (Number(item.remaining_stock) || 0), 0),
    [list.items],
  );

  const validate = () => {
    const next = {};
    if (!form.name.trim()) next.name = tr("errors.name");
    const purchase = toNumber(form.purchase_price);
    const selling = toNumber(form.selling_price);
    if (purchase < 0) next.purchase_price = tr("errors.price");
    if (selling < 0) next.selling_price = tr("errors.price");
    if (form.remaining_stock !== "" && !Number.isInteger(Number(form.remaining_stock))) {
      next.remaining_stock = tr("errors.number");
    }
    if (form.min_stock_level !== "" && !Number.isInteger(Number(form.min_stock_level))) {
      next.min_stock_level = tr("errors.number");
    }
    return next;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    setSaving(true);
    setServerError("");
    try {
      const created = await createSupplierProduct(
        { supplierId: supplier.id, supplierName: supplier.name },
        form,
      );
      setNotice(tr("saved", { name: created.name }));
      setForm(emptyForm);
      setOpen(false);
      setReloadKey((key) => key + 1);
    } catch (err) {
      setServerError(err?.code === "network" ? tr("errors.network") : `${tr("errors.save")}${err?.message ? ` (${err.message})` : ""}`);
    }
    setSaving(false);
  };

  const errorText = (key) =>
    errors[key] ? (
      <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">{errors[key]}</p>
    ) : null;

  return (
    <section
      aria-labelledby="supplier-products-title"
      className="rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800"
    >
      <header className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-6 py-5 dark:border-gray-700">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
          <PackagePlus className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="supplier-products-title" className="text-lg font-bold tracking-tight text-gray-900 dark:text-white">
            {tr("title")}
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {tr("subtitle", { supplier: supplier.name })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen((value) => !value);
            setServerError("");
          }}
          aria-expanded={open}
          aria-controls="supplier-product-form"
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold text-white shadow-sm transition ${
            open ? "bg-gray-600 hover:bg-gray-700" : "bg-emerald-700 hover:bg-emerald-800"
          }`}
        >
          {open ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {open ? tr("cancel") : tr("add")}
        </button>
      </header>

      {/* ---------- Add-product form (catalogue + automatic supplier link) ---------- */}
      {open ? (
        <form
          id="supplier-product-form"
          onSubmit={submit}
          noValidate
          className="space-y-5 border-b border-dashed border-gray-200 bg-gray-50/70 px-6 py-6 dark:border-gray-700 dark:bg-gray-900/40"
        >
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="font-medium">{tr("supplierNote", { supplier: supplier.name })}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="sp-name" className={labelClass}>
                {tr("fields.name")} *
              </label>
              <input
                id="sp-name"
                value={form.name}
                maxLength={255}
                onChange={(e) => setField("name", e.target.value)}
                placeholder={tr("placeholders.name")}
                aria-invalid={Boolean(errors.name)}
                className={`${inputClass} ${errors.name ? "border-red-400" : ""}`}
              />
              {errorText("name")}
            </div>

            <div>
              <label htmlFor="sp-category" className={labelClass}>
                {tr("fields.category")}
              </label>
              <select
                id="sp-category"
                value={form.category_id}
                onChange={(e) => setField("category_id", e.target.value)}
                className={`${inputClass} py-3`}
              >
                <option value="">{tr("fields.categoryNone")}</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {categoryLabel(category)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sp-purchase" className={labelClass}>
                {tr("fields.purchasePrice")}
              </label>
              <input
                id="sp-purchase"
                inputMode="decimal"
                value={form.purchase_price}
                onChange={(e) => setField("purchase_price", e.target.value)}
                placeholder="0,00"
                aria-invalid={Boolean(errors.purchase_price)}
                className={`${inputClass} font-semibold tabular-nums ${errors.purchase_price ? "border-red-400" : ""}`}
              />
              {errorText("purchase_price")}
            </div>

            <div>
              <label htmlFor="sp-selling" className={labelClass}>
                {tr("fields.sellingPrice")}
              </label>
              <input
                id="sp-selling"
                inputMode="decimal"
                value={form.selling_price}
                onChange={(e) => setField("selling_price", e.target.value)}
                placeholder="0,00"
                aria-invalid={Boolean(errors.selling_price)}
                className={`${inputClass} font-semibold tabular-nums ${errors.selling_price ? "border-red-400" : ""}`}
              />
              {errorText("selling_price")}
            </div>

            <div>
              <label htmlFor="sp-unit" className={labelClass}>
                {tr("fields.unit")}
              </label>
              <select
                id="sp-unit"
                value={form.unit}
                onChange={(e) => setField("unit", e.target.value)}
                className={`${inputClass} py-3`}
              >
                {UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {tr(`units.${unit}`)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sp-stock" className={labelClass}>
                {tr("fields.stock")}
              </label>
              <input
                id="sp-stock"
                inputMode="numeric"
                value={form.remaining_stock}
                onChange={(e) => setField("remaining_stock", e.target.value)}
                placeholder="0"
                aria-invalid={Boolean(errors.remaining_stock)}
                className={`${inputClass} tabular-nums ${errors.remaining_stock ? "border-red-400" : ""}`}
              />
              {errorText("remaining_stock")}
            </div>

            <div>
              <label htmlFor="sp-min" className={labelClass}>
                {tr("fields.minStock")}
              </label>
              <input
                id="sp-min"
                inputMode="numeric"
                value={form.min_stock_level}
                onChange={(e) => setField("min_stock_level", e.target.value)}
                placeholder="10"
                aria-invalid={Boolean(errors.min_stock_level)}
                className={`${inputClass} tabular-nums ${errors.min_stock_level ? "border-red-400" : ""}`}
              />
              {errorText("min_stock_level")}
            </div>

            <div>
              <label htmlFor="sp-sku" className={labelClass}>
                {tr("fields.sku")}
              </label>
              <input
                id="sp-sku"
                value={form.sku}
                maxLength={100}
                onChange={(e) => setField("sku", e.target.value)}
                placeholder={tr("placeholders.sku")}
                className={`${inputClass} font-mono`}
              />
            </div>

            <div>
              <label htmlFor="sp-barcode" className={labelClass}>
                {tr("fields.barcode")}
              </label>
              <input
                id="sp-barcode"
                value={form.barcode}
                maxLength={100}
                onChange={(e) => setField("barcode", e.target.value)}
                placeholder={tr("placeholders.barcode")}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          {serverError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{serverError}</span>
            </div>
          ) : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setForm(emptyForm);
                setErrors({});
                setServerError("");
              }}
              disabled={saving}
              className="inline-flex items-center justify-center rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:border-emerald-300 hover:text-emerald-700 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
            >
              {tr("cancel")}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-60"
            >
              {saving ? <InlineSpinner /> : <PackagePlus className="h-4 w-4" />}
              {saving ? tr("saving") : tr("save")}
            </button>
          </div>
        </form>
      ) : null}

      {/* ---------- Products attached to this supplier ---------- */}
      <div className="px-6 py-5">
        {notice ? (
          <div
            role="status"
            className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="flex-1 font-medium">{notice}</p>
          </div>
        ) : null}

        {list.status === "loading" ? <ProductsSkeleton /> : null}

        {list.status === "error" ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-red-200 px-4 py-8 text-center dark:border-red-900">
            <p className="text-sm font-medium text-red-700 dark:text-red-300">{list.error}</p>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
            >
              <RefreshCw className="h-4 w-4" />
              {tr("retry")}
            </button>
          </div>
        ) : null}

        {list.status === "ready" && list.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 px-4 py-10 text-center dark:border-gray-600">
            <PackagePlus className="mx-auto mb-2 h-6 w-6 text-gray-400" />
            <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">{tr("list.empty")}</p>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{tr("list.emptyHint")}</p>
          </div>
        ) : null}

        {list.status === "ready" && list.items.length > 0 ? (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:ring-emerald-900">
                {tr("list.count", { count: list.items.length })}
              </span>
              <span>{tr("list.stockTotal", { stock: totalStock })}</span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-gray-100 dark:border-gray-700">
              <table className="min-w-full divide-y divide-gray-100 text-sm dark:divide-gray-700">
                <thead className="bg-gray-50 text-xs uppercase tracking-wider text-gray-500 dark:bg-gray-900/50 dark:text-gray-400">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 text-start font-semibold">
                      {tr("table.product")}
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-end font-semibold">
                      {tr("table.purchase")}
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-end font-semibold">
                      {tr("table.selling")}
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-end font-semibold">
                      {tr("table.stock")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-gray-700/60">
                  {list.items.map((item) => {
                    const stock = Number(item.remaining_stock) || 0;
                    const low = stock === 0 || stock <= (Number(item.min_stock_level) || 0);
                    return (
                      <tr key={item.id} className="bg-white dark:bg-gray-800">
                        <td className="px-4 py-3">
                          <p className="line-clamp-2 font-semibold text-gray-900 dark:text-gray-100">{item.name}</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            #{item.id}
                            {item.sku ? ` · ${item.sku}` : ""}
                            {item.category_name ? ` · ${item.category_name}` : ""}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-end tabular-nums text-gray-600 dark:text-gray-300">
                          {money(item.purchase_price)}
                        </td>
                        <td className="px-4 py-3 text-end font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                          {money(item.selling_price)}
                        </td>
                        <td className="px-4 py-3 text-end">
                          <span
                            className={`inline-flex min-w-10 justify-end rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                              stock === 0
                                ? "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200"
                                : low
                                  ? "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
                                  : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                            }`}
                          >
                            {stock}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
