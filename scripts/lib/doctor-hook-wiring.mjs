import crypto from "node:crypto";
import { isAbsolute } from "node:path";

// R7: audit Claude Code hook wiring without running any hook.
const SCRIPT_EXT = /\.(?:mjs|cjs|js|ts|ps1|sh|cmd|bat|py|exe)$/i;

export function collectHookCommands(settings) {
  const entries = [];
  for (const [event, groups] of Object.entries(settings?.hooks ?? {})) {
    for (const group of Array.isArray(groups) ? groups : []) {
      for (const hook of Array.isArray(group?.hooks) ? group.hooks : []) {
        if (typeof hook?.command !== "string") continue;
        // Exec form: the command is the program and args are passed as they are.
        const args = Array.isArray(hook.args) ? { args: hook.args.filter((arg) => typeof arg === "string") } : {};
        entries.push({ event, matcher: group.matcher ?? "", command: hook.command, ...args });
      }
    }
  }
  return entries;
}

export function extractHookPaths(command) {
  const found = [];
  const quoted = /"([^"]+)"|'([^']+)'/g;
  let rest = command;
  for (const match of command.matchAll(quoted)) {
    const value = match[1] ?? match[2];
    if (SCRIPT_EXT.test(value) && /[\\/]/.test(value)) found.push(value);
    rest = rest.replace(match[0], " ");
  }
  for (const token of rest.split(/\s+/)) {
    if (SCRIPT_EXT.test(token) && /[\\/~]/.test(token)) found.push(token);
  }
  return found;
}

// One argument is one path, spaces included; a `-c` argument is a command line.
function execHookPaths({ command, args }) {
  const found = [];
  if (SCRIPT_EXT.test(command) && /[\\/]/.test(command)) found.push(command);
  args.forEach((arg, index) => {
    if (/^(?:-c|-command|\/c)$/i.test(args[index - 1] ?? "")) found.push(...extractHookPaths(arg));
    else if (!arg.startsWith("-") && !arg.includes("://") && SCRIPT_EXT.test(arg) && /[\\/]/.test(arg)) found.push(arg);
  });
  return found;
}

export function hookFingerprint(settings) {
  const lines = collectHookCommands(settings).map((e) => `${e.event}\t${e.matcher}\t${e.command}${e.args ? `\t${JSON.stringify(e.args)}` : ""}`).sort();
  return crypto.createHash("sha256").update(lines.join("\n")).digest("hex");
}

function expand(value, { configDir, home }) {
  let unresolved = false;
  const known = { CLAUDE_CONFIG_DIR: configDir, HOME: home, USERPROFILE: home };
  let out = value.replace(/^~(?=[\\/]|$)/, home ?? "~");
  out = out.replace(/\$\{(\w+)\}|\$(\w+)|%(\w+)%/g, (whole, a, b, c) => {
    const replacement = known[a || b || c];
    if (replacement) return replacement;
    unresolved = true;
    return whole;
  });
  if (/^~/.test(out) && !home) unresolved = true;
  return { path: out, unresolved };
}

export function auditHookWiring(settings, { configDir, home, exists, expectedFingerprint } = {}) {
  const entries = collectHookCommands(settings);
  const missing = [];
  let unchecked = 0;
  for (const entry of entries) {
    for (const raw of entry.args ? execHookPaths(entry) : extractHookPaths(entry.command)) {
      const { path, unresolved } = expand(raw, { configDir, home });
      // A relative exec argument resolves against the project, unknown here.
      if (unresolved || (entry.args && !isAbsolute(path))) { unchecked += 1; continue; }
      if (!exists(path)) missing.push(path);
    }
  }
  const fingerprint = hookFingerprint(settings);
  const warnings = [];
  const failures = missing.map((p) => `Hook script is missing: ${p}`);
  if (unchecked > 0) warnings.push(`${unchecked} path(s) could not be checked (unresolved variable or relative path in a hook command).`);
  if (expectedFingerprint && expectedFingerprint !== fingerprint) {
    warnings.push(`Hook command fingerprint drift: expected ${expectedFingerprint.slice(0, 12)}, found ${fingerprint.slice(0, 12)}.`);
  }
  return { hookCount: entries.length, missing, unchecked, fingerprint, warnings, failures };
}
