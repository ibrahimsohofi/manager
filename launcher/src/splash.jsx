// Startup / loading screen of the launcher: the animated SOHOFI BRICO logo (same animation as the
// loaders of products_manager, sales_manager and finance_manager — github.com/ibrahimsohofi/animate_logo)
// on a paper plate over the navy pegboard, with a "Chargement… / جارٍ التحميل…" caption.
// It stays on screen while the first status check runs, then fades out; a click or a key press skips it.
import { MotionConfig } from "framer-motion";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import AnimatedLogo from "./components/AnimatedLogo";
import { MESSAGES } from "./i18n.js";

const LANG_KEY = "launcher.lang";

function bootLang() {
  try {
    return localStorage.getItem(LANG_KEY) === "ar" ? "ar" : "fr";
  } catch {
    return "fr";
  }
}

function BootSplash({ onSkip }) {
  const lang = bootLang();
  const m = MESSAGES[lang];

  useEffect(() => {
    const skip = () => onSkip();
    window.addEventListener("pointerdown", skip, { once: true });
    window.addEventListener("keydown", skip, { once: true });
    return () => {
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
    };
  }, [onSkip]);

  return (
    <div className="boot" lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className="boot-plate">
        {/* reducedMotion="user": framer-motion keeps the fades but drops the travelling shapes. */}
        <MotionConfig reducedMotion="user">
          <AnimatedLogo width={360} shadow={false} />
        </MotionConfig>
      </div>
      <output className="boot-label">
        {m.bootLoading}
      </output>
    </div>
  );
}

/** Mount the startup screen over the page. Returns `{ dismiss }` to fade it out and remove it. */
export function mountBootSplash() {
  const host = document.getElementById("boot");
  if (!host) return { dismiss: () => {} };

  const root = createRoot(host);
  let dismissed = false;

  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    host.classList.add("is-leaving");
    window.setTimeout(() => {
      root.unmount();
      host.remove();
    }, 420);
  };

  root.render(<BootSplash onSkip={dismiss} />);
  return { dismiss };
}
