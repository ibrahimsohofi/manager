# New features — Admin session & credentials

What changed in the suite's admin authentication (launcher, `products_manager`, `sales_manager`,
`finance_manager`) on top of the original release.

---

## 1. Update the login name / password from the login screen

Useful when you are **not signed in yet** (lost or forgotten password, or you want to change the
`admin` login name right from the first screen).

- The launcher's login screen now has a link under **Se connecter**:
  **« Modifier l'identifiant ou le mot de passe »**.
  It can also be opened directly with `/#credentials` or `/?mode=credentials`.
- The form asks for the **current** credentials (`Identifiant actuel` + `Mot de passe actuel`) and
  the new login name and/or new password (with confirmation). On success the account is updated,
  the session cookie is re-issued, and you are signed in immediately.
- Rules: login name 3–50 chars (`A-Z a-z 0-9 . _ @ -`), password 8 characters minimum, new password
  must differ from the current one, and "nothing changed" is rejected.
- Works in French and Arabic (RTL), with show/hide password toggles.

**API**: `POST /api/auth/credentials` now accepts two modes:

| Mode | Body | Caller |
| --- | --- | --- |
| Signed in (existing) | `{ currentPassword, username?, newPassword? }` + session cookie | header dialogs |
| From the login screen | `{ currentUsername, currentPassword, username?, newPassword? }` | launcher login gate |

Errors: `401 invalid_credentials` / `invalid_current_password`, `409 username_taken`,
`400 password_too_short` / `password_unchanged` / `nothing_changed` / `invalid_username`,
`429 too_many_attempts` (same 10-per-IP/10-min brake as login).

---

## 2. No more login flash when switching apps

Previously, opening any app always started on a "Vérification de la session…" card that looked like
the login page, then continued — so an authenticated admin saw the login screen on every switch.

Now the four pages share a lightweight **session hint**:

- A `localStorage` cache `sohofi.session.v1` = `{ user, exp }` (7 days), written on login, on
  credentials update, and cleared on logout or when the API rejects the session.
- When a valid hint is present, the app (and the launcher) **renders immediately** with the
  account name/session; the HttpOnly `sohofi_session` cookie is still the only proof of the session
  and is **re-validated in the background** with `GET /api/auth/me`. A rejected cookie drops the
  UI back to the login screen (the hint is cleared).
- When there is no hint yet (very first visit, or a signed-out visitor), the waiting state is no
  longer the login cover: it is a full-screen navy page with the **animated SOHOFI BRICO logo**
  (`LogoLoader`) and the « Vérification de la session… » label.
- API unreachable while a hint is active: the app stays rendered (its own screens show the API
  errors) instead of kicking the admin out.

Files: `launcher/src/auth.js` + `launcher/src/main.js`, `products_manager/src/components/AuthGate.tsx`,
`sales_manager/src/components/AuthGate.jsx`, `finance_manager/src/components/AuthGate.jsx`.

---

## 3. Session cookie works inside HTTPS iframes

- `Set-Cookie` for `sohofi_session` now uses `SameSite=None; Secure` when the request is HTTPS
  (detected from `req.secure` or `X-Forwarded-Proto: https`), and keeps `SameSite=Lax` on plain
  HTTP over the shop LAN. In the hosted preview (an HTTPS iframe), the browser no longer drops the
  cookie.
- The preview gateway (`scripts/preview-gateway.mjs`) sets the `same_preview_app` switcher cookie
  the same way on HTTPS, so the chosen app (`Accueil / Produits / Ventes / Finances`) is kept across
  reloads.

---

## 4. Session token format (reminder)

`sohofi_session` is already a signed token — no server-side session store:

```
base64url(JSON payload) . base64url(HMAC-SHA256(payload, AUTH_SECRET))
payload: { sub: user.id, username, role, exp: now + 7 days }
```

It is delivered as `HttpOnly; Path=/; Max-Age=604800` (plus `Secure` and `SameSite=None` on
HTTPS). JavaScript never reads it, which is why the UI keeps the separate, non-authoritative
`sohofi.session.v1` hint for instant rendering.

---

## 5. Password hashing reference

Passwords are stored in `bricojamal.users.password_hash` as:

```
scrypt$<saltHex(16 bytes)>$<keyHex(64 bytes)>
```

Parameters: `crypto.scrypt`, `N=16384`, `r=8`, `p=1`, key length 64, password normalised with
NFKC, per-account random salt, constant-time comparison (`timingSafeEqual`). Reset from a terminal
with `bun scripts/set-admin-password.mjs` (same format).
