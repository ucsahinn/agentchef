#!/usr/bin/env node
// PostToolUse hook on the Skill tool (R5): appends one line per skill use to a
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
  const ok = !(response && typeof response === "object" && (response.is_error === true || response.success === false));
  return { t: now.toISOString(), skill, ok };
}

export function usageFile(env = process.env) {
  const base = env.CLAUDE_PLUGIN_DATA || env.PLUGIN_DATA || os.tmpdir();
  return path.join(base, "agentchef-usage", "skills.jsonl");
}

function main() {
  if (String(process.env.AGENTCHEF_SKILL_USAGE || "").toLowerCase() === "off" || !hookEnabled("skill-usage")) return;
  try {
    const record = usageRecord(JSON.parse(fs.readFileSync(0, "utf8")));
    if (!record) return;
    const file = usageFile();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    let lines = [];
    try { lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean); } catch { lines = []; }
    lines.push(JSON.stringify(record));
    fs.writeFileSync(file, `${lines.slice(-MAX_LINES).join("\n")}\n`, { mode: 0o600 });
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
