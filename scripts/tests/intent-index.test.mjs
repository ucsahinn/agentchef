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

test("intent index prints at most 44 lines and 4 KB of identifiers", () => {
  const result = run({ AGENTCHEF_INTENT_INDEX: "" });
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes(" -> "), "has intent lines");
  assert.ok(result.stdout.trimEnd().split("\n").length <= 44);
  assert.ok(Buffer.byteLength(result.stdout, "utf8") <= 4096);
  assert.equal(result.stderr, "");
});

test("the map prints names the Skill and Agent tools accept", () => {
  const { stdout } = run({ AGENTCHEF_INTENT_INDEX: "" });
  assert.match(stdout, /skill agentchef:systematic-debugging \| agent agentchef:root-cause-debugger/);
  assert.match(stdout, /skill agentchef:godot-patterns \| agent oyun-gelistirici/);
  assert.doesNotMatch(stdout, /agent \S*_/, "agent ids use hyphens");
  assert.doesNotMatch(stdout, /gptpro|gpt pro/, "explicit-only skills stay out");
});

test("one overlong line does not hide the profiles after it", async () => {
  const { buildIntentIndex, MAX_BYTES } = await import("../../plugins/agentchef/scripts/intent-index.mjs");
  const profiles = Array.from({ length: 43 }, (_, i) => ({
    match: { priority: 100 - i, phrases: [["a".repeat(i < 42 ? 40 : 3), 9], ["b".repeat(i < 42 ? 40 : 3), 9]] },
    autoSkill: i < 42 ? "s".repeat(60) : "kisa",
  }));
  const text = buildIntentIndex({ profiles });
  assert.ok(Buffer.byteLength(text, "utf8") <= MAX_BYTES);
  assert.match(text, /skill agentchef:kisa/);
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
