import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(root, "plugins", "agentchef", "scripts", "intent-index.mjs");

function run(env = {}) {
  const started = Date.now();
  const result = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, ...env } });
  return { ...result, ms: Date.now() - started };
}

test("intent index prints at most 30 lines and 2 KB of identifiers", () => {
  const result = run({ AGENTCHEF_INTENT_INDEX: "" });
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes(" -> "), "has intent lines");
  assert.ok(result.stdout.trimEnd().split("\n").length <= 30);
  assert.ok(Buffer.byteLength(result.stdout, "utf8") <= 2048);
  assert.equal(result.stderr, "");
});

test("AGENTCHEF_INTENT_INDEX=off prints nothing", () => {
  const result = run({ AGENTCHEF_INTENT_INDEX: "off" });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
});

test("intent index fails open on a malformed index", async () => {
  const { buildIntentIndex } = await import("../../plugins/agentchef/scripts/intent-index.mjs");
  assert.equal(buildIntentIndex(null), "");
  assert.equal(buildIntentIndex({ profiles: [{ match: { phrases: [["x y", 1]] }, autoSkill: "Bad Id!" }] }), "");
});
