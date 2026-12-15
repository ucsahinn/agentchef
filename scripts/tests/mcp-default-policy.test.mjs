import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const catalog = JSON.parse(fs.readFileSync(path.join(root, "catalog/mcp-servers.json"), "utf8"));

const mcpFiles = [
  ".gitignore",
  "catalog/mcp-servers.json",
  "scripts/validate-mcp-config.mjs",
  "scripts/lib/codex-exec.mjs",
  "scripts/lib/platform-command.mjs",
  "scripts/lib/secret-classifier.mjs",
  "templates/codex/config.windows.toml",
  "templates/codex/config.unix.toml",
  "templates/codex/profiles/full.config.toml",
  "templates/codex/profiles/multi-session.config.toml",
  "templates/codex/profiles/offline.config.toml",
  "templates/codex/profiles/team-worker.config.toml",
  "templates/codex/serena-pool.mjs"
];

function fixture(t, mutate) {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-mcppolicy-"));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  for (const rel of mcpFiles) {
    fs.mkdirSync(path.dirname(path.join(target, rel)), { recursive: true });
    fs.copyFileSync(path.join(root, rel), path.join(target, rel));
  }
  const file = path.join(target, "catalog/mcp-servers.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  mutate(data);
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  return spawnSync(process.execPath, [path.join(target, "scripts/validate-mcp-config.mjs")], { cwd: target, encoding: "utf8" });
}

test("every catalog server records the default policy questions", () => {
  for (const server of catalog.servers) {
    assert.equal(typeof server.defaultPolicy?.universal, "boolean", `${server.name} universal`);
    assert.equal(typeof server.defaultPolicy?.betterThanCli, "boolean", `${server.name} betterThanCli`);
    assert.ok(String(server.defaultPolicy?.alternative || "").length >= 8, `${server.name} alternative`);
  }
});

test("a default-on server must be universal and better than its CLI or skill alternative", () => {
  for (const server of catalog.servers.filter((entry) => entry.defaultEnabled === true)) {
    assert.equal(server.defaultPolicy.universal, true, server.name);
    assert.equal(server.defaultPolicy.betterThanCli, true, server.name);
  }
});

test("MCP validation rejects a default-on server that is not better than the CLI", (t) => {
  const result = fixture(t, (data) => { data.servers.find((s) => s.defaultEnabled === true).defaultPolicy.betterThanCli = false; });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /default-on MCP .* must be universal and better than its CLI or skill alternative/);
});

test("MCP validation rejects a server with no default policy", (t) => {
  const result = fixture(t, (data) => { delete data.servers[1].defaultPolicy; });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /must record defaultPolicy/);
});

test("the install docs list the default-on servers and how to disable them", () => {
  const defaults = catalog.servers.filter((s) => s.defaultEnabled === true).map((s) => s.name);
  for (const file of ["docs/install.md", "docs/install.tr.md"]) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    assert.match(text, /MCP disable list|MCP kapatma listesi/, file);
    for (const name of defaults) assert.ok(text.includes(`\`${name}\``), `${file} names ${name}`);
    assert.ok(text.includes("enabled = false"), file);
  }
});
