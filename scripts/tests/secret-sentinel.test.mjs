import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { scaledTimeout } from "../lib/test-timeouts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const platform = process.platform === "win32" ? "windows" : "unix";

// A made-up secret, built at run time so no credential-shaped literal sits in the repo.
function sentinel() {
  return `SENT${"INEL"}${crypto.randomBytes(10).toString("hex")}`;
}

function scratch(secret) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-sentinel-"));
  const codexHome = path.join(home, ".codex");
  const agentsHome = path.join(home, ".agents");
  const claudeHome = path.join(home, ".claude");
  fs.mkdirSync(codexHome, { recursive: true });
  fs.mkdirSync(claudeHome, { recursive: true });
  // The secret sits where a real one would: user config files and the environment.
  fs.writeFileSync(path.join(codexHome, "config.toml"), `model = "x"\n[mcp_servers.mine]\ncommand = "npx"\nargs = ["-y", "pkg@1.0.0"]\nenv = { API_KEY = "${secret}" }\n`);
  fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ mcpServers: { mine: { command: "npx", args: ["-y", "pkg@1.0.0"], env: { API_KEY: secret } } } }));
  fs.writeFileSync(path.join(claudeHome, "settings.json"), JSON.stringify({
    env: { ANTHROPIC_API_KEY: secret },
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: `node "${path.join(claudeHome, "hooks", "x.mjs")}" --token ${secret}` }] }] }
  }));
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: codexHome,
    AGENTS_HOME: agentsHome,
    CLAUDE_CONFIG_DIR: claudeHome,
    OPENAI_API_KEY: secret,
    ANTHROPIC_API_KEY: secret,
    GITHUB_TOKEN: secret,
    AGENTCHEF_CODEX_COMMAND: "agentchef-missing-fixture-command"
  };
  return { home, codexHome, agentsHome, claudeHome, env };
}

const surfaces = (s) => [
  ["doctor json", "scripts/codex-doctor.mjs", ["--json", "--include-global"]],
  ["doctor text", "scripts/codex-doctor.mjs", ["--include-global"]],
  ["status json", "scripts/codex-status.mjs", ["--json", "--repo-only", "--no-log"]],
  ["status text", "scripts/codex-status.mjs", ["--repo-only", "--no-log", "--details"]],
  ["plan", "scripts/plan-install.mjs", ["--all", "--platform", platform]],
  ["repair preview", "scripts/repair-install.mjs", ["--json", "--platform", platform, "--codex-home", s.codexHome, "--agents-home", s.agentsHome]],
  ["remove preview", "scripts/remove-install.mjs", ["--json", "--dry-run", "--platform", platform, "--codex-home", s.codexHome, "--agents-home", s.agentsHome, "--home", s.home]],
  ["claude install preview", "scripts/install-claude-target.mjs", ["--dry-run", "--json", "--platform", platform, "--claude-home", s.claudeHome, "--claude-json", path.join(s.home, ".claude.json"), "--agents-home", s.agentsHome, "--home", s.home]]
];

test("a secret in the environment and in user config never appears in doctor, status, or install output (R24)", () => {
  const secret = sentinel();
  const s = scratch(secret);
  for (const [label, script, args] of surfaces(s)) {
    const result = spawnSync(process.execPath, [path.join(root, script), ...args], {
      cwd: root, encoding: "utf8", windowsHide: true, timeout: scaledTimeout(120_000), env: s.env, maxBuffer: 64 * 1024 * 1024
    });
    assert.ok(result.status !== null, `${label} did not finish`);
    const output = `${result.stdout}\n${result.stderr}`;
    assert.ok(output.trim().length > 0, `${label} printed nothing, so the check proves nothing`);
    assert.equal(output.includes(secret), false, `${label} leaked the sentinel`);
    // Not even a fragment long enough to be a useful prefix.
    assert.equal(output.includes(secret.slice(0, 12)), false, `${label} leaked a sentinel prefix`);
  }
  fs.rmSync(s.home, { recursive: true, force: true });
});
