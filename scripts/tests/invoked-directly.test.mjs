import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function scratch(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-direct-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test("installer scripts still run from a checkout reached through a link", (t) => {
  const link = path.join(scratch(t), "checkout");
  fs.symlinkSync(root, link, "junction");
  t.after(() => fs.rmSync(link, { force: true, recursive: false }));
  for (const script of ["scripts/lib/installer-safety-preflight.mjs", "scripts/upsert-marketplace-entry.mjs", "scripts/lib/operation-journal.mjs", "scripts/codex-process-hygiene.mjs"]) {
    const run = (base) => spawnSync(process.execPath, [path.join(base, script), "--not-an-option"], { encoding: "utf8", timeout: 20_000 });
    const direct = run(root);
    const linked = run(link);
    assert.notEqual(`${direct.stdout}${direct.stderr}`, "", `${script} says something without arguments`);
    assert.equal(linked.status, direct.status, `${script} through a link`);
    assert.notEqual(`${linked.stdout}${linked.stderr}`, "", `${script} did nothing through a link`);
  }
});

test("the profile launcher overrides only servers the config still has", (t) => {
  const home = scratch(t);
  const bin = path.join(home, "bin");
  fs.mkdirSync(bin);
  const log = path.join(home, "args.txt");
  if (process.platform === "win32") fs.writeFileSync(path.join(bin, "codex.cmd"), `@echo %*> "${log}"\r\n`);
  else fs.writeFileSync(path.join(bin, "codex"), `#!/bin/sh\necho "$@" > "${log}"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(home, "full.config.toml"), "[mcp_servers.serena]\nenabled = true\n\n[mcp_servers.playwright]\nenabled = true\n");
  const env = { ...process.env, CODEX_HOME: home };
  for (const key of Object.keys(env)) if (key.toUpperCase() === "PATH") env[key] = `${bin}${path.delimiter}${env[key]}`;
  const absent = '# playwright removed\n[projects."/work/playwright"]\ntrust_level = "trusted"\n';
  const forms = {
    table: `${absent}\n[mcp_servers.serena]\ncommand = "node"\n`,
    dotted: `mcp_servers.serena.command = "node"\n${absent}`,
    "dotted inline": `mcp_servers.serena = { command = "node" }\n${absent}`,
    "shared table": `${absent}\n[mcp_servers]\n# playwright = {}\nserena = { command = "node" }\n\n[features]\nplaywright = true\n`,
    inline: `mcp_servers = { serena = { command = "node" } }\n${absent}`
  };
  for (const [form, config] of Object.entries(forms)) {
    fs.writeFileSync(path.join(home, "config.toml"), config);
    const result = spawnSync(process.execPath, [path.join(root, "templates/codex/codex-profile.mjs"), "full", "mcp", "list"], { encoding: "utf8", timeout: 20_000, env });
    assert.equal(result.status, 0, result.stderr);
    const args = fs.readFileSync(log, "utf8");
    assert.match(args, /mcp_servers\.serena\.enabled=true/, form);
    assert.doesNotMatch(args, /playwright/, form);
  }
});
