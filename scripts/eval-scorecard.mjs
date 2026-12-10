#!/usr/bin/env node
// Computes the static plugin/skill/routing scorecard and compares it with the
// committed snapshot evals/scorecard.json.
//   node scripts/eval-scorecard.mjs           print the live score, fail on drift (used by npm run check)
//   node scripts/eval-scorecard.mjs --update  rewrite the snapshot from the live score
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeScorecard, renderScorecard } from "./lib/scorecard.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const snapshotPath = path.join(root, "evals", "scorecard.json");
const normalize = (text) => text.replace(/\r\n/g, "\n");

const live = renderScorecard(computeScorecard(root));
if (process.argv.includes("--update")) {
  fs.mkdirSync(path.dirname(snapshotPath), { recursive: true });
  fs.writeFileSync(snapshotPath, live, "utf8");
  console.log(`Scorecard snapshot updated: ${path.relative(root, snapshotPath)}`);
} else {
  let committed = null;
  try {
    committed = normalize(fs.readFileSync(snapshotPath, "utf8"));
  } catch {
    // Missing snapshot is reported below.
  }
  if (committed !== live) {
    console.error("Scorecard drift: the live plugin/skill/routing score differs from evals/scorecard.json.");
    console.error("Review the change, then run: node scripts/eval-scorecard.mjs --update");
    process.exit(1);
  }
  const { overall } = JSON.parse(live);
  console.log(`Scorecard matches the snapshot (${overall.passing}/${overall.total} passing, score ${overall.score}).`);
}
