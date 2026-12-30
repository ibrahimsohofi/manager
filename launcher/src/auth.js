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

// Client-side session hint. The HttpOnly `sohofi_session` cookie stays the only proof of the
// session (JS can never read it); this cache only lets the launcher open straight away for an
// authenticated admin instead of flashing the login screen. It is re-validated in the background
// with GET /api/auth/me and cleared on logout or when the API rejects the session.
const SESSION_HINT_KEY = "sohofi.session.v1";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const state = { user: null };

/** Cached admin session, or null when absent / expired. Never a proof: only a UI shortcut. */
export function readSessionHint() {
  try {
    const raw = localStorage.getItem(SESSION_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.user || typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
      localStorage.removeItem(SESSION_HINT_KEY);
      return null;
    }
    return { user: parsed.user, exp: parsed.exp };
  } catch {
    return null;
  }
}

function writeSessionHint(user) {
  try {
    if (!user) localStorage.removeItem(SESSION_HINT_KEY);
    else localStorage.setItem(SESSION_HINT_KEY, JSON.stringify({ user, exp: Date.now() + SESSION_TTL_MS }));
  } catch {
    // private mode / quota: the cookie alone still gates the launcher
  }
}

/** Optimistic boot: reuse the cached admin right away so the login screen never flashes. */
export function primeSession() {
  const hint = readSessionHint();
  if (!hint) return null;
  state.user = hint.user;
  return hint.user;
}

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
      writeSessionHint(data.user);
      return data.user;
    }
  } catch {
    // API not started yet: the login form will explain it
  }
  state.user = null;
  writeSessionHint(null);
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
  writeSessionHint(null);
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
        <ul class="auth-modules">
          ${t.modules.map((label) => `<li>${label}</li>`).join("")}
        </ul>
      </div>
      <p class="auth-secured">${t.securedBy}</p>
    </div>

    <div class="auth-panel">
      <form class="auth-card" data-view="login" novalidate>
        <img class="auth-logo" src="/sohofibrico_icon.webp" alt="SOHOFI BRICO" width="64" height="64" />
        <p class="auth-card-title"><span class="auth-dot"></span>${t.title}</p>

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

        <button type="button" class="auth-switch-link" data-switch="credentials">${t.gateUpdateLink}</button>
      </form>

      <form class="auth-card auth-card-update" data-view="credentials" novalidate hidden>
        <img class="auth-logo" src="/sohofibrico_icon.webp" alt="SOHOFI BRICO" width="56" height="56" />
        <p class="auth-card-title"><span class="auth-dot"></span>${t.gateUpdateTitle}</p>
        <p class="auth-card-lead">${t.gateUpdateLead}</p>

        <label class="auth-field">
          <span class="auth-label">${t.currentUsername}</span>
          <input class="auth-input" name="currentUsername" autocomplete="username" autocapitalize="none" spellcheck="false" dir="ltr" placeholder="admin" />
        </label>
        <label class="auth-field">
          <span class="auth-label">${t.currentPassword}</span>
          <span class="auth-pass">
            <input class="auth-input" name="currentPassword" type="password" autocomplete="current-password" dir="ltr" placeholder="••••••••" />
            <button type="button" class="auth-eye" data-eye-target="currentPassword" aria-label="${t.showPassword}" aria-pressed="false">${t.showPassword}</button>
          </span>
        </label>
        <label class="auth-field">
          <span class="auth-label">${t.newUsernameOptional}</span>
          <input class="auth-input" name="newUsername" autocomplete="off" autocapitalize="none" spellcheck="false" dir="ltr" placeholder="admin" />
        </label>
        <label class="auth-field">
          <span class="auth-label">${t.newPasswordOptional}</span>
          <span class="auth-pass">
            <input class="auth-input" name="newPassword" type="password" autocomplete="new-password" dir="ltr" placeholder="••••••••" />
            <button type="button" class="auth-eye" data-eye-target="newPassword" aria-label="${t.showPassword}" aria-pressed="false">${t.showPassword}</button>
          </span>
        </label>
        <label class="auth-field">
          <span class="auth-label">${t.confirmPasswordOptional}</span>
          <input class="auth-input" name="confirmPassword" type="password" autocomplete="new-password" dir="ltr" placeholder="••••••••" />
        </label>
        <p class="password-hint">${t.gateUpdateHint}</p>

        <p class="auth-error" role="alert" hidden></p>
        <p class="auth-ok" role="status" hidden></p>

        <button type="submit" class="auth-submit">
          <span class="auth-submit-label">${t.gateUpdateSubmit}</span>
        </button>

        <button type="button" class="auth-switch-link" data-switch="login">${t.gateBackToLogin}</button>
      </form>
    </div>
  `;

  document.body.appendChild(host);
  document.body.classList.add("auth-locked");

  const loginForm = host.querySelector('form[data-view="login"]');
  const updateForm = host.querySelector('form[data-view="credentials"]');
  const usernameInput = loginForm.querySelector('input[name="username"]');
  const passwordInput = loginForm.querySelector('input[name="password"]');
  const errorEl = loginForm.querySelector(".auth-error");
  const submit = loginForm.querySelector(".auth-submit");
  const submitLabel = loginForm.querySelector(".auth-submit-label");
  const eye = loginForm.querySelector("[data-eye]");

  const curUserInput = updateForm.querySelector('input[name="currentUsername"]');
  const curPassInput = updateForm.querySelector('input[name="currentPassword"]');
  const newUserInput = updateForm.querySelector('input[name="newUsername"]');
  const newPassInput = updateForm.querySelector('input[name="newPassword"]');
  const confirmPassInput = updateForm.querySelector('input[name="confirmPassword"]');
  const updErrorEl = updateForm.querySelector(".auth-error");
  const updOkEl = updateForm.querySelector(".auth-ok");
  const updSubmit = updateForm.querySelector(".auth-submit");
  const updSubmitLabel = updateForm.querySelector(".auth-submit-label");

  const setView = (view) => {
    const isUpdate = view === "credentials";
    loginForm.hidden = isUpdate;
    updateForm.hidden = !isUpdate;
    if (isUpdate) {
      if (!curUserInput.value && usernameInput.value.trim()) {
        curUserInput.value = usernameInput.value.trim();
      }
      updErrorEl.hidden = true;
      updOkEl.hidden = true;
      window.setTimeout(() => curUserInput.focus(), 40);
    } else {
      errorEl.hidden = true;
      window.setTimeout(() => usernameInput.focus(), 40);
    }
  };

  for (const btn of host.querySelectorAll("[data-switch]")) {
    btn.addEventListener("click", () => setView(btn.dataset.switch));
  }

  const showError = (message) => {
    errorEl.textContent = message;
    errorEl.hidden = !message;
  };

  const showUpdateError = (message) => {
    updErrorEl.textContent = message;
    updErrorEl.hidden = !message;
    updOkEl.hidden = true;
  };

  eye.addEventListener("click", () => {
    const shown = passwordInput.type === "text";
    passwordInput.type = shown ? "password" : "text";
    eye.textContent = shown ? t.showPassword : t.hidePassword;
    eye.setAttribute("aria-pressed", String(!shown));
  });

  for (const toggleBtn of updateForm.querySelectorAll("[data-eye-target]")) {
    toggleBtn.addEventListener("click", () => {
      const input = updateForm.querySelector(`input[name="${toggleBtn.dataset.eyeTarget}"]`);
      if (!input) return;
      const shown = input.type === "text";
      input.type = shown ? "password" : "text";
      toggleBtn.textContent = shown ? t.showPassword : t.hidePassword;
      toggleBtn.setAttribute("aria-pressed", String(!shown));
    });
  }

  loginForm.addEventListener("submit", async (event) => {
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
        writeSessionHint(data.user);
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

  updateForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (updSubmit.disabled) return;
    const currentUsername = curUserInput.value.trim();
    const currentPassword = curPassInput.value;
    const newUsername = newUserInput.value.trim();
    const newPassword = newPassInput.value;
    if (!currentUsername || !currentPassword) {
      showUpdateError(t.errors.missing_credentials);
      return;
    }
    if (newUsername) {
      if (newUsername.length < 3) {
        showUpdateError(t.errors.username_too_short);
        return;
      }
      if (!/^[A-Za-z0-9._@-]+$/.test(newUsername)) {
        showUpdateError(t.errors.invalid_username);
        return;
      }
    }
    if (newPassword) {
      if (newPassword.length < 8) {
        showUpdateError(t.errors.password_too_short);
        return;
      }
      if (newPassword === currentPassword) {
        showUpdateError(t.errors.password_unchanged);
        return;
      }
      if (newPassword !== confirmPassInput.value) {
        showUpdateError(t.errors.password_mismatch);
        return;
      }
    }
    if ((!newUsername || newUsername === currentUsername) && !newPassword) {
      showUpdateError(t.errors.nothing_changed);
      return;
    }
    updSubmit.disabled = true;
    updSubmit.classList.add("is-busy");
    updSubmitLabel.textContent = t.accountSubmitting;
    showUpdateError("");
    try {
      const response = await fetch(`${AUTH_BASE}/credentials`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentUsername,
          currentPassword,
          username: newUsername || undefined,
          newPassword: newPassword || undefined,
        }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.success && data?.user) {
        updOkEl.textContent = t.accountSaved;
        updOkEl.hidden = false;
        state.user = data.user;
        window.setTimeout(() => {
          host.remove();
          document.body.classList.remove("auth-locked");
          onAuthenticated(data.user);
        }, 700);
        return;
      }
      showUpdateError(t.errors[data?.error] || t.errors.generic);
    } catch {
      showUpdateError(t.errors.network);
    }
    updSubmit.disabled = false;
    updSubmit.classList.remove("is-busy");
    updSubmitLabel.textContent = t.gateUpdateSubmit;
  });

  const wantsCredentials =
    window.location.hash === "#credentials" ||
    new URLSearchParams(window.location.search).get("mode") === "credentials";
  setView(wantsCredentials ? "credentials" : "login");
}

/**
 * "Mot de passe" dialog: changes the password of the logged-in admin (POST /api/auth/password).
 * Opened from the top bar next to "Déconnexion". Nothing is shown when the session is gone.
 */
export function openPasswordDialog() {
  if (!state.user) return;
  const lang = readLang();
  const t = MESSAGES[lang].auth;
  const dir = lang === "ar" ? "rtl" : "ltr";

  const host = document.createElement("div");
  host.className = "password-modal";
  host.dir = dir;
  host.lang = lang;
  host.innerHTML = `
    <div class="password-backdrop" data-close></div>
    <form class="auth-card password-card" novalidate>
      <p class="auth-card-title"><span class="auth-dot"></span>${t.passwordTitle}</p>
      <p class="auth-card-lead">${t.passwordLead}</p>

      <label class="auth-field">
        <span class="auth-label">${t.currentPassword}</span>
        <input class="auth-input" name="current" type="password" autocomplete="current-password" dir="ltr" />
      </label>
      <label class="auth-field">
        <span class="auth-label">${t.newPassword}</span>
        <input class="auth-input" name="next" type="password" autocomplete="new-password" dir="ltr" />
      </label>
      <label class="auth-field">
        <span class="auth-label">${t.confirmPassword}</span>
        <input class="auth-input" name="confirm" type="password" autocomplete="new-password" dir="ltr" />
      </label>

      <p class="auth-error" role="alert" hidden></p>
      <p class="auth-ok" role="status" hidden></p>

      <div class="password-actions">
        <button type="button" class="password-cancel" data-close>${t.cancel}</button>
        <button type="submit" class="auth-submit password-submit">${t.passwordSubmit}</button>
      </div>
    </form>
  `;
  document.body.appendChild(host);

  const form = host.querySelector(".password-card");
  const currentInput = form.querySelector('input[name="current"]');
  const nextInput = form.querySelector('input[name="next"]');
  const confirmInput = form.querySelector('input[name="confirm"]');
  const errorEl = form.querySelector(".auth-error");
  const okEl = form.querySelector(".auth-ok");
  const submit = form.querySelector(".password-submit");

  const close = () => {
    document.removeEventListener("keydown", onKey);
    host.remove();
  };
  const onKey = (event) => {
    if (event.key === "Escape") close();
  };
  for (const el of host.querySelectorAll("[data-close]")) el.addEventListener("click", close);
  document.addEventListener("keydown", onKey);

  const showError = (message) => {
    errorEl.textContent = message;
    errorEl.hidden = !message;
    okEl.hidden = true;
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const currentPassword = currentInput.value;
    const newPassword = nextInput.value;
    if (!currentPassword || !newPassword) {
      showError(t.errors.missing_credentials);
      return;
    }
    if (newPassword.length < 8) {
      showError(t.errors.password_too_short);
      return;
    }
    if (newPassword !== confirmInput.value) {
      showError(t.errors.password_mismatch);
      return;
    }
    submit.disabled = true;
    submit.textContent = t.passwordSubmitting;
    showError("");
    try {
      const response = await fetch(`${AUTH_BASE}/password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.success) {
        okEl.textContent = t.passwordSaved;
        okEl.hidden = false;
        currentInput.value = "";
        nextInput.value = "";
        confirmInput.value = "";
        submit.textContent = t.passwordSubmit;
        window.setTimeout(close, 1400);
        return;
      }
      showError(t.errors[data?.error] || t.errors.generic);
    } catch {
      showError(t.errors.network);
    }
    submit.disabled = false;
    submit.textContent = t.passwordSubmit;
  });

  window.setTimeout(() => currentInput.focus(), 60);
}

/**
 * "Identifiant et mot de passe" dialog: changes the login name of the logged-in admin and, if
 * wanted, the password too (POST /api/auth/credentials). Opened from the top bar next to
 * "Mot de passe".
 */
export function openAccountDialog() {
  if (!state.user) return;
  const lang = readLang();
  const t = MESSAGES[lang].auth;
  const dir = lang === "ar" ? "rtl" : "ltr";

  const host = document.createElement("div");
  host.className = "password-modal";
  host.dir = dir;
  host.lang = lang;
  host.innerHTML = `
    <div class="password-backdrop" data-close></div>
    <form class="auth-card password-card account-card" novalidate>
      <p class="auth-card-title"><span class="auth-dot"></span>${t.accountTitle}</p>
      <p class="auth-card-lead">${t.accountLead}</p>

      <label class="auth-field">
        <span class="auth-label">${t.loginName}</span>
        <input class="auth-input" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" dir="ltr" />
      </label>
      <label class="auth-field">
        <span class="auth-label">${t.currentPassword}</span>
        <input class="auth-input" name="current" type="password" autocomplete="current-password" dir="ltr" />
      </label>
      <label class="auth-field">
        <span class="auth-label">${t.newPasswordOptional}</span>
        <input class="auth-input" name="next" type="password" autocomplete="new-password" dir="ltr" />
      </label>
      <label class="auth-field">
        <span class="auth-label">${t.confirmPasswordOptional}</span>
        <input class="auth-input" name="confirm" type="password" autocomplete="new-password" dir="ltr" />
      </label>
      <p class="password-hint">${t.accountHint}</p>

      <p class="auth-error" role="alert" hidden></p>
      <p class="auth-ok" role="status" hidden></p>

      <div class="password-actions">
        <button type="button" class="password-cancel" data-close>${t.cancel}</button>
        <button type="submit" class="auth-submit password-submit">${t.accountSubmit}</button>
      </div>
    </form>
  `;
  document.body.appendChild(host);

  const form = host.querySelector(".account-card");
  const usernameInput = form.querySelector('input[name="username"]');
  const currentInput = form.querySelector('input[name="current"]');
  const nextInput = form.querySelector('input[name="next"]');
  const confirmInput = form.querySelector('input[name="confirm"]');
  const errorEl = form.querySelector(".auth-error");
  const okEl = form.querySelector(".auth-ok");
  const submit = form.querySelector(".password-submit");

  const close = () => {
    document.removeEventListener("keydown", onKey);
    host.remove();
  };
  const onKey = (event) => {
    if (event.key === "Escape") close();
  };
  for (const el of host.querySelectorAll("[data-close]")) el.addEventListener("click", close);
  document.addEventListener("keydown", onKey);

  const showError = (message) => {
    errorEl.textContent = message;
    errorEl.hidden = !message;
    okEl.hidden = true;
  };

  usernameInput.value = state.user.username || "";
  const before = usernameInput.value;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const username = usernameInput.value.trim();
    const currentPassword = currentInput.value;
    const newPassword = nextInput.value;
    if (!username) {
      showError(t.errors.missing_username);
      return;
    }
    if (username.length < 3) {
      showError(t.errors.username_too_short);
      return;
    }
    if (!/^[A-Za-z0-9._@-]+$/.test(username)) {
      showError(t.errors.invalid_username);
      return;
    }
    if (!currentPassword) {
      showError(t.errors.missing_password);
      return;
    }
    if (newPassword) {
      if (newPassword.length < 8) {
        showError(t.errors.password_too_short);
        return;
      }
      if (newPassword === currentPassword) {
        showError(t.errors.password_unchanged);
        return;
      }
      if (newPassword !== confirmInput.value) {
        showError(t.errors.password_mismatch);
        return;
      }
    }
    if (username === before && !newPassword) {
      showError(t.errors.nothing_changed);
      return;
    }
    submit.disabled = true;
    submit.textContent = t.accountSubmitting;
    showError("");
    try {
      const response = await fetch(`${AUTH_BASE}/credentials`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, username, newPassword: newPassword || undefined }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.success) {
        state.user = { ...state.user, ...(data.user || {}), username };
        writeSessionHint(state.user);
        // The top bar shows the login name: refresh it without reloading the launcher.
        const label = document.querySelector(".signout-user");
        if (label) {
          label.textContent = state.user.username || state.user.name || "";
          label.title = state.user.name && state.user.name !== state.user.username ? state.user.name : "";
        }
        okEl.textContent = t.accountSaved;
        okEl.hidden = false;
        currentInput.value = "";
        nextInput.value = "";
        confirmInput.value = "";
        submit.textContent = t.accountSubmit;
        window.setTimeout(close, 1400);
        return;
      }
      showError(t.errors[data?.error] || t.errors.generic);
    } catch {
      showError(t.errors.network);
    }
    submit.disabled = false;
    submit.textContent = t.accountSubmit;
  });

  window.setTimeout(() => currentInput.focus(), 60);
}
