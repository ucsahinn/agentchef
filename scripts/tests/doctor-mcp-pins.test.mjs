import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { auditMcpPins, classifyPackageSpec, extractPackageSpec } from "../lib/doctor-mcp-pins.mjs";
const L = "@" + "latest";

test("classifyPackageSpec grades bare names, tags, ranges, and exact versions", () => {
  assert.equal(classifyPackageSpec("@playwright/mcp").severity, "high");
  assert.equal(classifyPackageSpec("@playwright/mcp" + L).severity, "high");
  assert.equal(classifyPackageSpec("pkg@next").severity, "high");
  assert.equal(classifyPackageSpec("pkg@^1.2.3").severity, "medium");
  assert.equal(classifyPackageSpec("pkg@~1.2.3").severity, "medium");
  assert.equal(classifyPackageSpec("pkg@1.x").severity, "medium");
  assert.equal(classifyPackageSpec("@upstash/context7-mcp@4.1.1").severity, "safe");
  assert.equal(classifyPackageSpec("pkg@1.0.0-beta.2").severity, "safe");
});

test("extractPackageSpec reads npx/uvx style launchers and skips local commands", () => {
  assert.equal(extractPackageSpec("npx", ["-y", "@x/y@1.0.0", "--flag"]), "@x/y@1.0.0");
  assert.equal(extractPackageSpec("npx.cmd", ["--yes", "pkg"]), "pkg");
  assert.equal(extractPackageSpec("cmd", ["/c", "npx", "-y", "pkg" + L]), "pkg" + L);
  assert.equal(extractPackageSpec("node", ["server.js"]), null);
  assert.equal(extractPackageSpec("uvx", ["tool@1.0.0"]), "tool@1.0.0");
});

test("auditMcpPins reports findings per server", () => {
  const result = auditMcpPins([
    { name: "a", command: "npx", args: ["-y", "pkg" + L] },
    { name: "b", command: "npx", args: ["-y", "pkg@^1.0.0"] },
    { name: "c", command: "npx", args: ["-y", "pkg@1.0.0"] },
    { name: "d", url: "https://example.invalid/mcp" }
  ]);
  assert.deepEqual(result.findings.map((f) => [f.server, f.severity]), [["a", "high"], ["b", "medium"]]);
  assert.equal(result.checked, 3);
});

test("shipped catalog and Codex templates carry no HIGH or MEDIUM pin finding", () => {
  const catalog = JSON.parse(fs.readFileSync(new URL("../../catalog/mcp-servers.json", import.meta.url), "utf8"));
  const servers = catalog.servers.filter((s) => s.package).map((s) => ({ name: s.name, command: "npx", args: ["-y", s.package] }));
  assert.deepEqual(auditMcpPins(servers).findings, []);
});

test("parseCodexMcpLaunchers reads command and args from a TOML config", async () => {
  const { parseCodexMcpLaunchers } = await import("../lib/doctor-mcp-pins.mjs");
  const toml = ['[mcp_servers.a]', 'enabled = false', 'command = "npx"', `args = ["-y", "pkg${L}"]`, '', '[mcp_servers.a.tools.x]', 'approval_mode = "prompt"', '', '[mcp_servers.b]', 'url = "https://example.invalid"', ''].join("\n");
  assert.deepEqual(parseCodexMcpLaunchers(toml), [{ name: "a", command: "npx", args: ["-y", "pkg" + L] }]);
  for (const rel of ["templates/codex/config.unix.toml", "templates/codex/config.windows.toml"]) {
    const text = fs.readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
    assert.deepEqual(auditMcpPins(parseCodexMcpLaunchers(text)).findings, [], rel);
  }
});
