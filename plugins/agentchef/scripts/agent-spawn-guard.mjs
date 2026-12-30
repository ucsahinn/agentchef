#!/usr/bin/env node
// PreToolUse hook for the Agent tool. Claude Code enforces a subagent's
// Agent(<type>, ...) list only when that agent runs as the main thread
// (claude --agent); as an ordinary subagent the list is ignored, so a
// read-only coordinator could spawn any agent type. This hook enforces the
// list: an AgentChef coordinator may spawn only the workers its agent file
// names, and an AgentChef worker may not spawn at all.
//
// It never blocks the main session (unless it was started with --agent
// agentchef:<role>), a user's own agents, or anything it cannot read: on
// unknown input it exits 0 and lets Claude Code decide. For the main session it
// only advises, in one additionalContext line (a hook's stderr on exit 0 never
// reaches the model).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recommendProfiles } from "./routing-recommendation.mjs";
import { hookEnabled } from "./hook-flags.mjs";

const PLUGIN = "agentchef";
const agentsDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "agents");
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
// Search-shaped prompts (find, locate, where is; Turkish ara, bul, nerede) go
// to the read-only explorers rather than a general-purpose agent.
const SEARCH_PROMPT = /(?<!\p{L})(?:search|find|locate|grep|where (?:is|are|does)|which files?|ara|arat|bul|nerede|hangi dosya)(?!\p{L})/iu;

// The fail-open path records one short line per distinct failure (the error message, never the prompt) in the plugin
// data directory, or the OS temp directory when there is none, so a broken install is visible once per cause instead of
// silently or on every spawn. A new cause is recorded too; the log keeps its last 20 causes. The first time a cause is
// seen, the line also goes to stderr (exit 0, so the call proceeds). It is not put into the model's context: an error
// message is not reviewed text, and only the fixed advice lines below may go there.
const FAIL_OPEN_LOG_LINES = 20;
function logFailOpenOnce(error, dependencies) {
  try {
    const base = dependencies.dataDirectory ?? (process.env.CLAUDE_PLUGIN_DATA || process.env.PLUGIN_DATA || os.tmpdir());
    const directory = path.join(base, "agentchef-routing");
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const marker = path.join(directory, "spawn-guard-fail-open.log");
    const line = `agentchef spawn guard failed open: ${String(error?.message || error).replace(/[\r\n]+/g, " ").slice(0, 200)}`;
    let lines = [];
    try { lines = fs.readFileSync(marker, "utf8").split("\n").filter(Boolean); } catch { lines = []; }
    if (lines.includes(line)) return;
    fs.writeFileSync(marker, `${[...lines, line].slice(-FAIL_OPEN_LOG_LINES).join("\n")}\n`, { encoding: "utf8", mode: 0o600 });
    dependencies.failOpenNotice = line;
    if (!dependencies.quiet) process.stderr.write(`${line}\n`);
  } catch {
    // No writable directory: stay silent rather than block the spawn.
  }
}

// Claude Code names a plugin agent "agentchef:<role>" in the Agent tool and,
// in some hook inputs, "plugin_agentchef_<role>" or "plugin:agentchef:<role>".
// All three mean the same role; anything else is not ours.
const SCOPED = new RegExp(`^(?:plugin[:_])?${PLUGIN}[:_]([a-z0-9-]+)$`);

function roleName(value) {
  return SCOPED.exec(String(value || "").trim())?.[1] ?? null;
}

// The coordinator's allowed workers come from its own agent file, so the
// hook and the frontmatter cannot drift apart.
function spawnPolicy(role) {
  if (!/^[a-z0-9-]+$/.test(role)) return null;
  let text;
  try {
    text = fs.readFileSync(path.join(agentsDirectory, `${role}.md`), "utf8");
  } catch {
    return null;
  }
  const tools = /^tools:\s*(.*)$/m.exec(text)?.[1] ?? "";
  const list = /\bAgent\(([^)]*)\)/.exec(tools);
  if (!list) return { worker: true, allowed: new Set() };
  return { worker: false, allowed: new Set(list[1].split(",").map((entry) => entry.trim()).filter(Boolean)) };
}

// Blocking part: only AgentChef's own coordinators and workers are refused.
// The main session is never blocked; see spawnAdvice.
export function decide(input) {
  // "Task" is the Agent tool's earlier name.
  if (!["Agent", "Task"].includes(input?.tool_name)) return null;
  if (!input.agent_type) return null;
  const caller = roleName(input.agent_type);
  if (!caller) return null;
  const policy = spawnPolicy(caller);
  // A caller that is ours but has no readable agent file fails closed: only
  // AgentChef roles are affected.
  if (!policy) return `${PLUGIN}:${caller} has no agent file in this plugin, so its spawns are refused.`;
  const requested = String(input.tool_input?.subagent_type || "").trim();
  if (policy.worker) {
    return `${PLUGIN}:${caller} is a worker and never spawns agents; name the role you need under Open questions and return to the parent session.`;
  }
  // Only the plugin-qualified name is accepted: a bare "test-verifier" would
  // resolve to a project or user agent of that name first.
  const target = roleName(requested);
  if (target && policy.allowed.has(`${PLUGIN}:${target}`)) return null;
  return `${PLUGIN}:${caller} may spawn only ${[...policy.allowed].join(", ")} (use the full ${PLUGIN}: name); "${requested || "(none)"}" is outside its workers. Escalate other domains to the parent session.`;
}

// Advice for the main session: a general-purpose spawn runs as asked, and the
// caller is told which specialist fits when one clearly does. No match, no
// line. The text holds only agent names from this plugin's routing index, never
// any part of the prompt.
export function spawnAdvice(input, dependencies = {}) {
  if (!["Agent", "Task"].includes(input?.tool_name) || input.agent_type) return null;
  const target = String(input.tool_input?.subagent_type ?? "").trim();
  if (target && target !== "general-purpose") return null;
  try {
    const text = [input.tool_input?.description, input.tool_input?.prompt].filter((value) => typeof value === "string").join("\n");
    // The specialist list ships inside the plugin's routing-index.json, so this
    // also works from the installed plugin cache (no catalog/ there).
    const routing = dependencies.routing ?? JSON.parse(fs.readFileSync(path.join(scriptDirectory, "routing-index.json"), "utf8"));
    const specialistNames = Array.isArray(routing.specialists) ? routing.specialists.filter((name) => /^[a-z0-9_]+$/.test(name)) : [];
    if (!specialistNames.length) throw new Error("routing index has no specialist list");
    const specialists = new Set(specialistNames);
    const scoped = (name) => `agentchef:${name.replace(/_/g, "-")}`;
    const match = (dependencies.recommendProfiles ?? recommendProfiles)(routing.profiles || [], text, 1)[0];
    const fits = match && match.confidence !== "low";
    // A user's own domain agent (for example oyun-gelistirici for Godot) leads.
    const companions = fits ? (match.profile.companions?.agents || []).filter((name) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(name)) : [];
    const searchLike = SEARCH_PROMPT.test(String(input.tool_input?.description || text.slice(0, 200))) ? ["Explore"] : [];
    const profileAgents = fits ? (match.profile.agents || []).filter((name) => specialists.has(name)).map(scoped) : [];
    const choices = [...new Set([...companions, ...searchLike, ...profileAgents])].slice(0, 3);
    if (!choices.length) return null;
    return `agentchef: this agent was started as general-purpose and is running. For this kind of work ${choices.join(" or ")} fits better; use it for the next such spawn. Do not restart this one.`;
  } catch (error) {
    // Guard errors must never prevent a tool call; say why once per install.
    logFailOpenOnce(error, dependencies);
    return null;
  }
}

// A delegation brief to an AgentChef role must carry a "Done when" line (the
// agent-brief skill's checkable stop condition). Warn-only: the spawn still
// proceeds and the parent reads the line next to the tool result.
const DONE_WHEN_LINE = /^[ \t]*(?:(?:[-*>]|#{1,6}|\d+[.)])[ \t]*)?\**(?:done when|bitti kriteri)\b/im;
export function briefWarning(input) {
  if (!["Agent", "Task"].includes(input?.tool_name)) return null;
  const target = roleName(input.tool_input?.subagent_type);
  if (!target) return null;
  const prompt = typeof input.tool_input?.prompt === "string" ? input.tool_input.prompt : "";
  if (DONE_WHEN_LINE.test(prompt)) return null;
  return `agentchef brief check: the brief to ${PLUGIN}:${target} has no "Done when" line. Add one with the command and expected result that proves the task is finished (see the agent-brief skill).`;
}

function main() {
  if (!hookEnabled("agent-spawn-guard")) return;
  let raw = "";
  try {
    raw = fs.readFileSync(0, "utf8");
  } catch {
    return;
  }
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return;
  }
  const reason = decide(input);
  if (!reason) {
    const advice = spawnAdvice(input) ?? briefWarning(input);
    if (advice) process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: advice } })}\n`);
    return;
  }
  // Exit code 2 blocks the tool call and shows stderr to the caller.
  process.stderr.write(`${reason}\n`);
  process.exitCode = 2;
}

// Compare real paths: a plugin root reached through a junction, a symlink, or
// different drive-letter casing must still run the hook.
function invokedDirectly() {
  try {
    return fs.realpathSync(process.argv[1]).toLowerCase() === fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return false;
  }
}

if (process.argv[1] && invokedDirectly()) main();
