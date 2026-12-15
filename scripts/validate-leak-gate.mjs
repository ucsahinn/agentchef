#!/usr/bin/env node
// Open-source leak gate: scans every commit reachable from any ref for secrets
// and reports PASS or FAIL. Findings show a category, file, short commit id,
// and at most 4 characters of the value. Working-tree path and unscannable-file
// checks live in validate-repo.mjs.
import path from "node:path";
import { scanGitHistory } from "./lib/leak-gate.mjs";

const root = path.resolve(process.cwd());
const skipHistory = process.argv.includes("--no-history");
const failures = [];

if (!skipHistory) {
  const history = scanGitHistory(root);
  if (!history.ok) failures.push(`git history could not be scanned: ${history.reason}`);
  for (const finding of history.findings) {
    failures.push(`${finding.category} in ${finding.file || "(unknown file)"} at commit ${finding.commit} (${finding.sample})`);
  }
}

if (failures.length > 0) {
  console.log("Leak gate: FAIL");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`Leak gate: PASS${skipHistory ? " (history scan skipped)" : " (no key-shaped secrets in non-merge git history; labeled and bearer patterns are left to gitleaks)"}`);
