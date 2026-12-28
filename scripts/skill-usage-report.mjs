#!/usr/bin/env node
// Reads the local skill-usage file written by the plugin's Skill hook (R5) and
// lists bundled skills by use. A skill with no recorded use is reported as
// "not measured", never as unused: missing data is not evidence for removal.
// Read-only; retiring a skill stays a reviewed, approved change.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { usageFile } from "../plugins/agentchef/scripts/skill-usage.mjs";
import { invokedDirectly } from "./lib/invoked-directly.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function summarize(lines, skillNames) {
  const counts = new Map();
  for (const line of lines) {
    try {
      const { skill, ok } = JSON.parse(line);
      const name = String(skill).replace(/^agentchef:/, "");
      const entry = counts.get(name) || { uses: 0, failures: 0 };
      entry.uses += 1;
      if (ok === false) entry.failures += 1;
      counts.set(name, entry);
    } catch { /* skip a torn line */ }
  }
  return skillNames.map((name) => ({ name, ...(counts.get(name) || { uses: 0, failures: 0 }), measured: counts.has(name) }));
}

if (invokedDirectly(import.meta.url)) {
  const flag = process.argv.indexOf("--file");
  const given = flag >= 0 ? process.argv[flag + 1] : null;
  if (flag >= 0 && (!given || given.startsWith("--"))) { console.error("--file needs a path."); process.exit(2); }
  const file = given || usageFile();
  const names = fs.readdirSync(path.join(root, "plugins", "agentchef", "skills")).sort();
  let lines = [];
  try { lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean); } catch { lines = []; }
  if (!lines.length) console.log(`No usage recorded yet (${file}); every skill is "not measured".`);
  for (const row of summarize(lines, names)) console.log(`${row.name.padEnd(28)} ${row.measured ? `${row.uses} use(s), ${row.failures} failed` : "not measured"}`);
}
