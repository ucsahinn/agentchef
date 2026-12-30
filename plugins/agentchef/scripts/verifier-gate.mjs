#!/usr/bin/env node
// Stop hook for Claude Code: a file-changing session whose task matched a
// routing profile with autoVerify must not be reported done before that
// profile's verifier has run.
//
// Signal (documented in docs/agent-catalog.md): the session transcript holds
//   1. an edit tool call (Edit, Write, MultiEdit, NotebookEdit) on the main thread,
//      or a call to a helper other than a verifier whose own transcript holds one,
//   2. the latest real user prompt (compaction summaries excluded) that the routing index matches with high confidence to
//      a profile whose autoVerify is true, and
//   3. no Agent/Task call to that profile's verifier role after the last edit
//      made in that prompt's own turn (a prompt whose turn changed no files
//      demands nothing, so an old matching prompt cannot gate unrelated work).
// Then it exits 2 with one reason on stderr, which Claude Code feeds back to the
// model so it runs the verifier. It never blocks twice (stop_hook_active), and it
// fails open: unreadable input, a missing transcript or index, or any error exits 0.
// Set AGENTCHEF_VERIFIER_GATE=off to disable it for a session.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recommendProfiles } from "./routing-recommendation.mjs";
import { hookEnabled } from "./hook-flags.mjs";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const AGENT_TOOLS = new Set(["Agent", "Task"]);
const TRANSCRIPT_TAIL_BYTES = 8 * 1024 * 1024;
// How far back a long turn is read to find its prompt.
const TRANSCRIPT_MAX_BYTES = 64 * 1024 * 1024;
const STDIN_LIMIT = 1_000_000;
const SYNTHETIC_PREFIXES = ["<task-notification>", "<agent-message", "<command-name>", "<local-command-stdout>", "<system-reminder", "[subagent hand-back]", "[system notification", "<cross-session-message", "another claude session sent a message", "[request interrupted by user", "<bash-input>", "<bash-stdout>", "<bash-stderr>"];
const MIN_PROMPT_CHARS = 8;

function promptText(message) {
  const content = message?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  if (content.some((part) => part?.type === "tool_result")) return "";
  return content.filter((part) => part?.type === "text" && typeof part.text === "string").map((part) => part.text).join("\n");
}

function isRealPrompt(text) {
  const trimmed = text.trim();
  if (trimmed.length < MIN_PROMPT_CHARS) return false;
  const lower = trimmed.toLowerCase();
  if (SYNTHETIC_PREFIXES.some((prefix) => lower.startsWith(prefix))) return false;
  return !["/", "$", "!"].includes(trimmed[0]);
}

function verifierRole(subagentType) {
  const match = /^(?:plugin[:_])?agentchef[:_]([a-z0-9_-]+)$/.exec(String(subagentType || "").trim());
  return match ? match[1].replace(/-/g, "_") : null;
}

function readTranscriptTail(file, bytes = TRANSCRIPT_TAIL_BYTES) {
  const handle = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(handle).size;
    const length = Math.min(size, bytes);
    const buffer = Buffer.alloc(length);
    fs.readSync(handle, buffer, 0, length, size - length);
    const lines = buffer.toString("utf8").split(/\r?\n/);
    // A tail read may start mid-line.
    return size > length ? lines.slice(1) : lines;
  } finally {
    fs.closeSync(handle);
  }
}

function promptRecord(line) {
  if (!line.includes('"user"')) return null;
  let record;
  try { record = JSON.parse(line); } catch { return null; }
  if (record?.type !== "user" || record.isSidechain || record.isMeta || record.isCompactSummary) return null;
  return isRealPrompt(promptText(record.message)) ? record : null;
}

// The tail of the session, widened while it does not reach back to a prompt.
function readSession(file) {
  for (let bytes = TRANSCRIPT_TAIL_BYTES; ; bytes *= 2) {
    const lines = readTranscriptTail(file, bytes);
    if (bytes >= TRANSCRIPT_MAX_BYTES || bytes >= fs.statSync(file).size || lines.findLast(promptRecord)) return lines;
  }
}

// Ids of the tool calls that failed or were rejected: they changed nothing.
function failedCalls(lines) {
  const ids = new Set();
  for (const line of lines) {
    if (!line.includes('"is_error"')) continue;
    let content;
    try { content = JSON.parse(line)?.message?.content; } catch { continue; }
    for (const part of Array.isArray(content) ? content : []) {
      if (part?.type === "tool_result" && part.is_error === true && part.tool_use_id) ids.add(part.tool_use_id);
    }
  }
  return ids;
}

function toolUses(line) {
  if (!line.includes('"tool_use"')) return [];
  let record;
  try { record = JSON.parse(line); } catch { return []; }
  const content = record?.message?.content;
  return record?.type === "assistant" && Array.isArray(content) ? content.filter((part) => part?.type === "tool_use") : [];
}

// Claude Code keeps each helper's transcript beside the session's, with a meta
// file that names the Agent call that started it. Returns the id of each call
// whose helper edited files, with the time of its last edit.
function editingHelperCalls(transcriptPath, since, verifiers) {
  const calls = new Map();
  const helpers = [];
  const directory = path.join(transcriptPath.replace(/\.jsonl$/i, ""), "subagents");
  let names;
  try { names = fs.readdirSync(directory).filter((name) => name.endsWith(".meta.json")); } catch { return calls; }
  for (const name of names) {
    try {
      // A helper last written before the latest prompt cannot have edited after it.
      if (fs.statSync(path.join(directory, name.replace(/\.meta\.json$/, ".jsonl"))).mtimeMs < since) continue;
      const { toolUseId } = JSON.parse(fs.readFileSync(path.join(directory, name), "utf8"));
      const lines = toolUseId ? readTranscriptTail(path.join(directory, name.replace(/\.meta\.json$/, ".jsonl"))) : [];
      const failed = failedCalls(lines);
      const last = lines.findLast((line) => toolUses(line).some((part) => EDIT_TOOLS.has(part.name) && !failed.has(part.id)));
      if (last) calls.set(toolUseId, Date.parse(JSON.parse(last).timestamp));
      const children = lines.flatMap(toolUses).filter((part) => AGENT_TOOLS.has(part.name) && !verifiers.has(verifierRole(part.input?.subagent_type))).map((part) => part.id);
      if (children.length) helpers.push({ toolUseId, children });
    } catch { /* a helper that cannot be read demands nothing */ }
  }
  // A coordinator's worker has its own transcript: its edits count for the call
  // that started the coordinator.
  for (let changed = true; changed;) {
    changed = false;
    for (const { toolUseId, children } of helpers) {
      for (const child of children) {
        if (!calls.has(child) || (calls.has(toolUseId) && !(calls.get(toolUseId) < calls.get(child)))) continue;
        calls.set(toolUseId, calls.get(child));
        changed = true;
      }
    }
  }
  return calls;
}

// When the latest prompt was written, if its route needs a verifier; else null.
// Asked first, so a turn that cannot be stopped never reads helper transcripts.
export function gatedSince(lines, profiles) {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const record = promptRecord(lines[index]);
    if (!record) continue;
    const text = promptText(record.message);
    const top = recommendProfiles(profiles, text, 1)[0];
    if (!(top && top.confidence === "high" && top.profile.autoVerify === true && top.profile.verifier)) return null;
    return Date.parse(record.timestamp) || 0;
  }
  return null;
}

// Pure decision over transcript lines, the routing index, and the Agent calls
// whose helper edited files: returns the reason to block, or null.
export function decide(lines, profiles, editingCalls = new Map()) {
  const prompts = [];
  let lastEdit = -1;
  const verifierCalls = [];
  const helperEdits = [];
  const times = [];
  const verifiers = new Set(profiles.map((profile) => profile.verifier).filter(Boolean));
  const failed = failedCalls(lines);
  lines.forEach((line, index) => {
    if (!line) return;
    let record;
    try { record = JSON.parse(line); } catch { return; }
    if (!record || record.isSidechain) return;
    // Hook and system records can be written out of time order; these two are not.
    const mark = () => times.push({ index, time: Date.parse(record.timestamp) });
    if (record.type === "user" && !record.isMeta && !record.isCompactSummary) {
      const text = promptText(record.message);
      if (isRealPrompt(text)) {
        mark();
        prompts.push({ text, index, lastEdit: -1 });
      }
    } else if (record.type === "assistant" && Array.isArray(record.message?.content)) {
      mark();
      record.message.content.forEach((part, partIndex) => {
        if (part?.type !== "tool_use") return;
        // Order by block position too: one record can hold an edit and a verifier call.
        const position = index * 10000 + partIndex;
        const agent = AGENT_TOOLS.has(part.name);
        const role = agent ? verifierRole(part.input?.subagent_type) : null;
        if (role && !failed.has(part.id)) verifierCalls.push({ index: position, role });
        // A verifier may write its own notes; that is not a change to verify.
        const helperEdit = agent && !verifiers.has(role) && editingCalls.has(part.id);
        if (helperEdit) helperEdits.push(editingCalls.get(part.id));
        if ((EDIT_TOOLS.has(part.name) && !failed.has(part.id)) || helperEdit) {
          lastEdit = position;
          if (prompts.length) prompts[prompts.length - 1].lastEdit = position;
        }
      });
    }
  });
  // A background helper can edit after a verifier that was called later, so its
  // edit counts from when it happened, not from when the helper was started, and
  // in the turn it happened in: a later prompt can resume the same helper.
  for (const time of helperEdits) {
    const next = times.findIndex((entry) => entry.time > time);
    const reached = Number.isNaN(time) ? null : times[(next < 0 ? times.length : next) - 1];
    const prompt = reached && prompts.findLast((entry) => entry.index <= reached.index);
    if (prompt) prompt.lastEdit = Math.max(prompt.lastEdit, reached.index * 10000 + 9999);
  }
  if (lastEdit < 0 || !prompts.length) return null;
  const required = new Map();
  // Only the latest prompt is gated: an earlier turn the gate already stopped
  // must not force a continuation at the end of every later turn.
  for (const prompt of prompts.slice(-1)) {
    if (prompt.lastEdit < 0) continue;
    const top = recommendProfiles(profiles, prompt.text, 1)[0];
    if (!(top && top.confidence === "high" && top.profile.autoVerify === true && top.profile.verifier)) continue;
    const previous = required.get(top.profile.verifier);
    if (!previous || prompt.lastEdit > previous.after) required.set(top.profile.verifier, { profile: top.profile.id, after: prompt.lastEdit });
  }
  const missing = [...required].filter(([verifier, need]) => !verifierCalls.some((call) => call.role === verifier && call.index > need.after));
  if (!missing.length) return null;
  const list = missing.map(([verifier, need]) => `agentchef:${verifier.replace(/_/g, "-")} (profile ${need.profile})`).join(", ");
  return `Files changed in this session and a routing profile with a required verifier matched, but no verifier ran after the last edit. Run the independent verifier before reporting done: ${list}. If it truly cannot run, say so in the final report.`;
}

// M23: phrases that often hide skipped verification. Warn only (systemMessage, exit 0).
const EVASIONS = [
  /\bskip(?:ped|ping)? (?:the )?tests?\b[^.]*\bfor now\b/i,
  /\bpre-?existing (?:failure|error|issue|bug)s?\b|\bfailure is pre-?existing\b/i,
  /\btests? (?:were|was) not run\b|\bdid not run (?:the )?tests?\b/i,
  /testleri şimdilik atla|testler(?:i)? çalıştırılmadı|önceden var olan (?:hata|sorun)/i
];
export function evasionWarning(lines) {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    let record;
    try { record = JSON.parse(lines[index]); } catch { continue; }
    if (record?.isSidechain || record?.type !== "assistant" || !Array.isArray(record.message?.content)) continue;
    const text = record.message.content.filter((part) => part?.type === "text").map((part) => part.text).join("\n");
    if (!text) continue;
    const hit = EVASIONS.map((pattern) => text.match(pattern)).find(Boolean);
    return hit ? `agentchef verifier gate (warning): the final answer says "${hit[0]}". State the exact command, its result, and why it could not run.` : null;
  }
  return null;
}

function readStdin() {
  try {
    const text = fs.readFileSync(0, "utf8");
    return text.length > STDIN_LIMIT ? null : text;
  } catch {
    return null;
  }
}

function main() {
  if (!hookEnabled("verifier-gate")) return;
  if (process.env.AGENTCHEF_VERIFIER_GATE === "off") return;
  const raw = readStdin();
  if (!raw) return;
  let input;
  try { input = JSON.parse(raw); } catch { return; }
  if (!input || input.stop_hook_active === true) return;
  if (typeof input.transcript_path !== "string" || !input.transcript_path) return;
  let reason = null;
  try {
    const index = JSON.parse(fs.readFileSync(path.join(scriptDirectory, "routing-index.json"), "utf8"));
    if (!Array.isArray(index.profiles)) return;
    const lines = readSession(input.transcript_path);
    const since = gatedSince(lines, index.profiles);
    reason = since === null ? null : decide(lines, index.profiles, editingHelperCalls(input.transcript_path, since, new Set(index.profiles.map((profile) => profile.verifier).filter(Boolean))));
    if (!reason) {
      const warning = evasionWarning(lines);
      if (warning) process.stdout.write(`${JSON.stringify({ systemMessage: warning })}\n`);
    }
  } catch {
    return;
  }
  if (!reason) return;
  process.stderr.write(`${reason}\n`);
  process.exitCode = 2;
}

function invokedDirectly() {
  try {
    return fs.realpathSync(process.argv[1]).toLowerCase() === fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return false;
  }
}

if (process.argv[1] && invokedDirectly()) main();
