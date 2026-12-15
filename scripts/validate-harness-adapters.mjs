#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { validateAdapterMatrix } from "./lib/harness-adapters.mjs";

const root = path.resolve(process.cwd());
const matrix = JSON.parse(fs.readFileSync(path.join(root, "catalog/harness-adapters.json"), "utf8"));
const packageScripts = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).scripts || {};
const { failures, warnings } = validateAdapterMatrix(matrix, {
  packageScripts,
  exists: (rel) => fs.existsSync(path.join(root, rel))
});
for (const warning of warnings) console.warn(`Warning: ${warning}`);
if (failures.length > 0) {
  console.error("Harness adapter validation failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`Harness adapter validation passed (${matrix.entries.length} claims).`);
