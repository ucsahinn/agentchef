import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// H28 golden eval: each fixture case runs a worker through plan, start and collect against the fake codex and pins the collected record.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const cli = path.join(root, "scripts/team-run.mjs"), boardCli = path.join(root, "scripts/coordination-board.mjs"), fakeCodex = path.join(root, "scripts/tests/fixtures/fake-codex/fake-codex.cjs");
const cases = JSON.parse(fs.readFileSync(path.join(root, "scripts/tests/fixtures/team-run-golden/cases.json"), "utf8"));
const node = (file, args, options = {}) => spawnSync(process.execPath, [file, ...args], { cwd: root, encoding: "utf8", windowsHide: true, ...options });
const git = (cwd, ...args) => { const r = spawnSync("git", args, { cwd, encoding: "utf8", windowsHide: true }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
function makeRun(temp, runId, scenario) {
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json");
  fs.mkdirSync(repo, { recursive: true }); git(repo, "init", "-b", "main"); git(repo, "config", "user.name", "T"); git(repo, "config", "user.email", "t@example.invalid");
  fs.writeFileSync(path.join(repo, "README.md"), "base\n"); git(repo, "add", "README.md"); git(repo, "commit", "-m", "base");
  assert.equal(node(boardCli, ["init", "--state", state, "--json"]).status, 0);
  const wrapper = path.join(temp, process.platform === "win32" ? "fake-codex.cmd" : "fake-codex");
  if (process.platform === "win32") fs.writeFileSync(wrapper, `@echo off\r\n"${process.execPath}" "${fakeCodex}" %*\r\nexit /b %ERRORLEVEL%\r\n`);
  else { fs.writeFileSync(wrapper, `#!/bin/sh\nexec node ${JSON.stringify(fakeCodex)} "$@"\n`); fs.chmodSync(wrapper, 0o755); }
  const tmp = path.join(temp, "tmp"); fs.mkdirSync(tmp);
  const capacity = path.join(temp, "kapasite.json"); fs.writeFileSync(capacity, JSON.stringify({ v: 1, ts: new Date().toISOString(), onerilen: 8, tavan: 8, neden: "golden" }));
  const env = { ...process.env, AGENTCHEF_TEAM_MODE: "experimental", AGENTCHEF_TEAM_CODEX_COMMAND: wrapper, FAKE_CODEX_SCENARIO: scenario, AGENTCHEF_TEAM_PANE: "off", TEMP: tmp, TMP: tmp, TMPDIR: tmp, AGENTCHEF_TEAM_RESOURCE_FILE: capacity };
  fs.writeFileSync(path.join(temp, "brief.md"), ["Goal: complete", "Evidence: fixture", "Write scope: src/", "Boundaries: stay in scope", "Done when: collected", "Return format: JSON", "User's words: complete"].join("\n"));
  fs.writeFileSync(path.join(temp, "plan.json"), JSON.stringify({ workers: [{ taskId: "TASK-GOLD", role: "docs_author", briefFile: "brief.md", writeScope: ["src/"] }] }));
  const planned = node(cli, ["plan", "--state", state, "--json", "--repo", repo, "--plan-file", path.join(temp, "plan.json"), "--run", runId], { env });
  assert.equal(planned.status, 0, planned.stderr || planned.stdout);
  return { state, env, run: JSON.parse(planned.stdout).run };
}
function approveStart(state, run) {
  const dir = path.join(path.dirname(state), "approvals"); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${run.runId}.baslat.json`), JSON.stringify({ v: 2, taskId: run.runId, runId: run.runId, tur: "baslat", nonce: "golden-nonce", approvedAt: new Date().toISOString(), kanal: "sohbet", ajan: "claude", session: "golden", kullanildi: "", kullanan: "" }));
}
async function waitFinished(state, runId) {
  const until = Date.now() + 20_000;
  while (Date.now() < until) { const r = JSON.parse(node(cli, ["status", "--state", state, "--json", "--run", runId]).stdout).run; if (["finished", "failed", "timed_out", "aborted", "paused_limit"].includes(r.workers[0].status)) return r; await new Promise((res) => setTimeout(res, 50)); }
  throw new Error("golden worker did not finish");
}
for (const golden of cases) test(`golden: ${golden.name}`, async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-golden-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const { state, env, run } = makeRun(temp, `R-golden-${golden.scenario}`, golden.scenario);
  approveStart(state, run);
  const started = node(cli, ["start", "--state", state, "--json", "--run", run.runId], { env }); assert.equal(started.status, 0, started.stderr || started.stdout);
  await waitFinished(state, run.runId);
  const collected = node(cli, ["collect", "--state", state, "--json", "--run", run.runId], { env });
  assert.equal(collected.status, golden.collectExit, collected.stderr || collected.stdout);
  const worker = JSON.parse(collected.stdout).run.workers[0];
  assert.equal(worker.status, golden.status); assert.equal(worker.outcome, golden.outcome, "G15 outcome label");
  assert.deepEqual(worker.outsideScope, golden.outsideScope);
  if (golden.failureMatch) assert.match(worker.failure || "", new RegExp(golden.failureMatch, "i"));
  assert.doesNotMatch(JSON.stringify(worker), /x{16}|q{12}/, "no secret value leaks into the record");
  assert.ok(Number.isFinite(worker.durationMs) && worker.durationMs >= 0, "G15 durationMs");
});
