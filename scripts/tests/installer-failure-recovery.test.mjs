import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { scaledTimeout } from "../lib/test-timeouts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const windows = process.platform === "win32";
const script = path.join(root, "scripts", "install.ps1");

// Preloaded into every node child of the installer: injects stderr noise and
// failures into the named helpers without touching the helpers themselves.
const preload = `
const path = require("node:path");
const helper = path.basename(process.argv[1] || "");
const command = process.argv[2];
const faults = (process.env.FAULTS || "").split(",");
if (helper === "install-pinned-skill.mjs") {
  if (command === "--rollback-receipt") {
    process.stderr.write("injected skill rollback warning\\n");
  } else {
    process.stderr.write("(node:1) Warning: injected skill warning\\n");
    process.stdout.write(JSON.stringify({ outcome: "installed", compensation: { receiptPath: process.env.FAULT_RECEIPT } }) + "\\n");
  }
  process.exit(0);
}
if (helper === "write-backup-manifest.mjs" && faults.includes("manifest-warning")) {
  process.stderr.write("(node:1) Warning: injected manifest warning\\n");
}
if (helper === "refresh-installed-plugin.mjs" && faults.includes("refresh-failure")) {
  process.exit(1);
}
if (helper === "operation-journal.mjs" && command === "rollback") {
  process.stderr.write("injected journal rollback warning\\n");
}
`;

function output(result) {
  return `${result.stdout || ""}\n${result.stderr || ""}`.trim();
}

function quote(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

function fixture(context) {
  if (!windows) {
    context.skip("PowerShell installer integration requires Windows");
    return null;
  }
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-ps-recovery-"));
  context.after(() => fs.rmSync(fixtureRoot, { force: true, recursive: true }));
  const codexHome = path.join(fixtureRoot, "codex");
  const agentsHome = path.join(fixtureRoot, "agents");
  const preloadPath = path.join(fixtureRoot, "preload.cjs");
  const catalogPath = path.join(fixtureRoot, "skills.json");
  fs.writeFileSync(preloadPath, preload);
  fs.writeFileSync(catalogPath, JSON.stringify({
    skillsCliVersion: "1.0.0",
    skills: [{ name: "fixture-skill", package: "fixture/skill", commit: "0".repeat(40), skill: "fixture-skill", install: true }]
  }));
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(ci|no_color|force_color|term|npm_config_cache|git_config_(count|key_0|value_0))$/i.test(key)) delete env[key];
  }
  Object.assign(env, {
    CODEX_HOME: codexHome,
    AGENTS_HOME: agentsHome,
    CLAUDE_CONFIG_DIR: path.join(fixtureRoot, "claude"),
    HOME: path.join(fixtureRoot, "home"),
    USERPROFILE: path.join(fixtureRoot, "home"),
    // Without a profile folder, PowerShell writes this cache into the repository.
    PSModuleAnalysisCachePath: path.join(fixtureRoot, "ModuleAnalysisCache"),
    AGENTCHEF_CODEX_COMMAND: "agentchef-test-missing-command",
    AGENTCHEF_TEST_MODE: "1",
    AGENTCHEF_TEST_SKILLS_CATALOG: catalogPath,
    FAULT_RECEIPT: path.join(fixtureRoot, "receipt.json"),
    NODE_OPTIONS: `--require "${preloadPath.replaceAll("\\", "/")}"`
  });
  return { fixtureRoot, codexHome, agentsHome, env };
}

function run(state, args, { faults = "", cwd = root } = {}) {
  return spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", ...args], {
    cwd,
    env: { ...state.env, FAULTS: faults },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: scaledTimeout(300000),
    windowsHide: true
  });
}

function journal(codexHome) {
  const backups = path.join(codexHome, "backups");
  const name = fs.readdirSync(backups).find((entry) => fs.statSync(path.join(backups, entry)).isDirectory());
  return JSON.parse(fs.readFileSync(path.join(backups, name, ".agentchef-operation-journal.json"), "utf8"));
}

const lockOf = (home) => path.join(home, ".agentchef-operation.lock");

test("PowerShell installer survives helper stderr warnings and restores the caller environment", (context) => {
  const state = fixture(context);
  if (!state) return;
  const command = [
    `& ${quote(script)} -PlainOutput -InstallSkills`,
    "$code = $LASTEXITCODE",
    "$leaked = @('CI','NO_COLOR','FORCE_COLOR','TERM','npm_config_cache','GIT_CONFIG_COUNT','GIT_CONFIG_KEY_0','GIT_CONFIG_VALUE_0' | Where-Object { Test-Path ('Env:' + $_) })",
    "Write-Host ('LEAKED=[' + ($leaked -join ',') + ']')",
    "exit $code"
  ].join("; ");
  const result = run(state, ["-Command", command], { faults: "manifest-warning" });
  assert.equal(result.status, 0, output(result));
  assert.match(output(result), /installed skill: fixture-skill/);
  assert.match(output(result), /LEAKED=\[\]/);
  assert.equal(journal(state.codexHome).state, "complete");
  assert.equal(fs.existsSync(path.join(state.codexHome, "AGENTS.md")), true);
});

test("PowerShell installer finishes rollback and unlock when rollback helpers write to stderr", (context) => {
  const state = fixture(context);
  if (!state) return;
  const result = run(state, ["-File", script, "-PlainOutput", "-InstallSkills"], { faults: "refresh-failure" });
  assert.notEqual(result.status, 0, output(result));
  assert.match(output(result), /injected skill rollback warning/);
  assert.match(output(result), /injected journal rollback warning/);
  assert.equal(journal(state.codexHome).state, "failed");
  assert.equal(fs.existsSync(path.join(state.codexHome, "AGENTS.md")), false, "rollback must remove the new file");
  assert.equal(fs.existsSync(lockOf(state.codexHome)), false);
  assert.equal(fs.existsSync(lockOf(state.agentsHome)), false);
});

test("PowerShell installer releases its first lock and names the held second lock", (context) => {
  const state = fixture(context);
  if (!state) return;
  // Locks are taken in sorted order: agents first, codex second.
  const held = lockOf(state.codexHome);
  const owner = `${JSON.stringify({ pid: 12345, operation: "install", id: "another-operation" })}\n`;
  fs.mkdirSync(held, { recursive: true });
  fs.writeFileSync(path.join(held, "owner.json"), owner);
  const result = run(state, ["-File", script, "-PlainOutput", "-NoBackup"]);
  assert.notEqual(result.status, 0, output(result));
  const text = output(result).replace(/\r?\n/g, "");
  assert.match(text, /Another AgentChef operation is already in progress/);
  assert.ok(text.includes(`Lock: ${held}`), `error must name the held lock ${held}:\n${output(result)}`);
  assert.equal(fs.existsSync(lockOf(state.agentsHome)), false, "own first lock must not be left behind");
  assert.equal(fs.readFileSync(path.join(held, "owner.json"), "utf8"), owner, "another owner's lock must stay");
});

test("PowerShell installer preflight works from another directory and returns the caller to it", (context) => {
  const state = fixture(context);
  if (!state) return;
  const command = `& ${quote(script)} -PlainOutput -WhatIf; $code = $LASTEXITCODE; Write-Host ('CWD=' + (Get-Location).Path); exit $code`;
  const result = run(state, ["-Command", command], { cwd: state.fixtureRoot });
  assert.equal(result.status, 0, output(result));
  assert.ok(output(result).toLowerCase().includes(`cwd=${state.fixtureRoot.toLowerCase()}`), output(result));
});
