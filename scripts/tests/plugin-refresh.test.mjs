import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { windowsShell } from "../lib/platform-command.mjs";
import {
  PLUGIN_ID,
  commandInvocation,
  refreshInstalledPlugin
} from "../refresh-installed-plugin.mjs";

const expectedVersion = "0.5.61";
const script = fileURLToPath(new URL("../refresh-installed-plugin.mjs", import.meta.url));

function listResult(installed = []) {
  return {
    status: 0,
    stdout: JSON.stringify({ installed }),
    stderr: ""
  };
}

function installedPlugin(version) {
  return {
    pluginId: PLUGIN_ID,
    name: "agentchef",
    version,
    installed: true,
    enabled: true
  };
}

test("wraps Windows cmd shims through cmd.exe", () => {
  assert.deepEqual(
    commandInvocation("codex.cmd", ["plugin", "list", "--json"], "win32"),
    {
      executable: windowsShell(),
      args: ["/d", "/s", "/c", "codex.cmd", "plugin", "list", "--json"]
    }
  );
});

test("does not install the managed plugin for users who never installed it", () => {
  const calls = [];
  const result = refreshInstalledPlugin({
    expectedVersion,
    runCodex(args) {
      calls.push(args);
      return listResult();
    }
  });

  assert.equal(result.status, "not-installed");
  assert.deepEqual(calls, [["plugin", "list", "--json"]]);
});

test("leaves a current installed plugin untouched", () => {
  const calls = [];
  const result = refreshInstalledPlugin({
    expectedVersion,
    runCodex(args) {
      calls.push(args);
      return listResult([installedPlugin(expectedVersion)]);
    }
  });

  assert.equal(result.status, "current");
  assert.deepEqual(calls, [["plugin", "list", "--json"]]);
});

test("plans a stale installed-plugin cache refresh without writing", () => {
  const calls = [];
  const result = refreshInstalledPlugin({
    expectedVersion,
    runCodex(args) {
      calls.push(args);
      return listResult([installedPlugin("0.5.57")]);
    }
  });

  assert.equal(result.status, "planned");
  assert.equal(result.currentVersion, "0.5.57");
  assert.equal(result.expectedVersion, expectedVersion);
  assert.deepEqual(calls, [["plugin", "list", "--json"]]);
});

test("refreshes a stale installed-plugin cache in place and verifies the result", () => {
  const calls = [];
  let listCount = 0;
  const result = refreshInstalledPlugin({
    apply: true,
    expectedVersion,
    runCodex(args) {
      calls.push(args);
      if (args[1] === "add") {
        return { status: 0, stdout: JSON.stringify({ version: expectedVersion }), stderr: "" };
      }
      listCount += 1;
      return listResult([
        installedPlugin(listCount === 1 ? "0.5.57" : expectedVersion)
      ]);
    }
  });

  assert.equal(result.status, "refreshed");
  assert.deepEqual(calls, [
    ["plugin", "list", "--json"],
    ["plugin", "add", PLUGIN_ID, "--json"],
    ["plugin", "list", "--json"]
  ]);
});

test("fails instead of claiming success when a stale plugin cannot be refreshed", () => {
  assert.throws(
    () => refreshInstalledPlugin({
      apply: true,
      expectedVersion,
      runCodex(args) {
        if (args[1] === "add") {
          return { status: 1, stdout: "", stderr: "fixture add failure" };
        }
        return listResult([installedPlugin("0.5.57")]);
      }
    }),
    /fixture add failure/
  );
});

test("reports a post-commit plugin refresh as uncertain instead of claiming rollback", () => {
  let listCount = 0;
  const result = refreshInstalledPlugin({
    apply: true,
    expectedVersion,
    runCodex(args) {
      if (args[1] === "add") {
        return { status: 0, stdout: "", stderr: "" };
      }
      listCount += 1;
      return listCount === 1
        ? listResult([installedPlugin("0.5.57")])
        : { status: 1, stdout: "", stderr: "post-refresh fixture failure" };
    }
  });

  assert.equal(result.status, "refresh-uncertain");
  assert.equal(result.externalMutationApplied, true);
  assert.equal(result.previousVersion, "0.5.57");
  assert.match(result.warning, /post-refresh verification/i);
});

test("treats a missing Codex CLI as a safe no-op", () => {
  const result = refreshInstalledPlugin({
    expectedVersion,
    runCodex() {
      return {
        status: null,
        stdout: "",
        stderr: "",
        error: Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" })
      };
    }
  });

  assert.equal(result.status, "unavailable");
  assert.match(result.warning, /not available/i);
});
test("treats an empty plugin-list response as an unavailable inspection", () => {
  const result = refreshInstalledPlugin({
    expectedVersion,
    runCodex() {
      return { status: 0, stdout: "", stderr: "" };
    }
  });

  assert.equal(result.status, "unavailable");
  assert.match(result.warning, /empty output/i);
});

test("a same-version cache whose files differ from the local source is refreshed", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-plugin-drift-"));
  try {
    const codexHome = path.join(root, "codex");
    const source = path.join(root, "agents", "plugins", "sources", "agentchef");
    const cache = path.join(codexHome, "plugins", "cache", "agentchef", "agentchef", expectedVersion);
    for (const directory of [path.join(source, "scripts"), path.join(cache, "scripts")]) fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(source, "scripts", "hygiene.mjs"), "fixed\n");
    fs.writeFileSync(path.join(cache, "scripts", "hygiene.mjs"), "old\n");
    const plugin = { ...installedPlugin(expectedVersion), marketplaceName: "agentchef", source: { source: "local", path: source } };
    const runCodex = (calls) => (args) => {
      calls.push(args.join(" "));
      if (args[1] === "add") fs.copyFileSync(path.join(source, "scripts", "hygiene.mjs"), path.join(cache, "scripts", "hygiene.mjs"));
      return args[1] === "list" ? listResult([plugin]) : { status: 0, stdout: "{}", stderr: "" };
    };

    const previewCalls = [];
    const preview = refreshInstalledPlugin({ expectedVersion, codexHome, runCodex: runCodex(previewCalls) });
    assert.equal(preview.status, "content-drift", "the same version alone must not count as current");
    assert.equal(preview.driftFiles, 1);
    assert.ok(!previewCalls.some((call) => call.startsWith("plugin add")), "a preview never refreshes");

    const applyCalls = [];
    const applied = refreshInstalledPlugin({ expectedVersion, codexHome, apply: true, runCodex: runCodex(applyCalls) });
    assert.equal(applied.status, "refreshed");
    assert.ok(applyCalls.some((call) => call.startsWith("plugin add")));
    assert.equal(fs.readFileSync(path.join(cache, "scripts", "hygiene.mjs"), "utf8"), "fixed\n");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("refreshes a plugin still listed under the legacy marketplace with that id", () => {
  const calls = [];
  const legacyId = "agentchef@codex-chef";
  const stale = { ...installedPlugin("0.5.57"), pluginId: legacyId, marketplaceName: "codex-chef" };
  const result = refreshInstalledPlugin({
    apply: true,
    expectedVersion,
    runCodex(args) {
      calls.push(args);
      if (args[1] === "add") return { status: 0, stdout: "{}", stderr: "" };
      return listResult([calls.some((call) => call[1] === "add") ? { ...stale, version: expectedVersion } : stale]);
    }
  });
  assert.equal(result.status, "refreshed");
  assert.deepEqual(calls.find((call) => call[1] === "add"), ["plugin", "add", legacyId, "--json"]);
});

test("a timed-out plugin list is tried once more before the refresh is skipped", () => {
  const timeout = { error: Object.assign(new Error("spawnSync ETIMEDOUT"), { code: "ETIMEDOUT" }) };
  const run = (answers) => {
    let calls = 0;
    const result = refreshInstalledPlugin({ expectedVersion: "1.2.0", runCodex: () => answers[calls++] });
    return { calls, status: result.status };
  };
  assert.deepEqual(run([timeout, listResult([installedPlugin("1.1.0")])]), { calls: 2, status: "planned" });
  assert.deepEqual(run([timeout, timeout]), { calls: 2, status: "unavailable" });
});

test("logs the elapsed time of every plugin list and marks a missing CLI apart from a slow one", () => {
  const timeout = { error: Object.assign(new Error("spawnSync ETIMEDOUT"), { code: "ETIMEDOUT" }) };
  const lines = [];
  const slow = refreshInstalledPlugin({ expectedVersion, runCodex: () => timeout, log: (line) => lines.push(line) });
  assert.equal(slow.reason, undefined);
  assert.equal(lines.length, 2);
  for (const line of lines) assert.match(line, /codex plugin list took \d+ ms \(timed out\)/);
  const missing = refreshInstalledPlugin({
    expectedVersion,
    runCodex: () => ({ error: Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" }) })
  });
  assert.equal(missing.reason, "cli-missing");
});

test("the refresh is skipped only when chef asks for it; a direct installer run still lists the plugins", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-refresh-deferred-"));
  const calls = path.join(home, "calls.log");
  const windows = process.platform === "win32";
  const codex = path.join(home, windows ? "codex.cmd" : "codex");
  fs.writeFileSync(codex, windows
    ? `@echo %*>>"${calls}"\r\n@echo {"installed":[]}\r\n`
    : `#!/bin/sh\necho "$@" >>"${calls}"\necho '{"installed":[]}'\n`, { mode: 0o755 });
  const run = (deferred) => {
    const env = { ...process.env, AGENTCHEF_CODEX_COMMAND: codex, AGENTS_HOME: path.join(home, ".agents") };
    delete env.AGENTCHEF_PLUGIN_REFRESH_DEFERRED;
    if (deferred !== undefined) env.AGENTCHEF_PLUGIN_REFRESH_DEFERRED = deferred;
    const result = spawnSync(process.execPath, [script, "--apply", "--json", "--codex-home", path.join(home, ".codex")], { env, encoding: "utf8", windowsHide: true, timeout: 60000 });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout).status;
  };
  assert.equal(run("1"), "deferred");
  assert.ok(!fs.existsSync(calls), "no codex call while chef owns the refresh");
  assert.equal(run(undefined), "not-installed");
  assert.equal(run("0"), "not-installed");
  assert.equal(fs.readFileSync(calls, "utf8").trim().split("\n").length, 2);
  fs.rmSync(home, { recursive: true, force: true });
});
