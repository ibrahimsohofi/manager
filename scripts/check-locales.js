#!/usr/bin/env node
// AU-03: locale parity check.
// Compares the French and Arabic message keys of every app and exits with code 1 if a key
// exists in one language but not in the other, or if the value types differ.
// i18next plural variants (_zero, _one, _two, _few, _many, _other) are compared by base key.
// Empty values and missing plural forms are warnings only.
//
// Usage (from the repository root):  node scripts/check-locales.js [--verbose]
// No dependencies; works with Node 18+ and Bun.

import { readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** JSON locale pairs (react-i18next apps). */
const JSON_APPS = [
  { name: "products_manager", dir: "products_manager/src/i18n/locales" },
  { name: "sales_manager", dir: "sales_manager/src/i18n/locales" },
  { name: "finance_manager", dir: "finance_manager/src/i18n/locales" },
];

/** JS module that exports { fr, ar } (vanilla launcher). */
const MODULE_APPS = [{ name: "launcher", file: "launcher/src/i18n.js", exportName: "MESSAGES" }];

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Flattens a message tree into a Map of "a.b.c" -> leaf type.
 * Functions (launcher plural / greeting helpers) and arrays count as leaves.
 */
function flatten(tree, prefix = "", out = new Map()) {
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (isPlainObject(value)) flatten(value, path, out);
    else out.set(path, { type: Array.isArray(value) ? "array" : typeof value, value });
  }
  return out;
}

// i18next v4 plural suffixes. French uses one / many / other, Arabic uses all six.
// "zero" is accepted in every language (i18next looks it up for count === 0).
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;
const pluralCategories = (lang) => new Set([...new Intl.PluralRules(lang).resolvedOptions().pluralCategories, "zero"]);

/**
 * Groups plural variants under their base key ("lines_one" + "lines_other" -> "lines"), so that
 * French and Arabic can be compared even though they have a different number of plural forms.
 */
function normalise(keys, lang) {
  const allowed = pluralCategories(lang);
  const plain = new Map();
  const plurals = new Map();
  const problems = [];

  for (const [key, info] of keys) {
    const match = key.match(PLURAL_SUFFIX);
    // Only treat it as a plural when the "_other" form exists: avoids eating keys like "show_one".
    const base = match ? key.slice(0, -match[0].length) : null;
    if (match && keys.has(`${base}_other`)) {
      if (!allowed.has(match[1])) problems.push(`plural form "_${match[1]}" is not used in ${lang}: ${key}`);
      if (!plurals.has(base)) plurals.set(base, new Set());
      plurals.get(base).add(match[1]);
    } else {
      plain.set(key, info);
    }
  }
  return { plain, plurals, problems };
}

function compare(name, fr, ar) {
  const problems = [];
  const warnings = [];
  const frKeys = flatten(fr);
  const arKeys = flatten(ar);
  const frN = normalise(frKeys, "fr");
  const arN = normalise(arKeys, "ar");
  problems.push(...frN.problems, ...arN.problems);

  // Plain keys: must exist on both sides with the same type.
  for (const [key, info] of frN.plain) {
    const other = arN.plain.get(key);
    if (other) {
      if (other.type !== info.type) problems.push(`type differs (fr ${info.type} / ar ${other.type}): ${key}`);
    } else if (arN.plurals.has(key)) {
      problems.push(`plain in fr but plural in ar: ${key}`);
    } else {
      problems.push(`missing in ar: ${key}`);
    }
  }
  for (const key of arN.plain.keys()) {
    if (!frN.plain.has(key) && !frN.plurals.has(key)) problems.push(`missing in fr: ${key}`);
    else if (frN.plurals.has(key)) problems.push(`plain in ar but plural in fr: ${key}`);
  }

  // Plural groups: must exist on both sides, each with an "_other" fallback.
  for (const [lang, own, other, otherLang] of [
    ["fr", frN, arN, "ar"],
    ["ar", arN, frN, "fr"],
  ]) {
    for (const base of own.plurals.keys()) {
      if (!other.plurals.has(base) && !other.plain.has(base)) problems.push(`missing in ${otherLang}: ${base}_*`);
    }
    // Every CLDR category of the language should be present (i18next falls back to "_other" otherwise,
    // which is wrong Arabic grammar for 2, 3-10, 11-99). French "_many" is only used for "1 million de"
    // style numbers, so its absence is not reported.
    const needed = [...pluralCategories(lang)].filter((c) => c !== "zero" && !(lang === "fr" && c === "many"));
    for (const [base, forms] of own.plurals) {
      const missing = needed.filter((c) => !forms.has(c));
      if (missing.length) warnings.push(`${lang} ${base}: no ${missing.map((c) => `_${c}`).join(", ")} form`);
    }
  }

  // Empty strings are allowed (some are deliberate) but reported.
  for (const [lang, keys] of [
    ["fr", frKeys],
    ["ar", arKeys],
  ]) {
    for (const [key, info] of keys) {
      if (info.type === "string" && info.value.trim() === "") warnings.push(`empty value in ${lang}: ${key}`);
    }
  }

  const count = frN.plain.size + frN.plurals.size;
  return { name, count, problems, warnings };
}

async function readJson(path) {
  const text = await readFile(join(ROOT, path), "utf8");
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${path}: invalid JSON (${error.message})`);
  }
}

async function main() {
  const results = [];

  for (const app of JSON_APPS) {
    const [fr, ar] = await Promise.all([readJson(`${app.dir}/fr.json`), readJson(`${app.dir}/ar.json`)]);
    results.push(compare(app.name, fr, ar));
  }

  for (const app of MODULE_APPS) {
    const mod = await import(pathToFileURL(join(ROOT, app.file)).href);
    const messages = mod[app.exportName];
    if (!messages?.fr || !messages?.ar) throw new Error(`${app.file}: export ${app.exportName} needs fr and ar`);
    results.push(compare(app.name, messages.fr, messages.ar));
  }

  const verbose = process.argv.includes("--verbose");
  let failed = 0;
  for (const { name, count, problems, warnings } of results) {
    const note = warnings.length ? ` (${warnings.length} warning(s)${verbose ? "" : ", --verbose to list"})` : "";
    if (problems.length === 0) {
      console.log(`ok    ${name.padEnd(17)} ${count} keys, fr and ar match${note}`);
    } else {
      failed += problems.length;
      console.log(`FAIL  ${name.padEnd(17)} ${problems.length} problem(s)${note}`);
      for (const p of problems) console.log(`        - ${p}`);
    }
    if (verbose) for (const w of warnings) console.log(`        ~ ${w}`);
  }

  if (failed > 0) {
    console.error(`\n${failed} locale problem(s). Add the missing keys in both languages (${relative(process.cwd(), ROOT) || "."}).`);
    process.exit(1);
  }
  console.log("\nAll locales match.");
}

main().catch((error) => {
  console.error(`check-locales: ${error.message}`);
  process.exit(1);
});
