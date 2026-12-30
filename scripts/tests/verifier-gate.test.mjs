import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { briefWarning } from "../../plugins/agentchef/scripts/agent-spawn-guard.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(root, "plugins", "agentchef", "scripts", "verifier-gate.mjs");

const user = (text) => ({ type: "user", message: { role: "user", content: text } });
const tool = (name, input) => ({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", name, input }] } });
const edit = () => tool("Edit", { file_path: "src/app.css" });
const verifier = (type) => tool("Agent", { subagent_type: type, prompt: "Done when: x" });

function run(records, extra = {}, env = {}, helpers = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verifier-gate-"));
  try {
    const transcript = path.join(dir, "t.jsonl");
    fs.writeFileSync(transcript, records.map((record) => JSON.stringify(record)).join("\n"));
    const subagents = path.join(dir, "t", "subagents");
    for (const [id, helperRecords] of Object.entries(helpers)) {
      fs.mkdirSync(subagents, { recursive: true });
      fs.writeFileSync(path.join(subagents, `agent-${id}.meta.json`), JSON.stringify({ toolUseId: id }));
      fs.writeFileSync(path.join(subagents, `agent-${id}.jsonl`), helperRecords.map((record) => JSON.stringify({ ...record, isSidechain: true })).join("\n"));
    }
    return spawnSync(process.execPath, [script], {
      input: JSON.stringify({ hook_event_name: "Stop", transcript_path: transcript, ...extra }),
      encoding: "utf8",
      env: { ...process.env, ...env }
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const frontendPrompt = user("Polish the frontend ui responsive layout and fix the browser screenshot overflow");

test("edited files + autoVerify profile + no verifier -> exit 2 with a reason", () => {
  const result = run([frontendPrompt, edit()]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /agentchef:frontend-verifier/);
});

test("a verifier Agent call after the last edit -> exit 0", () => {
  for (const type of ["agentchef:frontend-verifier", "plugin:agentchef:frontend-verifier"]) {
    assert.equal(run([frontendPrompt, edit(), verifier(type)]).status, 0);
  }
});

test("files a helper changed need the verifier too; a read-only helper does not", () => {
  const call = (type, id) => { const record = tool("Agent", { subagent_type: type, prompt: "x" }); record.message.content[0].id = id; return record; };
  const helper = call("frontend-gelistirici", "h1");
  assert.equal(run([frontendPrompt, helper], {}, {}, { h1: [edit()] }).status, 2);
  assert.equal(run([frontendPrompt, helper], {}, {}, { h1: [tool("Read", { file_path: "a" })] }).status, 0);
  assert.equal(run([frontendPrompt, helper, call("agentchef:frontend-verifier", "v1")], {}, {}, { h1: [edit()], v1: [tool("Write", { file_path: "notes" })] }).status, 0);
});

test("a helper that edits after the verifier was called needs another verifier run", () => {
  const at = (record, second, id) => {
    if (id) record.message.content[0].id = id;
    return { ...record, timestamp: `2026-01-01T00:00:${String(second).padStart(2, "0")}.000Z` };
  };
  const session = [at(frontendPrompt, 1), at(tool("Agent", { subagent_type: "frontend-gelistirici" }), 2, "h1"), at(verifier("agentchef:frontend-verifier"), 10, "v1")];
  assert.equal(run(session, {}, {}, { h1: [at(edit(), 5)] }).status, 0);
  assert.equal(run(session, {}, {}, { h1: [at(edit(), 20)] }).status, 2);
  assert.equal(run([...session, at(verifier("agentchef:frontend-verifier"), 30, "v2")], {}, {}, { h1: [at(edit(), 20)] }).status, 0);
});

test("a resumed helper's edit counts in the turn it happened in", () => {
  const at = (record, second, id) => {
    if (id) record.message.content[0].id = id;
    return { ...record, timestamp: `2026-01-01T00:00:${String(second).padStart(2, "0")}.000Z` };
  };
  const frontend = "agentchef:frontend-verifier";
  const first = [at(frontendPrompt, 1), at(tool("Agent", { subagent_type: "frontend-gelistirici" }), 2, "h1"), at(verifier(frontend), 10, "v1")];
  const second = [...first, at(frontendPrompt, 20), at(tool("SendMessage", { to: "h1" }), 21)];
  assert.equal(run(second, {}, {}, { h1: [at(edit(), 5), at(edit(), 25)] }).status, 2);
  assert.equal(run([...second, at(verifier(frontend), 30, "v2")], {}, {}, { h1: [at(edit(), 25)] }).status, 0);
  // A hook record written late with an old or a future time does not move an edit.
  const stray = (second) => at({ type: "attachment", attachment: { type: "hook_success" } }, second);
  assert.equal(run([...first, stray(3)], {}, {}, { h1: [at(edit(), 5)] }).status, 0);
  assert.equal(run([first[0], first[1], stray(50), first[2]], {}, {}, { h1: [at(edit(), 25)] }).status, 2);
  // The second turn changed nothing, so the first turn's edit does not gate it.
  assert.equal(run([first[0], first[1], at(frontendPrompt, 20)], {}, {}, { h1: [at(edit(), 5)] }).status, 0);
});

test("one unreadable helper does not switch the gate off", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verifier-gate-"));
  try {
    const subagents = path.join(dir, "t", "subagents");
    fs.mkdirSync(subagents, { recursive: true });
    const call = tool("Agent", { subagent_type: "frontend-gelistirici" });
    call.message.content[0].id = "h1";
    fs.writeFileSync(path.join(dir, "t.jsonl"), [frontendPrompt, call].map((record) => JSON.stringify(record)).join("\n"));
    fs.writeFileSync(path.join(subagents, "agent-a.meta.json"), JSON.stringify({ toolUseId: "gone" }));
    fs.writeFileSync(path.join(subagents, "agent-b.meta.json"), JSON.stringify({ toolUseId: "h1" }));
    fs.writeFileSync(path.join(subagents, "agent-b.jsonl"), JSON.stringify(edit()));
    const result = spawnSync(process.execPath, [script], { input: JSON.stringify({ hook_event_name: "Stop", transcript_path: path.join(dir, "t.jsonl") }), encoding: "utf8" });
    assert.equal(result.status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a verifier call before the last edit does not count", () => {
  assert.equal(run([frontendPrompt, verifier("agentchef:frontend-verifier"), edit()]).status, 2);
});

test("one record: block order decides (edit then verifier passes, verifier then edit blocks)", () => {
  const both = (first, second) => ({ type: "assistant", message: { role: "assistant", content: [first.message.content[0], second.message.content[0]] } });
  assert.equal(run([frontendPrompt, both(edit(), verifier("agentchef:frontend-verifier"))]).status, 0);
  assert.equal(run([frontendPrompt, both(verifier("agentchef:frontend-verifier"), edit())]).status, 2);
});

test("stop_hook_active -> exit 0 (no loop)", () => {
  assert.equal(run([frontendPrompt, edit()], { stop_hook_active: true }).status, 0);
});

test("no edit, a non-autoVerify prompt, or sidechain edits -> exit 0", () => {
  assert.equal(run([frontendPrompt]).status, 0);
  assert.equal(run([user("Fix the failing test and find the root cause of this bug"), edit()]).status, 0);
  assert.equal(run([frontendPrompt, { ...edit(), isSidechain: true }]).status, 0);
});

test("fails open on garbage input, a missing transcript, and the off switch", () => {
  const garbage = spawnSync(process.execPath, [script], { input: "not json", encoding: "utf8" });
  assert.equal(garbage.status, 0);
  const missing = spawnSync(process.execPath, [script], { input: JSON.stringify({ transcript_path: path.join(os.tmpdir(), "no-such-transcript.jsonl") }), encoding: "utf8" });
  assert.equal(missing.status, 0);
  assert.equal(run([frontendPrompt, edit()], {}, { AGENTCHEF_VERIFIER_GATE: "off" }).status, 0);
});

test("spawn guard warns when a brief to an AgentChef role lacks a Done when line", () => {
  const input = (prompt, type = "agentchef:test-verifier") => ({ tool_name: "Agent", tool_input: { subagent_type: type, prompt } });
  assert.match(briefWarning(input("Goal: x\nEvidence: y")), /no "Done when" line/);
  assert.equal(briefWarning(input("Goal: x\nDone when: `npm test` -> exit 0")), null);
  assert.equal(briefWarning(input("5. **Done when** (Bitti kriteri): e")), null);
  assert.equal(briefWarning(input("Goal: x", "general-purpose")), null);
  assert.equal(briefWarning({ tool_name: "Bash" }), null);
});

test("the Stop hook is registered in the Claude manifest", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "plugins", "agentchef", ".claude-plugin", "plugin.json"), "utf8"));
  assert.deepEqual(manifest.hooks.Stop[0].hooks[0].args, ["${CLAUDE_PLUGIN_ROOT}/scripts/verifier-gate.mjs"]);
});

test("a frontend prompt whose own turn changed no files does not demand a verifier for later, unrelated edits", () => {
  const result = run([frontendPrompt, user("now fix the kill guard stdin limit in the hook script"), edit()]);
  assert.equal(result.status, 0, result.stderr);
});

test("only the latest prompt is gated: an earlier unverified turn does not force every later turn to continue", () => {
  const result = run([frontendPrompt, edit(), user("thanks, now summarize what changed so far"), tool("Read", { file_path: "x" })]);
  assert.equal(result.status, 0, result.stderr);
  const same = run([frontendPrompt, edit()]);
  assert.equal(same.status, 2);
  assert.match(same.stderr, /agentchef:frontend-verifier/);
});

test("a compaction summary record is not a prompt", () => {
  const summary = { ...user("Summary: build the settings page UI with a responsive layout and browser check"), isCompactSummary: true };
  const result = run([summary, edit()]);
  assert.equal(result.status, 0, result.stderr);
});

test("M23: evasive phrases in the final answer produce a warning only (exit 0)", async () => {
  const { evasionWarning } = await import("../../plugins/agentchef/scripts/verifier-gate.mjs");
  const say = (text) => ({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } });
  assert.match(evasionWarning([say("Done. I skipped the tests for now.")].map((r) => JSON.stringify(r))), /skip/i);
  assert.match(evasionWarning([say("Bitti; testleri şimdilik atladım.")].map((r) => JSON.stringify(r))), /atla/i);
  assert.match(evasionWarning([say("That failure is pre-existing, so I left it.")].map((r) => JSON.stringify(r))), /pre-existing/i);
  assert.equal(evasionWarning([say("All 40 tests pass.")].map((r) => JSON.stringify(r))), null);
});

test("helper transcripts are read only when the latest prompt can be gated", async () => {
  const { gatedSince } = await import("../../plugins/agentchef/scripts/verifier-gate.mjs");
  const profiles = JSON.parse(fs.readFileSync(new URL("../../plugins/agentchef/scripts/routing-index.json", import.meta.url), "utf8")).profiles;
  const said = (text) => JSON.stringify({ type: "user", timestamp: "2026-01-01T00:00:00.000Z", message: { role: "user", content: text } });
  assert.equal(gatedSince([said("security review of the auth middleware please")], profiles), Date.parse("2026-01-01T00:00:00.000Z"));
  assert.equal(gatedSince([said("security review of the auth middleware please"), said("thanks, write a short summary")], profiles), null);
  assert.equal(gatedSince([], profiles), null);
});

const withId = (record, id) => { record.message.content[0].id = id; return record; };
const failed = (id) => ({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: true, content: "rejected" }] } });

test("interrupt and shell-mode records are not the latest prompt", () => {
  for (const text of ["[Request interrupted by user]", "[Request interrupted by user for tool use]", "<bash-input>git status</bash-input>", "<bash-stdout>clean tree</bash-stdout>"]) {
    assert.equal(run([frontendPrompt, edit(), user(text)]).status, 2, text);
  }
});

test("a turn longer than the first tail read still finds its prompt", () => {
  const filler = { type: "attachment", attachment: { text: "x".repeat(1024 * 1024) } };
  assert.equal(run([frontendPrompt, edit(), ...Array(10).fill(filler)]).status, 2);
});

test("edits by a coordinator's worker count for the main call", () => {
  const main = [frontendPrompt, withId(tool("Agent", { subagent_type: "agentchef:engineering-coordinator" }), "h1")];
  const worker = (type) => [withId(tool("Agent", { subagent_type: type }), "w1")];
  assert.equal(run(main, {}, {}, { h1: worker("agentchef:frontend-gelistirici"), w1: [edit()] }).status, 2);
  assert.equal(run(main, {}, {}, { h1: worker("agentchef:frontend-gelistirici"), w1: [tool("Read", { file_path: "a" })] }).status, 0);
  assert.equal(run(main, {}, {}, { h1: worker("agentchef:frontend-verifier"), w1: [edit()] }).status, 0);
});

test("a failed or rejected edit is not a change", () => {
  const rejected = () => withId(edit(), "e1");
  assert.equal(run([frontendPrompt, rejected(), failed("e1")]).status, 0);
  assert.equal(run([frontendPrompt, rejected(), failed("e1"), edit()]).status, 2);
  const helper = withId(tool("Agent", { subagent_type: "frontend-gelistirici" }), "h1");
  assert.equal(run([frontendPrompt, helper], {}, {}, { h1: [rejected(), failed("e1")] }).status, 0);
});

test("a Done when heading counts as the line", () => {
  const input = (prompt) => ({ tool_name: "Agent", tool_input: { subagent_type: "agentchef:test-verifier", prompt } });
  for (const prompt of ["## Done when\n- npm test", "### **Done when**: x", "Goal: x\n# Bitti kriteri\ny"]) assert.equal(briefWarning(input(prompt)), null, prompt);
  assert.match(briefWarning(input("## Not done when")), /no "Done when" line/);
});

test("a verifier call that failed or was rejected does not satisfy the gate", () => {
  const call = () => withId(verifier("agentchef:frontend-verifier"), "v1");
  assert.equal(run([frontendPrompt, edit(), call(), failed("v1")]).status, 2);
  assert.equal(run([frontendPrompt, edit(), call()]).status, 0);
});
