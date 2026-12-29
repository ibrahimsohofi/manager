// Admin gate of the launcher.
//
// The launcher opens before any app: it asks `GET /api/auth/me` (Vite proxies /api to the products
// API, which mounts the shared auth routes — see shared/auth/index.cjs). Without a valid session
// cookie it shows the login screen instead of the three tags. The cookie (`sohofi_session`,
// HttpOnly) is the same one products_manager, sales_manager and finance_manager check, so once
// signed in here every app opens straight away — and every app shows its own login screen when
// opened without a session.
import { MESSAGES } from "./i18n.js";

const AUTH_BASE = "/api/auth";
const LANG_KEY = "launcher.lang";

const state = { user: null };

const readLang = () => {
  try {
    return localStorage.getItem(LANG_KEY) === "ar" ? "ar" : "fr";
  } catch {
    return "fr";
  }
};

/** Authenticated admin, or null (API down / no cookie / expired). */
export async function fetchSession() {
  try {
    const response = await fetch(`${AUTH_BASE}/me`, { cache: "no-store" });
    const data = await response.json().catch(() => null);
    if (response.ok && data?.authenticated && data.user) {
      state.user = data.user;
      return data.user;
    }
  } catch {
    // API not started yet: the login form will explain it
  }
  state.user = null;
  return null;
}

export const currentUser = () => state.user;

/** Clears the HttpOnly cookie server-side, then reloads on the gate. */
export async function logout() {
  try {
    await fetch(`${AUTH_BASE}/logout`, { method: "POST" });
  } catch {
    // ignore: the launcher reloads straight into the login screen
  }
  window.location.reload();
}

/**
 * Full-screen login screen (same navy cloth as the launcher). Calls `onAuthenticated(user)`.
 * @param {{onAuthenticated: (user: object) => void}} options
 */
export function mountAuthGate({ onAuthenticated }) {
  const lang = readLang();
  const t = MESSAGES[lang].auth;
  const dir = lang === "ar" ? "rtl" : "ltr";

  const host = document.createElement("div");
  host.className = "auth-gate";
  host.id = "auth-gate";
  host.dir = dir;
  host.lang = lang;
  host.innerHTML = `
    <div class="auth-cover" aria-hidden="true">
      <span class="auth-frame"></span>
      <span class="auth-rule"></span>
      <span class="auth-spine"></span>
      <p class="auth-badge"><span></span>${t.badge}</p>
      <div class="auth-brand">
        <p class="auth-kicker">${t.app}</p>
        <h1 class="auth-title">SOHOFI <em>BRICO</em></h1>
        <p class="auth-lead">${t.lead}</p>
        <ul class="auth-modules">
          ${t.modules.map((label) => `<li>${label}</li>`).join("")}
        </ul>
      </div>
      <p class="auth-secured">${t.securedBy}</p>
    </div>

    <div class="auth-panel">
      <form class="auth-card" novalidate>
        <p class="auth-card-title"><span class="auth-dot"></span>${t.title}</p>
        <p class="auth-card-lead">${t.lead}</p>

        <label class="auth-field">
          <span class="auth-label">${t.username}</span>
          <input class="auth-input" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" dir="ltr" placeholder="admin" />
        </label>
        <label class="auth-field">
          <span class="auth-label">${t.password}</span>
          <span class="auth-pass">
            <input class="auth-input" name="password" type="password" autocomplete="current-password" dir="ltr" placeholder="••••••••" />
            <button type="button" class="auth-eye" data-eye aria-label="${t.showPassword}" aria-pressed="false">${t.showPassword}</button>
          </span>
        </label>

        <p class="auth-error" role="alert" hidden></p>

        <button type="submit" class="auth-submit">
          <span class="auth-submit-label">${t.submit}</span>
        </button>
      </form>
    </div>
  `;

  document.body.appendChild(host);
  document.body.classList.add("auth-locked");

  const form = host.querySelector(".auth-card");
  const usernameInput = form.querySelector('input[name="username"]');
  const passwordInput = form.querySelector('input[name="password"]');
  const errorEl = form.querySelector(".auth-error");
  const submit = form.querySelector(".auth-submit");
  const submitLabel = form.querySelector(".auth-submit-label");
  const eye = form.querySelector("[data-eye]");

  const showError = (message) => {
    errorEl.textContent = message;
    errorEl.hidden = !message;
  };

  eye.addEventListener("click", () => {
    const shown = passwordInput.type === "text";
    passwordInput.type = shown ? "password" : "text";
    eye.textContent = shown ? t.showPassword : t.hidePassword;
    eye.setAttribute("aria-pressed", String(!shown));
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    if (!username || !password) {
      showError(t.errors.missing_credentials);
      return;
    }
    submit.disabled = true;
    submit.classList.add("is-busy");
    submitLabel.textContent = t.submitting;
    showError("");
    try {
      const response = await fetch(`${AUTH_BASE}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.user) {
        state.user = data.user;
        host.remove();
        document.body.classList.remove("auth-locked");
        onAuthenticated(data.user);
        return;
      }
      showError(t.errors[data?.error] || t.errors.generic);
    } catch {
      showError(t.errors.network);
    }
    submit.disabled = false;
    submit.classList.remove("is-busy");
    submitLabel.textContent = t.submit;
  });

  window.setTimeout(() => usernameInput.focus(), 60);
}
