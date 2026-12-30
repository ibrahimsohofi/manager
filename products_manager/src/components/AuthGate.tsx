// Admin gate of the suite (same `sohofi_session` cookie as sales_manager / finance_manager / launcher).
// Nothing of the catalogue is mounted before `GET /api/auth/me` says authenticated: the products
// API mounts the shared auth routes (shared/auth/index.cjs) and Vite proxies /api to it, so the
// relative call below is always first-party.
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { FormEvent, ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Lock, LogOut, ShieldCheck, User, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import LogoLoader from "./LogoLoader";

const AUTH_BASE = "/api/auth";

// Client-side session hint. The HttpOnly `sohofi_session` cookie stays the only proof of the session
// (JS can never read it); this cache only lets the app render straight away for an authenticated
// admin instead of showing a loading / login screen on every switch between apps. It is re-validated
// in the background with GET /api/auth/me and cleared on logout or when the API rejects the session.
const SESSION_HINT_KEY = "sohofi.session.v1";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type SessionHint = { user: NonNullable<SessionUser>; exp: number };

const readSessionHint = (): SessionHint | null => {
  try {
    const raw = localStorage.getItem(SESSION_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionHint>;
    if (!parsed?.user || typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
      localStorage.removeItem(SESSION_HINT_KEY);
      return null;
    }
    return { user: parsed.user, exp: parsed.exp };
  } catch {
    return null;
  }
};

const writeSessionHint = (user: SessionUser | null) => {
  try {
    if (!user) localStorage.removeItem(SESSION_HINT_KEY);
    else localStorage.setItem(SESSION_HINT_KEY, JSON.stringify({ user, exp: Date.now() + SESSION_TTL_MS }));
  } catch {
    // private mode / quota: the cookie alone still gates the app
  }
};

type Lang = "fr" | "ar";

const COPY: Record<Lang, {
  dir: "ltr" | "rtl";
  badge: string;
  modules: string[];
  app: Record<string, string>;
  title: string;
  username: string;
  password: string;
  passwordPlaceholder: string;
  submit: string;
  submitting: string;
  checking: string;
  logout: string;
  passwordOpen: string;
  passwordTitle: string;
  passwordLead: string;
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  passwordSubmit: string;
  passwordSubmitting: string;
  passwordSaved: string;
  cancel: string;
  accountOpen: string;
  accountTitle: string;
  accountLead: string;
  loginName: string;
  newPasswordOptional: string;
  confirmPasswordOptional: string;
  accountHint: string;
  accountSubmit: string;
  accountSubmitting: string;
  accountSaved: string;
  securedBy: string;
  errors: Record<string, string>;
}> = {
  fr: {
    dir: "ltr",
    badge: "Espace administrateur",
    modules: ["Produits & stock", "Caisse & ventes", "Finances"],
    app: { products: "Produits & stock", sales: "Caisse & ventes", finance: "Finances", launcher: "Accueil" },
    title: "Connexion administrateur",
    username: "Identifiant",
    password: "Mot de passe",
    passwordPlaceholder: "••••••••",
    submit: "Se connecter",
    submitting: "Connexion…",
    checking: "Vérification de la session…",
    logout: "Déconnexion",
    passwordOpen: "Changer le mot de passe",
    passwordTitle: "Changer le mot de passe",
    passwordLead: "Choisissez un mot de passe que vous seul connaissez (8 caractères minimum).",
    currentPassword: "Mot de passe actuel",
    newPassword: "Nouveau mot de passe",
    confirmPassword: "Confirmer le nouveau mot de passe",
    passwordSubmit: "Enregistrer",
    passwordSubmitting: "Enregistrement…",
    passwordSaved: "Mot de passe modifié.",
    cancel: "Annuler",
    accountOpen: "Identifiant et mot de passe",
    accountTitle: "Identifiant et mot de passe",
    accountLead: "Modifiez votre identifiant de connexion et, si vous le souhaitez, votre mot de passe.",
    loginName: "Identifiant de connexion",
    newPasswordOptional: "Nouveau mot de passe (facultatif)",
    confirmPasswordOptional: "Confirmer le nouveau mot de passe",
    accountHint: "Laissez le mot de passe vide pour ne changer que l'identifiant.",
    accountSubmit: "Enregistrer",
    accountSubmitting: "Enregistrement…",
    accountSaved: "Identifiants modifiés.",
    securedBy: "Accès réservé à l'administrateur du magasin.",
    errors: {
      invalid_credentials: "Identifiant ou mot de passe incorrect.",
      invalid_current_password: "Le mot de passe actuel est incorrect.",
      password_too_short: "Le nouveau mot de passe doit contenir au moins 8 caractères.",
      password_mismatch: "Les deux mots de passe ne correspondent pas.",
      password_unchanged: "Le nouveau mot de passe est identique à l'actuel.",
      missing_password: "Saisissez votre mot de passe actuel.",
      missing_username: "Saisissez un identifiant.",
      username_too_short: "L'identifiant doit contenir au moins 3 caractères.",
      username_too_long: "L'identifiant ne doit pas dépasser 50 caractères.",
      invalid_username: "L'identifiant accepte lettres, chiffres, points, tirets et @ uniquement.",
      username_taken: "Cet identifiant est déjà utilisé.",
      nothing_changed: "Rien n'a changé : modifiez l'identifiant ou choisissez un nouveau mot de passe.",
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
    app: { products: "المنتجات والمخزون", sales: "الصندوق والمبيعات", finance: "المالية", launcher: "الرئيسية" },
    title: "تسجيل دخول المدير",
    username: "المعرّف",
    password: "كلمة المرور",
    passwordPlaceholder: "••••••••",
    submit: "تسجيل الدخول",
    submitting: "جارٍ تسجيل الدخول…",
    checking: "جارٍ التحقق من الجلسة…",
    logout: "تسجيل الخروج",
    passwordOpen: "تغيير كلمة المرور",
    passwordTitle: "تغيير كلمة المرور",
    passwordLead: "اختر كلمة مرور تعرفها أنت فقط (8 أحرف على الأقل).",
    currentPassword: "كلمة المرور الحالية",
    newPassword: "كلمة المرور الجديدة",
    confirmPassword: "تأكيد كلمة المرور الجديدة",
    passwordSubmit: "حفظ",
    passwordSubmitting: "جارٍ الحفظ…",
    passwordSaved: "تم تغيير كلمة المرور.",
    cancel: "إلغاء",
    accountOpen: "المعرّف وكلمة المرور",
    accountTitle: "المعرّف وكلمة المرور",
    accountLead: "غيّر معرّف الدخول، وكلمة المرور إذا أردت.",
    loginName: "معرّف الدخول",
    newPasswordOptional: "كلمة المرور الجديدة (اختياري)",
    confirmPasswordOptional: "تأكيد كلمة المرور الجديدة",
    accountHint: "اترك كلمة المرور فارغة لتغيير المعرّف فقط.",
    accountSubmit: "حفظ",
    accountSubmitting: "جارٍ الحفظ…",
    accountSaved: "تم تغيير بيانات الدخول.",
    securedBy: "الدخول مخصص لمدير المحل.",
    errors: {
      invalid_credentials: "المعرّف أو كلمة المرور غير صحيحة.",
      invalid_current_password: "كلمة المرور الحالية غير صحيحة.",
      password_too_short: "يجب أن تحتوي كلمة المرور الجديدة على 8 أحرف على الأقل.",
      password_mismatch: "كلمتا المرور غير متطابقتين.",
      password_unchanged: "كلمة المرور الجديدة هي نفس الحالية.",
      missing_password: "أدخل كلمة المرور الحالية.",
      missing_username: "أدخل المعرّف.",
      username_too_short: "يجب أن يحتوي المعرّف على 3 أحرف على الأقل.",
      username_too_long: "يجب ألا يتجاوز المعرّف 50 حرفاً.",
      invalid_username: "المعرّف يقبل الحروف والأرقام والنقطة والشرطة و@ فقط.",
      username_taken: "هذا المعرّف مستخدم بالفعل.",
      nothing_changed: "لم يتغير شيء: عدّل المعرّف أو اختر كلمة مرور جديدة.",
      account_disabled: "هذا الحساب معطّل.",
      too_many_attempts: "محاولات كثيرة. أعد المحاولة بعد بضع دقائق.",
      missing_credentials: "أدخل المعرّف وكلمة المرور.",
      network: "تعذّر الوصول إلى الخادم. تأكد من تشغيل الـ API.",
      generic: "تعذّر تسجيل الدخول حالياً.",
    },
  },
};

export const authLang = (): Lang =>
  typeof document !== "undefined" && document.documentElement.lang === "ar" ? "ar" : "fr";

type SessionUser = { id?: number; username?: string; name?: string; role?: string } | null;

type AuthContextValue = {
  user: SessionUser;
  logout: () => Promise<void>;
  updateUser: (user: SessionUser) => void;
};

const AuthContext = createContext<AuthContextValue>({
  user: null,
  logout: async () => {},
  updateUser: () => {},
});

export const useAuth = () => useContext(AuthContext);

const postJson = async (path: string, body?: unknown) => {
  let response: Response;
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

const Cover = ({ app, lang }: { app: string; lang: Lang }) => {
  const t = COPY[lang];
  return (
    <div className="relative isolate flex min-h-[15rem] flex-col justify-between self-stretch overflow-hidden rounded-2xl bg-[#07294d] p-8 text-white/80 sm:p-10">
      <div aria-hidden className="pointer-events-none absolute inset-3 rounded-sm border border-white/10" />
      <div aria-hidden className="pointer-events-none absolute inset-[18px] rounded-sm border border-[#f76b03]/25" />
      <div aria-hidden className="pointer-events-none absolute inset-y-0 end-0 w-1.5 bg-[#f76b03]" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-60 [background-image:radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.10)_1px,transparent_0)] [background-size:22px_22px]"
      />
      <div className="relative flex items-center gap-2 text-[0.7rem] font-semibold uppercase tracking-[0.28em] text-[#f76b03]">
        <span className="h-px w-8 bg-[#f76b03]/60" />
        <span>{t.badge}</span>
      </div>
      <div className="relative mt-10 lg:mt-0">
        <p className="text-[0.7rem] font-semibold uppercase tracking-[0.32em] text-white/50">{t.app[app]}</p>
        <h1 className="mt-2 text-5xl font-extrabold leading-[0.95] text-white [text-shadow:0_1px_0_rgba(0,0,0,0.45)] sm:text-6xl">
          SOHOFI <span className="text-[#f76b03]">BRICO</span>
        </h1>
        <ul className="mt-6 flex flex-wrap gap-2 text-[0.7rem] font-semibold">
          {t.modules.map((label) => (
            <li key={label} className="rounded-full bg-white/10 px-3 py-1 text-white/80 ring-1 ring-inset ring-white/15">
              {label}
            </li>
          ))}
        </ul>
      </div>
      <p className="relative mt-10 flex items-center gap-2 text-xs text-white/50 lg:mt-0">
        <ShieldCheck className="size-4 text-[#f76b03]" />
        {t.securedBy}
      </p>
    </div>
  );
};

const LoginForm = ({ onSuccess }: { onSuccess: (user: SessionUser) => void }) => {
  const t = COPY[authLang()];
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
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
    "w-full rounded-lg border border-input bg-background py-2.5 pe-3 ps-9 text-sm font-medium outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";

  return (
    <form
      onSubmit={submit}
      noValidate
      dir={t.dir}
      className="relative w-full rounded-2xl border border-border bg-background p-7 text-foreground shadow-[0_30px_70px_-30px_rgba(3,20,42,0.8)] sm:p-8"
    >
      <img
        src="/sohofibrico_icon.webp"
        alt="SOHOFI BRICO"
        width={56}
        height={56}
        className="size-14 rounded-2xl bg-white shadow-sm ring-1 ring-black/5"
      />
      <div className="mt-5 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.22em] text-primary">
        <Lock className="size-4" />
        {t.title}
      </div>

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
          className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <button
        type="submit"
        disabled={busy}
        className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-bold text-primary-foreground shadow-sm transition hover:brightness-110 disabled:opacity-60"
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />}
        {busy ? t.submitting : t.submit}
      </button>
    </form>
  );
};

export default function AuthGate({ app = "products", children }: { app?: string; children: ReactNode }) {
  // Optimistic start: a cached session renders the app immediately (no login flash on app switch);
  // the cookie is re-checked in the background right after.
  const [state, setState] = useState<{ status: "checking" | "in" | "out"; user: SessionUser }>(() => {
    const hint = readSessionHint();
    return hint ? { status: "in", user: hint.user } : { status: "checking", user: null };
  });

  const check = useCallback(async () => {
    try {
      const response = await fetch(`${AUTH_BASE}/me`, { cache: "no-store" });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.authenticated) {
        writeSessionHint(data.user);
        setState({ status: "in", user: data.user });
        return;
      }
      writeSessionHint(null);
      setState({ status: "out", user: null });
      return;
    } catch {
      // API unreachable: keep an already-rendered session (the pages show their own API errors),
      // otherwise the login form below explains the failure.
      setState((prev) => (prev.status === "in" ? prev : { status: "out", user: null }));
    }
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  const logout = useCallback(async () => {
    try {
      await postJson("/logout");
    } catch {
      // HttpOnly cookie: the server clears it, ignore a network blip
    }
    writeSessionHint(null);
    setState({ status: "out", user: null });
  }, []);

  if (state.status === "in") {
    return (
      <AuthContext.Provider
        value={{
          user: state.user,
          logout,
          // "Identifiant et mot de passe" dialog: keep the session name in sync after a rename
          updateUser: (user) => {
            writeSessionHint(user);
            setState((prev) => ({ ...prev, user }));
          },
        }}
      >
        {children}
      </AuthContext.Provider>
    );
  }

  const lang = authLang();
  const t = COPY[lang];

  // Session check: branded loader only — never the login screen (it must not flash for an
  // authenticated admin while /api/auth/me is on the wire).
  if (state.status === "checking") {
    return (
      <div dir={t.dir} className="flex min-h-screen items-center justify-center bg-[#061f3a] px-6">
        <div className="w-full max-w-md">
          <LogoLoader width={320} label={t.checking} onDark />
        </div>
      </div>
    );
  }

  return (
    <div dir={t.dir} className="min-h-screen bg-[#061f3a] px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto grid min-h-[calc(100vh-3rem)] w-full max-w-5xl content-center gap-6 lg:grid-cols-[1.1fr_minmax(0,25rem)]">
        <Cover app={app} lang={lang} />
        <LoginForm
          onSuccess={(user) => {
            writeSessionHint(user);
            setState({ status: "in", user });
          }}
        />
      </div>
    </div>
  );
}

/** Logout button for the header (icon only). */
export const LogoutButton = ({ className }: { className?: string }) => {
  const { logout } = useAuth();
  const t = COPY[authLang()];
  return (
    <button
      type="button"
      onClick={logout}
      title={t.logout}
      aria-label={t.logout}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-md text-foreground/75 transition-colors hover:bg-secondary/80 hover:text-foreground [&_svg]:size-4",
        className,
      )}
    >
      <LogOut />
    </button>
  );
};

// ==================== "Mot de passe" (change the password of the logged-in admin) ====================

const passwordField =
  "w-full rounded-lg border border-input bg-background py-2.5 pe-3 ps-9 text-sm font-medium outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";

type PasswordFormKey = "current" | "next" | "confirm";

/** Modal form: current password + new password + confirmation (POST /api/auth/password). */
export const PasswordDialog = ({ onClose }: { onClose: () => void }) => {
  const t = COPY[authLang()];
  const [form, setForm] = useState<Record<PasswordFormKey, string>>({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const setField = (key: PasswordFormKey, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setError("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || saved) return;
    if (!form.current || !form.next) {
      setError(t.errors.missing_credentials);
      return;
    }
    if (form.next.length < 8) {
      setError(t.errors.password_too_short);
      return;
    }
    if (form.next !== form.confirm) {
      setError(t.errors.password_mismatch);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { response, data } = await postJson("/password", {
        currentPassword: form.current,
        newPassword: form.next,
      });
      if (response.ok && data?.success) {
        setSaved(true);
        window.setTimeout(onClose, 1400);
        return;
      }
      setError(t.errors[data?.error] || t.errors.generic);
    } catch {
      setError(t.errors.network);
    }
    setBusy(false);
  };

  const field = (key: PasswordFormKey, label: string, autoComplete: string, autoFocus: boolean) => (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span className="relative block">
        <Lock className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted-foreground" />
        <input
          type="password"
          name={key}
          value={form[key]}
          onChange={(e) => setField(key, e.target.value)}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          dir="ltr"
          className={passwordField}
        />
      </span>
    </label>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-dialog-title"
    >
      <button
        type="button"
        aria-label={t.cancel}
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[#061f3a]/75 backdrop-blur-[3px]"
      />
      <form
        onSubmit={submit}
        noValidate
        dir={t.dir}
        className="relative w-full max-w-sm rounded-2xl border border-border bg-background p-7 text-foreground shadow-[0_30px_70px_-30px_rgba(3,20,42,0.85)]"
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
            <KeyRound className="size-5" />
          </span>
          <div className="min-w-0">
            <h2
              id="password-dialog-title"
              className="text-xs font-bold uppercase tracking-[0.2em] text-primary"
            >
              {t.passwordTitle}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{t.passwordLead}</p>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          {field("current", t.currentPassword, "current-password", true)}
          {field("next", t.newPassword, "new-password", false)}
          {field("confirm", t.confirmPassword, "new-password", false)}
        </div>

        {error ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {saved ? (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <span>{t.passwordSaved}</span>
          </div>
        ) : null}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded-lg border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground/80 transition hover:bg-secondary/70"
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            disabled={busy || saved}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-sm transition hover:brightness-110 disabled:opacity-60"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
            {busy ? t.passwordSubmitting : t.passwordSubmit}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
};

/** "Mot de passe" button of the header (icon only): opens the password dialog. */
export const PasswordButton = ({ className }: { className?: string }) => {
  const t = COPY[authLang()];
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t.passwordOpen}
        aria-label={t.passwordOpen}
        className={cn(
          "inline-flex size-8 items-center justify-center rounded-md text-foreground/75 transition-colors hover:bg-secondary/80 hover:text-foreground [&_svg]:size-4",
          className,
        )}
      >
        <KeyRound />
      </button>
      {open ? <PasswordDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
};

// ==================== "Identifiant et mot de passe" (login name + password of the admin) ====================

type AccountFormKey = "username" | "current" | "next" | "confirm";

/** Modal form: login name + current password + optional new password (POST /api/auth/credentials). */
export const AccountDialog = ({ onClose }: { onClose: () => void }) => {
  const t = COPY[authLang()];
  const { user, updateUser } = useAuth();
  const [form, setForm] = useState<Record<AccountFormKey, string>>({
    username: user?.username || "",
    current: "",
    next: "",
    confirm: "",
  });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const setField = (key: AccountFormKey, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setError("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || saved) return;
    const username = form.username.trim();
    if (!username) {
      setError(t.errors.missing_username);
      return;
    }
    if (username.length < 3) {
      setError(t.errors.username_too_short);
      return;
    }
    if (!/^[A-Za-z0-9._@-]+$/.test(username)) {
      setError(t.errors.invalid_username);
      return;
    }
    if (!form.current) {
      setError(t.errors.missing_password);
      return;
    }
    if (form.next) {
      if (form.next.length < 8) {
        setError(t.errors.password_too_short);
        return;
      }
      if (form.next === form.current) {
        setError(t.errors.password_unchanged);
        return;
      }
      if (form.next !== form.confirm) {
        setError(t.errors.password_mismatch);
        return;
      }
    }
    if (username === (user?.username || "") && !form.next) {
      setError(t.errors.nothing_changed);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { response, data } = await postJson("/credentials", {
        currentPassword: form.current,
        username,
        newPassword: form.next || undefined,
      });
      if (response.ok && data?.success) {
        if (data.user) updateUser(data.user);
        setSaved(true);
        window.setTimeout(onClose, 1400);
        return;
      }
      setError(t.errors[data?.error] || t.errors.generic);
    } catch {
      setError(t.errors.network);
    }
    setBusy(false);
  };

  const field = (
    key: AccountFormKey,
    label: string,
    autoComplete: string,
    autoFocus: boolean,
    isName: boolean,
  ) => (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span className="relative block">
        {isName ? (
          <UserRound className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted-foreground" />
        ) : (
          <Lock className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted-foreground" />
        )}
        <input
          type={isName ? "text" : "password"}
          name={key}
          value={form[key]}
          onChange={(e) => setField(key, e.target.value)}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          autoFocus={autoFocus}
          dir="ltr"
          className={passwordField}
        />
      </span>
    </label>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-dialog-title"
    >
      <button
        type="button"
        aria-label={t.cancel}
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[#061f3a]/75 backdrop-blur-[3px]"
      />
      <form
        onSubmit={submit}
        noValidate
        dir={t.dir}
        className="relative w-full max-w-md rounded-2xl border border-border bg-background p-7 text-foreground shadow-[0_30px_70px_-30px_rgba(3,20,42,0.85)]"
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
            <UserRound className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 id="account-dialog-title" className="text-xs font-bold uppercase tracking-[0.2em] text-primary">
              {t.accountTitle}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{t.accountLead}</p>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          {field("username", t.loginName, "username", true, true)}
          {field("current", t.currentPassword, "current-password", false, false)}
          {field("next", t.newPasswordOptional, "new-password", false, false)}
          {field("confirm", t.confirmPasswordOptional, "new-password", false, false)}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{t.accountHint}</p>

        {error ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {saved ? (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <span>{t.accountSaved}</span>
          </div>
        ) : null}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded-lg border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground/80 transition hover:bg-secondary/70"
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            disabled={busy || saved}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-sm transition hover:brightness-110 disabled:opacity-60"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <UserRound className="size-4" />}
            {busy ? t.accountSubmitting : t.accountSubmit}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
};

/** "Identifiant et mot de passe" button of the header (icon only): opens the account dialog. */
export const AccountButton = ({ className }: { className?: string }) => {
  const t = COPY[authLang()];
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t.accountOpen}
        aria-label={t.accountOpen}
        className={cn(
          "inline-flex size-8 items-center justify-center rounded-md text-foreground/75 transition-colors hover:bg-secondary/80 hover:text-foreground [&_svg]:size-4",
          className,
        )}
      >
        <UserRound />
      </button>
      {open ? <AccountDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
};
