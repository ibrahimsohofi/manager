import { Check, Copy, MessageCircle, Phone, PhoneOff, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { normalizePhone, telLink, whatsappLink } from "../lib/carnet.js";
import { copyText } from "../lib/clipboard.js";

const FEEDBACK_MS = { copied: 2000, failed: 6000 };

const FULL_BASE =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-gray-800";
const FULL_TONES = {
  call: "bg-cyan-600 text-white hover:bg-cyan-700 focus-visible:ring-cyan-500",
  whatsapp: "bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:ring-emerald-500",
  copy: "border border-gray-300 text-gray-700 hover:bg-gray-50 focus-visible:ring-cyan-500 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700",
  copied:
    "border border-emerald-300 bg-emerald-50 text-emerald-700 focus-visible:ring-emerald-500 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  failed:
    "border border-red-300 bg-red-50 text-red-700 focus-visible:ring-red-500 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300",
};
const FULL_DISABLED =
  "cursor-not-allowed border border-dashed border-gray-300 bg-gray-50 text-gray-400 dark:border-gray-600 dark:bg-gray-900/40 dark:text-gray-500";

const COMPACT_BASE =
  "inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2";
const COMPACT_TONES = {
  call: "text-cyan-700 hover:bg-cyan-50 focus-visible:ring-cyan-500 dark:text-cyan-300 dark:hover:bg-cyan-900/30",
  whatsapp:
    "text-emerald-700 hover:bg-emerald-50 focus-visible:ring-emerald-500 dark:text-emerald-300 dark:hover:bg-emerald-900/30",
  copy: "text-gray-500 hover:bg-gray-100 hover:text-gray-800 focus-visible:ring-cyan-500 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100",
  copied: "bg-emerald-50 text-emerald-600 focus-visible:ring-emerald-500 dark:bg-emerald-900/30 dark:text-emerald-300",
  failed: "bg-red-50 text-red-600 focus-visible:ring-red-500 dark:bg-red-950/40 dark:text-red-300",
};

/**
 * Call / WhatsApp / copy actions for a customer phone number (NF-02).
 * - variant "full": labelled buttons + disabled state with a hint (customer profile)
 * - variant "compact": icon-only buttons (customer cards); renders nothing without a phone
 * Links reuse the shared helpers of lib/carnet.js (tel: + wa.me with the 212 prefix).
 */
export default function PhoneActions({ phone, variant = "full", className = "" }) {
  const { t } = useTranslation();
  const tp = (key, options) => t(`contactActions.${key}`, options);
  const [copyState, setCopyState] = useState("idle"); // idle | copied | failed
  const timer = useRef(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const value = String(phone ?? "").trim();
  const hasPhone = normalizePhone(value) !== "";
  const compact = variant === "compact";

  if (compact && !hasPhone) return null;

  // Never trigger a parent card / row action
  const stop = (event) => event.stopPropagation();

  const handleCopy = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const ok = await copyText(value);
    const next = ok ? "copied" : "failed";
    setCopyState(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopyState("idle"), FEEDBACK_MS[next]);
  };

  const CopyIcon = copyState === "copied" ? Check : copyState === "failed" ? X : Copy;
  const copyTone = copyState === "idle" ? "copy" : copyState;
  const statusText = copyState === "copied" ? tp("copied") : copyState === "failed" ? tp("copyFailed") : "";

  if (compact) {
    return (
      <div className={`relative inline-flex shrink-0 items-center gap-0.5 ${className}`}>
        <a
          href={telLink(value)}
          onClick={stop}
          title={tp("callTitle", { phone: value })}
          aria-label={tp("callTitle", { phone: value })}
          className={`${COMPACT_BASE} ${COMPACT_TONES.call}`}
        >
          <Phone className="h-4 w-4" />
        </a>
        <a
          href={whatsappLink(value)}
          target="_blank"
          rel="noreferrer"
          onClick={stop}
          title={tp("whatsappTitle", { phone: value })}
          aria-label={tp("whatsappTitle", { phone: value })}
          className={`${COMPACT_BASE} ${COMPACT_TONES.whatsapp}`}
        >
          <MessageCircle className="h-4 w-4" />
        </a>
        <button
          type="button"
          onClick={handleCopy}
          title={statusText || tp("copyTitle", { phone: value })}
          aria-label={tp("copyTitle", { phone: value })}
          className={`${COMPACT_BASE} ${COMPACT_TONES[copyTone]}`}
        >
          <CopyIcon className="h-4 w-4" />
        </button>
        <output
          aria-live="polite"
          className={`pointer-events-none absolute bottom-full end-0 z-10 mb-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold shadow-md transition-all duration-200 ${
            copyState === "failed" ? "bg-red-600 text-white" : "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
          } ${statusText ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"}`}
        >
          {statusText}
        </output>
      </div>
    );
  }

  if (!hasPhone) {
    return (
      <div className={className}>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled className={`${FULL_BASE} ${FULL_DISABLED}`}>
            <Phone className="h-4 w-4" />
            {tp("call")}
          </button>
          <button type="button" disabled className={`${FULL_BASE} ${FULL_DISABLED}`}>
            <MessageCircle className="h-4 w-4" />
            {tp("whatsapp")}
          </button>
          <button type="button" disabled className={`${FULL_BASE} ${FULL_DISABLED}`}>
            <Copy className="h-4 w-4" />
            {tp("copy")}
          </button>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <PhoneOff className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>
            <span className="font-semibold text-gray-600 dark:text-gray-300">{tp("noPhone")}</span>
            {" · "}
            {tp("noPhoneHint")}
          </span>
        </p>
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={telLink(value)}
          onClick={stop}
          title={tp("callTitle", { phone: value })}
          className={`${FULL_BASE} ${FULL_TONES.call}`}
        >
          <Phone className="h-4 w-4" />
          {tp("call")}
        </a>
        <a
          href={whatsappLink(value)}
          target="_blank"
          rel="noreferrer"
          onClick={stop}
          title={tp("whatsappTitle", { phone: value })}
          className={`${FULL_BASE} ${FULL_TONES.whatsapp}`}
        >
          <MessageCircle className="h-4 w-4" />
          {tp("whatsapp")}
        </a>
        <button
          type="button"
          onClick={handleCopy}
          title={tp("copyTitle", { phone: value })}
          className={`${FULL_BASE} ${FULL_TONES[copyTone]}`}
        >
          <CopyIcon className="h-4 w-4" />
          {copyState === "copied" ? tp("copiedShort") : tp("copy")}
        </button>
      </div>
      <output
        aria-live="polite"
        className={`text-xs font-medium ${copyState === "failed" ? "mt-2 block text-red-600 dark:text-red-400" : "sr-only"}`}
      >
        {statusText}
        {copyState === "failed" && (
          <>
            {" "}
            <span dir="ltr" className="select-all font-mono">
              {value}
            </span>
          </>
        )}
      </output>
    </div>
  );
}
