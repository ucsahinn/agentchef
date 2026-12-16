import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { recommendProfiles } from "../lib/routing-recommendation.mjs";

const read = (rel) => JSON.parse(fs.readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8"));
const { profiles } = read("catalog/routing-profiles.json");
const corpus = read("evals/routing-corpus.json");

export function measure() {
  let top1 = 0, top3 = 0;
  const misses = [], wrongHigh = [];
  // The optional third field names routes the case author also accepts. They
  // never count as a top-1 hit; a sure answer among them is just not wrong.
  for (const [task, expected, accepted = []] of corpus.cases) {
    const ranked = recommendProfiles(profiles, task, 3);
    if (ranked[0]?.profile.id === expected) top1++; else misses.push(`${task} -> ${ranked[0]?.profile.id ?? "none"} (want ${expected})`);
    if (ranked.some((entry) => entry.profile.id === expected)) top3++;
    if (ranked[0]?.confidence === "high" && ranked[0].profile.id !== expected && !accepted.includes(ranked[0].profile.id)) wrongHigh.push(task);
  }
  for (const task of corpus.negatives) if (recommendProfiles(profiles, task)[0]?.confidence === "high") wrongHigh.push(task);
  return { top1: top1 / corpus.cases.length, top3: top3 / corpus.cases.length, wrongHigh, misses };
}

test("R13: the routing corpus has at least 70 cases and 15 negatives", () => {
  assert.ok(corpus.cases.length >= 70);
  assert.ok(corpus.negatives.length >= 15);
  const ids = new Set(profiles.map((profile) => profile.id));
  for (const [, expected] of corpus.cases) assert.ok(ids.has(expected), `unknown profile ${expected}`);
});

test("R13: routing meets its pre-registered quality thresholds", () => {
  const result = measure();
  const { thresholds } = corpus;
  assert.deepEqual(result.wrongHigh, [], "a wrong high-confidence route would load the wrong skill or verifier");
  assert.ok(result.top1 >= thresholds.top1, `top-1 ${result.top1.toFixed(3)} < ${thresholds.top1}\n${result.misses.join("\n")}`);
  assert.ok(result.top3 >= thresholds.top3, `top-3 ${result.top3.toFixed(3)} < ${thresholds.top3}`);
});
