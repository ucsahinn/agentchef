#!/usr/bin/env node
// PreToolUse hook for Claude Code edit tools (G8, G9).
// - Editing an EXISTING lint, format, or TypeScript config asks the user first
//   (block under AGENTCHEF_HOOK_PROFILE=strict). Loosening these files is a
//   common way to turn a red check green. Creating a new one is allowed.
// - Writing into AgentChef's own hook state directory is denied, so a session
//   cannot rewrite the routing-hint or spawn-guard state it is judged by.
// Reads only the tool input and file existence; stores nothing; unreadable
// input passes. AGENTCHEF_CONFIG_PROTECTION=off disables it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hookEnabled, hookProfile } from "./hook-flags.mjs";

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const PROTECTED_CONFIG = /^(?:\.eslintrc(?:\.[a-z]+)?|eslint\.config\.[cm]?[jt]s|\.prettierrc(?:\.[a-z]+)?|prettier\.config\.[cm]?[jt]s|tsconfig(?:\.[\w-]+)?\.json|jsconfig\.json|biome\.jsonc?|\.stylelintrc(?:\.[a-z]+)?|stylelint\.config\.[cm]?[jt]s|\.?ruff\.toml|\.flake8|\.pylintrc|mypy\.ini|\.editorconfig|\.markdownlint(?:\.[a-z]+|rc)?|\.golangci\.ya?ml|rustfmt\.toml|clippy\.toml)$/i;
const STATE_DIRECTORIES = ["agentchef-routing"];

export function decide(input, env = process.env, exists = fs.existsSync) {
  if (String(env.AGENTCHEF_CONFIG_PROTECTION || "").toLowerCase() === "off" || !hookEnabled("config-protection", env)) return null;
  if (!input || !EDIT_TOOLS.has(input.tool_name)) return null;
  const target = input.tool_input?.file_path || input.tool_input?.notebook_path;
  if (typeof target !== "string" || !target) return null;
  const parts = path.resolve(target).split(/[\\/]+/);
  if (parts.some((part) => STATE_DIRECTORIES.includes(part.toLowerCase()))) {
    return { decision: "deny", reason: "agentchef config protection: AgentChef hook state is written only by its hooks." };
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
