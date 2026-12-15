import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ADAPTER_TIERS, validateAdapterMatrix } from "../lib/harness-adapters.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const now = Date.parse("2026-12-15T00:00:00Z");
const scripts = { "validate:agents": "x" };
const base = { id: "codex.agents", harness: "codex", surface: "agents", tier: "native", installPath: "${CODEX_HOME}/agents", verifyCommand: "npm run validate:agents", owner: "agentchef", last_verified_at: "2026-12-01" };
const run = (entries, opts = {}) => validateAdapterMatrix({ tiers: ADAPTER_TIERS, entries }, { packageScripts: scripts, exists: () => true, now, ...opts });

test("the four tiers are fixed", () => {
  assert.deepEqual(ADAPTER_TIERS, ["native", "adapter-backed", "instruction-backed", "reference-only"]);
});

test("a complete entry passes", () => {
  assert.deepEqual(run([base]).failures, []);
});

test("every claim missing install path, verify command, owner, or last_verified_at fails", () => {
  for (const field of ["installPath", "verifyCommand", "owner", "last_verified_at"]) {
    const entry = { ...base };
    delete entry[field];
    assert.match(run([entry]).failures.join("\n"), new RegExp(field), field);
  }
});

test("unknown tier, duplicate id, future date, and unresolvable verify command fail", () => {
  assert.match(run([{ ...base, tier: "magic" }]).failures.join("\n"), /tier/);
  assert.match(run([base, base]).failures.join("\n"), /duplicate/i);
  assert.match(run([{ ...base, last_verified_at: "2027-01-01" }]).failures.join("\n"), /future/);
  assert.match(run([{ ...base, last_verified_at: "soon" }]).failures.join("\n"), /last_verified_at/);
  assert.match(run([{ ...base, verifyCommand: "npm run nope" }]).failures.join("\n"), /npm script/);
  assert.match(run([{ ...base, verifyCommand: "node scripts/missing.mjs" }], { exists: () => false }).failures.join("\n"), /does not exist/);
});

test("an old verification is a warning, not a failure", () => {
  const result = run([{ ...base, last_verified_at: "2025-01-01" }]);
  assert.deepEqual(result.failures, []);
  assert.match(result.warnings.join("\n"), /older than/);
});

test("the shipped matrix validates and the CLI exits 0", () => {
  const matrix = JSON.parse(fs.readFileSync(path.join(root, "catalog/harness-adapters.json"), "utf8"));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const result = validateAdapterMatrix(matrix, { packageScripts: pkg.scripts, exists: (rel) => fs.existsSync(path.join(root, rel)), now: Date.now() });
  assert.deepEqual(result.failures, []);
  const cli = spawnSync(process.execPath, ["scripts/validate-harness-adapters.mjs"], { cwd: root, encoding: "utf8" });
  assert.equal(cli.status, 0, cli.stderr);
});

test("docs describe the four tiers in English and Turkish", () => {
  for (const file of ["docs/harness-compatibility.md", "docs/harness-compatibility.tr.md"]) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const tier of ADAPTER_TIERS) assert.ok(text.includes(tier), `${file} must name ${tier}`);
    assert.ok(text.includes("catalog/harness-adapters.json"), file);
  }
});
