import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as codexRuntime from '../lib/codex-exec.mjs';
const { buildExecArgs, processDescendants, buildViewerPaneArgs, classifyFailure, isProcessAlive, parseExecEvent, processCreatedAt, resolveCodexCommand, retryTransient, spawnCodexExec, stopChild, workerEnv } = codexRuntime;

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-codex", "fake-codex.cjs");

test("JSONL event parser captures thread, message, usage and failure and ignores malformed lines", () => {
  const result = { threadId: null, usage: null, finalMessage: null, items: [], failure: null };
  assert.equal(parseExecEvent("{bad", result), false);
  for (const event of [
    { type: "thread.started", thread_id: "thr-1" },
    { type: "item.completed", item: { type: "agent_message", text: "done" } },
    { type: "turn.completed", usage: { input_tokens: 5 } }
  ]) assert.equal(parseExecEvent(JSON.stringify(event), result), true);
  assert.deepEqual(result, { threadId: "thr-1", usage: { input_tokens: 5 }, finalMessage: "done", items: [{ type: "agent_message", text: "done" }], failure: null, turns: 1 });
  parseExecEvent(JSON.stringify({ type: "turn.failed", message: "rate limit" }), result);
  assert.equal(result.failure.kind, "usage_limit");
  parseExecEvent(JSON.stringify({ type: "error", message: "other problem" }), result);
  assert.equal(result.failure.kind, "exec_failed");
  parseExecEvent(JSON.stringify({ type: "error", message: `ghp_${"x".repeat(36)}` }), result);
  assert.doesNotMatch(result.failure.message, /ghp_/);
});

test("usage limits classify known quota messages", () => {
  for (const message of ["usage limit", "rate limit", "quota", "too many requests", "429", "weekly limit"]) assert.equal(classifyFailure(message), "usage_limit");
  assert.equal(classifyFailure("invalid prompt"), "exec_failed");
});

test("buildExecArgs uses stdin prompt, resume syntax and never adds approval bypass flags", () => {
  const args = buildExecArgs({ worktree: "C:/work tree", sandbox: "workspace-write", profile: "full", schema: "schema.json", output: "final.json", resumeThreadId: "thr-1", platform: "win32" });
  assert.deepEqual(args, ["exec", "-p", "full", "resume", "thr-1", "--json", "-m", "gpt-6-luna", "--output-schema", "schema.json", "-o", "final.json", "-c", "features.multi_agent=false", "-c", "approval_policy=never", "-c", "sandbox_mode=workspace-write", "-c", "windows.sandbox=unelevated", "--ignore-rules", "-"]);
  assert.equal(args.includes("--approve-for-me"), false);
  assert.equal(args.includes("--full-auto"), false);
});

test("Windows app execution aliases resolve when stat is denied", async () => {
  const { resolveWindowsCli } = await import("../lib/platform-command.mjs");
  const fileSystem = { statSync() { const error = new Error("denied"); error.code = "EACCES"; throw error; }, lstatSync() { return { isSymbolicLink: () => true }; } };
  assert.equal(resolveWindowsCli("wt", { PATH: "C:/WindowsApps;D:/Tools" }, fileSystem, "win32"), path.win32.join("C:/WindowsApps", "wt.exe"));
});

test("viewer pane argv does not contain shell command separators", () => {
  const args = buildViewerPaneArgs({ root: "C:/agentchef", state: "C:/state/board.json", worktree: "C:/work tree", runId: "R-test", taskId: "TASK-045" });
  assert.deepEqual(args, ["-w", "0", "new-tab", "--title", "R-test TASK-045", "node", path.join("C:/agentchef", "scripts", "team-run.mjs"), "watch", "--run", "R-test", "--task", "TASK-045", "--state", "C:/state/board.json"]);
  assert.equal(args.some((value) => value.includes(";")), false);
});

test('worker process profile parks MCPs including a valid disabled node_repl transport and binds live capacity', () => {
  const args = buildExecArgs({ worktree: 'repo', sandbox: 'workspace-write', schema: 'schema', output: 'final', workerConfig: true, maxWorkers: 3 });
  assert.ok(args.includes('mcp_servers.node_repl.enabled=false'));
  assert.ok(args.includes('mcp_servers.node_repl.command=node'));
  assert.ok(args.includes('agents.max_threads=1'), 'one worker never fans out, whatever the run cap');
  assert.ok(args.includes('agents.max_depth=1'));
  assert.throws(() => buildExecArgs({ workerConfig: true, maxWorkers: 9 }), /cap/);
});

test('role templates preserve interactive agent capacity; only worker argv bounds nesting and threads', () => {
  const roles = new URL('../../templates/codex/agents/', import.meta.url);
  const files = fs.readdirSync(roles).filter(file => file.endsWith('.toml'));
  assert.equal(files.length, 28);
  for (const file of files) assert.doesNotMatch(fs.readFileSync(new URL(file, roles), 'utf8'), /^\[agents\]/m, file);
  const ordinary = buildExecArgs({ worktree: 'repo', sandbox: 'read-only', schema: 'schema', output: 'final' });
  assert.equal(ordinary.some(arg => /^agents\.max_(depth|threads)=/.test(arg)), false);
  for (const resumeThreadId of [undefined, 'thread-fixture']) {
    const worker = buildExecArgs({ worktree: 'repo', sandbox: 'workspace-write', schema: 'schema', output: 'final', workerConfig: true, maxWorkers: 4, resumeThreadId });
    for (const value of ['agents.max_depth=1', 'agents.max_threads=1']) assert.equal(worker[worker.indexOf(value) - 1], '-c');
  }
});

test('worker profile validators use the runtime table and reject missing transport, enabled MCPs and global leakage', () => {
  assert.equal(typeof codexRuntime.workerMcpOverrides, 'function');
  assert.equal(typeof codexRuntime.assertWorkerMcpBoundary, 'function');
  const template = fs.readFileSync(new URL('../../templates/codex/profiles/team-worker.config.toml', import.meta.url), 'utf8');
  const overrides = codexRuntime.workerMcpOverrides(template);
  assert.ok(overrides.includes('mcp_servers.node_repl.enabled=false'));
  assert.ok(overrides.includes('mcp_servers.node_repl.command=node'));
  assert.throws(() => codexRuntime.workerMcpOverrides(template.replace('enabled = false', 'enabled = true')), /park/);
  assert.throws(() => codexRuntime.workerMcpOverrides(template.replace('command = "node"', '')), /transport/);
  assert.throws(() => codexRuntime.assertWorkerMcpBoundary(['[mcp_servers.node_repl]\nenabled = false']), /global/);
  const configs = ['windows', 'unix'].map(platform => fs.readFileSync(new URL(`../../templates/codex/config.${platform}.toml`, import.meta.url), 'utf8'));
  assert.doesNotThrow(() => codexRuntime.assertWorkerMcpBoundary(configs));
});

test("viewer pane launches the AgentChef watcher with the board state", () => {
  const args = buildViewerPaneArgs({ worktree: "C:/worker", runId: "R-test", taskId: "TASK-045", root: "C:/agentchef", state: "C:/state/board.json" });
  assert.ok(args.includes(path.join("C:/agentchef", "scripts", "team-run.mjs")));
  assert.deepEqual(args.slice(-6), ["--run", "R-test", "--task", "TASK-045", "--state", "C:/state/board.json"]);
  assert.ok(args.includes("--state"));
  assert.ok(args.includes("C:/state/board.json"));
});

test("workerEnv filters secret-like names, preserves Codex runtime vars and honors explicit allowlist", () => {
  const env = workerEnv({ runId: "R1", taskId: "TASK-040", worktree: "wt", role: "developer", boardState: "board" }, { BEYIN_CHILD: "1", BEYIN_AGENT: "claude", KEEP: "yes", GH_TOKEN: "fake-gh", AWS_SECRET_ACCESS_KEY: "fake-aws", OPENAI_API_KEY: "fake-openai", CODEX_HOME: "codex-home" });
  assert.equal(Object.hasOwn(env, "BEYIN_CHILD"), false);
  assert.equal(env.BEYIN_AGENT, "claude");
  assert.equal(env.KEEP, "yes");
  assert.equal(Object.hasOwn(env, "GH_TOKEN"), false);
  assert.equal(Object.hasOwn(env, "AWS_SECRET_ACCESS_KEY"), false);
  assert.equal(env.OPENAI_API_KEY, "fake-openai");
  assert.equal(env.CODEX_HOME, "codex-home");
  const allowed = workerEnv({ runId: "R1", taskId: "TASK-040", worktree: "wt", role: "developer", boardState: "board" }, { GH_TOKEN: "fake-gh", AGENTCHEF_TEAM_WORKER_ENV_ALLOW: "GH_TOKEN" });
  assert.equal(allowed.GH_TOKEN, "fake-gh");
  assert.deepEqual([env.AGENTCHEF_TEAM_RUN, env.AGENTCHEF_TEAM_TASK, env.AGENTCHEF_TEAM_WORKTREE, env.AGENTCHEF_TEAM_ROLE, env.AGENTCHEF_ROUTING_HINT, env.AGENTCHEF_BOARD_STATE], ["R1", "TASK-040", "wt", "developer", "off", "board"]);
});

test("workerEnv keeps Store app folders off a Windows worker's PATH, because the sandbox cannot start them", () => {
  const spec = { runId: "R1", taskId: "TASK-040", worktree: "wt", role: "developer", boardState: "board" };
  const value = "C:\\Program Files\\WindowsApps\\Microsoft.PowerShell_7.7.1.0_x64__8wekyb3d8bbwe;C:\\Windows\\System32;D:\\home\\demo\\AppData\\Local\\Microsoft\\WindowsApps\\;C:\\tools\\WindowsAppsBackup;D:\\home\\demo\\AppData\\Local\\Microsoft\\WindowsApps";
  assert.equal(workerEnv(spec, { Path: value }, "win32").Path, "C:\\Windows\\System32;C:\\tools\\WindowsAppsBackup");
  assert.equal(workerEnv(spec, { PATH: value }, "linux").PATH, value);
});

test("stopChild signals only the supplied child and requires identity for Windows shims", () => {
  let signalled = 0;
  const child = { pid: 123, kill() { signalled += 1; return true; } };
  assert.equal(stopChild(child, { cmdShim: true, platform: "win32" }), false);
  assert.equal(signalled, 0);
  assert.equal(stopChild(child, { platform: "linux" }), false, "POSIX process termination requires a matching creation identity");
  assert.equal(signalled, 0);
});

test("processCreatedAt reads a POSIX process start identity", () => {
  if (process.platform === "win32") return;
  const identity = processCreatedAt(process.pid);
  assert.equal(typeof identity, "string"); assert.ok(identity.length > 0);
  assert.equal(processCreatedAt(2147483000), null);
});

test("process aliveness treats POSIX zombies as stopped", () => {
  assert.equal(isProcessAlive(process.pid), true);
  assert.equal(isProcessAlive(2147483000), false);
  assert.equal(isProcessAlive(process.pid, "win32"), true);
});

test("resolveCodexCommand honors explicit command before Windows PATH lookup", () => {
  assert.equal(resolveCodexCommand({ AGENTCHEF_TEAM_CODEX_COMMAND: "custom-codex" }, "win32"), "custom-codex");
  assert.equal(resolveCodexCommand({ PATH: "" }, "win32"), "codex");
});

test("fake codex spawn captures JSONL, output message, usage, and crash failure", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "codex-exec-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const worktree = path.join(root, "worktree");
  const runDir = path.join(root, "run");
  const schema = path.join(root, "schema.json");
  fs.writeFileSync(schema, JSON.stringify({ type: "object" }));
  fs.mkdirSync(worktree);
  const common = { prompt: "## Team rules\nOnly this worktree", worktree, runDir, schema, output: path.join(root, "final.json"), runId: "R-test", taskId: "TASK-040", role: "worker", boardState: "board.json", sandbox: "workspace-write", platform: process.platform };
  const ok = await spawnCodexExec({ ...common, env: { ...process.env, AGENTCHEF_TEAM_CODEX_COMMAND: process.execPath, FAKE_CODEX_SCENARIO: "ok" }, spawnImpl: (command, args, options) => spawn(command, [fixture, ...args], options) });
  assert.equal(ok.exitCode, 0);
  assert.equal(ok.threadId, "fake-thread-1");
  assert.match(ok.finalMessage, /fixture complete/);
  assert.equal(ok.usage.input_tokens, 11);
  assert.match(fs.readFileSync(path.join(runDir, "events.jsonl"), "utf8"), /thread.started/);
  const failed = await spawnCodexExec({ ...common, env: { ...process.env, AGENTCHEF_TEAM_CODEX_COMMAND: process.execPath, FAKE_CODEX_SCENARIO: "crash" }, spawnImpl: (command, args, options) => spawn(command, [fixture, ...args], options) });
  assert.notEqual(failed.exitCode, 0);
  assert.equal(failed.failure.kind, "exec_failed");
  assert.match(fs.readFileSync(path.join(runDir, "stderr.log"), "utf8"), /simulated crash/);
});

test("redacted streamed and unterminated events remain valid JSONL", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "codex-redacted-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stdin = new EventEmitter();
  child.stdin.end = () => {};
  const execution = spawnCodexExec({
    prompt: "fixture", worktree: root, runDir: root, schema: path.join(root, "schema.json"),
    output: path.join(root, "final.json"), runId: "R-redacted", taskId: "TASK-040",
    role: "worker", boardState: "board", sandbox: "workspace-write", spawnImpl: () => child
  });
  const event = JSON.stringify({ type: "fixture", text: "password=" + "x".repeat(16) });
  child.stdout.emit("data", event + "\n" + event);
  child.emit("close", 0, null);
  await execution;
  const lines = fs.readFileSync(path.join(root, "events.jsonl"), "utf8").trim().split("\n");
  assert.equal(lines.length, 2);
  for (const line of lines) assert.deepEqual(JSON.parse(line), { type: "event.omitted", category: "labeled-secret" });
});

test("stdin EPIPE is handled and streamed JSONL is visible before child close", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "codex-epipe-")); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const worktree = path.join(root, "worktree"), runDir = path.join(root, "run"), schema = path.join(root, "schema.json");
  fs.mkdirSync(worktree); fs.writeFileSync(schema, "{}");
  const child = new EventEmitter(); child.pid = 9; child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = new EventEmitter(); child.kill = () => true;
  child.stdin.end = () => child.stdin.emit("error", Object.assign(new Error("closed"), { code: "EPIPE" }));
  const execution = spawnCodexExec({ prompt: "prompt", worktree, runDir, schema, output: path.join(root, "final.json"), runId: "R-epipe", taskId: "TASK-040", role: "worker", boardState: "board", sandbox: "workspace-write", spawnImpl: () => { setImmediate(() => { child.stdout.emit("data", JSON.stringify({ type: "thread.started", thread_id: "thr-stream" }) + "\n"); setTimeout(() => child.emit("close", 0, null), 50); }); return child; } });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.match(fs.readFileSync(path.join(runDir, "events.jsonl"), "utf8"), /thread.started/);
  const result = await execution;
  assert.equal(result.exitCode, 0);
  assert.equal(result.threadId, "thr-stream");
});

test("workerModelCheck fails a client whose model list lacks the catalog worker model", () => {
  const list = (...slugs) => () => JSON.stringify({ models: slugs.map((slug) => ({ slug })) });
  assert.equal(codexRuntime.workerModelCheck({ command: "codex", version: "codex-cli 0.162.1", model: "gpt-6-luna", probe: list("gpt-6.1-sol", "gpt-6-luna") }).ok, true);
  const stale = codexRuntime.workerModelCheck({ command: "old/codex.exe", version: "codex-cli 0.147.0", model: "gpt-6-luna", probe: list("gpt-5.6-sol", "gpt-5.6-luna") });
  assert.equal(stale.ok, false);
  assert.match(stale.details, /gpt-6-luna is not in the model list of old\/codex\.exe \(codex-cli 0\.147\.0\).*model_not_found/);
  const broken = codexRuntime.workerModelCheck({ command: "codex", model: "gpt-6-luna", probe: () => { throw new Error("exit=2"); } });
  assert.equal(broken.ok, false); assert.match(broken.details, /could not list its models \(exit=2\)/);
  assert.equal(codexRuntime.workerModelCheck({ command: "codex", model: "gpt-6-luna", probe: () => "{}" }).ok, false);
});

test("codexBinariesOnPath lists every codex copy in PATH order", () => {
  const npm = path.win32.join("C:", "npm"), local = path.win32.join("C:", "local", "bin");
  const files = new Set([path.win32.join(npm, "codex.cmd"), path.win32.join(local, "codex.exe")]);
  const fileSystem = { statSync: (file) => { if (!files.has(file)) throw new Error("missing"); return { isFile: () => true }; } };
  assert.deepEqual(codexRuntime.codexBinariesOnPath({ Path: [npm, path.win32.join("C:", "empty"), local, npm].join(";") }, "win32", fileSystem), [...files]);
});

test('worker argv is lean and disables every non-allowed user MCP server and plugin, for workers only', () => {
  const userConfig = ['[mcp_servers.rea]', 'command = "rea"', '[mcp_servers.rea.env]', 'X = "1"', '[mcp_servers."reva"]', '[mcp_servers.context7]', '[plugins."pdf@openai-bundled"]', 'enabled = true', '[plugins."agentchef@agentchef"]'].join('\n');
  const args = buildExecArgs({ worktree: 'repo', sandbox: 'read-only', role: 'docs_researcher', schema: 'schema', output: 'final', workerConfig: true, maxWorkers: 3, userConfig });
  for (const value of ['mcp_servers.rea.enabled=false', 'mcp_servers.reva.enabled=false', 'plugins."pdf@openai-bundled".enabled=false', 'model_reasoning_summary=none', 'model_verbosity=low', 'model_reasoning_effort=low']) assert.equal(args[args.indexOf(value) - 1], '-c', value);
  assert.equal(args.filter((value) => value === 'mcp_servers.context7.enabled=false').length, 1, 'a catalog server is parked once');
  assert.ok(!args.some((value) => value.includes('agentchef@')), 'the AgentChef plugin stays');
  assert.ok(!args.some((value) => value.includes('rea.env')));
  assert.ok(buildExecArgs({ worktree: 'repo', sandbox: 'workspace-write', role: 'docs_author', schema: 's', output: 'o', workerConfig: true, userConfig }).includes('model_reasoning_effort=medium'));
  assert.ok(buildExecArgs({ worktree: 'repo', sandbox: 'read-only', role: 'security_auditor', schema: 's', output: 'o', workerConfig: true, userConfig }).includes('model_reasoning_effort=high'));
  assert.ok(!buildExecArgs({ worktree: 'repo', sandbox: 'read-only', schema: 's', output: 'o', workerConfig: true, userConfig, quotedKeys: false }).some((value) => value.startsWith('plugins.')), 'a cmd.exe launch carries no quoted keys');
  const interactive = buildExecArgs({ worktree: 'repo', sandbox: 'read-only', schema: 's', output: 'o', userConfig });
  assert.ok(!interactive.some((value) => /mcp_servers\.rea|plugins\.|model_verbosity/.test(value)), 'non-worker argv is untouched');
});

test('worker prompts never carry role instructions twice: exec argv selects no role config file', () => {
  const args = buildExecArgs({ worktree: 'repo', sandbox: 'workspace-write', role: 'docs_author', schema: 's', output: 'o', workerConfig: true });
  assert.ok(!args.some((value) => /config_file|agents\.docs_author|developer_instructions/.test(value)));
});

test('a win32 codex.cmd worker runs the shim node entry directly so quoted plugin and MCP keys survive', () => {
  const shim = String.raw`C:\tools\npm\codex.cmd`;
  const shimText = String.raw`@ECHO off
"%_prog%"  "%dp0%\node_modules\@openai\codex\bin\codex.js" %*
`;
  const userConfig = ['[plugins."pdf@openai-bundled"]', '[mcp_servers."my.server"]'].join('\n');
  const build = (quotedKeys) => buildExecArgs({ worktree: 'repo', sandbox: 'read-only', schema: 's', output: 'o', workerConfig: true, userConfig, quotedKeys, platform: 'win32' });
  const direct = codexRuntime.workerInvocation({ command: shim, platform: 'win32', env: { AGENTCHEF_TEAM_NODE: 'node.exe' }, build, readFile: () => shimText, exists: () => true, warn: () => assert.fail('no warning expected') });
  assert.equal(direct.invocation.command, 'node.exe');
  assert.equal(direct.invocation.args[0], String.raw`C:\tools\npm\node_modules\@openai\codex\bin\codex.js`);
  assert.ok(direct.invocation.args.includes('plugins."pdf@openai-bundled".enabled=false'));
  assert.ok(direct.invocation.args.includes('mcp_servers."my.server".enabled=false'));
  const warnings = [];
  const fallback = codexRuntime.workerInvocation({ command: shim, platform: 'win32', env: {}, build, readFile: () => '@echo off\r\nnode other %*\r\n', exists: () => false, warn: (line) => warnings.push(line) });
  assert.equal(fallback.quotedKeys, false);
  assert.ok(!fallback.invocation.args.join(' ').includes('plugins.'), 'cmd.exe never receives a quoted key');
  assert.ok(warnings.length <= 1);
  assert.equal(codexRuntime.workerInvocation({ command: '/usr/bin/codex', platform: 'linux', build }).invocation.command, '/usr/bin/codex');
});

test('a wrapper cmd that calls the npm shim is followed to the node entry', () => {
  const files = new Map([
    [String.raw`C:\tools\herdr\codex.cmd`, '@echo off\r\ncall "%~dp0..\\codex-cli\\codex.cmd" %*\r\nexit /b %errorlevel%\r\n'],
    [String.raw`C:\tools\codex-cli\codex.cmd`, '@ECHO off\r\n"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n']
  ]);
  const read = (file) => { if (!files.has(file)) throw new Error('missing ' + file); return files.get(file); };
  assert.equal(codexRuntime.cmdShimNodeEntry(String.raw`C:\tools\herdr\codex.cmd`, read), String.raw`C:\tools\codex-cli\node_modules\@openai\codex\bin\codex.js`);
});

test("spawnCodexExec reports usage and the turn count at each turn.completed (H10)", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "codex-usage-"));
  try {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = new EventEmitter(); child.stdin.end = () => {}; child.pid = 1;
    const seen = [];
    const execution = spawnCodexExec({ prompt: "p", worktree: root, runDir: path.join(root, "run"), schema: "s", output: path.join(root, "o.json"), runId: "R-u", taskId: "TASK-U", role: "worker", boardState: "b", sandbox: "read-only", onUsage: (usage, turns) => seen.push([usage.input_tokens, turns]), spawnImpl: () => { setImmediate(() => { child.stdout.emit("data", JSON.stringify({ type: "turn.completed", usage: { input_tokens: 7 } }) + "\n"); child.stdout.emit("data", JSON.stringify({ type: "turn.completed", usage: { input_tokens: 9 } }) + "\n"); setTimeout(() => child.emit("close", 0, null), 20); }); return child; } });
    await execution;
    assert.deepEqual(seen, [[7, 1], [9, 2]]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a worker the supervisor stopped is not retried, even when its error looks transient", async () => {
  for (const when of ["running", "waiting"]) {
    let starts = 0;
    const child = { pid: 1 };
    const run = retryTransient(() => {
      starts += 1;
      if (when === "running") child.agentChefStopped = true;
      return Object.assign(Promise.resolve({ exitCode: 1, failure: { kind: "error", message: "stream disconnected before completion" } }), { child });
    }, { sleep: async () => { child.agentChefStopped = true; } });
    await run;
    assert.equal(starts, 1, when);
  }
});

test("T6: only a process proven to descend from the worker joins the kill list", () => {
  const at = (second) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
  const rows = [
    { pid: 20, parent: 10, createdAt: at(11) },
    { pid: 21, parent: 20, createdAt: at(12) },
    { pid: 30, parent: 10, createdAt: at(1) },   // older than the worker: its parent id was reused
    { pid: 31, parent: 30, createdAt: at(15) },  // below a process that is not ours
    { pid: 40, parent: 20, createdAt: at(5) },   // older than its parent
    { pid: 50, parent: 10, createdAt: null },    // unknown time proves nothing
    { pid: 51, parent: 50, createdAt: at(20) }
  ];
  assert.deepEqual(processDescendants(rows, 10, at(10)).map((entry) => [entry.pid, entry.depth]), [[20, 1], [21, 2]]);
  assert.deepEqual(processDescendants(rows, 10, null), []);
});

test("T5: stopping a Windows worker started through node also stops the processes under it", { skip: process.platform !== "win32" }, async (t) => {
  // wrapper -> middle -> leaf, each printing the next pid; detached so only an explicit tree stop can reach them.
  const idle = "setInterval(() => {}, 1000);";
  const parent = (next) => `const c = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(next)}], { detached: true, stdio: ["ignore", "inherit", "ignore"] }); console.log(c.pid); ${idle}`;
  const worker = spawn(process.execPath, ["-e", parent(parent(idle))], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  const pids = [worker.pid];
  t.after(() => { for (const pid of pids) try { process.kill(pid); } catch { /* already stopped */ } });
  await new Promise((resolve) => {
    let text = "";
    worker.stdout.on("data", (chunk) => { text += chunk; const lines = text.split("\n").filter(Boolean); if (lines.length >= 2) { pids.push(...lines.map(Number)); resolve(); } });
  });
  const createdAt = processCreatedAt(worker.pid);
  assert.ok(createdAt);
  assert.equal(stopChild(worker, { createdAt }), true);
  const until = Date.now() + 10_000;
  while (pids.some((pid) => isProcessAlive(pid)) && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(pids.filter((pid) => isProcessAlive(pid)), []);
});

test("R7: stopChild takes every identity from one query and tells an ended process from a failed query", () => {
  const at = (second) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
  // Ids no real process can have, so nothing is signalled even if the injected functions are ignored.
  const root = 2147483001, middle = 2147483002, leaf = 2147483003;
  const rows = [{ pid: root, parent: 1, createdAt: at(10) }, { pid: middle, parent: root, createdAt: at(11) }, { pid: leaf, parent: middle, createdAt: at(12) }];
  const run = (answers, { cmdShim = false } = {}) => {
    const signalled = []; let queries = 0, handle = 0;
    const processRows = () => { const answer = answers[queries++]; if (answer instanceof Error) throw answer; return answer; };
    const stopped = stopChild({ pid: root, kill() { handle += 1; return true; } }, { createdAt: at(10), cmdShim, platform: "win32", processRows, signal: (pid) => signalled.push(pid) });
    return { stopped, signalled, queries, handle };
  };
  const down = new Error("query timed out");
  assert.deepEqual(run([rows]), { stopped: true, signalled: [leaf, middle, root], queries: 1, handle: 0 });
  assert.deepEqual(run([down, rows]), { stopped: true, signalled: [leaf, middle, root], queries: 2, handle: 0 });
  assert.deepEqual(run([down, down]), { stopped: false, signalled: [], queries: 2, handle: 1 }, "a failed query proves nothing about the tree; only our own handle is stopped");
  assert.deepEqual(run([down, down], { cmdShim: true }), { stopped: false, signalled: [], queries: 2, handle: 0 }, "a shim handle would leave the worker running");
  assert.deepEqual(run([[], []]), { stopped: false, signalled: [], queries: 2, handle: 1 }, "an empty process list is a failed query");
  const ended = [{ pid: 4, parent: 0, createdAt: at(1) }];
  assert.deepEqual(run([ended], { cmdShim: true }), { stopped: false, signalled: [], queries: 1, handle: 0 });
  const reused = [{ pid: root, parent: 1, createdAt: at(30) }, rows[1]];
  assert.deepEqual(run([reused], { cmdShim: true }), { stopped: false, signalled: [], queries: 1, handle: 0 }, "a reused root id is not ours");
});
