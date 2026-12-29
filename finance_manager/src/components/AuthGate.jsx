// Admin gate of the suite (same `sohofi_session` cookie as products_manager / sales_manager / launcher).
// Mounted around the whole finance app, before the PIN gate: no page, no PIN prompt, nothing is
// rendered until `GET /api/auth/me` answers. Relative calls: Vite proxies /api to the finance API,
// which mounts the shared auth routes (shared/auth/index.cjs).
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AlertTriangle, Eye, EyeOff, Loader2, Lock, LogOut, ShieldCheck, User } from "lucide-react";
import { Button } from "./ui/button";
import { cn } from "../lib/utils";

const AUTH_BASE = "/api/auth";

const COPY = {
  fr: {
    dir: "ltr",
    badge: "Espace administrateur",
    modules: ["Produits & stock", "Caisse & ventes", "Finances"],
    app: { sales: "Caisse & ventes", products: "Produits & stock", finance: "Finances", launcher: "Accueil" },
    title: "Connexion administrateur",
    lead: "Une seule session pour les trois applications SOHOFI BRICO.",
    username: "Identifiant",
    password: "Mot de passe",
    passwordPlaceholder: "••••••••",
    submit: "Se connecter",
    submitting: "Connexion…",
    checking: "Vérification de la session…",
    logout: "Déconnexion",
    securedBy: "Accès réservé à l'administrateur du magasin.",
    errors: {
      invalid_credentials: "Identifiant ou mot de passe incorrect.",
      account_disabled: "Ce compte est désactivé.",
      too_many_attempts: "Trop de tentatives. Réessayez dans quelques minutes.",
      missing_credentials: "Saisissez l'identifiant et le mot de passe.",
      network: "Impossible de joindre le serveur. Vérifiez que l'API est démarrée.",
      generic: "Connexion impossible pour le moment.",
    },
  },
  ar: {
    dir: "rtl",
    badge: "فضاء المدير",
    modules: ["المنتجات والمخزون", "الصندوق والمبيعات", "المالية"],
    app: { sales: "الصندوق والمبيعات", products: "المنتجات والمخزون", finance: "المالية", launcher: "الرئيسية" },
    title: "تسجيل دخول المدير",
    lead: "جلسة واحدة لتطبيقات SOHOFI BRICO الثلاثة.",
    username: "المعرّف",
    password: "كلمة المرور",
    passwordPlaceholder: "••••••••",
    submit: "تسجيل الدخول",
    submitting: "جارٍ تسجيل الدخول…",
    checking: "جارٍ التحقق من الجلسة…",
    logout: "تسجيل الخروج",
    securedBy: "الدخول مخصص لمدير المحل.",
    errors: {
      invalid_credentials: "المعرّف أو كلمة المرور غير صحيحة.",
      account_disabled: "هذا الحساب معطّل.",
      too_many_attempts: "محاولات كثيرة. أعد المحاولة بعد بضع دقائق.",
      missing_credentials: "أدخل المعرّف وكلمة المرور.",
      network: "تعذّر الوصول إلى الخادم. تأكد من تشغيل الـ API.",
      generic: "تعذّر تسجيل الدخول حالياً.",
    },
  },
};

export const authLang = () =>
  typeof document !== "undefined" && document.documentElement.lang === "ar" ? "ar" : "fr";

const AuthContext = createContext({ user: null, logout: async () => {} });

export const useAuth = () => useContext(AuthContext);

const postJson = async (path, body) => {
  let response;
  try {
    response = await fetch(`${AUTH_BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error("network"), { code: "network" });
  }
  const data = await response.json().catch(() => null);
  return { response, data };
};

/** The navy cover of the account book (same grammar as the PIN screen's cover). */
const AuthCover = ({ app, lang, compact = false, className }) => {
  const t = COPY[lang] || COPY.fr;
  return (
    <div
      className={cn(
        "cloth relative isolate flex overflow-hidden text-white/85",
        compact ? "h-44 items-end px-6 pb-6" : "min-h-[15rem] flex-col justify-between rounded-2xl p-8 sm:p-10",
        className,
      )}
    >
      <div aria-hidden className="pointer-events-none absolute inset-3 rounded-sm border border-white/[0.12]" />
      <div aria-hidden className="pointer-events-none absolute inset-[18px] rounded-sm border border-brand/25" />
      <div aria-hidden className="pointer-events-none absolute inset-y-0 end-0 w-1.5 bg-brand" />

      {compact ? null : (
        <div className="relative flex items-center gap-2 text-[0.7rem] font-semibold uppercase tracking-[0.28em] text-brand">
          <span className="h-px w-8 bg-brand/60" />
          <span>{t.badge}</span>
        </div>
      )}

      <div className="relative mt-10 lg:mt-0">
        <p
          className={cn(
            "text-[0.65rem] font-semibold uppercase tracking-[0.3em] text-brand",
            compact && "mb-1",
          )}
        >
          {t.app[app] || t.app.finance}
        </p>
        <h1
          className={cn(
            "font-display leading-[0.9] text-white [text-shadow:0_1px_0_rgba(0,0,0,0.45)]",
            compact ? "text-5xl italic" : "text-6xl italic",
          )}
        >
          SOHOFI <span className="text-brand">BRICO</span>
        </h1>
        <p className={cn("mt-3 max-w-xs text-white/65", compact ? "text-sm" : "text-base")}>{t.lead}</p>
        {compact ? null : (
          <ul className="mt-6 flex flex-wrap gap-2 text-[0.7rem] font-semibold">
            {t.modules.map((label) => (
              <li key={label} className="rounded-full bg-white/10 px-3 py-1 text-white/80 ring-1 ring-inset ring-white/15">
                {label}
              </li>
            ))}
          </ul>
        )}
      </div>

      {compact ? null : (
        <p className="relative mt-10 flex items-center gap-2 text-xs text-white/50 lg:mt-0">
          <ShieldCheck className="size-4 text-brand" />
          {t.securedBy}
        </p>
      )}
    </div>
  );
};

const LoginForm = ({ app, onSuccess }) => {
  const t = COPY[authLang()] || COPY.fr;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!username.trim() || !password) {
      setError(t.errors.missing_credentials);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { response, data } = await postJson("/login", { username: username.trim(), password });
      if (response.ok && data?.user) {
        onSuccess(data.user);
        return;
      }
      setError(t.errors[data?.error] || t.errors.generic);
    } catch {
      setError(t.errors.network);
    }
    setBusy(false);
  };

  const field =
    "w-full rounded-lg border border-input bg-background py-2.5 pe-3 ps-9 text-sm font-medium outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20";

  return (
    <form
      onSubmit={submit}
      noValidate
      dir={t.dir}
      className="w-full rounded-2xl border border-border bg-card p-7 text-foreground shadow-[0_30px_70px_-30px_rgba(3,20,42,0.8)] sm:p-8"
    >
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.22em] text-brand">
        <Lock className="size-4" />
        {t.title}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{t.lead}</p>

      <div className="mt-6 space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t.username}
          </span>
          <span className="relative block">
            <User className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted-foreground" />
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              dir="ltr"
              placeholder="admin"
              className={field}
            />
          </span>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t.password}
          </span>
          <span className="relative block">
            <Lock className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted-foreground" />
            <input
              type={show ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              dir="ltr"
              placeholder={t.passwordPlaceholder}
              className={`${field} pe-10`}
            />
            <button
              type="button"
              onClick={() => setShow((value) => !value)}
              aria-label={show ? "hide password" : "show password"}
              className="absolute inset-y-0 end-2 my-auto inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
            >
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </span>
        </label>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-lg border border-loss/30 bg-loss/10 px-3 py-2.5 text-sm font-medium text-loss"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <Button type="submit" disabled={busy} className="mt-6 w-full gap-2 py-3 text-sm font-bold">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />}
        {busy ? t.submitting : t.submit}
      </Button>
    </form>
  );
};

export default function AuthGate({ app = "finance", children }) {
  const [state, setState] = useState({ status: "checking", user: null });

  const check = useCallback(async () => {
    try {
      const response = await fetch(`${AUTH_BASE}/me`, { cache: "no-store" });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.authenticated) {
        setState({ status: "in", user: data.user });
        return;
      }
    } catch {
      // API down: the form below shows the network error
    }
    setState({ status: "out", user: null });
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  const logout = useCallback(async () => {
    try {
      await postJson("/logout");
    } catch {
      // HttpOnly cookie: the server clears it
    }
    setState({ status: "out", user: null });
  }, []);

  if (state.status === "in") {
    return <AuthContext.Provider value={{ user: state.user, logout }}>{children}</AuthContext.Provider>;
  }

  const lang = authLang();
  const t = COPY[lang] || COPY.fr;

  return (
    <div dir={t.dir} className="min-h-dvh bg-[#061f3a]">
      <div className="mx-auto grid min-h-dvh w-full max-w-5xl content-center gap-0 lg:grid-cols-[1.1fr_minmax(0,25rem)] lg:gap-6 lg:px-10">
        <AuthCover app={app} lang={lang} compact className="lg:hidden" />
        <AuthCover app={app} lang={lang} className="hidden lg:flex" />
        <div className="p-4 sm:p-6 lg:p-0">
          {state.status === "checking" ? (
            <div className="w-full rounded-2xl border border-border bg-card p-8 text-foreground shadow-[0_30px_70px_-30px_rgba(3,20,42,0.8)]">
              <div className="flex items-center gap-3 text-sm font-semibold text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                {t.checking}
              </div>
              <div className="mt-6 space-y-3" aria-hidden="true">
                <div className="h-10 animate-pulse rounded-lg bg-secondary" />
                <div className="h-10 animate-pulse rounded-lg bg-secondary" />
                <div className="h-11 animate-pulse rounded-lg bg-secondary" />
              </div>
            </div>
          ) : (
            <LoginForm app={app} onSuccess={(user) => setState({ status: "in", user })} />
          )}
        </div>
      </div>
    </div>
  );
}

/** Logout button for the shell toggles (icon only). */
export const LogoutButton = ({ className, tone = "paper" }) => {
  const { logout } = useAuth();
  const t = COPY[authLang()] || COPY.fr;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={logout}
      className={cn(
        tone === "cloth"
          ? "text-white/75 hover:bg-white/10 hover:text-white"
          : "text-foreground/75 hover:bg-secondary/70 hover:text-foreground",
        className,
      )}
      aria-label={t.logout}
      title={t.logout}
    >
      <LogOut />
    </Button>
  );
};
