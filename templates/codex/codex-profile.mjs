#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const [profile, ...codexArgs] = process.argv.slice(2);
const allowedProfiles = new Set(["full", "multi-session", "offline"]);
const allowedMcpServers = new Set([
  "openaiDeveloperDocs", "context7", "sequential-thinking", "playwright", "chrome-devtools", "serena", "codebase-memory",
  "github", "figma", "linear", "notion", "sentry", "vercel", "supabase"
]);
if (!profile || codexArgs.length === 0 || !allowedProfiles.has(profile)) {
  console.error("Usage: node codex-profile.mjs <profile-name> <codex arguments...>");
  process.exit(2);
}

const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
const profilePath = path.join(codexHome, `${profile}.config.toml`);
if (!fs.existsSync(profilePath)) {
  console.error(`Codex profile not found: ${profilePath}`);
  process.exit(2);
}

const overrides = [];
let states = 0;
// Codex does not start on an override for a server its config no longer has.
const configPath = path.join(codexHome, "config.toml");
const config = fs.existsSync(configPath) ? fs.readFileSync(configPath, "utf8") : "";
// A server can be written as its own table, as a dotted key, inside a plain
// [mcp_servers] table, or inside one inline table.
const root = String.raw`["']?mcp_servers["']?`;
const sharedTable = new RegExp(String.raw`^\s*\[\s*${root}\s*\][^\n]*\n((?:(?!\s*\[)[^\n]*(?:\n|$))*)`, "m").exec(config)?.[1] ?? "";
const inlineTable = new RegExp(String.raw`^\s*${root}\s*=\s*\{([^\n]*)`, "m").exec(config)?.[1] ?? "";
function isConfigured(server) {
  const name = String.raw`["']?${server}["']?\s*`;
  return new RegExp(String.raw`^\s*\[?\s*${root}\s*\.\s*${name}[.\]=]`, "m").test(config)
    || new RegExp(String.raw`^\s*${name}[.=]`, "m").test(sharedTable)
    || new RegExp(String.raw`(?:^|[{,\s])${name}[.=]`).test(inlineTable);
}
const text = fs.readFileSync(profilePath, "utf8");
for (const table of text.split(/(?=^\[)/m)) {
  const match = /^\[mcp_servers\.([A-Za-z0-9_-]+)\]\s*\r?\n([\s\S]*)$/.exec(table);
  if (!match) continue;
  if (!allowedMcpServers.has(match[1])) continue;
  const enabled = /^\s*enabled\s*=\s*(true|false)\s*$/m.exec(match[2]);
  if (!enabled) continue;
  states += 1;
  if (isConfigured(match[1])) overrides.push("-c", `mcp_servers.${match[1]}.enabled=${enabled[1]}`);
}
if (states === 0) {
  console.error(`No MCP enablement states found in: ${profilePath}`);
  process.exit(2);
}

// A native install ships codex.exe with no codex.cmd shim, so the first PATH
// entry that holds either wins, the way a shell resolves it. This file is
// installed on its own and cannot import the repository's helpers.
function pathWithoutRelativeEntries() {
  const key = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") || "PATH";
  const kept = String(process.env[key] || "").split(path.delimiter)
    .filter((entry) => entry && path.isAbsolute(entry.replace(/^"|"$/g, "")));
  return { [key]: kept.join(path.delimiter) };
}

function resolveWindowsCodex() {
  const extensions = [".exe", ".cmd"];
  for (const entry of String(process.env.PATH || "").split(path.delimiter).filter(Boolean)) {
    const directory = entry.replace(/^"|"$/g, "");
    // A relative entry resolves against the current directory, which a cloned repo controls.
    if (!path.isAbsolute(directory)) continue;
    for (const extension of extensions) {
      const candidate = path.join(directory, `codex${extension}`);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // not in this directory
      }
    }
  }
  return null;
}

const commandArgs = [...overrides, ...codexArgs];
let result;
if (process.platform === "win32") {
  const resolved = resolveWindowsCodex();
  const native = Boolean(resolved && resolved.toLowerCase().endsWith(".exe"));
  // Only the cmd.exe shim path re-parses arguments, so only it needs the metacharacter guard.
  if (!native && codexArgs.some((arg) => /[&|<>()^%"!\r\n]/.test(arg))) {
    console.error("Unsafe Windows shell metacharacter in Codex argument. Invoke Codex directly for this command.");
    process.exit(2);
  }
  const shell = process.env.ComSpec && path.isAbsolute(process.env.ComSpec)
    ? process.env.ComSpec
    : path.join(process.env.SystemRoot || "C:\\Windows", "System32", "cmd.exe");
  result = native
    ? spawnSync(resolved, commandArgs, { stdio: "inherit", windowsHide: true })
    // The npm shim goes through cmd.exe, by absolute path so the cwd cannot supply one.
    : spawnSync(shell,["/d", "/s", "/c", "codex.cmd", ...commandArgs], {
      stdio: "inherit",
      windowsHide: true,
      // Never resolve codex.cmd from the current directory (a cloned repo could plant one).
      // cmd.exe searches PATH again, so relative entries are dropped as well.
      env: {
        ...process.env,
        NoDefaultCurrentDirectoryInExePath: "1",
        ...pathWithoutRelativeEntries()
      }
    });
} else {
  result = spawnSync("codex", commandArgs, { stdio: "inherit" });
}
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
