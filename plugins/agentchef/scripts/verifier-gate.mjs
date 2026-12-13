#!/usr/bin/env node
// Stop hook for Claude Code: a file-changing session whose task matched a
// routing profile with autoVerify must not be reported done before that
// profile's verifier has run.
//
// Signal (documented in docs/agents.md): the session transcript holds
//   1. an edit tool call (Edit, Write, MultiEdit, NotebookEdit) on the main thread,
//   2. a real user prompt that the routing index matches with high confidence to
//      a profile whose autoVerify is true, and
//   3. no Agent/Task call to that profile's verifier role after the last edit.
// Then it exits 2 with one reason on stderr, which Claude Code feeds back to the
// model so it runs the verifier. It never blocks twice (stop_hook_active), and it
// fails open: unreadable input, a missing transcript or index, or any error exits 0.
// Set AGENTCHEF_VERIFIER_GATE=off to disable it for a session.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recommendProfiles } from "./routing-recommendation.mjs";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const AGENT_TOOLS = new Set(["Agent", "Task"]);
const TRANSCRIPT_TAIL_BYTES = 8 * 1024 * 1024;
const STDIN_LIMIT = 1_000_000;
const SYNTHETIC_PREFIXES = ["<task-notification>", "<agent-message", "<command-name>", "<local-command-stdout>", "<system-reminder", "[subagent hand-back]", "[system notification", "<cross-session-message", "another claude session sent a message"];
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

function readTranscriptTail(file) {
  const handle = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(handle).size;
    const length = Math.min(size, TRANSCRIPT_TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    fs.readSync(handle, buffer, 0, length, size - length);
    const lines = buffer.toString("utf8").split(/\r?\n/);
    // A tail read may start mid-line.
    return size > length ? lines.slice(1) : lines;
  } finally {
    fs.closeSync(handle);
  }
}

// Pure decision over transcript lines and the routing index: returns the reason
// to block, or null.
export function decide(lines, profiles) {
  const prompts = [];
  let lastEdit = -1;
  const verifierCalls = [];
  lines.forEach((line, index) => {
    if (!line) return;
    let record;
    try { record = JSON.parse(line); } catch { return; }
    if (!record || record.isSidechain) return;
    if (record.type === "user" && !record.isMeta) {
      const text = promptText(record.message);
      if (isRealPrompt(text)) prompts.push(text);
    } else if (record.type === "assistant" && Array.isArray(record.message?.content)) {
      record.message.content.forEach((part, partIndex) => {
        if (part?.type !== "tool_use") return;
        // Order by block position too: one record can hold an edit and a verifier call.
        const position = index * 10000 + partIndex;
        if (EDIT_TOOLS.has(part.name)) lastEdit = position;
        else if (AGENT_TOOLS.has(part.name)) {
          const role = verifierRole(part.input?.subagent_type);
          if (role) verifierCalls.push({ index: position, role });
        }
      });
    }
  });
  if (lastEdit < 0 || !prompts.length) return null;
  const required = new Map();
  for (const prompt of prompts) {
    const top = recommendProfiles(profiles, prompt, 1)[0];
    if (top && top.confidence === "high" && top.profile.autoVerify === true && top.profile.verifier) required.set(top.profile.verifier, top.profile.id);
  }
  const missing = [...required].filter(([verifier]) => !verifierCalls.some((call) => call.role === verifier && call.index > lastEdit));
  if (!missing.length) return null;
  const list = missing.map(([verifier, profile]) => `agentchef:${verifier.replace(/_/g, "-")} (profile ${profile})`).join(", ");
  return `Files changed in this session and a routing profile with a required verifier matched, but no verifier ran after the last edit. Run the independent verifier before reporting done: ${list}. If it truly cannot run, say so in the final report.`;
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
    reason = decide(readTranscriptTail(input.transcript_path), index.profiles);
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
