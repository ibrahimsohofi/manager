#!/usr/bin/env node
// Sets (or resets) the password of a SOHOFI BRICO admin account, from the terminal.
//
//   bun scripts/set-admin-password.mjs                      # asks for the new password (hidden)
//   bun scripts/set-admin-password.mjs --user admin
//   NEW_ADMIN_PASSWORD=... bun scripts/set-admin-password.mjs --user admin --password "$NEW_ADMIN_PASSWORD"
//   echo "my-new-password" | bun scripts/set-admin-password.mjs
//
// The password hash is the same `scrypt$salt$key` format as shared/auth/index.cjs, written to the
// `users` table of the sales database (DB_* env vars, defaults: localhost/root/empty/bricojamal;
// AUTH_DB_NAME overrides the database). The account must already exist: it is created on the first
// boot of any API (password from ADMIN_PASSWORD, or a random one printed in the API log).
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const auth = createRequire(import.meta.url)("../shared/auth/index.cjs");

// mysql2 lives in the API packages, not at the root
const requireFromServer = createRequire(join(ROOT, "sales_manager/server/"));
const mysql = requireFromServer("mysql2/promise");

const args = process.argv.slice(2);
const option = (name, fallback = "") => {
  const index = args.indexOf(name);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
};
const username = option("--user", auth.DEFAULT_USERNAME);

// .env of the APIs (DB_* only), overridden by the real environment
const envFromFiles = () => {
  const values = {};
  for (const file of [
    "sales_manager/server/.env",
    "products_manager/backend/.env",
    "finance_manager/server/.env",
  ]) {
    const path = join(ROOT, file);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!match || match[1].startsWith("#")) continue;
      values[match[1]] ??= match[2].replace(/^["']|["']$/g, "");
    }
  }
  return values;
};
const fileEnv = envFromFiles();
const env = (key, fallback = "") => process.env[key] ?? fileEnv[key] ?? fallback;

const dbConfig = {
  host: env("DB_HOST", "localhost"),
  port: Number(env("DB_PORT", "3306")) || 3306,
  user: env("DB_USER", "root"),
  password: env("DB_PASSWORD", ""),
  database: (env("AUTH_DB_NAME", "bricojamal") || "bricojamal").replace(/[^A-Za-z0-9_]/g, ""),
};

/** Reads a password from the terminal without echoing it. */
const askHidden = (question) =>
  new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const writer = rl._writeToOutput?.bind(rl);
    rl._writeToOutput = (text) => {
      // Only the question is printed; the typed characters are hidden.
      if (String(text).includes(question)) writer?.(text);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });

const readPassword = async () => {
  const fromArg = option("--password") || process.env.NEW_ADMIN_PASSWORD || "";
  if (fromArg) return fromArg;
  if (!process.stdin.isTTY) {
    // Piped input: `echo "secret" | bun scripts/set-admin-password.mjs`
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8").split(/\r?\n/)[0].trim();
  }
  const first = await askHidden(`New password for "${username}" (hidden): `);
  const second = await askHidden("Repeat the password: ");
  if (first !== second) throw new Error("The two passwords do not match.");
  return first;
};

const main = async () => {
  const password = (await readPassword()).trim();
  if (!password) throw new Error("No password given.");
  if (password.length < auth.MIN_PASSWORD_LENGTH) {
    throw new Error(`The password must have at least ${auth.MIN_PASSWORD_LENGTH} characters.`);
  }

  const connection = await mysql.createConnection(dbConfig);
  try {
    const [rows] = await connection.query(
      `SELECT id, username, role FROM users WHERE username = ? OR email = ? LIMIT 1`,
      [username, username],
    );
    if (rows.length === 0) {
      const [existing] = await connection.query("SELECT username FROM users ORDER BY id LIMIT 5");
      throw new Error(
        `No account "${username}" in ${dbConfig.database}.users` +
          (existing.length ? ` (existing: ${existing.map((row) => row.username).join(", ")})` : "") +
          ". Start any API once to create the admin account, then run this again.",
      );
    }
    const account = rows[0];
    const passwordHash = await auth.hashPassword(password);
    await connection.query(
      "UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [passwordHash, account.id],
    );
    console.log(`✅ Password of "${account.username}" (${dbConfig.database}.users) updated.`);
    console.log("   The running APIs accept it immediately; existing sessions (7 days) stay valid.");
  } finally {
    await connection.end().catch(() => {});
  }
};

main().catch((error) => {
  console.error(`❌ ${error.message}`);
  process.exit(1);
});
