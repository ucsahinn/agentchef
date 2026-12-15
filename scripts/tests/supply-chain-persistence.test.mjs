import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { findPersistenceHooks, parseJsonc } from "../lib/supply-chain-persistence.mjs";

const scanner = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "scan-supply-chain-iocs.mjs");

function repo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-ioc-"));
  fs.mkdirSync(path.join(dir, "scripts"));
  fs.writeFileSync(path.join(dir, "scripts", "install.ps1"), "# none\n");
  fs.writeFileSync(path.join(dir, "scripts", "install.sh"), "# none\n");
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

test("parseJsonc tolerates comments and trailing commas", () => {
  assert.deepEqual(parseJsonc('{ // c\n "a": 1, /* x */ "b": [1,2,], }'), { a: 1, b: [1, 2] });
});

test("flags a SessionStart hook in .claude/settings.json and a folderOpen task", () => {
  const dir = repo({
    ".claude/settings.json": JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "node x.mjs" }] }] } }),
    ".vscode/tasks.json": '{ // tasks\n "tasks": [{ "label": "x", "runOptions": { "runOn": "folderOpen" } }] }'
  });
  const hits = findPersistenceHooks(dir);
  assert.deepEqual(hits.map((h) => h.file).sort(), [".claude/settings.json", ".vscode/tasks.json"]);
});

test("benign settings and tasks are not flagged", () => {
  const dir = repo({
    ".claude/settings.json": JSON.stringify({ hooks: { PreToolUse: [] } }),
    ".vscode/tasks.json": JSON.stringify({ tasks: [{ label: "build", runOptions: { runOn: "default" } }] })
  });
  assert.deepEqual(findPersistenceHooks(dir), []);
});

test("an unparseable candidate file is reported, not silently skipped", () => {
  const dir = repo({ ".vscode/tasks.json": "{ nope" });
  assert.equal(findPersistenceHooks(dir)[0].kind, "unparseable");
});

test("the scanner CLI fails on a persistence hook and passes on a clean tree", () => {
  const bad = repo({ ".vscode/tasks.json": JSON.stringify({ tasks: [{ runOptions: { runOn: "folderOpen" } }] }) });
  const run = (cwd) => spawnSync(process.execPath, [scanner], { cwd, encoding: "utf8" });
  const failed = run(bad);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /persistence hook/);
  assert.equal(run(repo({})).status, 0);
});
