import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

/**
 * Copy text to the clipboard.
 * The Clipboard API only exists in secure contexts (https / localhost): on the shop
 * network the apps are opened over plain http (http://192.168.x.x), so fall back to
 * the legacy hidden-textarea + execCommand("copy") path.
 */
export async function copyText(value: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Permission denied / document not focused: try the legacy path below
    }
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-1000px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

interface CopyButtonProps {
  /** Exact value to copy (rendered as-is by the caller). Nothing is rendered when empty. */
  value: string | number | null | undefined;
  /** Translated name of the identifier, e.g. "SKU": used in the tooltip and the toast */
  label: string;
  className?: string;
}

export function CopyButton({ value, label, className }: CopyButtonProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(resetTimer.current), []);

  const text = value === null || value === undefined ? "" : String(value);
  if (text === "") return null;

  const handleClick = async (event: MouseEvent<HTMLButtonElement>) => {
    // Never open the row / card / search result the button sits in
    event.preventDefault();
    event.stopPropagation();

    if (await copyText(text)) {
      setCopied(true);
      window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => setCopied(false), 1500);
      toast.success(t("copy.copied"), {
        description: t("copy.copiedDescription", { label, value: text }),
      });
    } else {
      // Visible fallback: show the value so it can be selected and copied by hand
      toast.error(t("copy.unavailable"), {
        description: t("copy.unavailableDescription", { value: text }),
        duration: 8000,
      });
    }
  };

  const actionLabel = t("copy.action", { label });

  return (
    <button
      type="button"
      onClick={handleClick}
      onMouseDown={(event) => event.stopPropagation()}
      title={copied ? t("copy.copied") : actionLabel}
      aria-label={actionLabel}
      className={cn(
        "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-gray-400 transition-colors",
        "hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
        copied && "text-emerald-600 hover:text-emerald-600 dark:text-emerald-400 dark:hover:text-emerald-400",
        className,
      )}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      <span className="sr-only" aria-live="polite">
        {copied ? t("copy.copied") : ""}
      </span>
    </button>
  );
}
