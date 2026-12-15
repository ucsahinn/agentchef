import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  MODULE_OWNERSHIP,
  MODULE_PATH_MODES,
  MODULE_STRATEGIES,
  MODULE_RECORD_FILE,
  checkRecordedModules,
  validateModuleFields
} from "../lib/install-modules.mjs";
import { scaledTimeout } from "../lib/test-timeouts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifests/install-plan.json"), "utf8"));
const ids = new Set(manifest.operations.map((operation) => operation.id));

test("every install-plan module declares strategy, ownership, conflicts, and pathMode", () => {
  for (const operation of manifest.operations) {
    assert.deepEqual(validateModuleFields(operation, ids), [], operation.id);
    assert.ok(MODULE_STRATEGIES.includes(operation.installStrategy), operation.id);
    assert.ok(MODULE_OWNERSHIP.includes(operation.ownership), operation.id);
    assert.ok(MODULE_PATH_MODES.includes(operation.pathMode), operation.id);
    assert.ok(Array.isArray(operation.conflicts), operation.id);
  }
});

test("validateModuleFields rejects missing fields, a wrong pathMode, and unknown or self conflicts", () => {
  const base = { id: "x", kind: "copy-file", destination: "${CODEX_HOME}/a", installStrategy: "copy", ownership: "agentchef", conflicts: [], pathMode: "codex-home" };
  assert.deepEqual(validateModuleFields(base, new Set(["x"])), []);
  assert.match(validateModuleFields({ ...base, installStrategy: undefined }, new Set(["x"])).join(), /installStrategy/);
  assert.match(validateModuleFields({ ...base, installStrategy: "merge" }, new Set(["x"])).join(), /does not match kind/);
  assert.match(validateModuleFields({ ...base, pathMode: "agents-home" }, new Set(["x"])).join(), /pathMode/);
  assert.match(validateModuleFields({ ...base, conflicts: ["nope"] }, new Set(["x"])).join(), /unknown module/);
  assert.match(validateModuleFields({ ...base, conflicts: ["x"] }, new Set(["x"])).join(), /itself/);
});

test("a recorded module missing from the manifest is refused unless a compat mapping exists", () => {
  const known = new Set(["a", "b"]);
  assert.deepEqual(checkRecordedModules({ recorded: ["a", "b"], manifestIds: known, compat: {} }), { unknown: [], mapped: {} });
  assert.deepEqual(checkRecordedModules({ recorded: ["a", "gone"], manifestIds: known, compat: {} }).unknown, ["gone"]);
  const mapped = checkRecordedModules({ recorded: ["a", "gone"], manifestIds: known, compat: { gone: "b" } });
  assert.deepEqual(mapped, { unknown: [], mapped: { gone: "b" } });
  assert.deepEqual(checkRecordedModules({ recorded: ["gone"], manifestIds: known, compat: { gone: "also-missing" } }).unknown, ["gone"]);
});

function scratch(label) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), `agentchef-modules-${label}-`));
  return { codexHome: path.join(base, ".codex"), agentsHome: path.join(base, ".agents") };
}

function repair(target, flags) {
  return spawnSync(process.execPath, [
    path.join(root, "scripts/repair-install.mjs"), "--json", "--platform", process.platform === "win32" ? "windows" : "unix",
    "--codex-home", target.codexHome, "--agents-home", target.agentsHome, ...flags
  ], { cwd: root, encoding: "utf8", windowsHide: true, timeout: scaledTimeout(120000), env: { ...process.env, AGENTCHEF_CODEX_COMMAND: "agentchef-missing-fixture-command" } });
}

test("repair refuses an unknown module record before writing anything", () => {
  const target = scratch("unknown");
  fs.mkdirSync(target.codexHome, { recursive: true });
  const recordPath = path.join(target.codexHome, MODULE_RECORD_FILE);
  const record = `${JSON.stringify({ schemaVersion: 1, modules: ["codex-agents-md", "removed-module"] })}\n`;
  fs.writeFileSync(recordPath, record);
  const result = repair(target, ["--apply"]);
  assert.equal(result.status, 1);
  assert.match(JSON.parse(result.stdout).failures.join("\n"), /module record.*removed-module.*missing from the manifest/);
  assert.equal(fs.readFileSync(recordPath, "utf8"), record);
  assert.equal(fs.existsSync(path.join(target.codexHome, "AGENTS.md")), false);
});

test("repair writes the module record only after a full successful apply, and never on a preview", () => {
  const target = scratch("success");
  const preview = repair(target, []);
  assert.equal(fs.existsSync(path.join(target.codexHome, MODULE_RECORD_FILE)), false, preview.stderr);
  const applied = repair(target, ["--apply"]);
  assert.equal(applied.status, 0, applied.stderr || applied.stdout);
  const record = JSON.parse(fs.readFileSync(path.join(target.codexHome, MODULE_RECORD_FILE), "utf8"));
  assert.ok(record.modules.includes("codex-agents-md"));
  assert.ok(record.modules.every((id) => ids.has(id)));
});
