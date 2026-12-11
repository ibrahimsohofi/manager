#!/usr/bin/env node
// AU-01: root test command.
// Runs every server test suite (node --test), one after the other, even when an earlier one fails,
// then prints a summary and exits with code 1 if any suite failed or could not start.
//
// Usage (from the repository root):
//   bun run test                 all suites
//   bun run test finance sales   only the named suites
//
// The suites need their own dependencies: run `bun install` inside each server folder first.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const SUITES = [
  { name: "finance", dir: "finance_manager/server" },
  { name: "sales", dir: "sales_manager/server" },
  { name: "products", dir: "products_manager/backend" },
];

const wanted = process.argv.slice(2);
const unknown = wanted.filter((w) => !SUITES.some((s) => s.name === w));
if (unknown.length) {
  console.error(`Unknown suite(s): ${unknown.join(", ")}. Known: ${SUITES.map((s) => s.name).join(", ")}`);
  process.exit(2);
}
const selected = wanted.length ? SUITES.filter((s) => wanted.includes(s.name)) : SUITES;

const results = [];
for (const suite of selected) {
  const cwd = join(ROOT, suite.dir);
  const testDir = join(cwd, "tests");
  const files = existsSync(testDir)
    ? readdirSync(testDir)
        .filter((f) => f.endsWith(".test.js"))
        .sort()
        .map((f) => join("tests", f))
    : [];

  if (files.length === 0) {
    // A suite without tests yet is reported, not failed, so it can be added later without breaking CI.
    console.log(`\n--- ${suite.name}: no tests in ${suite.dir}/tests, skipped`);
    results.push({ ...suite, status: "skipped" });
    continue;
  }
  if (!existsSync(join(cwd, "node_modules"))) {
    console.error(`\n--- ${suite.name}: dependencies missing. Run: cd ${suite.dir} && bun install`);
    results.push({ ...suite, status: "failed", reason: "node_modules missing" });
    continue;
  }

  console.log(`\n--- ${suite.name}: node --test (${files.length} file(s)) in ${suite.dir}`);
  const started = Date.now();
  // Explicit file list: shell globs are not expanded on Windows.
  const run = spawnSync(process.execPath, ["--test", ...files], { cwd, stdio: "inherit", env: process.env });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (run.error) {
    results.push({ ...suite, status: "failed", reason: run.error.message, seconds });
  } else {
    results.push({ ...suite, status: run.status === 0 ? "passed" : "failed", reason: run.status === 0 ? "" : `exit ${run.status ?? run.signal}`, seconds });
  }
}

console.log("\n=== Test summary");
for (const r of results) {
  const extra = [r.seconds ? `${r.seconds}s` : "", r.reason].filter(Boolean).join(", ");
  console.log(`${r.status.toUpperCase().padEnd(8)} ${r.name.padEnd(9)} ${r.dir}${extra ? ` (${extra})` : ""}`);
}

const failed = results.filter((r) => r.status === "failed");
if (failed.length) {
  console.error(`\n${failed.length} suite(s) failed.`);
  process.exit(1);
}
console.log("\nAll suites passed.");
