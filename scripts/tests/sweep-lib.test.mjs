import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { PassThrough } from "node:stream";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { lintBrief } from "../lib/agent-brief.mjs";
import { parseExecEvent, spawnCodexExec, userConfigTables, workerEnv } from "../lib/codex-exec.mjs";
import { secretLikeCategory, secretLikeMatch } from "../lib/secret-classifier.mjs";
import { parseWorkerHandoff } from "../lib/team-runtime.mjs";

// Regression tests for defects found in the 1.14.8 sweep of the team-run libraries and the coordination board.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const boardCli = path.join(root, "scripts", "coordination-board.mjs");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-sweep-lib-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("a JSON handoff that quotes a code fence is parsed whole", () => {
  const handoff = { outcome: "Run ```npm test``` first", evidence: ["e"], changedScope: [], risks: [], openQuestions: [], needs: [], nextVerification: "none", verdict: "pass", mutationCheck: { claimedPaths: [], outsideScope: [] } };
  assert.equal(parseWorkerHandoff(JSON.stringify(handoff)).data.outcome, handoff.outcome);
});

test("a turn that completes clears an earlier reconnect error", () => {
  const result = { items: [], failure: null };
  parseExecEvent(JSON.stringify({ type: "error", message: "stream disconnected, reconnecting" }), result);
  assert.notEqual(result.failure, null);
  parseExecEvent(JSON.stringify({ type: "turn.completed" }), result);
  assert.equal(result.failure, null);
});

test("user MCP servers and plugins are found in every TOML spelling", () => {
  const found = userConfigTables([
    "mcp_servers.dotted.command = \"x\"",
    "plugins.\"p@m\".enabled = true",
    "[mcp_servers]",
    "inline = { command = \"x\" }",
    "[mcp_servers.header.extra]",
    "note = \"[mcp_servers.in-a-string]\"",
    "# [mcp_servers.in-a-comment]"
  ].join("\n"));
  assert.deepEqual([...found.servers].sort(), ["dotted", "header", "inline"]);
  assert.deepEqual([...found.plugins], ["p@m"]);
});

test("worker environment drops more credential names and keeps what Codex needs", () => {
  const credentialUrl = ["postgres://user", "pw@db.invalid/x"].join(":");
  const dropped = { DATABASE_URL: "x", REDIS_URL: "x", SENTRY_DSN: "x", AWS_ACCESS_KEY: "x", GPG_PASSPHRASE: "x", MYSQL_PWD: "x", SSHPASS: "x", NPM_CONFIG__AUTH: "x", STRIPE_APIKEY: "x", SqlConnectionString: "x", SERVICE_ENDPOINT: credentialUrl };
  const kept = { PATH: "/srv/tools/bin", HOME: "/srv/tools/home", CODEX_HOME: "/srv/tools/codex", HTTPS_PROXY: credentialUrl, http_proxy: "http://proxy.invalid:8080", NO_PROXY: "localhost", SSL_CERT_FILE: "/srv/tools/ca.crt", NODE_EXTRA_CA_CERTS: "/srv/tools/ca.crt", SSH_AUTH_SOCK: "/srv/tools/agent.sock", OPENAI_API_KEY: "x" };
  const env = workerEnv({ runId: "r", taskId: "t", worktree: "w", role: "worker", boardState: "b" }, { ...dropped, ...kept }, "linux");
  for (const name of Object.keys(dropped)) assert.equal(env[name], undefined, name);
  for (const [name, value] of Object.entries(kept)) assert.equal(env[name], value, name);
  const allowed = workerEnv({ runId: "r", taskId: "t", worktree: "w", role: "worker", boardState: "b" }, { DATABASE_URL: "x", AGENTCHEF_TEAM_WORKER_ENV_ALLOW: "DATABASE_URL" }, "linux");
  assert.equal(allowed.DATABASE_URL, "x");
});

test("a character split across two output chunks is decoded whole", async (t) => {
  const dir = tempDir(t);
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), kill: () => true });
  const execution = spawnCodexExec({ prompt: "p", worktree: dir, runDir: path.join(dir, "run"), schema: "s", output: path.join(dir, "o.json"), runId: "R-utf8", taskId: "TASK-U", role: "worker", boardState: "b", sandbox: "read-only", env: { ...process.env, CODEX_HOME: dir, AGENTCHEF_TEAM_CODEX_COMMAND: process.execPath }, spawnImpl: () => child });
  const bytes = Buffer.from(`${JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "çalışma" } })}\n`, "utf8");
  const middle = bytes.indexOf(Buffer.from("ç")) + 1;
  child.stdout.write(bytes.subarray(0, middle));
  await new Promise((resolve) => setImmediate(resolve));
  child.stdout.write(bytes.subarray(middle));
  await new Promise((resolve) => setImmediate(resolve));
  child.emit("close", 0, null);
  assert.equal((await execution).finalMessage, "çalışma");
});

test("a product name in a brief is not a missing file", () => {
  const lint = lintBrief({ goal: "Upgrade Node.js and Next.js usage; fix src/real.js and next.js now.", doneWhen: "`npm test` -> exit 0" }, { fileExists: () => false });
  const message = lint.errors.find((entry) => entry.startsWith("Referenced files"));
  assert.doesNotMatch(message, /Node\.js|Next\.js/);
  assert.match(message, /src\/real\.js/);
  assert.match(message, /next\.js/);
});

const BRIEF = ["Goal: Complete the fixture task.", "Evidence: none.", "Write scope: src", "Boundaries: none.", "Done when: `npm test` -> exit 0", "Return format: JSON.", "User's words: Complete this task."].join("\n");
function board(t) {
  const state = path.join(tempDir(t), "board.json");
  const run = (...args) => {
    const result = spawnSync(process.execPath, [boardCli, ...args, "--state", state, "--json"], { encoding: "utf8", windowsHide: true, timeout: 30_000 });
    let json;
    try { json = JSON.parse(result.stdout); } catch { /* reported by the assertion message */ }
    return { status: result.status, json, text: `${result.stdout}${result.stderr}` };
  };
  const ok = (...args) => { const result = run(...args); assert.equal(result.status, 0, result.text); return result.json; };
  ok("init");
  const create = (id, ...extra) => ok("create", "--id", id, "--title", id, "--owner-coordinator", "leadership_coordinator", "--write-repo", "repo", "--write-paths", "src", ...extra);
  return { run, ok, create };
}

test("redaction removes whole paths with spaces and leaves slashed words alone", (t) => {
  const b = board(t);
  const title = "and/or UI/UX in D:\\tools\\Ali Veli\\proj and /srv/tools/x.sh";
  const { task } = b.ok("create", "--id", "T-1", "--title", title, "--owner-coordinator", "leadership_coordinator");
  assert.match(task.title, /and\/or UI\/UX/);
  assert.doesNotMatch(task.title, /Ali|Veli|proj|srv|x\.sh/);
});

test("two queued cards with one scope are both listed as ready", (t) => {
  const b = board(t);
  b.create("T-1");
  b.create("T-2", "--allow-overlap");
  for (const id of ["T-1", "T-2"]) b.ok("transition", "--task", id, "--status", "todo", "--allow-overlap");
  assert.deepEqual(b.ok("ready").tasks.map((entry) => entry.id).sort(), ["T-1", "T-2"]);
});

test("--allow-overlap is honoured by transition and renew-lease", (t) => {
  const b = board(t);
  b.create("T-1");
  b.create("T-2", "--allow-overlap");
  for (const id of ["T-1", "T-2"]) {
    b.ok("assign", "--task", id, "--owner-agent", "claude", "--owner-coordinator", "leadership_coordinator", "--allow-overlap");
    b.ok("transition", "--task", id, "--status", "todo", "--allow-overlap");
    b.ok("brief", "--task", id, "--brief", BRIEF);
    b.ok("renew-lease", "--task", id, "--minutes", "10", "--allow-overlap");
    b.ok("transition", "--task", id, "--status", "in_progress", "--allow-overlap");
  }
  assert.notEqual(b.run("renew-lease", "--task", "T-2", "--minutes", "10").status, 0);
  b.ok("renew-lease", "--task", "T-2", "--minutes", "10", "--allow-overlap");
});

test("worker environment filters secret-named CODEX_ and AGENTCHEF_ variables", () => {
  const dropped = { CODEX_SOMETHING_TOKEN: "x", CODEX_CLIENT_SECRET: "x", CODEX_KEY_ID: "x", AGENTCHEF_API_KEY: "x", AGENTCHEF_DB_PASSWORD: "x", AGENTCHEF_KEYFILE: "x", codex_refresh_token: "x" };
  const kept = { CODEX_HOME: "/srv/tools/codex", CODEX_API_KEY: "x", CODEX_ACCESS_TOKEN: "x", CODEX_CA_CERTIFICATE: "/srv/tools/ca.crt", AGENTCHEF_PORT_RANGE: "1", OPENAI_API_KEY: "x", AZURE_OPENAI_API_KEY: "x" };
  const run = (source) => workerEnv({ runId: "r", taskId: "t", worktree: "w", role: "worker", boardState: "b" }, source, "linux");
  const env = run({ ...dropped, ...kept });
  for (const name of Object.keys(dropped)) assert.equal(env[name], undefined, name);
  for (const [name, value] of Object.entries(kept)) assert.equal(env[name], value, name);
  assert.equal(run({ AGENTCHEF_API_KEY: "x", AGENTCHEF_TEAM_WORKER_ENV_ALLOW: "AGENTCHEF_API_KEY" }).AGENTCHEF_API_KEY, "x");
});

test("the secret classifier stays fast on long runs and still finds URL credentials", () => {
  const credentials = ["user", "hunter2"].join(":");
  assert.equal(secretLikeCategory(`${"a.".repeat(200)}https://${credentials}@db.test`), "url-credentials");
  assert.equal(secretLikeMatch(`see postgres://${credentials}@db.test`).match, `postgres://${credentials}@`);
  assert.equal(secretLikeCategory("https://db.test:8443/path"), null);
  const started = performance.now();
  for (const unit of ["a.", "a", "token ", "a-", "x://"]) secretLikeCategory(unit.repeat(131072));
  // The unbounded scheme needed about 6 s for 64 KiB of "a." alone.
  assert.ok(performance.now() - started < 5000, "classification is quadratic");
});
