import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { signalState, summarizeSignals } from "../lib/status-signals.mjs";
import { scaledTimeout } from "../lib/test-timeouts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("a missing, skipped, or uninspected signal is unknown, never ok", () => {
  assert.equal(signalState(undefined), "unknown");
  assert.equal(signalState(null), "unknown");
  assert.equal(signalState({ inspected: false, status: "ok" }), "unknown");
  assert.equal(signalState({ status: "skipped" }), "unknown");
  assert.equal(signalState({ status: "" }), "unknown");
  assert.equal(signalState({}), "unknown");
  assert.equal(signalState({ status: "mystery" }), "unknown");
});

test("measured signals keep their state", () => {
  assert.equal(signalState({ inspected: true, status: "ok" }), "ok");
  assert.equal(signalState({ status: "ok" }), "ok");
  assert.equal(signalState({ status: "attention" }), "attention");
  assert.equal(signalState({ status: "fail" }), "fail");
});

test("summarizeSignals counts unknown signals separately", () => {
  const summary = summarizeSignals({ a: { status: "ok" }, b: undefined, c: { status: "skipped" } });
  assert.deepEqual(summary.states, { a: "ok", b: "unknown", c: "unknown" });
  assert.equal(summary.unknownCount, 2);
});

test("codex-status --json reports skipped probes as unknown signals", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-signals-"));
  const result = spawnSync(process.execPath, ["scripts/codex-status.mjs", "--json", "--repo-only", "--no-log", "--redact-paths"], {
    cwd: root, encoding: "utf8", windowsHide: true, timeout: scaledTimeout(120_000),
    env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, ".codex"), AGENTS_HOME: path.join(home, ".agents"), CLAUDE_CONFIG_DIR: path.join(home, ".claude") }
  });
  const report = JSON.parse(result.stdout);
  assert.equal(report.signals.states.runtime, "unknown");
  assert.equal(report.signals.states.claudeTarget, "unknown");
  assert.ok(report.signals.unknownCount >= 2);
  const text = spawnSync(process.execPath, ["scripts/codex-status.mjs", "--repo-only", "--no-log", "--redact-paths"], {
    cwd: root, encoding: "utf8", windowsHide: true, timeout: scaledTimeout(120_000),
    env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, ".codex"), AGENTS_HOME: path.join(home, ".agents"), CLAUDE_CONFIG_DIR: path.join(home, ".claude") }
  });
  assert.match(text.stdout, /Signals: .*runtime=unknown/);
});

test("the Beyin relay runs only for this user's own home and never with the runtime checks skipped", { skip: process.platform !== "win32" }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-beyin-"));
  const marker = path.join(home, "called.txt");
  fs.mkdirSync(path.join(home, ".beyin"));
  fs.writeFileSync(path.join(home, ".beyin", "beyin.ps1"), [
    "Add-Content -LiteralPath (Join-Path $PSScriptRoot '..\\called.txt') -Value $args[0]",
    "Write-Output 'Saglik: 0 sorun'",
    "exit 0"
  ].join("\r\n"));
  const status = (claudeHome, ...extra) => {
    const result = spawnSync(process.execPath, ["scripts/codex-status.mjs", "--json", "--target", "claude", "--skip-claude-cli", "--no-log", "--redact-paths", ...extra], {
      cwd: root, encoding: "utf8", windowsHide: true, timeout: scaledTimeout(120_000),
      env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, ".codex"), AGENTS_HOME: path.join(home, ".agents"), CLAUDE_CONFIG_DIR: claudeHome }
    });
    return JSON.parse(result.stdout).beyin;
  };
  assert.equal(status(path.join(home, "scratch", ".claude")).status, "skipped");
  assert.equal(status(path.join(home, ".claude"), "--skip-runtime").status, "skipped");
  assert.equal(fs.existsSync(marker), false, "a skipped relay must not start Beyin");
  const live = status(path.join(home, ".claude"));
  assert.equal(live.inspected, true);
  assert.equal(live.health, "Saglik: 0 sorun");
  assert.equal(fs.readFileSync(marker, "utf8").trim(), "durum");
});
