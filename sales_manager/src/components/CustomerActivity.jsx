// Customer profile activity timeline (NF-08): the "Activité" tab of CustomerDetails.
// Sales, VIP invoices, payments and goods on credit come from the overview the page already
// has. The wishlist and the Carnet people with the same phone number are loaded the first
// time the tab is opened (the parent keeps this component mounted afterwards).
import {
  Activity,
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  CircleCheck,
  FileText,
  HandCoins,
  Heart,
  Loader2,
  Phone,
  Receipt,
  RefreshCw,
  ScanLine,
  ShoppingBag,
  ShoppingCart,
  StickyNote,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { SALES_MANAGER_API, buildUrl } from "../config/integration.js";
import { carnetApi, contactPath, normalizePhone, samePhone } from "../lib/carnet.js";
import {
  ACTIVITY_STEP,
  MAX_LINKED_CONTACTS,
  buildCustomerActivity,
  countBySource,
  dayKey,
  groupActivityByDay,
} from "../lib/customerActivity.js";
import { formatAmount } from "../lib/print.js";

const SOURCE_TIMEOUT_MS = 8000;
const FILTERS = ["all", "sales", "wishlist", "carnet"];

const card =
  "rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800";

// Icon tile tones (same palette as the purchases / account lists of the profile)
const TONES = {
  cyan: "bg-cyan-50 text-cyan-700 dark:bg-cyan-900/50 dark:text-cyan-300",
  amber: "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300",
  emerald: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300",
  rose: "bg-rose-50 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300",
  teal: "bg-teal-50 text-teal-700 dark:bg-teal-900/50 dark:text-teal-300",
  stone: "bg-stone-100 text-stone-600 dark:bg-stone-700/70 dark:text-stone-200",
  gray: "bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400",
};
const LABEL_TONES = {
  cyan: "text-cyan-700 dark:text-cyan-300",
  amber: "text-amber-700 dark:text-amber-400",
  emerald: "text-emerald-700 dark:text-emerald-400",
  rose: "text-rose-600 dark:text-rose-300",
  teal: "text-teal-700 dark:text-teal-300",
  stone: "text-stone-600 dark:text-stone-300",
  gray: "text-gray-500 dark:text-gray-400",
};
const TYPE_META = {
  purchase: { Icon: Receipt, tone: "cyan" },
  creditPurchase: { Icon: Receipt, tone: "amber" },
  invoice: { Icon: FileText, tone: "amber" },
  payment: { Icon: HandCoins, tone: "emerald" },
  creditItem: { Icon: ShoppingCart, tone: "amber" },
  wishlistAdded: { Icon: Heart, tone: "rose" },
  wishlistConfirmed: { Icon: CircleCheck, tone: "teal" },
  wishlistConverted: { Icon: ShoppingBag, tone: "emerald" },
  wishlistCancelled: { Icon: XCircle, tone: "gray" },
  carnetGave: { Icon: ArrowUpRight, tone: "amber" },
  carnetReceived: { Icon: ArrowDownLeft, tone: "teal" },
  carnetNote: { Icon: StickyNote, tone: "stone" },
};
const CHIP_TONES = {
  neutral: "bg-gray-100 text-gray-700 ring-gray-200 dark:bg-gray-700/60 dark:text-gray-200 dark:ring-gray-600",
  amber: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:ring-amber-900",
  emerald:
    "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:ring-emerald-900",
  muted: "bg-transparent text-gray-500 ring-gray-300 dark:text-gray-400 dark:ring-gray-600",
};
const WISHLIST_CHIP_TONES = { confirmed: "neutral", converted: "emerald", cancelled: "muted" };

/** Rejects after `ms` (the Carnet client has no timeout of its own). */
const withTimeout = (promise, ms = SOURCE_TIMEOUT_MS) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

const fetchWishlist = async (customerId) => {
  const response = await fetch(
    buildUrl(SALES_MANAGER_API.BASE_URL, `${SALES_MANAGER_API.CUSTOMERS}/${customerId}/wishlist`),
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return Array.isArray(data) ? data : [];
};

/** Carnet people (archived included) whose phone is the customer's, with their entries. */
const fetchLinkedCarnet = async (phone) => {
  const data = await carnetApi.list({ archived: "all" });
  const matches = (data?.contacts || []).filter((contact) => samePhone(contact.phone, phone));
  const picked = matches.slice(0, MAX_LINKED_CONTACTS);
  const accounts = await Promise.all(picked.map((contact) => carnetApi.account(contact.id)));
  return { accounts: accounts.filter((account) => account?.contact?.id), extra: matches.length - picked.length };
};

const hasLinkablePhone = (phone) => normalizePhone(phone).length >= 8;

export default function CustomerActivity({ customer, tickets, invoices, payments, credits, paymentLabel, onOpenTarget, onReload }) {
  const { t, i18n } = useTranslation();
  const tr = (key, options) => t(`customerDetails.activity.${key}`, options);
  const locale = i18n.language?.startsWith("ar") ? "ar-MA" : "fr-FR";
  const customerId = customer.id;
  const phone = customer.phone || "";
  const linkable = hasLinkablePhone(phone);

  const [wishlist, setWishlist] = useState({ status: "loading", items: [] });
  const [carnet, setCarnet] = useState({ status: linkable ? "loading" : "noPhone", accounts: [], extra: 0 });
  const [filter, setFilter] = useState("all");
  const [visible, setVisible] = useState(ACTIVITY_STEP);
  const runRef = useRef(0);

  // Wishlist + linked Carnet; a newer run (refresh, phone edited) wins over a slower older one
  const loadSources = useCallback(async () => {
    const run = runRef.current + 1;
    runRef.current = run;
    const current = () => runRef.current === run;
    const canLink = hasLinkablePhone(phone);
    setWishlist((previous) => ({ ...previous, status: "loading" }));
    setCarnet((previous) =>
      canLink ? { ...previous, status: "loading" } : { status: "noPhone", accounts: [], extra: 0 },
    );
    const wishlistTask = withTimeout(fetchWishlist(customerId)).then(
      (items) => current() && setWishlist({ status: "ready", items }),
      (error) => {
        console.error("Error loading customer activity (wishlist):", error);
        if (current()) setWishlist((previous) => ({ ...previous, status: "error" }));
      },
    );
    const carnetTask = canLink
      ? withTimeout(fetchLinkedCarnet(phone)).then(
          ({ accounts, extra }) => current() && setCarnet({ status: "ready", accounts, extra }),
          (error) => {
            console.error("Error loading customer activity (carnet):", error);
            if (current()) setCarnet((previous) => ({ ...previous, status: "error" }));
          },
        )
      : Promise.resolve();
    await Promise.all([wishlistTask, carnetTask]);
  }, [customerId, phone]);

  useEffect(() => {
    loadSources();
    return () => {
      // Unmounted: ignore the answers still in flight
      runRef.current += 1;
    };
  }, [loadSources]);

  const events = useMemo(
    () =>
      buildCustomerActivity({
        customerId,
        tickets,
        invoices,
        payments,
        credits,
        wishlist: wishlist.items,
        carnet: carnet.accounts,
      }),
    [customerId, tickets, invoices, payments, credits, wishlist.items, carnet.accounts],
  );
  const counts = useMemo(() => countBySource(events), [events]);
  const filtered = useMemo(
    () => (filter === "all" ? events : events.filter((event) => event.source === filter)),
    [events, filter],
  );
  const groups = useMemo(() => groupActivityByDay(filtered.slice(0, visible)), [filtered, visible]);

  const pending = wishlist.status === "loading" || carnet.status === "loading";
  const sourceState = { sales: "ready", wishlist: wishlist.status, carnet: carnet.status };

  const pickFilter = (next) => {
    setFilter(next);
    setVisible(ACTIVITY_STEP);
  };

  const refresh = () => {
    onReload?.();
    loadSources();
  };

  // ---------- Formatting ----------
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const shortDate = (date) =>
    date.toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      ...(date.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
    });
  const dayTitle = (date) => {
    const key = dayKey(date);
    if (key === dayKey(today)) return { label: tr("today"), sub: shortDate(date) };
    if (key === dayKey(yesterday)) return { label: tr("yesterday"), sub: shortDate(date) };
    return {
      label: date.toLocaleDateString(locale, {
        weekday: "long",
        day: "numeric",
        month: "long",
        ...(date.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
      }),
      sub: null,
    };
  };
  const timeOf = (date) => date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

  /** Title, detail line and chips of one event, in the current language. */
  const describe = (event) => {
    const meta = event.meta || {};
    switch (event.type) {
      case "purchase":
      case "creditPurchase":
        return {
          title: meta.isTicket ? event.title : `${t("customerDetails.singleSale")} ${meta.saleNumber || ""}`.trim(),
          mono: true,
          details: [
            t("customerDetails.lines", { count: meta.lines }),
            t("customerDetails.units", { count: meta.units }),
            paymentLabel(meta.paymentMethod),
          ],
          chips: [],
        };
      case "invoice":
        return {
          title: event.title,
          mono: true,
          details: [meta.ticket ? tr("meta.ticket", { ticket: meta.ticket }) : null],
          chips: [],
        };
      case "payment":
        return { title: paymentLabel(meta.paymentMethod), details: [meta.detail], chips: [] };
      case "creditItem":
        return {
          title: event.title,
          details: [`${meta.quantity} × ${formatAmount(meta.unitPrice)}`, meta.detail],
          chips: [],
        };
      case "carnetGave":
      case "carnetReceived":
      case "carnetNote": {
        const isNote = event.type === "carnetNote";
        const chips = [];
        if (meta.toReturn) {
          chips.push(
            meta.returned
              ? { key: "returned", tone: "emerald", text: t("carnet.status.returned") }
              : { key: "toReturn", tone: "amber", text: t("carnet.status.toReturn") },
          );
        } else if (!isNote && !meta.counts && event.amount > 0) {
          chips.push({ key: "notCounted", tone: "muted", text: t("carnet.timeline.notCounted") });
        }
        return {
          title: event.title || (isNote ? t("carnet.directions.note") : t(`carnet.kinds.${meta.kind}`)),
          details: [
            meta.contactName ? tr("meta.with", { name: meta.contactName }) : null,
            !isNote && meta.kind && event.title ? t(`carnet.kinds.${meta.kind}`) : null,
          ],
          chips,
        };
      }
      default: {
        // Wishlist events
        const chips = meta.status
          ? [{ key: "status", tone: WISHLIST_CHIP_TONES[meta.status] || "neutral", text: t(`wishlist.status.${meta.status}`) }]
          : [];
        return {
          title: event.title,
          details: [
            meta.quantity ? tr("meta.quantity", { count: meta.quantity }) : null,
            meta.priority ? tr("meta.priority", { priority: t(`wishlist.priority.${meta.priority}`) }) : null,
          ],
          chips,
        };
      }
    }
  };

  const openLabel = (event) => {
    if (!event.target) return null;
    if (event.target.kind === "ticket") return tr("open.ticket");
    if (event.target.kind === "movement") return tr("open.movement");
    return event.source === "carnet" ? tr("open.carnet") : tr("open.wishlist");
  };

  // ---------- Render ----------
  const linkedContacts = carnet.accounts.map((account) => account.contact);
  const sourceErrors = [
    wishlist.status === "error" ? tr("errors.wishlist") : null,
    carnet.status === "error" ? tr("errors.carnet") : null,
  ].filter(Boolean);

  return (
    <section className={`${card} overflow-hidden`} aria-labelledby="customer-activity-title">
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-gray-700">
        <div className="min-w-0">
          <h2
            id="customer-activity-title"
            className="flex items-center gap-2 text-lg font-bold text-gray-900 dark:text-white"
          >
            <Activity className="h-5 w-5 text-gray-400" aria-hidden="true" />
            {tr("title")}
          </h2>
          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{tr("subtitle")}</p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={pending}
          aria-label={tr("refresh")}
          title={tr("refresh")}
          className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-800 disabled:cursor-wait disabled:opacity-60 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-white"
        >
          <RefreshCw className={`h-4 w-4 ${pending ? "animate-spin" : ""}`} aria-hidden="true" />
        </button>
      </div>

      {/* Source filter chips: count, or loading / unavailable state of the source */}
      <fieldset
        aria-label={tr("filtersLabel")}
        className="m-0 flex min-w-0 gap-1.5 overflow-x-auto border-0 px-5 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {FILTERS.map((key) => {
          const active = filter === key;
          const state = key === "all" ? (pending ? "loading" : "ready") : sourceState[key];
          const count = key === "all" ? events.length : counts[key] || 0;
          return (
            <button
              key={key}
              type="button"
              onClick={() => pickFilter(key)}
              aria-pressed={active}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? "border-cyan-600 bg-cyan-600 text-white dark:border-cyan-500 dark:bg-cyan-600"
                  : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
              }`}
            >
              {tr(`filters.${key}`)}
              {state === "loading" && key !== "all" ? (
                <Loader2 className="h-3 w-3 animate-spin opacity-70" aria-label={tr("sourceLoading")} />
              ) : state === "error" ? (
                <AlertCircle
                  className={`h-3.5 w-3.5 ${active ? "text-white" : "text-amber-600 dark:text-amber-400"}`}
                  aria-label={tr("sourceError")}
                />
              ) : state === "noPhone" ? null : (
                <span
                  className={`min-w-[1.25rem] rounded-full px-1.5 py-px text-center text-[10px] tabular-nums ${
                    active ? "bg-white/20" : "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </fieldset>

      {sourceErrors.length > 0 && (
        <div
          role="alert"
          className="mx-5 mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{sourceErrors.join(" ")}</span>
          <button
            type="button"
            onClick={loadSources}
            disabled={pending}
            className="shrink-0 rounded-md px-2 py-1 font-semibold underline-offset-2 hover:underline disabled:opacity-60"
          >
            {t("customerDetails.retry")}
          </button>
        </div>
      )}

      {/* Timeline */}
      {events.length === 0 && pending ? (
        <TimelineSkeleton label={tr("loading")} />
      ) : events.length === 0 ? (
        <div className="px-5 pb-10 pt-6 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-600 dark:bg-cyan-900/40 dark:text-cyan-300">
            <Activity className="h-7 w-7" aria-hidden="true" />
          </span>
          <p className="mt-4 text-base font-semibold text-gray-900 dark:text-white">{tr("empty.title")}</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-gray-500 dark:text-gray-400">{tr("empty.text")}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link
              to="/qr-sale"
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-700"
            >
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              {t("customerDetails.newSale")}
            </Link>
            <Link
              to={`/customers/${customerId}/wishlist`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              <Heart className="h-4 w-4" aria-hidden="true" />
              {tr("empty.wishlist")}
            </Link>
          </div>
          {!linkable && <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">{tr("carnetLink.noPhone")}</p>}
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-5 pb-10 pt-6 text-center">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {sourceState[filter] === "loading"
              ? tr("sourceLoading")
              : sourceState[filter] === "noPhone"
                ? tr("carnetLink.noPhone")
                : tr("emptyFiltered")}
          </p>
          <button
            type="button"
            onClick={() => pickFilter("all")}
            className="mt-3 rounded-lg px-3 py-1.5 text-sm font-semibold text-cyan-700 hover:bg-cyan-50 dark:text-cyan-300 dark:hover:bg-cyan-900/30"
          >
            {tr("showAll")}
          </button>
        </div>
      ) : (
        <div className="pb-2">
          {groups.map((group) => {
            const { label, sub } = dayTitle(group.date);
            return (
              <div key={group.key}>
                <div className="flex items-center gap-3 px-5 pb-1.5 pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-gray-900 first-letter:uppercase dark:text-white">
                    {label}
                    {sub && <span className="ms-1.5 font-semibold normal-case text-gray-400">· {sub}</span>}
                  </h3>
                  <span className="h-px flex-1 bg-gray-100 dark:bg-gray-700" aria-hidden="true" />
                  <span className="text-[11px] tabular-nums text-gray-400">
                    {tr("eventsCount", { count: group.items.length })}
                  </span>
                </div>
                {/* Vertical rail behind the icons: px-5 (1.25rem) + half of the 2.25rem tile */}
                <ol className="relative before:absolute before:inset-y-2 before:start-[2.375rem] before:w-px before:bg-gray-200 dark:before:bg-gray-700">
                  {group.items.map((event) => (
                    <ActivityRow
                      key={event.key}
                      event={event}
                      view={describe(event)}
                      time={event.hasTime ? timeOf(event.date) : null}
                      openLabel={openLabel(event)}
                      typeLabel={tr(`types.${event.type}`)}
                      estimateLabel={tr("estimate")}
                      onOpenTarget={onOpenTarget}
                    />
                  ))}
                </ol>
              </div>
            );
          })}
          {filtered.length > visible && (
            <div className="px-5 pt-2 text-center">
              <button
                type="button"
                onClick={() => setVisible((count) => count + ACTIVITY_STEP)}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-cyan-700 hover:bg-cyan-50 dark:text-cyan-300 dark:hover:bg-cyan-900/30"
              >
                {t("customerDetails.showMore")} ({filtered.length - visible})
              </button>
              <p className="text-[11px] text-gray-400">
                {tr("showing", { shown: Math.min(visible, filtered.length), total: filtered.length })}
              </p>
            </div>
          )}
          {pending && (
            <p className="flex items-center justify-center gap-1.5 px-5 pt-3 text-xs text-gray-500 dark:text-gray-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              {tr("syncing")}
            </p>
          )}
        </div>
      )}

      {/* Carnet link status + sign legend */}
      <div className="space-y-1.5 border-t border-gray-100 px-5 py-3 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {carnet.status === "noPhone" ? (
            <>
              <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {tr("carnetLink.noPhone")}
            </>
          ) : carnet.status === "ready" && linkedContacts.length === 0 ? (
            <>
              <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {tr("carnetLink.notFound")}
            </>
          ) : linkedContacts.length > 0 ? (
            <>
              <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {tr("carnetLink.linked")}
              {linkedContacts.map((contact) => (
                <Link
                  key={contact.id}
                  to={contactPath(contact.id)}
                  className="rounded-md bg-stone-100 px-1.5 py-0.5 font-semibold text-stone-700 hover:bg-stone-200 dark:bg-stone-700/70 dark:text-stone-100 dark:hover:bg-stone-600"
                >
                  {contact.name}
                </Link>
              ))}
              {carnet.extra > 0 && <span>{tr("carnetLink.more", { count: carnet.extra })}</span>}
            </>
          ) : (
            <>
              <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {carnet.status === "error" ? tr("errors.carnet") : tr("sourceLoading")}
            </>
          )}
        </p>
        <p>{tr("legend")}</p>
      </div>
    </section>
  );
}

function ActivityRow({ event, view, time, openLabel, typeLabel, estimateLabel, onOpenTarget }) {
  const { Icon, tone } = TYPE_META[event.type] || TYPE_META.carnetNote;
  const details = view.details.filter(Boolean).join(" · ");
  const showAmount = event.amount != null && Number(event.amount) !== 0;
  const isEstimate = event.source === "wishlist";
  const amountTone =
    event.sign > 0
      ? "text-amber-700 dark:text-amber-400"
      : event.sign < 0
        ? "text-emerald-600 dark:text-emerald-400"
        : isEstimate
          ? "text-gray-400 dark:text-gray-500"
          : "text-gray-900 dark:text-white";
  const prefix = event.sign > 0 ? "+ " : event.sign < 0 ? "− " : isEstimate ? "≈ " : "";
  const target = event.target;
  const interactive = Boolean(target && (target.kind === "route" || onOpenTarget));

  const content = (
    <>
      <span
        className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-4 ring-white dark:ring-gray-800 ${TONES[tone]}`}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className={`truncate text-[11px] font-bold uppercase tracking-wide ${LABEL_TONES[tone]}`}>
            {typeLabel}
          </span>
          {time && (
            <span dir="ltr" className="shrink-0 text-[11px] tabular-nums text-gray-400">
              {time}
            </span>
          )}
        </span>
        {view.title && (
          <span
            className={`block truncate text-sm font-semibold text-gray-900 dark:text-white ${view.mono ? "font-mono" : ""} ${
              event.type === "wishlistCancelled" ? "text-gray-500 line-through dark:text-gray-400" : ""
            }`}
            dir={view.mono ? "ltr" : undefined}
          >
            {view.title}
          </span>
        )}
        {details && (
          <span className="line-clamp-2 break-words text-xs text-gray-500 dark:text-gray-400">{details}</span>
        )}
        {view.chips.length > 0 && (
          <span className="mt-1 flex flex-wrap gap-1">
            {view.chips.map((chip) => (
              <span
                key={chip.key}
                className={`rounded-full px-2 py-px text-[10px] font-semibold ring-1 ring-inset ${CHIP_TONES[chip.tone] || CHIP_TONES.neutral}`}
              >
                {chip.text}
              </span>
            ))}
          </span>
        )}
      </span>
      {showAmount && (
        <span
          dir="ltr"
          title={isEstimate ? estimateLabel : undefined}
          className={`shrink-0 self-center text-sm font-bold tabular-nums ${amountTone} ${
            event.type === "wishlistCancelled" ? "line-through" : ""
          }`}
        >
          {prefix}
          {formatAmount(event.amount)}
        </span>
      )}
      {interactive && (
        <ChevronRight
          className="h-4 w-4 shrink-0 self-center text-gray-300 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5 dark:text-gray-600"
          aria-hidden="true"
        />
      )}
    </>
  );

  const rowClass = "group flex w-full items-start gap-3 px-5 py-2.5 text-start";
  const interactiveClass = `${rowClass} transition-colors hover:bg-gray-50 focus-visible:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-500 dark:hover:bg-gray-700/40 dark:focus-visible:bg-gray-700/40`;

  return (
    <li>
      {interactive && target.kind === "route" ? (
        <Link to={target.to} title={openLabel} className={interactiveClass}>
          {content}
        </Link>
      ) : interactive ? (
        <button type="button" onClick={() => onOpenTarget(target)} title={openLabel} className={interactiveClass}>
          {content}
        </button>
      ) : (
        <div className={rowClass}>{content}</div>
      )}
    </li>
  );
}

const SKELETON_ROWS = ["a", "b", "c", "d"];

function TimelineSkeleton({ label }) {
  return (
    <div className="px-5 pb-6 pt-2" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="mb-3 h-3 w-28 animate-pulse rounded bg-gray-100 dark:bg-gray-700" />
      <ul className="space-y-4">
        {SKELETON_ROWS.map((key) => (
          <li key={key} className="flex items-center gap-3">
            <span className="h-9 w-9 shrink-0 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-700" />
            <span className="flex-1 space-y-1.5">
              <span className="block h-2.5 w-24 animate-pulse rounded bg-gray-100 dark:bg-gray-700" />
              <span className="block h-3 w-3/5 animate-pulse rounded bg-gray-100 dark:bg-gray-700" />
            </span>
            <span className="h-3 w-14 animate-pulse rounded bg-gray-100 dark:bg-gray-700" />
          </li>
        ))}
      </ul>
    </div>
  );
}
