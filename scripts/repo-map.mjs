#!/usr/bin/env node
// PROTOTYPE: token-budgeted repository map for the code_mapper role.
// Usage: node scripts/repo-map.mjs [dir] [--budget <tokens>]
// Prints a ranked file/symbol outline (export/function/class names found by
// regex for js/ts/mjs/py/ps1/gd), cut to the budget at ~4 characters/token.
// Read-only; skips dot-directories, node_modules, build output and large files.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { invokedDirectly } from "./lib/invoked-directly.mjs";

export const CHARS_PER_TOKEN = 4;
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "coverage", "out", "tmp", "temp", "__pycache__"]);
const MAX_FILE_BYTES = 512 * 1024;
const MAX_FILES = 5000;
const MAX_SYMBOLS_PER_FILE = 40;

const JS = [
  /^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/,
  /^\s*class\s+([A-Za-z_$][\w$]*)/
];
const PATTERNS = new Map([
  [".js", JS], [".mjs", JS], [".cjs", JS], [".ts", JS], [".tsx", JS], [".jsx", JS],
  [".py", [/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/, /^\s*class\s+([A-Za-z_]\w*)/]],
  [".ps1", [/^\s*function\s+([A-Za-z_][\w-]*)/i]],
  [".gd", [/^\s*(?:static\s+)?func\s+([A-Za-z_]\w*)/, /^\s*class_name\s+([A-Za-z_]\w*)/, /^\s*class\s+([A-Za-z_]\w*)/]]
]);

export function extractSymbols(text, extension) {
  const patterns = PATTERNS.get(extension);
  if (!patterns) return [];
  const symbols = [];
  for (const line of text.split(/\r?\n/)) {
    for (const pattern of patterns) {
      const match = pattern.exec(line);
      if (match) { symbols.push(match[1]); break; }
    }
    if (symbols.length >= MAX_SYMBOLS_PER_FILE) break;
  }
  return [...new Set(symbols)];
}

function walk(directory, base, files) {
  let entries;
  try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return; }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (files.length >= MAX_FILES) return;
    if (entry.isSymbolicLink() || entry.name.startsWith(".")) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(full, base, files);
    } else if (entry.isFile() && PATTERNS.has(path.extname(entry.name).toLowerCase())) {
      files.push(full);
    }
  }
}

// Rank: more symbols first, shallower paths break ties, then name.
export function buildRepoMap(directory, budgetTokens) {
  const base = path.resolve(directory);
  const found = [];
  walk(base, base, found);
  const ranked = [];
  for (const file of found) {
    let text;
    try {
      if (fs.statSync(file).size > MAX_FILE_BYTES) continue;
      text = fs.readFileSync(file, "utf8");
    } catch { continue; }
    const symbols = extractSymbols(text, path.extname(file).toLowerCase());
    if (!symbols.length) continue;
    const rel = path.relative(base, file).split(path.sep).join("/");
    ranked.push({ rel, symbols, depth: rel.split("/").length });
  }
  ranked.sort((a, b) => b.symbols.length - a.symbols.length || a.depth - b.depth || a.rel.localeCompare(b.rel));
  const limit = Math.max(0, Math.floor(budgetTokens * CHARS_PER_TOKEN));
  let out = "";
  let shown = 0;
  // Once something has to be left out, the closing count needs its own room.
  const full = ranked.reduce((size, item) => size + `${item.rel}\n  ${item.symbols.join(", ")}\n`.length, out.length);
  const cap = full <= limit ? limit : limit - `(+${ranked.length} more files omitted by budget)\n`.length;
  for (const item of ranked) {
    const block = `${item.rel}\n  ${item.symbols.join(", ")}\n`;
    if (out.length + block.length > cap) {
      const room = cap - out.length - item.rel.length - 6;
      if (shown === 0 && room > 8) out += `${item.rel}\n  ${item.symbols.join(", ").slice(0, room)}\n`;
      break;
    }
    out += block;
    shown += 1;
  }
  const omitted = ranked.length - shown;
  const trailer = omitted > 0 ? `(+${omitted} more files omitted by budget)\n` : "";
  return out.slice(0, Math.max(0, limit - trailer.length)) + trailer;
}

function main(argv) {
  let directory = ".";
  let budget = 1000;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--budget") budget = Number(argv[++i]);
    else directory = argv[i];
  }
  if (!Number.isFinite(budget) || budget <= 0) {
    process.stderr.write("--budget must be a positive number of tokens\n");
    return 2;
  }
  if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) {
    process.stderr.write(`not a directory: ${directory}\n`);
    return 2;
  }
  process.stdout.write(buildRepoMap(directory, budget));
  return 0;
}

if (invokedDirectly(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
