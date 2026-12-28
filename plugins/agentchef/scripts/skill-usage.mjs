#!/usr/bin/env node
// PostToolUse and PostToolUseFailure hook on the Skill tool (R5): appends one line per skill use to a
// local file, with only the skill id, a timestamp, and whether the call
// succeeded. No prompt, argument, path, or output is stored, and nothing leaves
// the machine. The file lives in the plugin data directory (or the OS temp
// directory) and keeps its last 2000 lines. Fails open; never blocks.
// AGENTCHEF_SKILL_USAGE=off or AGENTCHEF_HOOKS_DISABLED=skill-usage disables it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hookEnabled } from "./hook-flags.mjs";

const MAX_LINES = 2000;
const SKILL_ID = /^[a-z0-9][a-z0-9:_.-]{0,80}$/i;

export function usageRecord(input, now = new Date()) {
  if (!input || input.tool_name !== "Skill") return null;
  const skill = String(input.tool_input?.skill ?? input.tool_input?.name ?? "").trim();
  if (!SKILL_ID.test(skill)) return null;
  const response = input.tool_response;
  const ok = input.hook_event_name !== "PostToolUseFailure" && !(response && typeof response === "object" && (response.is_error === true || response.success === false));
  return { t: now.toISOString(), skill, ok };
}

export function usageFile(env = process.env) {
  const base = env.CLAUDE_PLUGIN_DATA || env.PLUGIN_DATA || os.tmpdir();
  return path.join(base, "agentchef-usage", "skills.jsonl");
}

// Same checks as routing-hint's state directory: a real directory, not a
// link, and on POSIX owned by this user with no group or other access.
function safeDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) return false;
  if (process.platform !== "win32") {
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) return false;
    if ((stat.mode & 0o077) !== 0) return false;
  }
  return true;
}

function main() {
  if (String(process.env.AGENTCHEF_SKILL_USAGE || "").toLowerCase() === "off" || !hookEnabled("skill-usage")) return;
  try {
    const record = usageRecord(JSON.parse(fs.readFileSync(0, "utf8")));
    if (!record) return;
    const file = usageFile();
    if (!safeDirectory(path.dirname(file))) return;
    try { if (fs.lstatSync(file).isSymbolicLink()) return; } catch { /* new file */ }
    fs.appendFileSync(file, `${JSON.stringify(record)}\n`, { mode: 0o600 });
    // Trim rarely, through a temp file and rename, so a concurrent append is
    // never truncated mid-write.
    if (fs.statSync(file).size > MAX_LINES * 160) {
      const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).slice(-MAX_LINES);
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, `${lines.join("\n")}\n`, { mode: 0o600 });
      fs.renameSync(temp, file);
    }
  } catch {
    // Fail open: usage data is advisory.
  }
}

function invokedDirectly() {
  try {
    return fs.realpathSync(process.argv[1]).toLowerCase() === fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return false;
  }
}

if (process.argv[1] && invokedDirectly()) main();
