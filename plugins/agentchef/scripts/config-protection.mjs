#!/usr/bin/env node
// PreToolUse hook for Claude Code edit tools (G8, G9).
// - Editing an EXISTING lint, format, or TypeScript config asks the user first
//   (block under AGENTCHEF_HOOK_PROFILE=strict). Loosening these files is a
//   common way to turn a red check green. Creating a new one is allowed.
// - Writing into AgentChef's own hook state directory is denied, so a session
//   cannot rewrite the routing-hint or spawn-guard state it is judged by.
// - Changing Claude Code or Codex settings so that a guard goes away (a hook or
//   deny rule removed, hooks switched off, sandbox or approval opened) asks too.
//   Every other settings change passes without a question.
// Reads the tool input and, for a settings file, the file itself; stores
// nothing; unreadable input passes. AGENTCHEF_CONFIG_PROTECTION=off disables it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hookEnabled, hookProfile } from "./hook-flags.mjs";

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const PROTECTED_CONFIG = /^(?:\.eslintrc(?:\.[a-z]+)?|eslint\.config\.[cm]?[jt]s|\.prettierrc(?:\.[a-z]+)?|prettier\.config\.[cm]?[jt]s|tsconfig(?:\.[\w-]+)?\.json|jsconfig\.json|biome\.jsonc?|\.stylelintrc(?:\.[a-z]+)?|stylelint\.config\.[cm]?[jt]s|\.?ruff\.toml|\.flake8|\.pylintrc|mypy\.ini|\.editorconfig|\.markdownlint(?:\.[a-z]+|rc)?|\.golangci\.ya?ml|rustfmt\.toml|clippy\.toml)$/i;
const STATE_DIRECTORIES = ["agentchef-routing"];
const SETTINGS_FILE = /[\\/]\.(?:claude|codex)[\\/](?:settings(?:\.local)?\.json|hooks\.json|config\.toml)$/i;
const LOOSENING = [
  [/"disableAllHooks"\s*:\s*true/, "switches every hook off"],
  [/\bAGENTCHEF_(?:HOOKS_DISABLED"?\s*[:=]\s*(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"[^"\n]*"|'[^'\n]*'|\\"[^"\\\n]*\\"|[^\s"'\\}]*)|HOOK_PROFILE"?\s*[:=]\s*"?minimal|(?!TEAM_MODE\b)[A-Z_]+"?\s*[:=]\s*"?off\b)/i, "switches an AgentChef guard off"],
  [/"agentchef@[^"]+"\s*:\s*false/, "disables the AgentChef plugin"],
  [/"defaultMode"\s*:\s*"bypassPermissions"/, "skips every permission question"],
  [/^[ \t]*(?:features[ \t]*\.[ \t]*)?(?:codex_)?hooks[ \t]*=[ \t]*false/m, "switches the Codex hooks off"],
  [/^[ \t]*sandbox_mode\s*=\s*["']danger-full-access["']/m, "removes the Codex sandbox"],
  [/^[ \t]*approval_policy\s*=\s*["']never["']/m, "stops Codex from asking for approval"]
];

// Codex can keep its hooks in config.toml: their commands and matchers count.
function tomlGuards(text) {
  const guards = new Set();
  let table = "";
  for (const line of text.split(/\r?\n/)) {
    table = /^\s*\[+\s*([^\]]+?)\s*\]/.exec(line)?.[1] ?? table;
    if (/^hooks\b/.test(table) && /^\s*(?:command\w*|matcher|type)\s*=/.test(line)) guards.add(`${table} setting ${line.trim()}`);
  }
  return guards;
}

// Seconds a hook may run when it sets no timeout
// (https://code.claude.com/docs/en/hooks). A command hook gets 600 on the events
// where it guards an action; elsewhere 30 is assumed, so that writing out a
// short default is never taken for lowering it.
const GATING_EVENTS = new Set(["PreToolUse", "PermissionRequest", "Stop", "SubagentStop"]);
const TYPE_TIMEOUTS = { prompt: 30, agent: 60 };
function defaultTimeout(event, type) {
  if (event === "MessageDisplay") return 10;
  return TYPE_TIMEOUTS[type] ?? (GATING_EVENTS.has(event) ? 600 : 30);
}
const list = (value) => (Array.isArray(value) ? value : []);

function guardsIn(text, toml) {
  if (toml) return tomlGuards(text);
  let data;
  try { data = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { return null; }
  const guards = new Set();
  guards.timeouts = new Map();
  guards.longest = new Map();
  if (data?.sandbox?.enabled === true) guards.add("sandbox.enabled setting");
  if (data?.sandbox?.allowUnsandboxedCommands === false) guards.add("sandbox.allowUnsandboxedCommands limit");
  for (const rule of list(data?.permissions?.deny)) guards.add(`deny rule ${rule}`);
  for (const rule of list(data?.permissions?.ask)) guards.add(`ask rule ${rule}`);
  for (const [event, groups] of Object.entries(data?.hooks || {})) {
    for (const group of list(groups).filter(Boolean)) {
      for (const hook of list(group.hooks).filter(Boolean)) {
        const guard = `${event} hook (${group.matcher || "every call"}, ${hook.type}) ${[hook.command, ...list(hook.args)].join(" ")}`;
        guards.add(guard);
        // A background hook cannot block the call, so only the others guard it.
        if (hook.async !== true && hook.asyncRewake !== true) guards.add(`blocking ${guard}`);
        // A hook past its timeout lets the call run.
        const timeout = typeof hook.timeout === "number" ? hook.timeout : defaultTimeout(event, hook.type);
        guards.timeouts.set(guard, Math.max(guards.timeouts.get(guard) ?? 0, timeout));
        // Other events have either default, so a removed timeout may mean 600 s.
        const longest = typeof hook.timeout !== "number" && timeout === 30 && hook.type === "command" ? 600 : timeout;
        guards.longest.set(guard, Math.max(guards.longest.get(guard) ?? 0, longest));
      }
    }
  }
  return guards;
}

// A link must not hide which file is edited; a new file resolves by its folder.
function realPath(target) {
  try { return fs.realpathSync(target); } catch { /* not there yet */ }
  try { return path.join(fs.realpathSync(path.dirname(target)), path.basename(target)); } catch { return path.resolve(target); }
}

// Text of the file after the edit, or null when the edit would not apply.
function editedText(before, input) {
  if (typeof input.content === "string") return input.content;
  const normal = (value) => value.replace(/\r\n/g, "\n");
  let text = normal(before);
  for (const { old_string: from, new_string: to, replace_all: all } of input.edits || [input]) {
    // An empty old_string creates the file, or fills an empty one.
    if (from === "" && typeof to === "string" && ["", "{}"].includes(text.trim())) { text = to; continue; }
    if (typeof from !== "string" || typeof to !== "string" || !from || !text.includes(normal(from))) return null;
    text = all ? text.split(normal(from)).join(to) : text.replace(normal(from), () => to);
  }
  return text;
}

// Parsed JSON in one layout, so line endings, indentation and a new neighbouring
// entry do not read as a change.
function canonical(text, toml) {
  if (toml) return text;
  try { return JSON.stringify(JSON.parse(text.replace(/^\uFEFF/, ""))); } catch { return text; }
}

export function loosenedGuard(before, after, toml = false) {
  for (const [pattern, effect] of LOOSENING) {
    const found = (text) => [...text.matchAll(new RegExp(pattern, `${pattern.flags}g`))].map(([match]) => match);
    const already = found(canonical(before, toml));
    if (found(canonical(after, toml)).some((match) => !already.includes(match))) return effect;
  }
  const had = guardsIn(before, toml), has = guardsIn(after, toml);
  if (had && !has) return "leaves the file unreadable, so none of its guards load";
  const removed = had && has ? [...had].find((guard) => !has.has(guard)) : null;
  if (removed) return `removes the ${removed.slice(0, 160)}`;
  const lowered = [...(had?.timeouts ?? [])].find(([guard, timeout]) => has?.longest.get(guard) < timeout);
  return lowered ? `lowers the timeout of the ${lowered[0].slice(0, 160)}` : null;
}

export function decide(input, env = process.env, exists = fs.existsSync, read = (file) => fs.readFileSync(file, "utf8")) {
  if (String(env.AGENTCHEF_CONFIG_PROTECTION || "").toLowerCase() === "off" || !hookEnabled("config-protection", env)) return null;
  if (!input || !EDIT_TOOLS.has(input.tool_name)) return null;
  const target = input.tool_input?.file_path || input.tool_input?.notebook_path;
  if (typeof target !== "string" || !target) return null;
  const parts = path.resolve(target).split(/[\\/]+/);
  if (parts.some((part) => STATE_DIRECTORIES.includes(part.toLowerCase()))) {
    return { decision: "deny", reason: "agentchef config protection: AgentChef hook state is written only by its hooks." };
  }
  const real = realPath(target);
  if (SETTINGS_FILE.test(real) || SETTINGS_FILE.test(path.resolve(target))) {
    const before = exists(target) ? read(target) : "{}";
    const after = editedText(before, input.tool_input);
    const effect = after === null ? null : loosenedGuard(before, after, /\.toml$/i.test(real));
    if (!effect) return null;
    return { decision: hookProfile(env) === "strict" ? "deny" : "ask", reason: `agentchef config protection: this change to ${path.basename(target)} ${effect}. Confirm it only if you asked for it.` };
  }
  if (!PROTECTED_CONFIG.test(path.basename(target)) || !exists(target)) return null;
  const reason = `agentchef config protection: ${path.basename(target)} controls lint, format, or type checks. Fix the code instead of loosening the config, or confirm this change.`;
  return { decision: hookProfile(env) === "strict" ? "deny" : "ask", reason };
}

function main() {
  let input;
  try { input = JSON.parse(fs.readFileSync(0, "utf8")); } catch { return; }
  let result = null;
  try { result = decide(input); } catch { return; }
  if (!result) return;
  if (result.decision === "deny") {
    process.stderr.write(`${result.reason}\n`);
    process.exitCode = 2;
    return;
  }
  // A permission decision only; no context is injected.
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: result.reason } })}\n`);
}

function invokedDirectly() {
  try {
    return fs.realpathSync(process.argv[1]).toLowerCase() === fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return false;
  }
}

if (process.argv[1] && invokedDirectly()) main();
