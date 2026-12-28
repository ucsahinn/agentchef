#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnHarnessCli, windowsShell } from "./lib/platform-command.mjs";

import { identity, retiredPluginNames } from "./lib/identity.mjs";

export const PLUGIN_ID = identity.pluginId;
export const LEGACY_PLUGIN_ID = identity.legacyPluginId;
const PLUGIN_NAME = identity.pluginName;

// The installed id follows the personal marketplace's name: an un-migrated
// home still publishes the plugin under its legacy marketplace name.
export function resolvePluginId(agentsHome = process.env.AGENTS_HOME || path.join(os.homedir(), ".agents")) {
  try {
    const marketplace = JSON.parse(fs.readFileSync(path.join(agentsHome, "plugins", "marketplace.json"), "utf8").replace(/^\uFEFF/, ""));
    const name = typeof marketplace?.name === "string" && marketplace.name.trim() ? marketplace.name.trim() : identity.marketplaceName;
    return `${PLUGIN_NAME}@${name}`;
  } catch {
    return PLUGIN_ID;
  }
}
const scriptPath = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(scriptPath), "..");

function commandFailure(result, fallback, codexHome) {
  const detail = [result?.stderr, result?.stdout]
    .filter(Boolean)
    .join("\n")
    .trim()
    .slice(0, 1200);
  const message = detail || result?.error?.message || fallback;
  return codexHome
    ? message.split(path.resolve(codexHome)).join("${CODEX_HOME}")
    : message;
}

function parseInstalledPlugins(result, codexHome, phase) {
  if (result?.error?.code === "ENOENT") {
    return {
      unavailable: true,
      reason: "cli-missing",
      warning: "Codex CLI is not available; installed plugin cache refresh was skipped."
    };
  }
  if (result?.error) {
    return {
      unavailable: true,
      warning: `Codex plugin inspection is unavailable; cache refresh was skipped (${commandFailure(result, result.error.message, codexHome)}).`
    };
  }
  if (result?.status !== 0) {
    return {
      unavailable: true,
      warning: `Codex plugin inspection is unavailable; cache refresh was skipped (${commandFailure(result, `exit code ${result?.status}`, codexHome)}).`
    };
  }

  const rawOutput = typeof result.stdout === "string" ? result.stdout.trim() : "";
  if (!rawOutput) {
    return {
      unavailable: true,
      warning: `Codex plugin ${phase} returned empty output; plugin cache refresh was skipped.`
    };
  }

  let payload;
  try {
    payload = JSON.parse(rawOutput);
  } catch (error) {
    throw new Error(`Codex plugin ${phase} returned invalid JSON: ${error.message}`);
  }
  const installed = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.installed)
      ? payload.installed
      : null;
  if (!installed) {
    throw new Error(`Codex plugin ${phase} did not return an installed plugin list.`);
  }
  return { installed };
}

function findManagedPlugin(installed, pluginId = PLUGIN_ID) {
  return installed.find((plugin) =>
    plugin?.pluginId === pluginId
    || plugin?.pluginId === PLUGIN_ID
    || (plugin?.name === PLUGIN_NAME && [identity.marketplaceName, identity.legacyMarketplaceName].includes(plugin?.marketplaceName))
  );
}

export function findLegacyPlugin(installed) {
  return installed.find((plugin) =>
    plugin?.pluginId === LEGACY_PLUGIN_ID
    || plugin?.pluginId === identity.previousPluginId
    || retiredPluginNames.includes(plugin?.name)
  );
}

export function commandInvocation(command, args, platform = process.platform) {
  if (platform === "win32" && command.toLowerCase().endsWith(".cmd")) {
    return {
      executable: windowsShell(),
      args: ["/d", "/s", "/c", command, ...args]
    };
  }
  return { executable: command, args };
}

function defaultCodexRunner({ codexHome, platform }) {
  const commandPlatform = platform === "windows"
    ? "win32"
    : platform === "unix"
      ? "linux"
      : platform;
  const override = process.env.AGENTCHEF_CODEX_COMMAND || process.env.CODEX_CHEF_CODEX_COMMAND;
  const spawnOptions = {
    encoding: "utf8",
    env: {
      ...process.env,
      CODEX_HOME: codexHome,
      NoDefaultCurrentDirectoryInExePath: "1"
    },
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60000,
    windowsHide: true
  };
  return (args) => {
    if (!override) return spawnHarnessCli("codex", args, spawnOptions, commandPlatform);
    const invocation = commandInvocation(override, args, commandPlatform);
    return spawnSync(invocation.executable, invocation.args, spawnOptions);
  };
}

export function refreshInstalledPlugin({
  apply = false,
  codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex"),
  expectedVersion,
  platform = process.platform,
  runCodex,
  log = () => {}
} = {}) {
  if (!expectedVersion) {
    throw new Error("Expected managed plugin version is required.");
  }
  const execute = runCodex || defaultCodexRunner({ codexHome, platform });
  // The elapsed time is logged so a slow or timed-out listing can be diagnosed.
  const listPlugins = () => {
    const started = Date.now();
    const result = execute(["plugin", "list", "--json"]);
    log(`Plugin cache: codex plugin list took ${Date.now() - started} ms${result?.error?.code === "ETIMEDOUT" ? " (timed out)" : ""}`);
    return result;
  };
  // The first Codex start on a loaded machine can outlast the timeout, and a
  // skipped refresh leaves sessions on the old plugin. Listing is read-only.
  let listed = listPlugins();
  if (listed?.error?.code === "ETIMEDOUT") listed = listPlugins();
  const before = parseInstalledPlugins(
    listed,
    codexHome,
    "list"
  );
  if (before.unavailable) {
    return {
      inspected: false,
      status: "unavailable",
      ...(before.reason ? { reason: before.reason } : {}),
      expectedVersion,
      warning: before.warning
    };
  }

  const plugin = findManagedPlugin(before.installed);
  if (!plugin || plugin.installed === false) {
    return {
      inspected: true,
      status: "not-installed",
      expectedVersion
    };
  }
  // Codex keys its cache by version, so a same-version change to the plugin
  // (a fixed script, an updated role file) never reached the copy sessions
  // run. Compare the cached files with the local source and re-add on drift.
  const drift = plugin.version === expectedVersion ? cacheContentDrift(plugin, codexHome) : [];
  if (plugin.version === expectedVersion && drift.length === 0) {
    return {
      inspected: true,
      status: "current",
      currentVersion: plugin.version,
      expectedVersion,
      enabled: plugin.enabled === true
    };
  }
  if (plugin.version === expectedVersion && !apply) {
    return {
      inspected: true,
      status: "content-drift",
      currentVersion: plugin.version,
      expectedVersion,
      driftFiles: drift.length,
      enabled: plugin.enabled === true
    };
  }
  if (!apply) {
    return {
      inspected: true,
      status: "planned",
      currentVersion: plugin.version || null,
      expectedVersion,
      enabled: plugin.enabled === true
    };
  }

  // Re-add under the id Codex actually holds: an un-migrated home still lists
  // the plugin under the legacy marketplace name.
  const refresh = execute(["plugin", "add", plugin.pluginId || PLUGIN_ID, "--json"]);
  if (refresh?.error || refresh?.status !== 0) {
    throw new Error(
      `Codex plugin cache refresh failed: ${commandFailure(refresh, `exit code ${refresh?.status}`, codexHome)}`
    );
  }

  let after;
  let refreshedPlugin;
  try {
    after = parseInstalledPlugins(
      listPlugins(),
      codexHome,
      "post-refresh verification"
    );
    refreshedPlugin = after.unavailable ? null : findManagedPlugin(after.installed);
  } catch (error) {
    return {
      inspected: true,
      status: "refresh-uncertain",
      externalMutationApplied: true,
      previousVersion: plugin.version || null,
      expectedVersion,
      warning: `Codex plugin refresh completed but post-refresh verification is uncertain: ${commandFailure({ stderr: error.message }, error.message, codexHome)}`
    };
  }
  if (after.unavailable || !refreshedPlugin || refreshedPlugin.version !== expectedVersion) {
    const detail = after.unavailable
      ? after.warning
      : `expected ${expectedVersion}; found ${refreshedPlugin?.version || "not installed"}`;
    return {
      inspected: true,
      status: "refresh-uncertain",
      externalMutationApplied: true,
      previousVersion: plugin.version || null,
      expectedVersion,
      warning: `Codex plugin refresh completed but post-refresh verification is uncertain: ${detail}`
    };
  }

  const remainingDrift = cacheContentDrift(refreshedPlugin, codexHome);
  if (remainingDrift.length > 0) {
    return {
      inspected: true,
      status: "refresh-uncertain",
      externalMutationApplied: true,
      previousVersion: plugin.version || null,
      expectedVersion,
      warning: `Codex plugin refresh completed but ${remainingDrift.length} cached file(s) still differ from the plugin source.`
    };
  }

  return {
    inspected: true,
    status: "refreshed",
    previousVersion: plugin.version || null,
    currentVersion: refreshedPlugin.version,
    expectedVersion,
    enabled: refreshedPlugin.enabled === true
  };
}

// Files of a local plugin source that are missing or different in the
// versioned Codex cache. Returns [] when either side cannot be located, so a
// remote or unusual install is treated as before (version comparison only).
export function cacheContentDrift(plugin, codexHome) {
  const sourceRoot = plugin?.source?.source === "local" && typeof plugin.source.path === "string" ? plugin.source.path : null;
  if (!sourceRoot || !plugin.marketplaceName || !plugin.name || !plugin.version) return [];
  const cacheRoot = path.join(codexHome, "plugins", "cache", plugin.marketplaceName, plugin.name, plugin.version);
  if (!fs.existsSync(sourceRoot) || !fs.existsSync(cacheRoot)) return [];
  const drift = [];
  const walk = (relative) => {
    for (const entry of fs.readdirSync(path.join(sourceRoot, relative), { withFileTypes: true })) {
      const child = path.join(relative, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) {
        let cached = null;
        try { cached = fs.readFileSync(path.join(cacheRoot, child)); } catch { /* missing */ }
        if (!cached || !cached.equals(fs.readFileSync(path.join(sourceRoot, child)))) drift.push(child.split(path.sep).join("/"));
      }
    }
  };
  walk("");
  return drift;
}

function printHelp() {
  console.log(`Usage: node scripts/refresh-installed-plugin.mjs [options]

Refresh the versioned Codex cache only when AgentChef is already installed.

Options:
  --apply                 Refresh a stale installed plugin cache
  --codex-home <path>     Codex home to inspect
  --expected-version <v>  Expected plugin version; defaults to the repository manifest
  --platform <name>       Command platform override (windows, unix, win32, linux, darwin)
  --json                  Emit machine-readable JSON
  -h, --help              Show this help
`);
}

function readExpectedVersion() {
  const manifestPath = path.join(
    root,
    "plugins",
    "agentchef",
    ".codex-plugin",
    "plugin.json"
  );
  return JSON.parse(fs.readFileSync(manifestPath, "utf8")).version;
}

function main(argv) {
  const options = {
    apply: false,
    codexHome: process.env.CODEX_HOME || path.join(os.homedir(), ".codex"),
    expectedVersion: null,
    json: false,
    platform: process.platform
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--apply") options.apply = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--codex-home" || arg === "--expected-version" || arg === "--platform") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`${arg} requires a value.`);
      }
      if (arg === "--codex-home") options.codexHome = path.resolve(value);
      else if (arg === "--expected-version") options.expectedVersion = value;
      else options.platform = value;
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      printHelp();
      return;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  // Set by chef on the installer it starts: chef runs this script itself right
  // after, so listing the plugins twice would only slow the install down.
  const result = process.env.AGENTCHEF_PLUGIN_REFRESH_DEFERRED === "1"
    ? { inspected: false, status: "deferred" }
    : refreshInstalledPlugin({
      ...options,
      // stdout stays pure JSON under --json.
      log: options.json ? console.error : console.log,
      expectedVersion: options.expectedVersion || readExpectedVersion()
    });
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (result.status === "refreshed") {
    console.log(`Plugin cache: refreshed ${result.previousVersion || "unknown"} -> ${result.currentVersion}`);
  } else if (result.status === "planned") {
    console.log(`Plugin cache: would refresh ${result.currentVersion || "unknown"} -> ${result.expectedVersion}`);
  } else if (result.status === "deferred") {
    console.log("Plugin cache: left to chef, which refreshes and verifies it after the installer");
  } else if (result.status === "unavailable") {
    console.warn(`Plugin cache: skipped (${result.warning}) Run \`node scripts/refresh-installed-plugin.mjs --apply\` to retry.`);
  } else if (result.status === "refresh-uncertain") {
    console.warn(`Plugin cache: refresh completed but verification is uncertain (${result.warning})`);
  } else {
    console.log(`Plugin cache: ${result.status}`);
  }
}

if (process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]).toLowerCase() === fs.realpathSync(scriptPath).toLowerCase(); } catch { return false; } })()) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`AgentChef plugin refresh error: ${error.message}`);
    process.exitCode = 1;
  }
}
