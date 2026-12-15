import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { scaledTimeout } from "../lib/test-timeouts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function doctor(home, extraArgs = ["--include-global"]) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, ".codex"), AGENTS_HOME: path.join(home, ".agents"), CLAUDE_CONFIG_DIR: path.join(home, ".claude") };
  const result = spawnSync(process.execPath, ["scripts/codex-doctor.mjs", "--json", ...extraArgs], { cwd: root, encoding: "utf8", env, timeout: scaledTimeout(90_000), windowsHide: true });
  return { status: result.status, report: JSON.parse(result.stdout) };
}

test("doctor reports the repo-level MCP pin audit and observability readiness without --include-global", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-doctor-"));
  const { report } = doctor(home, []);
  assert.equal(report.mcpPins.shipped.findings.length, 0);
  assert.equal(report.observability.ready, report.observability.total);
  assert.equal(report.installedHealth.inspected, false);
});

test("doctor audits scratch-home hook wiring and flags a missing hook script and user MCP pins", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-doctor-"));
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(home, ".claude", "settings.json"), JSON.stringify({
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: 'node "$CLAUDE_CONFIG_DIR/hooks/gone.mjs"' }, { type: "command", command: 'node "${UNKNOWN_ROOT}/x.mjs"' }] }] }
  }));
  fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ mcpServers: { pw: { command: "npx", args: ["-y", "@playwright/mcp" + ("@" + "latest")] }, ok: { command: "npx", args: ["-y", "pkg@1.0.0"] } } }));
  const { status, report } = doctor(home);
  assert.equal(report.installedHealth.hooks.hookCount, 2);
  assert.equal(report.installedHealth.hooks.unchecked, 1);
  assert.equal(report.installedHealth.hooks.fingerprint.length, 64);
  assert.equal(status, 1);
  assert.ok(report.failures.some((line) => /Hook script is missing/.test(line)));
  assert.ok(report.warnings.some((line) => /User MCP pin HIGH: pw/.test(line)));
  assert.ok(report.warnings.some((line) => /1 path\(s\) could not be checked/.test(line)));
  assert.equal(report.mcpPins.user.checked, 2);
});
