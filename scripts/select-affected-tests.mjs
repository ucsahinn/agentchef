#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { invokedDirectly } from "./lib/invoked-directly.mjs";

export function selectAffectedTests({ changed, tests, importerMap, catalogConsumers = new Map(), threshold = 8 }) {
  const selected = new Set();
  let reason = "affected tests from changed source imports";
  let fallback = false;
  for (const file of changed) {
    if (file === "package.json" || /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(file) || file.startsWith("templates/")) { fallback = true; reason = `${file} is a broad configuration or template input`; break; }
    if (file.startsWith("catalog/")) {
      if (catalogConsumers.has(file)) reason = "affected tests that name the changed catalog file";
      for (const consumer of catalogConsumers.get(file) ?? []) if (tests.includes(consumer)) selected.add(consumer);
      continue;
    }
    if (/^scripts\/tests\/[^/]+\.test\.mjs$/.test(file)) { if (tests.includes(file)) selected.add(file); continue; }
    const match = /^(?:scripts\/(?:lib\/)?|plugins\/.+\/scripts\/(?:lib\/)?)([^/]+)\.mjs$/.exec(file);
    if (!match) continue;
    const direct = `scripts/tests/${match[1]}.test.mjs`;
    if (tests.includes(direct)) selected.add(direct);
    const importers = importerMap.get(file) ?? new Set();
    for (const importer of importers) selected.add(importer);
    if ((file.startsWith("scripts/lib/") || file.includes("/scripts/lib/")) && importers.size > threshold) { fallback = true; reason = `${file} has more than ${threshold} statically imported test files`; break; }
  }
  if (fallback || (changed.length > 0 && selected.size === 0)) { selected.clear(); for (const file of tests) selected.add(file); if (!fallback) reason = "no specific test mapping; full test list fallback"; }
  if (changed.length === 0) { for (const file of tests) selected.add(file); reason = "no changed or untracked files; full test list fallback"; }
  return { tests: tests.filter((file) => selected.has(file)), reason };
}

if (invokedDirectly(import.meta.url)) {
  const root = process.cwd();
  const threshold = Number(process.env.AGENTCHEF_SHARED_IMPORTER_THRESHOLD ?? 8);
  const run = (args) => spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
  const changedResult = run(["diff", "--name-only", "-z", "HEAD"]);
  if (changedResult.status !== 0) throw new Error(changedResult.stderr || "git diff failed");
  const untrackedResult = run(["ls-files", "--others", "--exclude-standard", "-z"]);
  if (untrackedResult.status !== 0) throw new Error(untrackedResult.stderr || "git ls-files failed");
  const changedOverride = process.argv.includes("--changed") ? process.argv[process.argv.indexOf("--changed") + 1] : null;
  const changed = changedOverride ? [changedOverride.replaceAll("\\", "/")] : [...new Set(`${changedResult.stdout}${untrackedResult.stdout}`.split("\0").filter(Boolean).map((file) => file.replaceAll("\\", "/")))];
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const fullTests = [...packageJson.scripts.check.matchAll(/(?:scripts\/tests\/|plugins\/[^\s]+\/scripts\/)([^\s]+\.mjs)/g)].map((match) => match[0]);
  const tests = [...new Set(fullTests)].filter((file) => fs.existsSync(path.join(root, file)));
  const importerMap = new Map();
  const catalogConsumers = new Map();
  const sourceFiles = [];
  const collect = (directory) => {
    for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true })) {
      const relative = `${directory}/${entry.name}`;
      if (entry.isDirectory()) collect(relative);
      else if (entry.isFile() && entry.name.endsWith(".mjs")) sourceFiles.push(relative);
    }
  };
  collect("scripts");
  for (const source of sourceFiles) {
    const text = fs.readFileSync(path.join(root, source), "utf8");
    for (const match of text.matchAll(/catalog\/[A-Za-z0-9._-]+\.json/g)) {
      const consumers = catalogConsumers.get(match[0]) ?? new Set();
      consumers.add(source);
      catalogConsumers.set(match[0], consumers);
    }
  }
  for (const test of tests.filter((file) => file.startsWith("scripts/tests/"))) {
    const text = fs.readFileSync(path.join(root, test), "utf8");
    for (const [catalog, consumers] of catalogConsumers) {
      if (text.includes(catalog)) consumers.add(test);
    }
    for (const match of text.matchAll(/\bimport\s+(?:[^;]*?\s+from\s*)?["']([^"']+)["']/g)) {
      if (!match[1].startsWith(".")) continue;
      const imported = path.posix.normalize(path.posix.join(path.posix.dirname(test), match[1]));
      const list = importerMap.get(imported) ?? new Set();
      list.add(test);
      importerMap.set(imported, list);
    }
  }
  const selected = selectAffectedTests({ changed, tests, importerMap, catalogConsumers, threshold });
  const ordered = selected.tests;
  console.log(`Affected test selection (${ordered.length}/${tests.length}): ${selected.reason}`);
  for (const test of ordered) console.log(`  ${test}`);
  if (process.argv.includes("--list") || ordered.length === 0) process.exit(0);
  const result = spawnSync(process.execPath, ["--test", "--test-concurrency=2", ...ordered], { cwd: root, stdio: "inherit", windowsHide: true });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
