import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import AnimatedLogo from "./AnimatedLogo";

// Loading state used across the app: the animated SOHOFI BRICO logo instead of a spinner.
// - `width`: max logo width in px (it shrinks to fit narrow containers)
// - `label`: optional visible text under the logo (screen readers always get one)
// - `onDark`: keep a light plate behind the logo on dark surfaces (camera view, ...).
//   In dark mode the plate is always shown so the navy letters stay readable.
export default function LogoLoader({ width = 320, label, className = "", onDark = false }) {
  const { t } = useTranslation();
  const compact = width < 200;
  const plate = onDark ? "bg-white/95" : "dark:bg-white/95";

  return (
    <output
      className={`flex w-full flex-col items-center justify-center ${compact ? "gap-1.5" : "gap-3"} ${className}`}
      aria-live="polite"
    >
      <div
        className={`w-full ${compact ? "rounded-lg px-1.5 py-1" : "rounded-2xl px-4 py-2"} ${plate}`}
        style={{ maxWidth: width }}
      >
        <AnimatedLogo width={width} />
      </div>
      {label ? (
        <p
          className={`text-center font-medium ${compact ? "text-xs" : "text-sm"} ${
            onDark ? "text-gray-300" : "text-gray-600 dark:text-gray-400"
          }`}
        >
          {label}
        </p>
      ) : (
        <span className="sr-only">{t("common.loading")}</span>
      )}
    </output>
  );
}

// Small looping logo for tight spots (buttons, search inputs, status badges) where a spinner used to be.
// The logo animation plays once, so it restarts every LOOP_MS to keep showing that work is in progress.
// - `width`: logo width in px (40 -> 16 px tall, the size of an h-4 icon; 32 -> h-3)
// - `label`: optional screen-reader text. Decorative by default: the button text already says what is happening.
// Always sits on a small light plate so the navy letters stay readable on coloured and dark buttons.
const LOOP_MS = 4200;

export function InlineLogoLoader({ width = 40, label, className = "" }) {
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setCycle((n) => n + 1), LOOP_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <span className={`inline-flex shrink-0 ${className}`}>
      <span
        aria-hidden="true"
        className="inline-flex items-center justify-center rounded-[4px] bg-white/95 px-0.5 py-px shadow-sm ring-1 ring-black/5"
        style={{ width: width + 4 }}
      >
        <AnimatedLogo key={cycle} width={width} shadow={false} />
      </span>
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}
