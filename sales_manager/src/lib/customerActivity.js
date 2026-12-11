// Customer profile activity timeline (NF-08).
// Turns data the profile already has (overview: tickets, VIP invoices, payments, goods on
// credit) plus the existing wishlist and Carnet APIs into one list of normalized events,
// newest first, grouped by local day. Pure functions: no fetch, no translation.
//
// Event: { key, type, source, date, hasTime, order, amount, sign, title, meta, target }
//   source: "sales" | "wishlist" | "carnet"
//   sign:   +1 raises what the person owes, -1 lowers it, 0 no effect (paid at the till...)
//   target: { kind: "ticket", key } | { kind: "movement", key } | { kind: "route", to } | null
import { contactEntryPath, parseLocalDate } from "./carnet.js";

export const ACTIVITY_STEP = 20;
/** Carnet people linked by phone whose history is loaded (one is the normal case). */
export const MAX_LINKED_CONTACTS = 3;
/** A wishlist status change is shown as its own event only if it came after the creation. */
const STATUS_CHANGE_MIN_MS = 60 * 1000;
const WISHLIST_STATUS_TYPES = {
  confirmed: "wishlistConfirmed",
  converted: "wishlistConverted",
  cancelled: "wishlistCancelled",
};

/** Date from an API value: ISO timestamp, Date, or plain "YYYY-MM-DD" (a local calendar day). */
export const toDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const text = String(value).trim();
  // new Date("2026-12-05") is UTC midnight (the day before in UTC-x): parse as a local day
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return parseLocalDate(text);
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
};

const pad = (n) => String(n).padStart(2, "0");

/** Local day key "YYYY-MM-DD" (not toISOString: that is UTC). */
export const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/**
 * Business day (payment date, sale date, Carnet entry date) + creation timestamp of the row.
 * Same local day -> the timestamp (precise hour and order). Back-dated -> the day, no hour.
 */
export const pickDate = (dayValue, createdValue) => {
  const day = toDate(dayValue);
  const created = toDate(createdValue);
  if (created && (!day || dayKey(day) === dayKey(created))) return { date: created, hasTime: true };
  if (day) return { date: day, hasTime: false };
  return { date: null, hasTime: false };
};

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const timeOf = (value) => toDate(value)?.getTime() || 0;

// ---------- Sources ----------

/** Tickets (sales lines grouped by ticket) + the VIP invoice issued for some of them. */
const saleEvents = (tickets = [], invoices = []) => {
  const events = [];
  const ticketKeys = new Set();
  for (const ticket of tickets) {
    ticketKeys.add(ticket.key);
    const first = ticket.lines?.[0] || {};
    const { date, hasTime } = pickDate(first.date, first.created_at || ticket.date);
    if (!date) continue;
    const credit = ticket.payment_method === "credit";
    events.push({
      key: `ticket:${ticket.key}`,
      type: credit ? "creditPurchase" : "purchase",
      source: "sales",
      date,
      hasTime,
      order: timeOf(first.created_at),
      amount: num(ticket.total),
      sign: credit ? 1 : 0,
      title: ticket.isTicket ? ticket.key : null,
      meta: {
        saleNumber: ticket.sale_number || "",
        lines: ticket.lines?.length || 0,
        units: num(ticket.units),
        paymentMethod: ticket.payment_method,
        isTicket: Boolean(ticket.isTicket),
      },
      target: { kind: "ticket", key: ticket.key },
    });
  }
  for (const invoice of invoices) {
    const date = toDate(invoice.issued_at);
    if (!date || !invoice.invoice_number) continue;
    events.push({
      key: `invoice:${invoice.invoice_number}`,
      type: "invoice",
      source: "sales",
      date,
      hasTime: true,
      order: date.getTime(),
      amount: num(invoice.total_amount),
      sign: 0,
      title: invoice.invoice_number,
      meta: { ticket: invoice.ticket_number || "" },
      // Ticket re-linked to another client since: show the invoice, without a dead link
      target: ticketKeys.has(invoice.ticket_number) ? { kind: "ticket", key: invoice.ticket_number } : null,
    });
  }
  return events;
};

/** Customer account: payments received (- balance) and goods taken on credit (+ balance). */
const accountEvents = (payments = [], credits = []) => {
  const events = [];
  for (const payment of payments) {
    const { date, hasTime } = pickDate(payment.payment_date, payment.created_at);
    if (!date) continue;
    events.push({
      key: `payment:${payment.id}`,
      type: "payment",
      source: "sales",
      date,
      hasTime,
      order: timeOf(payment.created_at),
      amount: num(payment.amount),
      sign: -1,
      title: null,
      meta: {
        paymentMethod: payment.payment_method,
        detail: [payment.reference_number, payment.notes].filter(Boolean).join(" · "),
      },
      // Same keys as the "Mouvements" list of the account panel
      target: { kind: "movement", key: `p${payment.id}` },
    });
  }
  for (const item of credits) {
    const { date, hasTime } = pickDate(null, item.created_at);
    if (!date) continue;
    events.push({
      key: `credit:${item.id}`,
      type: "creditItem",
      source: "sales",
      date,
      hasTime,
      order: timeOf(item.created_at),
      amount: num(item.total_price),
      sign: 1,
      title: item.product_name || null,
      meta: { quantity: num(item.quantity), unitPrice: num(item.unit_price), detail: item.notes || "" },
      target: { kind: "movement", key: `c${item.id}` },
    });
  }
  return events;
};

/**
 * Wishlist: one "added" event per item + one event for its current status
 * (confirmed / converted / cancelled) when it changed after the creation.
 * The table keeps no status history: updated_at is the time of the last change.
 */
const wishlistEvents = (items, customerId) => {
  const events = [];
  for (const item of items || []) {
    const created = toDate(item.created_at);
    if (!created || !item.id) continue;
    const to = `/customers/${customerId}/wishlist?item=${encodeURIComponent(item.id)}`;
    const statusType = WISHLIST_STATUS_TYPES[item.status];
    const updated = toDate(item.updated_at);
    const changedLater = Boolean(
      statusType && updated && updated.getTime() - created.getTime() >= STATUS_CHANGE_MIN_MS,
    );
    const base = {
      source: "wishlist",
      hasTime: true,
      amount: num(item.total_price ?? num(item.quantity) * num(item.unit_price)),
      sign: 0,
      title: item.product_name || null,
      target: { kind: "route", to },
    };
    events.push({
      ...base,
      key: `wishlist:${item.id}`,
      type: "wishlistAdded",
      date: created,
      order: created.getTime(),
      // Status set when the item was created (or within a minute): shown as a chip here
      meta: {
        quantity: num(item.quantity),
        priority: item.priority || "",
        status: !changedLater && item.status && item.status !== "pending" ? item.status : "",
      },
    });
    if (changedLater) {
      events.push({
        ...base,
        key: `wishlist:${item.id}:${item.status}`,
        type: statusType,
        date: updated,
        order: updated.getTime(),
        meta: { quantity: num(item.quantity), priority: item.priority || "", status: "" },
      });
    }
  }
  return events;
};

/** Carnet entries of the people linked to the customer: [{ contact, entries }]. */
const carnetEvents = (accounts = []) => {
  const events = [];
  for (const account of accounts) {
    const contact = account?.contact;
    if (!contact?.id) continue;
    for (const entry of account.entries || []) {
      const { date, hasTime } = pickDate(entry.entry_date, entry.created_at);
      if (!date || !entry.id) continue;
      const isNote = entry.direction === "note";
      const counts = Boolean(entry.counts) && !isNote;
      events.push({
        key: `carnet:${contact.id}:${entry.id}`,
        type: isNote ? "carnetNote" : entry.direction === "received" ? "carnetReceived" : "carnetGave",
        source: "carnet",
        date,
        hasTime,
        order: timeOf(entry.created_at),
        amount: isNote ? null : num(entry.amount),
        sign: counts ? (entry.direction === "gave" ? 1 : -1) : 0,
        title: entry.description || (isNote ? entry.notes : null) || null,
        meta: {
          direction: entry.direction,
          kind: entry.kind,
          contactId: contact.id,
          contactName: contact.name || "",
          counts,
          toReturn: Boolean(entry.to_return) && !isNote,
          returned: Boolean(entry.settled),
        },
        target: { kind: "route", to: contactEntryPath(contact.id, entry.id) },
      });
    }
  }
  return events;
};

// ---------- Timeline ----------

/** Every event of the profile, newest first. */
export const buildCustomerActivity = ({
  customerId,
  tickets = [],
  invoices = [],
  payments = [],
  credits = [],
  wishlist = [],
  carnet = [],
}) =>
  [
    ...saleEvents(tickets, invoices),
    ...accountEvents(payments, credits),
    ...wishlistEvents(wishlist, customerId),
    ...carnetEvents(carnet),
  ].sort(
    (a, b) =>
      b.date.getTime() - a.date.getTime() ||
      // Same day, no hour (back-dated): the row entered last first
      b.order - a.order ||
      a.key.localeCompare(b.key),
  );

/** Consecutive events of the same local day: [{ key, date, items }], order kept. */
export const groupActivityByDay = (events) => {
  const groups = [];
  for (const event of events) {
    const key = dayKey(event.date);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(event);
    else groups.push({ key, date: event.date, items: [event] });
  }
  return groups;
};

/** Number of events per source: { sales, wishlist, carnet }. */
export const countBySource = (events) => {
  const counts = { sales: 0, wishlist: 0, carnet: 0 };
  for (const event of events) counts[event.source] = (counts[event.source] || 0) + 1;
  return counts;
};
