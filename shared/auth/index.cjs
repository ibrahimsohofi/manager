// Shared admin authentication for the three SOHOFI BRICO APIs.
//
// One account store (the `users` table of the sales database, `bricojamal.users` by default) and one
// cookie (`sohofi_session`), signed with HMAC-SHA256. A cookie has no port, so the same session works
// from the launcher, products_manager, sales_manager and finance_manager on the same host (all apps
// and the launcher send `/api/auth/*` to their own Vite dev server, which proxies it to its API where
// this module is mounted).
//
// CommonJS on purpose: products_manager/backend is CommonJS (`require`), the other two APIs are ESM
// (`import auth from '../../shared/auth/index.cjs'`). No third-party dependency: hashes use scrypt
// from node:crypto and the database access is passed in (`query(sql, params)`), so each API keeps its
// own pool / connection settings.
//
// This file never reads process.env for the database: the caller decides which pool is used.
"use strict";

const crypto = require("node:crypto");

const COOKIE_NAME = "sohofi_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
// Same fallback everywhere so the three APIs accept each other's cookies on a fresh checkout.
// Set AUTH_SECRET in the environment to use a real secret on a shop machine.
const DEFAULT_SECRET = "sohofi-brico-lan-session-secret";
// First boot only: the account created when the users table has no admin yet.
const DEFAULT_USERNAME = "admin";
const DEFAULT_EMAIL = "admin@sohofi.local";
// No hard-coded password: on first boot the admin password comes from ADMIN_PASSWORD, or is
// generated at random and printed once in the API log (the owner then changes it from the
// launcher's "Mot de passe" dialog or with `bun scripts/set-admin-password.mjs`).
const MIN_PASSWORD_LENGTH = 8;
// Login name (username) rules for POST /api/auth/credentials.
const MIN_USERNAME_LENGTH = 3;
const MAX_USERNAME_LENGTH = 50;
const USERNAME_PATTERN = /^[A-Za-z0-9._@-]+$/;
const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/** Random password for the first boot (`ADMIN_PASSWORD` overrides it). */
const generatePassword = (length = 16) => {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) out += PASSWORD_ALPHABET[bytes[i] % PASSWORD_ALPHABET.length];
  return out;
};

const SCRYPT_PREFIX = "scrypt";
const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

/* ------------------------------------------------------------------ passwords -- */

const scryptAsync = (password, salt) =>
  new Promise((resolve, reject) => {
    crypto.scrypt(
      String(password).normalize("NFKC"),
      salt,
      SCRYPT_KEYLEN,
      SCRYPT_PARAMS,
      (error, key) => (error ? reject(error) : resolve(key))
    );
  });

/** `scrypt$<saltHex>$<keyHex>` (same layout for every account this module creates). */
const hashPassword = async (password) => {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(password, salt);
  return `${SCRYPT_PREFIX}$${salt.toString("hex")}$${key.toString("hex")}`;
};

/** Only scrypt hashes can be verified here (the seeded account). Unknown formats are rejected. */
const verifyPassword = async (password, stored) => {
  const parts = String(stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== SCRYPT_PREFIX) return false;
  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  if (!salt.length || expected.length !== SCRYPT_KEYLEN) return false;
  try {
    const key = await scryptAsync(password, salt);
    return crypto.timingSafeEqual(key, expected);
  } catch {
    return false;
  }
};

/* --------------------------------------------------------------------- tokens -- */

const b64url = (value) => Buffer.from(value).toString("base64url");

const sign = (payload, secret) => {
  const body = b64url(JSON.stringify(payload));
  const mac = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${mac}`;
};

const unsign = (token, secret) => {
  const [body, mac] = String(token || "").split(".");
  if (!body || !mac) return null;
  const expected = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload || typeof payload !== "object") return null;
    if (!payload.exp || Date.now() > Number(payload.exp)) return null;
    return payload;
  } catch {
    return null;
  }
};

const parseCookies = (header) => {
  const cookies = {};
  for (const part of String(header || "").split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      cookies[name] = part.slice(index + 1).trim();
    }
  }
  return cookies;
};

/* ----------------------------------------------------------------------- auth -- */

/**
 * @param {object} options
 * @param {(sql: string, params?: unknown[]) => Promise<any>} options.query
 *   Runs one statement on the caller's pool and resolves with mysql2's `[rows, fields]` shape
 *   (rows array for SELECT; a result object with insertId/affectedRows for INSERT/UPDATE/DELETE).
 * @param {string} [options.usersTable] - qualified table name, e.g. "bricojamal.users"
 * @param {string} [options.secret] - HMAC secret (AUTH_SECRET)
 * @param {() => void} [options.log] - logger (`console.log` style)
 */
const createAuth = ({ query, usersTable = "bricojamal.users", secret, log = () => {} } = {}) => {
  if (typeof query !== "function") throw new Error("createAuth needs a query(sql, params) function");
  if (!/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)?$/.test(usersTable)) {
    throw new Error(`Invalid users table "${usersTable}"`);
  }
  const hmacSecret = secret || DEFAULT_SECRET;
  const table = usersTable;

  const run = async (sql, params = []) => {
    const [rows] = await query(sql, params);
    return rows;
  };

  /**
   * Creates the users table when missing and seeds the admin account on first boot. Never throws.
   * The password is `options.password`, else ADMIN_PASSWORD, else a random one (returned once so
   * the caller can print it in its log).
   */
  const ensureAdmin = async ({ password } = {}) => {
    try {
      await run(`
        CREATE TABLE IF NOT EXISTS ${table} (
          id INT AUTO_INCREMENT PRIMARY KEY,
          username VARCHAR(100) NOT NULL,
          email VARCHAR(255) NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          first_name VARCHAR(100) NULL,
          last_name VARCHAR(100) NULL,
          role ENUM('admin','manager','employee') DEFAULT 'employee',
          is_active TINYINT(1) NOT NULL DEFAULT 1,
          last_login TIMESTAMP NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_users_username (username),
          UNIQUE KEY uq_users_email (email)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      const [row] = await run(`SELECT COUNT(*) AS n FROM ${table}`);
      if (Number(row?.n) > 0) return { created: false };
      const fromEnv = password || process.env.ADMIN_PASSWORD || "";
      const generated = fromEnv ? "" : generatePassword();
      const secretPassword = fromEnv || generated;
      const passwordHash = await hashPassword(secretPassword);
      await run(
        `INSERT INTO ${table} (username, email, password_hash, first_name, role, is_active)
         VALUES (?, ?, ?, ?, 'admin', 1)`,
        [DEFAULT_USERNAME, DEFAULT_EMAIL, passwordHash, "Administrateur"]
      );
      log(`🔐 Admin account created: username "${DEFAULT_USERNAME}" (users table ${table})`);
      if (generated) {
        log(`🔑 Generated admin password: ${generated}`);
        log("   Write it down, then change it: launcher → Mot de passe, or bun scripts/set-admin-password.mjs");
      }
      return { created: true, generatedPassword: generated || undefined };
    } catch (error) {
      log(`⚠️  Admin account check skipped: ${error.message}`);
      return { created: false, error };
    }
  };

  /** Reads the session payload from the request cookie. Returns null when absent / invalid / expired. */
  const getSession = (req) => {
    const token = parseCookies(req.headers?.cookie)[COOKIE_NAME];
    if (!token) return null;
    return unsign(token, hmacSecret);
  };

  const cookieHeader = (req, token, maxAge = SESSION_TTL_SECONDS) => {
    const isHttps =
      Boolean(req.secure) || String(req.headers?.["x-forwarded-proto"] || "").includes("https");
    const bits = [
      `${COOKIE_NAME}=${token}`,
      "Path=/",
      "HttpOnly",
      // HTTPS requests (e.g. embedded preview iframe or HTTPS scanner) use SameSite=None; Secure
      // so the session cookie is kept across iframe reloads; plain HTTP LAN keeps SameSite=Lax.
      isHttps ? "SameSite=None" : "SameSite=Lax",
      `Max-Age=${maxAge}`,
    ];
    if (isHttps) {
      bits.push("Secure");
    }
    return bits.join("; ");
  };

  const publicUser = (row) => ({
    id: row.id,
    username: row.username,
    name:
      row.full_name ||
      [row.first_name, row.last_name].filter(Boolean).join(" ").trim() ||
      row.username,
    role: row.role,
  });

  /* ---- simple brute-force brake: 10 failed attempts per IP per 10 minutes ---- */
  const attempts = new Map();
  const WINDOW_MS = 10 * 60 * 1000;
  const MAX_ATTEMPTS = 10;
  const clientIp = (req) => req.ip || req.socket?.remoteAddress || "unknown";
  const tooManyAttempts = (ip) => {
    const current = attempts.get(ip);
    if (!current) return false;
    if (Date.now() > current.resetAt) {
      attempts.delete(ip);
      return false;
    }
    return current.count >= MAX_ATTEMPTS;
  };
  const noteFailure = (ip) => {
    const current = attempts.get(ip);
    if (!current || Date.now() > current.resetAt) {
      attempts.set(ip, { count: 1, resetAt: Date.now() + WINDOW_MS });
    } else {
      current.count += 1;
    }
  };

  /* --------------------------------------------------------------- handlers -- */

  /** POST /api/auth/login  { username, password } */
  const login = async (req, res) => {
    const ip = clientIp(req);
    res.setHeader("Cache-Control", "no-store");
    if (tooManyAttempts(ip)) {
      return res.status(429).json({
        authenticated: false,
        error: "too_many_attempts",
        message: "Trop de tentatives. Réessayez dans quelques minutes.",
      });
    }
    const username = String(req.body?.username ?? "").trim();
    const password = String(req.body?.password ?? "");
    if (!username || !password) {
      return res.status(400).json({ authenticated: false, error: "missing_credentials" });
    }
    try {
      const [row] = await run(
        `SELECT id, username, email, password_hash, first_name, last_name, role, is_active
         FROM ${table} WHERE username = ? OR email = ? LIMIT 1`,
        [username, username]
      );
      if (!row) {
        noteFailure(ip);
        return res.status(401).json({ authenticated: false, error: "invalid_credentials" });
      }
      const active = row.is_active === undefined || Number(row.is_active) === 1;
      if (!active) {
        noteFailure(ip);
        return res.status(403).json({ authenticated: false, error: "account_disabled" });
      }
      const ok = await verifyPassword(password, row.password_hash);
      if (!ok) {
        noteFailure(ip);
        return res.status(401).json({ authenticated: false, error: "invalid_credentials" });
      }
      attempts.delete(ip);
      const user = publicUser(row);
      const token = sign(
        { sub: user.id, username: user.username, role: user.role, exp: Date.now() + SESSION_TTL_SECONDS * 1000 },
        hmacSecret
      );
      res.setHeader("Set-Cookie", cookieHeader(req, token));
      // Best effort: last_login may not be writable (read-only user) on some installs.
      run(`UPDATE ${table} SET last_login = CURRENT_TIMESTAMP WHERE id = ?`, [row.id]).catch(() => {});
      return res.json({ authenticated: true, user });
    } catch (error) {
      log(`⚠️  login failed: ${error.message}`);
      return res.status(503).json({ authenticated: false, error: "auth_unavailable", message: error.message });
    }
  };

  /** GET /api/auth/me -> { authenticated, user? } (never 401: the UI needs a plain answer) */
  const me = async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const session = getSession(req);
    if (!session) return res.json({ authenticated: false });
    try {
      const [row] = await run(
        `SELECT id, username, email, first_name, last_name, role, is_active FROM ${table} WHERE id = ? LIMIT 1`,
        [session.sub]
      );
      if (!row || (row.is_active !== undefined && Number(row.is_active) !== 1)) {
        res.setHeader("Set-Cookie", cookieHeader(req, "", 0));
        return res.json({ authenticated: false });
      }
      return res.json({ authenticated: true, user: publicUser(row) });
    } catch (error) {
      // DB down: keep the signed cookie's word so the shop can still work offline-ish.
      return res.json({
        authenticated: true,
        user: { username: session.username, name: session.username, role: session.role },
        degraded: true,
      });
    }
  };

  /** POST /api/auth/logout */
  const logout = async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Set-Cookie", cookieHeader(req, "", 0));
    return res.json({ authenticated: false });
  };

  /**
   * POST /api/auth/password { currentPassword, newPassword }
   * Changes the password of the logged-in account. The session stays valid (same signed cookie).
   */
  const changePassword = async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const session = getSession(req);
    if (!session) return res.status(401).json({ authenticated: false, error: "authentication_required" });

    const currentPassword = String(req.body?.currentPassword ?? req.body?.current ?? "");
    const newPassword = String(req.body?.newPassword ?? req.body?.next ?? "");
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "missing_password" });
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ error: "password_too_short", minLength: MIN_PASSWORD_LENGTH });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ error: "password_unchanged" });
    }

    const ip = clientIp(req);
    if (tooManyAttempts(ip)) {
      return res.status(429).json({ error: "too_many_attempts" });
    }
    try {
      const [row] = await run(`SELECT id, password_hash FROM ${table} WHERE id = ? LIMIT 1`, [session.sub]);
      if (!row) return res.status(401).json({ authenticated: false, error: "authentication_required" });
      const ok = await verifyPassword(currentPassword, row.password_hash);
      if (!ok) {
        noteFailure(ip);
        return res.status(401).json({ error: "invalid_current_password" });
      }
      const passwordHash = await hashPassword(newPassword);
      await run(`UPDATE ${table} SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [
        passwordHash,
        row.id,
      ]);
      attempts.delete(ip);
      return res.json({ success: true, authenticated: true });
    } catch (error) {
      log(`⚠️  password change failed: ${error.message}`);
      return res.status(503).json({ error: "auth_unavailable" });
    }
  };

  /**
   * POST /api/auth/credentials { currentPassword, currentUsername?, username?, newPassword? }
   * Changes the login name (username) and/or the password of the admin account. Works either with
   * an active session cookie OR directly from the login screen by providing `currentUsername` +
   * `currentPassword`. Re-signs the session cookie so the user is signed in immediately.
   */
  const changeCredentials = async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const session = getSession(req);
    const currentUsername = String(req.body?.currentUsername ?? "").trim();
    if (!session && !currentUsername) {
      return res.status(401).json({ authenticated: false, error: "authentication_required" });
    }

    const currentPassword = String(req.body?.currentPassword ?? req.body?.current ?? "");
    if (!currentPassword) return res.status(400).json({ error: "missing_password" });

    const ip = clientIp(req);
    if (tooManyAttempts(ip)) return res.status(429).json({ error: "too_many_attempts" });

    const rawUsername = req.body?.username;
    const wantsUsername =
      rawUsername !== undefined &&
      rawUsername !== null &&
      (session ? true : String(rawUsername).trim() !== "");
    const requestedUsername = wantsUsername ? String(rawUsername).trim() : "";
    const rawNewPassword = String(req.body?.newPassword ?? req.body?.next ?? "");
    const newPassword = rawNewPassword === "" ? null : rawNewPassword;

    if (wantsUsername) {
      if (!requestedUsername) return res.status(400).json({ error: "missing_username" });
      if (requestedUsername.length < MIN_USERNAME_LENGTH) {
        return res.status(400).json({ error: "username_too_short", minLength: MIN_USERNAME_LENGTH });
      }
      if (requestedUsername.length > MAX_USERNAME_LENGTH) {
        return res.status(400).json({ error: "username_too_long", maxLength: MAX_USERNAME_LENGTH });
      }
      if (!USERNAME_PATTERN.test(requestedUsername)) return res.status(400).json({ error: "invalid_username" });
    }
    if (newPassword !== null) {
      if (newPassword.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: "password_too_short", minLength: MIN_PASSWORD_LENGTH });
      }
      if (newPassword === currentPassword) return res.status(400).json({ error: "password_unchanged" });
    }

    try {
      const [row] = session
        ? await run(
            `SELECT id, username, email, password_hash, first_name, last_name, role, is_active FROM ${table} WHERE id = ? LIMIT 1`,
            [session.sub]
          )
        : await run(
            `SELECT id, username, email, password_hash, first_name, last_name, role, is_active FROM ${table} WHERE username = ? OR email = ? LIMIT 1`,
            [currentUsername, currentUsername]
          );
      if (!row) {
        if (!session) {
          noteFailure(ip);
          return res.status(401).json({ authenticated: false, error: "invalid_credentials" });
        }
        return res.status(401).json({ authenticated: false, error: "authentication_required" });
      }
      const active = row.is_active === undefined || Number(row.is_active) === 1;
      if (!active) {
        noteFailure(ip);
        return res.status(403).json({ authenticated: false, error: "account_disabled" });
      }

      const nextUsername = wantsUsername ? requestedUsername : row.username;
      if (nextUsername === row.username && newPassword === null) {
        return res.status(400).json({ error: "nothing_changed" });
      }

      const ok = await verifyPassword(currentPassword, row.password_hash);
      if (!ok) {
        noteFailure(ip);
        return res.status(401).json({ error: session ? "invalid_current_password" : "invalid_credentials" });
      }

      if (nextUsername !== row.username) {
        const [taken] = await run(`SELECT id FROM ${table} WHERE username = ? AND id <> ? LIMIT 1`, [
          nextUsername,
          row.id,
        ]);
        if (taken) return res.status(409).json({ error: "username_taken" });
      }

      const sets = [];
      const params = [];
      if (nextUsername !== row.username) {
        sets.push("username = ?");
        params.push(nextUsername);
      }
      if (newPassword !== null) {
        sets.push("password_hash = ?");
        params.push(await hashPassword(newPassword));
      }
      sets.push("updated_at = CURRENT_TIMESTAMP");
      params.push(row.id);
      await run(`UPDATE ${table} SET ${sets.join(", ")} WHERE id = ?`, params);
      attempts.delete(ip);

      const user = publicUser({ ...row, username: nextUsername });
      const token = sign(
        { sub: user.id, username: user.username, role: user.role, exp: Date.now() + SESSION_TTL_SECONDS * 1000 },
        hmacSecret
      );
      res.setHeader("Set-Cookie", cookieHeader(req, token));
      log(
        nextUsername !== row.username
          ? `🔐 Login name changed: account #${row.id} is now "${nextUsername}"`
          : `🔐 Credentials updated for account #${row.id}`
      );
      return res.json({ success: true, authenticated: true, user });
    } catch (error) {
      log(`⚠️  credentials change failed: ${error.message}`);
      return res.status(503).json({ error: "auth_unavailable" });
    }
  };

  /** Middleware: 401 unless a valid session cookie is present (available for API protection). */
  const requireAuth = (req, res, next) => {
    if (getSession(req)) return next();
    return res.status(401).json({ error: "authentication_required" });
  };

  return {
    login,
    me,
    logout,
    changePassword,
    changeCredentials,
    requireAuth,
    getSession,
    ensureAdmin,
    hashPassword,
    verifyPassword,
    COOKIE_NAME,
    MIN_PASSWORD_LENGTH,
    MIN_USERNAME_LENGTH,
  };
};

/**
 * Express adapter: mounts /api/auth/login, /api/auth/me, /api/auth/logout, /api/auth/password
 * and /api/auth/credentials.
 * @param {object} app - express app (or router)
 * @param {{prefix?: string, auth: ReturnType<typeof createAuth>}} options
 */
const mountAuth = (app, { prefix = "/api/auth", auth }) => {
  app.post(`${prefix}/login`, auth.login);
  app.get(`${prefix}/me`, auth.me);
  app.post(`${prefix}/logout`, auth.logout);
  app.post(`${prefix}/password`, auth.changePassword);
  app.post(`${prefix}/credentials`, auth.changeCredentials);
};

module.exports = {
  createAuth,
  mountAuth,
  parseCookies,
  hashPassword,
  verifyPassword,
  generatePassword,
  COOKIE_NAME,
  DEFAULT_USERNAME,
  MIN_PASSWORD_LENGTH,
};
