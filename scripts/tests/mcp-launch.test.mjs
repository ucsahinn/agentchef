import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { launchPlan } from "../../plugins/agentchef/scripts/mcp-launch.mjs";
import { renderClaudePluginMcp } from "../render-target-artifacts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("the plugin MCP launcher runs npx.cmd through cmd.exe on Windows and npx elsewhere", () => {
  const windows = launchPlan(["@playwright/mcp@0.0.83", "--isolated"], "win32");
  assert.ok(path.win32.isAbsolute(windows.command), windows.command);
  assert.equal(path.win32.basename(windows.command).toLowerCase(), "cmd.exe");
  assert.deepEqual(windows.args, ["/d", "/s", "/c", "npx.cmd", "-y", "@playwright/mcp@0.0.83", "--isolated"]);
  assert.equal(windows.env.NoDefaultCurrentDirectoryInExePath, "1", "cmd.exe must not resolve npx from the project folder");
  const unix = launchPlan(["@upstash/context7-mcp@4.1.1"], "linux");
  assert.equal(unix.command, "npx");
  assert.deepEqual(unix.args, ["-y", "@upstash/context7-mcp@4.1.1"]);
});

test("the plugin MCP launcher accepts only an exact version and plain arguments", () => {
  for (const pkg of ["@playwright/mcp", "@playwright/mcp@latest", "@playwright/mcp@^0.0.83", "chrome-devtools-mcp@1", "", "../evil@1.0.0"]) {
    assert.throws(() => launchPlan([pkg], "linux"), /exact package version/, pkg);
  }
  for (const arg of ["--x=a&b", "a|b", "$(id)", "a;b", "`id`"]) {
    assert.throws(() => launchPlan(["chrome-devtools-mcp@1.10.1", arg], "win32"), /shell syntax/, arg);
  }
});

test("every npx server the plugin ships is pinned to an exact version the launcher accepts", () => {
  const rendered = renderClaudePluginMcp(root);
  const committed = JSON.parse(fs.readFileSync(path.join(root, "plugins", "agentchef", "mcp", "claude.mcp.json"), "utf8"));
  assert.deepEqual(committed, rendered);
  assert.deepEqual(Object.keys(rendered.mcpServers).sort(), ["context7", "serena"]);
  for (const [name, server] of Object.entries(rendered.mcpServers)) {
    assert.equal(server.command, "node", `${name} starts through node on every platform`);
    if (name === "serena") {
      assert.deepEqual(server.args.slice(1), ["bridge", "--project-root", "${CLAUDE_PROJECT_DIR}"]);
      continue;
    }
    assert.equal(server.args[0], "${CLAUDE_PLUGIN_ROOT}/scripts/mcp-launch.mjs");
    assert.doesNotThrow(() => launchPlan(server.args.slice(1), "win32"), name);
  }
  const bridge = fs.readFileSync(path.join(root, "plugins", "agentchef", "scripts", "serena-pool.mjs"), "utf8");
  const template = fs.readFileSync(path.join(root, "templates", "codex", "serena-pool.mjs"), "utf8").replace(/\r\n/g, "\n");
  assert.equal(bridge.replace(/\r\n/g, "\n"), template, "the plugin bridge is byte-identical so it shares the pool manager");
});

test("an npx-cached server runs in the launcher's own process only for the exact pinned version", async () => {
  const { cachedEntryPoint } = await import("../../plugins/agentchef/scripts/mcp-launch.mjs");
  const os = await import("node:os");
  const cacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-npx-cache-"));
  try {
    const install = (hash, name, version, bin, files = {}) => {
      const packageRoot = path.join(cacheRoot, hash, "node_modules", ...name.split("/"));
      fs.mkdirSync(packageRoot, { recursive: true });
      fs.writeFileSync(path.join(cacheRoot, hash, "package.json"), JSON.stringify({ dependencies: { [name]: `^${version}` } }));
      fs.writeFileSync(path.join(packageRoot, "package.json"), JSON.stringify({ name, version, bin }));
      for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(packageRoot, file)), { recursive: true });
        fs.writeFileSync(path.join(packageRoot, file), text);
      }
      return packageRoot;
    };
    const current = install("a1", "@scope/server", "1.2.3", { server: "cli.js" }, { "cli.js": "" });
    install("b2", "@scope/server", "1.2.2", { server: "cli.js" }, { "cli.js": "" });
    install("c3", "escaper", "1.0.0", "../../../evil.js");
    install("d4", "missing-bin", "1.0.0", "cli.js");
    const nested = install("e5", "host", "1.0.0", "cli.js", { "cli.js": "" });
    const squat = path.join(cacheRoot, "e5", "node_modules", "squatted");
    fs.mkdirSync(squat, { recursive: true });
    fs.writeFileSync(path.join(squat, "package.json"), JSON.stringify({ name: "squatted", version: "9.9.9", bin: "cli.js" }));
    fs.writeFileSync(path.join(squat, "cli.js"), "");
    assert.ok(nested);
    assert.equal(cachedEntryPoint("squatted@9.9.9", { cacheRoot }), null, "a package that is only a dependency of another npx run is refused");
    assert.equal(cachedEntryPoint("@scope/server@1.2.3", { cacheRoot }), path.join(current, "cli.js"));
    assert.equal(cachedEntryPoint("@scope/server@1.2.4", { cacheRoot }), null, "another version falls back to npx");
    assert.equal(cachedEntryPoint("escaper@1.0.0", { cacheRoot }), null, "a bin outside the package is refused");
    assert.equal(cachedEntryPoint("missing-bin@1.0.0", { cacheRoot }), null, "a bin file that is not there is refused");
    assert.equal(cachedEntryPoint("anything@1.0.0", { cacheRoot: path.join(cacheRoot, "absent") }), null);
  } finally {
    fs.rmSync(cacheRoot, { recursive: true, force: true });
  }
});

test("the Windows Codex config starts the Serena bridge from CODEX_HOME without a shell", (t) => {
  const config = fs.readFileSync(path.join(root, "templates", "codex", "config.windows.toml"), "utf8").replace(/\r\n/g, "\n");
  const block = config.split("[mcp_servers.serena]\n")[1].split("\n[")[0];
  assert.match(block, /^command = "node"$/m);
  const args = JSON.parse(block.match(/^args = (\[.*\])$/m)[1]);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-serena home-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(path.join(home, "serena-pool.mjs"), "process.stdout.write(JSON.stringify(process.argv.slice(1)));\n");
  const result = spawnSync(process.execPath, args, { encoding: "utf8", env: { ...process.env, CODEX_HOME: home } });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [path.join(home, "serena-pool.mjs"), "bridge"]);
});
