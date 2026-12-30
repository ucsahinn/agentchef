import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { isProcessAlive, processCreatedAt } from "../lib/codex-exec.mjs";
import { approvalIsValid, updateRunRecord } from "../lib/team-runtime.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const cli = path.join(root, "scripts", "team-run.mjs");
const boardCli = path.join(root, "scripts", "coordination-board.mjs");
const fakeCodex = path.join(root, "scripts", "tests", "fixtures", "fake-codex", "fake-codex.cjs");
const scale = Number(process.env.AGENTCHEF_TEST_TIMEOUT_SCALE || 1);
const scaledTimeout = (ms) => Math.ceil(ms * scale);
let windowsCimProbe;
function skipIfWindowsCimDenied(t) {
  if (process.platform !== "win32") return false;
  windowsCimProbe ??= spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", 'Get-CimInstance Win32_Process -Filter "ProcessId = $PID" | Out-Null'], { encoding: "utf8", timeout: 5000, windowsHide: true });
  const output = `${windowsCimProbe.stdout || ""}\n${windowsCimProbe.stderr || windowsCimProbe.error?.message || ""}`;
  if (windowsCimProbe.status !== 0 && /access denied|not authorized|blocked|permissiondenied/i.test(output)) { t.skip("Windows CIM process query denied by sandbox: Access denied"); return true; }
  return false;
}

function runNode(file, args, options = {}) {
  return spawnSync(process.execPath, [file, ...args], { encoding: "utf8", timeout: scaledTimeout(30_000), ...options, windowsHide: true });
}
function runCli(state, command, args = [], env = {}) {
  const result = runNode(cli, [command, "--state", state, "--json", ...args], { env: { ...process.env, ...env } });
  let json;
  try { json = JSON.parse(result.stdout); } catch { /* report captured below */ }
  return { ...result, json };
}
function readRun(state, runId) {
  return JSON.parse(fs.readFileSync(path.join(path.dirname(state), "team-runs", `${runId}.json`), "utf8"));
}
function verifyWithLead(state, command, args = [], env = {}) {
  const runId = args[args.indexOf('--run') + 1];
  const run = JSON.parse(fs.readFileSync(path.join(path.dirname(state), 'team-runs', runId + '.json'), 'utf8'));
  const reviewFile = path.join(path.dirname(state), runId + '.review.json');
  fs.writeFileSync(reviewFile, JSON.stringify({ engine: 'claude', reviewer: 'fixture-lead', verdict: 'pass', integrationCommit: run.integration.commit, evidence: ['fixture-review.md:1 - checked integration against the brief'] }));
  const reviewed = runCli(state, 'lead-review', ['--run', runId, '--review-file', reviewFile], env);
  assert.equal(reviewed.status, 0, reviewed.stderr || reviewed.stdout);
  return runCli(state, command, args, env);
}
function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", timeout: scaledTimeout(30_000), windowsHide: true });
  assert.equal(result.status, 0, `git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout.trim();
}
function initRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, "init", "-b", "main");
  git(dir, "config", "user.name", "AgentChef Test");
  git(dir, "config", "user.email", "agentchef-test@example.invalid");
  fs.writeFileSync(path.join(dir, "README.md"), "base\n");
  git(dir, "add", "README.md"); git(dir, "commit", "-m", "base");
}
function writeBoard(state) {
  const result = runNode(boardCli, ["init", "--state", state, "--json"]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
}
const brief = [
  "Goal: Complete the fixture task.", "Evidence: Test handoff.", "Write scope: src/",
  "Boundaries: Do not touch other files.", "Done when: The report is attached.",
  "Return format: JSON.", "User's words: Complete this task."
].join("\n");
function fixtureCommand(dir) {
  const windows = process.platform === "win32";
  const wrapper = path.join(dir, windows ? "fake-codex.cmd" : "fake-codex");
  if (windows) fs.writeFileSync(wrapper, `@echo off\r\n"${process.execPath}" "${fakeCodex}" %*\r\nexit /b %ERRORLEVEL%\r\n`);
  else { fs.writeFileSync(wrapper, `#!/bin/sh\nexec node ${JSON.stringify(fakeCodex)} "$@"\n`); fs.chmodSync(wrapper, 0o755); }
  return { command: wrapper };
}
function validApproval(state, runId, tur, plannedAt) {
  const dir = path.join(path.dirname(state), "approvals"); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${runId}.${tur}.json`);
  const approval = { v: 2, taskId: runId, runId, tur, nonce: "test-nonce", approvedAt: new Date().toISOString(), kanal: "sohbet", ajan: "claude", session: "test", kullanildi: "", kullanan: "" };
  assert.ok(approvalIsValid(approval, { runId, tur, plannedAt, now: new Date().toISOString() }), JSON.stringify({ approval, plannedAt }));
  fs.writeFileSync(file, JSON.stringify(approval));
  return file;
}
// A fresh capacity file that allows the ceiling, so plan and start do not depend on this machine's free memory.
function defaultCapacity(temp) { const file = path.join(temp, "kapasite-default.json"); fs.writeFileSync(file, JSON.stringify({ v: 1, ts: new Date().toISOString(), onerilen: 8, tavan: 8, neden: "test default" })); return file; }
function planRun({ temp, state, repo, runId, scenario = "ok", role = "docs_author", workers, maxWorkers, planArgs = [], extraEnv = {}, allowFailure = false, routingProfiles = [] }) {
  const planPath = path.join(temp, "plan.json"), briefPath = path.join(temp, "brief.md");
  fs.writeFileSync(briefPath, brief);
  fs.writeFileSync(planPath, JSON.stringify({ routingProfiles, workers: workers || [{ taskId: "TASK-043", role, briefFile: "brief.md", ...(scenario === "read-only" ? {} : { writeScope: ["src/"] }), checks: ["node --version"] }] }));
  const isolatedTemp = path.join(temp, "os-temp"); fs.mkdirSync(isolatedTemp, { recursive: true });
  const codex = fixtureCommand(temp);
  const env = { AGENTCHEF_TEAM_MODE: "experimental", AGENTCHEF_TEAM_CODEX_COMMAND: codex.command, FAKE_CODEX_SCENARIO: scenario, AGENTCHEF_TEAM_PANE: "off", TEMP: isolatedTemp, TMP: isolatedTemp, TMPDIR: isolatedTemp, AGENTCHEF_TEAM_RESOURCE_FILE: defaultCapacity(temp), ...(maxWorkers ? { AGENTCHEF_TEAM_MAX_WORKERS: String(maxWorkers) } : {}), ...extraEnv };
  const loginProbe = spawnSync(process.execPath, [fakeCodex, "login", "status"], { encoding: "utf8", env, windowsHide: true });
  assert.equal(loginProbe.status, 0, loginProbe.error?.message || loginProbe.stderr || loginProbe.stdout);
  const planned = runCli(state, "plan", ["--repo", repo, "--plan-file", planPath, "--run", runId, ...planArgs], env);
  if (!allowFailure) assert.equal(planned.status, 0, planned.stderr || planned.stdout);
  return { env, run: planned.json?.run, planPath, planned };
}
function finalHandoff(verdict = "pass", changedScope = ["src/change.txt"], claimedPaths = ["src/change.txt"]) {
  return { outcome: "fixture completed", evidence: ["fixture check passed"], changedScope, risks: [], openQuestions: [], needs: [], nextVerification: "integration verification", verdict, mutationCheck: { claimedPaths, outsideScope: [] } };
}
async function waitForWorker(state, runId) {
  const deadline = Date.now() + scaledTimeout(15_000);
  while (Date.now() < deadline) {
    const run = readRun(state, runId);
    if (["finished", "failed", "paused_limit", "timed_out", "aborted"].includes(run.workers[0].status)) return run;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("worker did not finish before timeout");
}
async function waitForAllWorkers(state, runId) {
  const deadline = Date.now() + scaledTimeout(15_000);
  while (Date.now() < deadline) {
    const run = readRun(state, runId);
    if (run.workers.every((worker) => ["finished", "failed", "paused_limit", "timed_out", "aborted"].includes(worker.status))) return run;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("all workers did not finish before timeout");
}
async function waitForRunStatus(state, runId, expected) {
  const deadline = Date.now() + scaledTimeout(15_000);
  while (Date.now() < deadline) {
    const run = readRun(state, runId);
    if (run.status === expected) return run;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`run did not reach ${expected}`);
}
async function waitForSupervisorStopped(state, runId, t) {
  const deadline = Date.now() + scaledTimeout(15_000);
  const lockFile = path.join(path.dirname(state), "team-runs", runId, "supervisor.lock");
  const recordFile = path.join(path.dirname(state), "team-runs", `${runId}.json`);
  while (Date.now() < deadline) {
    if (!fs.existsSync(lockFile)) {
      const run = JSON.parse(fs.readFileSync(recordFile, "utf8")), pid = run.supervisor?.pid;
      let alive = false;
      if (Number.isInteger(pid) && isProcessAlive(pid)) {
        const createdAt = processCreatedAt(pid);
        if (process.platform === "win32" && run.supervisor.createdAt && !createdAt) {
          const task = spawnSync("tasklist.exe", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8", timeout: 5000, windowsHide: true });
          if (task.error || task.status !== 0) t.skip(`CIM owner query unavailable in sandbox: ${task.error?.message || task.stderr || "tasklist failed"}`);
          if (task.stdout.includes(`,"${pid}"`)) t.skip("CIM owner query returned no creation time while the supervisor PID is still present");
        }
        alive = run.supervisor.createdAt ? createdAt === run.supervisor.createdAt : true;
      }
      if (alive) { await new Promise((resolve) => setTimeout(resolve, 20)); continue; }
      if (process.platform === "win32" && Number.isInteger(pid)) {
        const task = spawnSync("tasklist.exe", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8", timeout: 5000, windowsHide: true });
        if (task.status !== 0 && /access denied|not authorized|blocked/i.test(`${task.stdout || ""}\n${task.stderr || task.error?.message || ""}`)) { t.skip("Windows CIM process identity check denied by sandbox: Access denied"); return; }
        assert.equal(task.status, 0, task.stderr || "tasklist failed");
        if (task.stdout.includes(`,\"${pid}\"`)) {
          const createdAt = processCreatedAt(pid);
          if (!createdAt) { t.skip("CIM owner query denied by sandbox while checking a reused supervisor PID"); return; }
          assert.notEqual(createdAt, run.supervisor.createdAt, `supervisor PID ${pid} still identifies the test run`);
        }
      }
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  let lockState = "unreadable", runState = "unreadable";
  try { lockState = fs.readFileSync(lockFile, "utf8").trim(); } catch { lockState = "lock missing"; }
  try { const run = JSON.parse(fs.readFileSync(recordFile, "utf8")); runState = `${run.status}; workers=${run.workers.map((worker) => `${worker.taskId}:${worker.status}`).join(",")}`; } catch { /* keep the diagnostic marker */ }
  throw new Error(`supervisor did not exit before test cleanup; lock=${lockState}; run=${runState}`);
}

test("legacy verified run accepts commit-bound lead review and refuses missing integration evidence", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-legacy-review-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"), runId = "R-legacy-review";
  initRepo(repo); writeBoard(state);
  const { env } = planRun({ temp, state, repo, runId });
  const file = path.join(temp, 'team-runs', runId + '.json');
  const commit = git(repo, 'rev-parse', 'HEAD');
  updateRunRecord(file, run => ({ ...run, status: 'verified', integrationWorktree: repo, integration: { ok: true, commit }, verification: { integrationCommit: commit } }));
  const reviewFile = path.join(temp, 'review.json');
  fs.writeFileSync(reviewFile, JSON.stringify({ engine: 'claude', reviewer: 'fixture-lead', verdict: 'pass', integrationCommit: commit, evidence: ['fixture-review.md:1 - reviewed legacy integration'] }));
  const reviewed = runCli(state, 'lead-review', ['--run', runId, '--review-file', reviewFile], env);
  assert.equal(reviewed.status, 0, reviewed.stderr || reviewed.stdout);
  assert.equal(reviewed.json.run.status, 'verified');
  assert.equal(reviewed.json.run.leadReview.integrationCommit, commit);
  assert.equal(fs.existsSync(path.join(temp, 'approvals')), false, 'review must not manufacture approval');
  updateRunRecord(file, run => ({ ...run, integration: { ok: true }, leadReview: undefined }));
  assert.notEqual(runCli(state, 'lead-review', ['--run', runId, '--review-file', reviewFile], env).status, 0);
});

test("team run completes plan, collect, integrate, verify, and approved merge", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-full-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"), runId = "R-task043-full";
  initRepo(repo); writeBoard(state);
  const { env } = planRun({ temp, state, repo, runId, routingProfiles: ['release-or-publish'] });
  const denied = runCli(state, "start", ["--run", runId], env); assert.equal(denied.status, 3);
  validApproval(state, runId, "baslat", runCli(state, "status", ["--run", runId]).json.run.plannedAt);
  const started = runCli(state, "start", ["--run", runId], env); assert.equal(started.status, 0, started.stderr || started.stdout);
  const hookDir = path.join(temp, "hooks"), hookMarker = path.join(temp, "merge-hook-ran"); fs.mkdirSync(hookDir);
  const hook = path.join(hookDir, "pre-merge-commit"); fs.writeFileSync(hook, `#!/bin/sh\nprintf ran > '${hookMarker.replace(/\\/g, "/")}'\n`); fs.chmodSync(hook, 0o755);
  git(repo, "config", "core.hooksPath", hookDir);
  let run = await waitForWorker(state, runId);
  const collected = runCli(state, "collect", ["--run", runId], env); assert.equal(collected.status, 0, collected.stderr || collected.stdout);
  assert.equal(collected.json.run.workers[0].commit, null);
  assert.ok(collected.json.run.workers[0].patchHash);
  assert.deepEqual(collected.json.run.setupJournal.map(entry => entry.event), ['proposed', 'approved', 'applied']);
  const integrated = runCli(state, "integrate", ["--run", runId, "--check", "node --version", "--check", "node --version"], env); assert.equal(integrated.status, 0, integrated.stderr || integrated.stdout);
  assert.equal(fs.existsSync(hookMarker), false, "engine integration must not execute repository merge hooks");
  assert.equal(integrated.json.checks.length, 2); { const w = readRun(state, runId).workers[0]; assert.ok(w.diffBytes > 0 && w.briefBytes > 0, "F09 brief/diff bytes recorded for a writing worker"); }
  assert.match(fs.readFileSync(path.join(path.dirname(state), "team-runs", runId, "integration.diff"), "utf8"), /worker output/);
  assert.match(fs.readFileSync(path.join(path.dirname(state), "team-runs", runId, "integration.stat"), "utf8"), /change\.txt/);
  const noLead = runCli(state, 'verify', ['--run', runId], env);
  assert.notEqual(noLead.status, 0); assert.match(noLead.stderr + noLead.stdout, /Claude lead review/);
  assert.equal(git(run.workers[0].worktree, 'rev-parse', 'HEAD'), run.baseCommit, 'collect does not commit in the worker tree');
  const verified = verifyWithLead(state, "verify", ["--run", runId], env); assert.equal(verified.status, 0, verified.stderr || verified.stdout);
  assert.deepEqual(Object.keys(verified.json.run.verificationResults), ['test_verifier', 'release_verifier']);
  const mergeDenied = runCli(state, "merge", ["--cleanup-approved", "--run", runId], env); assert.equal(mergeDenied.status, 3);
  run = runCli(state, "status", ["--run", runId]).json.run;
  validApproval(state, runId, "birlestir", run.plannedAt);
  const merged = runCli(state, "merge", ["--cleanup-approved", "--run", runId], env); assert.equal(merged.status, 0, merged.stderr || merged.stdout);
  assert.equal(git(repo, "branch", "--show-current"), "main");
  assert.match(git(repo, "log", "-1", "--pretty=%P"), /\S+ \S+/);
  assert.ok(git(repo, "branch", "--list", "takim/R-task043-full").length);
  assert.ok(git(repo, "branch", "--list", "takim/R-task043-full-TASK-043").length);
  assert.ok(!git(repo, "worktree", "list", "--porcelain").includes(run.worktreeRoot));
  assert.equal(runCli(state, "status", ["--run", runId], env).status, 0, "status remains available after merge cleanup removes worker worktrees");
  const stateJson = JSON.parse(fs.readFileSync(state, "utf8"));
  assert.equal(stateJson.tasks[0].status, "review");
  assert.ok(stateJson.tasks[0].evidence.some((entry) => /verified-by: test_verifier - pass/.test(entry.text || entry)));
  assert.ok(stateJson.tasks[0].reports?.length || stateJson.tasks[0].reportId);
  const approval = JSON.parse(fs.readFileSync(path.join(path.dirname(state), "approvals", `${runId}.birlestir.json`), "utf8"));
  assert.ok(approval.kullanildi);
  const startApproval = JSON.parse(fs.readFileSync(path.join(path.dirname(state), "approvals", `${runId}.baslat.json`), "utf8"));
  assert.ok(startApproval.kullanildi);
  const runRecord = JSON.parse(fs.readFileSync(path.join(path.dirname(state), "team-runs", `${runId}.json`), "utf8"));
  assert.ok(runRecord.approvals.start.consumedAt && runRecord.approvals.merge.consumedAt);
});

test("start rejects approvals with wrong type, no nonce, consumed, stale, or pre-plan timestamps", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-invalid-approval-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"); initRepo(repo);
  for (const [index, mutate] of [
    (a) => ({ ...a, tur: "birlestir" }),
    (a) => ({ ...a, nonce: "" }),
    (a) => ({ ...a, kullanildi: new Date().toISOString() }),
    (a) => ({ ...a, approvedAt: new Date(Date.now() - 8 * 86400000).toISOString() }),
    (a, plannedAt) => ({ ...a, approvedAt: new Date(Date.parse(plannedAt) - 1000).toISOString() })
  ].entries()) {
    const caseDir = path.join(temp, `case-${index}`); fs.mkdirSync(caseDir); const state = path.join(caseDir, "board.json"); writeBoard(state);
    const { env, run } = planRun({ temp: caseDir, state, repo, runId: `R-invalid-approval-${index}` });
    const file = validApproval(state, run.runId, "baslat", run.plannedAt);
    fs.writeFileSync(file, JSON.stringify(mutate(JSON.parse(fs.readFileSync(file, "utf8")), run.plannedAt)));
    assert.equal(runCli(state, "start", ["--run", run.runId], env).status, 3, `invalid approval case ${index}`);
    assert.equal(runCli(state, "status", ["--run", run.runId], env).json.run.status, "planned");
  }
});

test("simultaneous starts serialize and leave a valid run record", async (t) => {
  if (skipIfWindowsCimDenied(t)) return;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-racing-start-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-racing-start", scenario: "slow" });
  validApproval(state, run.runId, "baslat", run.plannedAt);
  const start = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, "start", "--state", state, "--json", "--run", run.runId], { env: { ...process.env, ...env }, windowsHide: true });
    const timer = setTimeout(() => child.kill(), scaledTimeout(30_000)); let stdout = "", stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; }); child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject); child.once("close", (code) => { clearTimeout(timer); resolve({ status: code, stdout, stderr }); });
  });
  const [a, b] = await Promise.all([start(), start()]);
  const statuses = [a.status, b.status].sort((x, y) => x - y);
  assert.deepEqual(statuses, [0, 1]);
  const record = runCli(state, "status", ["--run", run.runId], env);
  assert.equal(record.status, 0, record.stderr || record.stdout); assert.equal(record.json.run.status, "running");
  assert.equal(record.json.run.workers.length, 1);
  assert.ok(["spawning", "running"].includes(record.json.run.workers[0].status), `worker should be spawning or running after start, got ${record.json.run.workers[0].status}`);
  assert.equal(runCli(state, "abort", ["--run", run.runId, "--reason", "race test complete"], env).status, 0);
  await waitForSupervisorStopped(state, run.runId, t);
});

test("base merge conflict preserves verified state and does not consume approval", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-base-conflict-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-base-conflict" });
  validApproval(state, run.runId, "baslat", run.plannedAt); assert.equal(runCli(state, "start", ["--run", run.runId], env).status, 0);
  await waitForWorker(state, run.runId); assert.equal(runCli(state, "collect", ["--run", run.runId], env).status, 0);
  assert.equal(runCli(state, "integrate", ["--run", run.runId], env).status, 0);
  await waitForSupervisorStopped(state, run.runId, t);
  env.FAKE_CODEX_SCENARIO = "verifier-pass";
  assert.equal(verifyWithLead(state, "verify", ["--run", run.runId], env).status, 0);
  fs.mkdirSync(path.join(repo, "src"), { recursive: true }); fs.writeFileSync(path.join(repo, "src", "change.txt"), "base branch edit\n");
  git(repo, "add", "src/change.txt"); git(repo, "commit", "-m", "base branch conflicting edit");
  validApproval(state, run.runId, "birlestir", run.plannedAt);
  const result = runCli(state, "merge", ["--cleanup-approved", "--run", run.runId], env);
  assert.notEqual(result.status, 0);
  assert.equal(runCli(state, "status", ["--run", run.runId], env).json.run.status, "verified");
  const approval = JSON.parse(fs.readFileSync(path.join(path.dirname(state), "approvals", `${run.runId}.birlestir.json`), "utf8"));
  assert.equal(approval.kullanildi, "");
});

test("status tolerates an unstarted worker and abort finalizes a planned run", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-planned-abort-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-planned-abort" });
  const status = runCli(state, "status", ["--run", run.runId], env); assert.equal(status.status, 0, status.stderr || status.stdout);
  assert.deepEqual(status.json.warnings, []);
  const aborted = runCli(state, "abort", ["--run", run.runId, "--reason", "cancel before start"], env);
  assert.equal(aborted.status, 0, aborted.stderr || aborted.stdout);
  assert.equal(runCli(state, "status", ["--run", run.runId], env).json.run.status, "aborted");
});

test("abort finalizes a run whose recorded supervisor PID was reused by another process", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-pid-reuse-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-pid-reuse" });
  const file = path.join(path.dirname(state), "team-runs", `${run.runId}.json`);
  const record = JSON.parse(fs.readFileSync(file, "utf8"));
  // This test process is alive, but it was not created at the recorded time, so it is not the run's supervisor.
  record.status = "running"; record.supervisor = { pid: process.pid, createdAt: "2000-01-01T00:00:00.000Z", heartbeatAt: null };
  fs.writeFileSync(file, JSON.stringify(record, null, 2));
  const aborted = runCli(state, "abort", ["--run", run.runId, "--reason", "stale supervisor pid"], env);
  assert.equal(aborted.status, 0, aborted.stderr || aborted.stdout);
  assert.equal(runCli(state, "status", ["--run", run.runId], env).json.run.status, "aborted");
  assert.equal(fs.existsSync(path.join(path.dirname(state), "team-runs", run.runId, "control", "abort.json")), false);
});

test("start rollback preserves pre-existing branches, restores task state, and skips checkout hooks", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-start-rollback-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"), runId = "R-start-rollback"; initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId });
  const branch = `takim/${runId}-TASK-043`; git(repo, "branch", branch);
  const hookDir = path.join(temp, "hooks"), marker = path.join(temp, "post-checkout-marker"); fs.mkdirSync(hookDir);
  const hook = path.join(hookDir, "post-checkout"); fs.writeFileSync(hook, `#!/bin/sh\nprintf ran > '${marker.replace(/\\/g, "/")}'\n`); fs.chmodSync(hook, 0o755); git(repo, "config", "core.hooksPath", hookDir);
  validApproval(state, runId, "baslat", run.plannedAt);
  const result = runCli(state, "start", ["--run", runId], env);
  assert.notEqual(result.status, 0);
  const current = runCli(state, "status", ["--run", runId], env).json.run;
  assert.equal(current.status, "planned"); assert.equal(current.workers[0].status, "planned");
  assert.equal(current.workers[0].worktree, null);
  assert.equal(git(repo, "branch", "--list", `takim/${runId}`).length, 0);
  assert.equal(git(repo, "branch", "--list", branch), branch, "pre-existing worker branch remains untouched");
  assert.equal(fs.existsSync(path.join(repo, ".agentchef-worktrees", runId, "_integration")), false);
  assert.equal(fs.existsSync(marker), false, "worktree creation does not execute post-checkout hooks");
  assert.equal(JSON.parse(fs.readFileSync(state, "utf8")).tasks[0].status, "todo");
  assert.equal(JSON.parse(fs.readFileSync(path.join(path.dirname(state), "approvals", `${runId}.baslat.json`), "utf8")).kullanildi, "");
});

test("start rollback clears stale controls, preserves approval, and permits retry", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-heartbeat-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"), runId = "R-heartbeat-fail"; initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId });
  const guard = path.join(temp, "fail-supervisor.cjs"), marker = path.join(temp, "failed-once"); fs.writeFileSync(guard, `const fs=require("node:fs"); if (process.argv[1]?.endsWith("team-run.mjs") && process.argv[2] === "supervise" && !fs.existsSync(${JSON.stringify(marker)})) { fs.writeFileSync(${JSON.stringify(marker)}, "once"); process.exit(29); }\n`);
  env.NODE_OPTIONS = [process.env.NODE_OPTIONS, `--require=${guard}`].filter(Boolean).join(" ");
  validApproval(state, runId, "baslat", run.plannedAt);
  const control = path.join(path.dirname(state), "team-runs", runId, "control"); fs.mkdirSync(control, { recursive: true }); fs.writeFileSync(path.join(control, "abort.json"), JSON.stringify({ runId, reason: "stale abort" }));
  const result = runCli(state, "start", ["--run", runId], env);
  assert.notEqual(result.status, 0); assert.match(result.stderr + result.stdout, /startup heartbeat/);
  const current = runCli(state, "status", ["--run", runId], env).json.run;
  assert.equal(current.status, "planned"); assert.equal(current.workers[0].status, "planned");
  assert.equal(git(repo, "branch", "--list", `takim/${runId}`), "");
  assert.equal(JSON.parse(fs.readFileSync(state, "utf8")).tasks[0].status, "todo");
  assert.equal(JSON.parse(fs.readFileSync(path.join(path.dirname(state), "approvals", `${runId}.baslat.json`), "utf8")).kullanildi, "");
  assert.equal(fs.existsSync(path.join(control, "abort.json")), false);
  const retry = runCli(state, "start", ["--run", runId], env); assert.equal(retry.status, 0, retry.stderr || retry.stdout);
  assert.equal((await waitForWorker(state, runId)).workers[0].status, "finished");
  await waitForSupervisorStopped(state, runId, t);
});

test("start recovers an orphaned lock and retries successfully", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-stale-lock-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"), runId = "R-stale-lock"; initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId });
  const lock = path.join(path.dirname(state), "team-runs", runId, "start.lock"); fs.mkdirSync(path.dirname(lock), { recursive: true });
  fs.writeFileSync(lock, JSON.stringify({ pid: 2147483000, createdAt: "2000-01-01T00:00:00.000Z", nonce: "orphan" }));
  validApproval(state, runId, "baslat", run.plannedAt);
  const started = runCli(state, "start", ["--run", runId], env); assert.equal(started.status, 0, started.stderr || started.stdout);
  assert.equal(fs.existsSync(lock), false);
  await waitForWorker(state, runId); await waitForSupervisorStopped(state, runId, t);
});

test("collect detects actual outside-scope mutations and leaves the card out of review", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-scope-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-task043-scope", scenario: "outside-scope" });
  validApproval(state, run.runId, "baslat", run.plannedAt);
  const started = runCli(state, "start", ["--run", run.runId], env); assert.equal(started.status, 0, started.stderr || started.stdout);
  await waitForWorker(state, run.runId);
  const result = runCli(state, "collect", ["--run", run.runId], env); assert.equal(result.status, 4);
  assert.equal(result.json.run.workers[0].status, "scope_violation");
  assert.equal(JSON.parse(fs.readFileSync(state, "utf8")).tasks[0].status, "cancelled");
  assert.equal(JSON.parse(fs.readFileSync(state, "utf8")).tasks[0].leaseUntil, null);
  await waitForSupervisorStopped(state, run.runId, t);
});

test("read-only workers collect a report without a commit or write scope", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-readonly-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-team-readonly", role: "code_mapper", scenario: "read-only" });
  assert.deepEqual(run.workers[0].writeScope, []);
  assert.equal(JSON.parse(fs.readFileSync(state, "utf8")).tasks[0].writeScope, null);
  validApproval(state, run.runId, "baslat", run.plannedAt);
  const started = runCli(state, "start", ["--run", run.runId], env); assert.equal(started.status, 0, started.stderr || started.stdout);
  await waitForWorker(state, run.runId);
  // A quoted rg call in the worker's command log becomes a collect warning on the worker and in its report.
  const eventLog = path.join(path.dirname(state), "team-runs", run.runId, "TASK-043", "events.jsonl"); fs.mkdirSync(path.dirname(eventLog), { recursive: true });
  fs.appendFileSync(eventLog, `${JSON.stringify({ type: "item.completed", item: { type: "command_execution", command: "\"powershell.exe\" -Command \"rg -n 'key: \\\"x\\\"' a.ts\"", exit_code: 1 } })}\n`);
  const collected = runCli(state, "collect", ["--run", run.runId], env);
  assert.equal(collected.status, 0, collected.stderr || collected.stdout);
  assert.equal(collected.json.run.workers[0].status, "collected"); assert.ok(collected.json.run.workers[0].briefBytes > 0, "F09 brief bytes recorded");
  assert.equal(collected.json.run.workers[0].commit, null);
  assert.equal(collected.json.run.workers[0].warnings.length, 1);
  assert.match(collected.json.run.workers[0].warnings[0], /1 command\(s\) passed a double quote to rg or used node -e \(1 failed\)/);
  const reportText = fs.readFileSync(path.join(path.dirname(state), "team-runs", run.runId, "reports", "TASK-043-code_mapper.md"), "utf8");
  assert.match(reportText, /read-only worker/); assert.match(reportText, /## Collect warnings\n- 1 command\(s\)/);
  await waitForSupervisorStopped(state, run.runId, t);
  // A read-only run has nothing to integrate or merge, so collect ends it (it used to stay "collected" forever).
  assert.equal(collected.json.run.status, "completed");
  assert.deepEqual({ reason: collected.json.run.completion.reason, partial: collected.json.run.completion.partial }, { reason: "read-only, reports collected", partial: false });
  const integrate = runCli(state, "integrate", ["--run", run.runId], env); assert.notEqual(integrate.status, 0);
  // A run left "collected" by an older engine is completed by collecting it again.
  const recordPath = path.join(path.dirname(state), "team-runs", `${run.runId}.json`);
  // completion.partial answers "did the work finish": a worker whose own verdict is partial makes it true.
  updateRunRecord(recordPath, (current) => ({ ...current, status: "collected", completion: undefined, workers: current.workers.map((worker) => ({ ...worker, verdict: "partial" })) }));
  const again = runCli(state, "collect", ["--run", run.runId], env); assert.equal(again.status, 0, again.stderr || again.stdout);
  assert.equal(again.json.run.status, "completed");
  assert.equal(again.json.run.completion.partial, true, "a partial worker verdict makes the completed run partial");
  // Collecting a completed run again recomputes completion from the current verdicts without touching its status or
  // workers, and records completion_recomputed only when the value changes.
  updateRunRecord(recordPath, (current) => ({ ...current, completion: { ...current.completion, partial: false } }));
  const historyBefore = runCli(state, "status", ["--run", run.runId]).json.run.history.length;
  const recomputed = runCli(state, "collect", ["--run", run.runId], env); assert.equal(recomputed.status, 0, recomputed.stderr || recomputed.stdout);
  assert.equal(recomputed.json.run.status, "completed"); assert.equal(recomputed.json.run.completion.partial, true);
  assert.equal(recomputed.json.run.history.length, historyBefore + 1); assert.equal(recomputed.json.run.history.at(-1).event, "completion_recomputed");
  const unchanged = runCli(state, "collect", ["--run", run.runId], env); assert.equal(unchanged.status, 0);
  assert.equal(unchanged.json.run.history.length, historyBefore + 1, "an unchanged completion adds no history");
  const cleaned = runCli(state, "cleanup", ["--approved", "--run", run.runId], env); assert.equal(cleaned.status, 0, cleaned.stderr || cleaned.stdout);
});

test("a read-only worker that reports blocked leaves its card blocked, not waiting for approval", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-readonly-blocked-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-readonly-blocked", role: "code_mapper", scenario: "read-only", extraEnv: { FAKE_CODEX_VERDICT: "blocked" } });
  validApproval(state, run.runId, "baslat", run.plannedAt);
  const started = runCli(state, "start", ["--run", run.runId], env); assert.equal(started.status, 0, started.stderr || started.stdout);
  await waitForWorker(state, run.runId);
  const collected = runCli(state, "collect", ["--run", run.runId], env); assert.equal(collected.status, 4, collected.stderr || collected.stdout);
  await waitForSupervisorStopped(state, run.runId, t);
  assert.equal(collected.json.run.workers[0].verdict, "blocked");
  assert.equal(collected.json.run.completion.partial, true);
  const card = JSON.parse(fs.readFileSync(state, "utf8")).tasks.find((item) => item.id === "TASK-043");
  assert.equal(card.status, "blocked");
  assert.match(JSON.stringify(card), /the worker reported blocked; read report TASK-043-code_mapper\.md/);
});

test("two read-only workers share no write scopes or leases and run with a concurrency cap", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-readonly-multi-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const workers = ["TASK-051", "TASK-052"].map((taskId, index) => ({ taskId, role: index ? "docs_researcher" : "code_mapper", briefFile: "brief.md", checks: [] }));
  const { env, run } = planRun({ temp, state, repo, runId: "R-readonly-multi", scenario: "read-only", workers, maxWorkers: 1 });
  assert.equal(run.maxWorkers, 1); assert.ok(run.workers.every((worker) => worker.writeScope.length === 0));
  assert.ok(JSON.parse(fs.readFileSync(state, "utf8")).tasks.every((task) => task.writeScope === null && task.leaseUntil === null));
  validApproval(state, run.runId, "baslat", run.plannedAt); assert.equal(runCli(state, "start", ["--run", run.runId], env).status, 0);
  const completed = await waitForAllWorkers(state, run.runId); assert.ok(completed.workers.every((worker) => worker.status === "finished"));
  const collected = runCli(state, "collect", ["--run", run.runId], env); assert.equal(collected.status, 0, collected.stderr || collected.stdout);
  await waitForSupervisorStopped(state, run.runId, t);
});

test("status keeps complete NUL-delimited rename paths including spaces", async (t) => {
  if (skipIfWindowsCimDenied(t)) return;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-status-rename-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo);
  fs.writeFileSync(path.join(repo, "README with space.md"), "tracked\n"); git(repo, "add", "README with space.md"); git(repo, "commit", "-m", "add spaced path"); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-status-rename", scenario: "slow" });
  validApproval(state, run.runId, "baslat", run.plannedAt); const started = runCli(state, "start", ["--run", run.runId], env); assert.equal(started.status, 0, started.stderr || started.stdout);
  const startedRun = runCli(state, "status", ["--run", run.runId], env).json.run, worktree = startedRun.workers[0].worktree;
  fs.renameSync(path.join(worktree, "README with space.md"), path.join(worktree, "README renamed with space.md"));
  git(worktree, "add", "-A");
  const status = runCli(state, "status", ["--run", run.runId], env);
  assert.deepEqual(status.json.warnings[0].outsideScope, ["README renamed with space.md", "README with space.md"]);
  assert.equal(runCli(state, "abort", ["--run", run.runId, "--reason", "status test complete"], env).status, 0);
  await waitForSupervisorStopped(state, run.runId, t);
});

test("missing and invalid handoffs fail collection and settle the finished worker", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-handoff-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"); initRepo(repo);
  for (const [index, scenario] of ["no-handoff", "invalid-handoff"].entries()) {
    const caseDir = path.join(temp, `case-${index}`); fs.mkdirSync(caseDir); const state = path.join(caseDir, "board.json"); writeBoard(state);
    const { env, run } = planRun({ temp: caseDir, state, repo, runId: `R-handoff-${index}`, scenario });
    validApproval(state, run.runId, "baslat", run.plannedAt);
    assert.equal(runCli(state, "start", ["--run", run.runId], env).status, 0);
    await waitForWorker(state, run.runId);
    const collected = runCli(state, "collect", ["--run", run.runId], env);
    assert.equal(collected.status, 4);
    assert.equal(collected.json.run.workers[0].status, "failed");
    assert.equal(JSON.parse(fs.readFileSync(state, "utf8")).tasks[0].leaseUntil, null, "uncollectable worker releases its write lease");
    await waitForSupervisorStopped(state, run.runId, t);
  }
});

test("usage limits pause the run and abort reaches a slow worker", async (t) => {
  if (skipIfWindowsCimDenied(t)) return;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-control-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"); initRepo(repo);
  const limitedTemp = path.join(temp, "limited"); fs.mkdirSync(limitedTemp); const limitedState = path.join(limitedTemp, "board.json"); writeBoard(limitedState);
  const limited = planRun({ temp: limitedTemp, state: limitedState, repo, runId: "R-usage-limit", scenario: "usage-limit" });
  validApproval(limitedState, limited.run.runId, "baslat", limited.run.plannedAt);
  assert.equal(runCli(limitedState, "start", ["--run", limited.run.runId], limited.env).status, 0);
  await waitForWorker(limitedState, limited.run.runId); const pausedWorker = await waitForRunStatus(limitedState, limited.run.runId, "paused");
  assert.equal(pausedWorker.status, "paused"); assert.equal(pausedWorker.workers[0].status, "paused_limit");
  assert.equal(runCli(limitedState, "collect", ["--run", limited.run.runId], limited.env).status, 4);
  assert.equal(runCli(limitedState, "status", ["--run", limited.run.runId]).json.run.status, "collected");
  await waitForSupervisorStopped(limitedState, limited.run.runId, t);
  const slowTemp = path.join(temp, "slow"); fs.mkdirSync(slowTemp); const slowState = path.join(slowTemp, "board.json"); writeBoard(slowState);
  const slow = planRun({ temp: slowTemp, state: slowState, repo, runId: "R-abort-slow", scenario: "slow" });
  validApproval(slowState, slow.run.runId, "baslat", slow.run.plannedAt);
  assert.equal(runCli(slowState, "start", ["--run", slow.run.runId], slow.env).status, 0);
  const abort = runCli(slowState, "abort", ["--run", slow.run.runId, "--reason", "test abort"], slow.env);
  assert.equal(abort.status, 0, abort.stderr || abort.stdout);
  const aborted = await waitForRunStatus(slowState, slow.run.runId, "aborted");
  assert.equal(aborted.workers[0].status, "aborted");
  const abortedTask = JSON.parse(fs.readFileSync(slowState, "utf8")).tasks[0];
  assert.equal(abortedTask.status, "cancelled"); assert.equal(abortedTask.leaseUntil, null);
  await waitForSupervisorStopped(slowState, slow.run.runId, t);
});

test("supervisor renews the worker lease through the imported coordination helper", async (t) => {
  if (skipIfWindowsCimDenied(t)) return;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-lease-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-lease-renew", scenario: "slow" });
  validApproval(state, run.runId, "baslat", run.plannedAt);
  assert.equal(runCli(state, "start", ["--run", run.runId], env).status, 0);
  const file = path.join(path.dirname(state), "team-runs", `${run.runId}.json`);
  const initialLease = JSON.parse(fs.readFileSync(state, "utf8")).tasks[0].leaseUntil;
  updateRunRecord(file, (current) => ({ ...current, workers: current.workers.map((worker) => ({ ...worker, leaseRenewedAt: new Date(Date.now() - 21 * 60_000).toISOString() })) }));
  const deadline = Date.now() + scaledTimeout(15_000);
  let renewed = false;
  while (Date.now() < deadline) {
    const current = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Date.parse(current.workers[0].leaseRenewedAt) > Date.now() - 10 * 60_000) { renewed = true; break; }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(renewed, true, "the supervisor tick should record a lease renewal");
  assert.ok(Date.parse(JSON.parse(fs.readFileSync(state, "utf8")).tasks[0].leaseUntil) > Date.parse(initialLease));
  assert.equal(runCli(state, "abort", ["--run", run.runId, "--reason", "finish lease test"], env).status, 0);
  await waitForRunStatus(state, run.runId, "aborted");
  await waitForSupervisorStopped(state, run.runId, t);
});

test("timed-out workers release their card lease during collection", async (t) => {
  if (skipIfWindowsCimDenied(t)) return;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-timeout-lease-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-timeout-lease", scenario: "slow" });
  env.AGENTCHEF_TEAM_IDLE_KILL_MINUTES = "0.001";
  validApproval(state, run.runId, "baslat", run.plannedAt); assert.equal(runCli(state, "start", ["--run", run.runId], env).status, 0);
  const timedOut = await waitForWorker(state, run.runId);
  assert.equal(timedOut.workers[0].status, "timed_out");
  assert.equal(runCli(state, "collect", ["--run", run.runId], env).status, 4);
  assert.equal(JSON.parse(fs.readFileSync(state, "utf8")).tasks[0].leaseUntil, null);
  await waitForSupervisorStopped(state, run.runId, t);
});

test("integrate records real worker merge conflicts and merge refuses a conflicted run", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-conflict-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-task043-conflict", scenario: "conflict" });
  validApproval(state, run.runId, "baslat", run.plannedAt);
  assert.equal(runCli(state, "start", ["--run", run.runId], env).status, 0);
  await waitForWorker(state, run.runId);
  fs.mkdirSync(path.join(run.integrationWorktree, "src"), { recursive: true });
  fs.writeFileSync(path.join(run.integrationWorktree, "src", "conflict.txt"), "integration edit\n");
  git(run.integrationWorktree, "add", "src/conflict.txt"); git(run.integrationWorktree, "commit", "-m", "integration edit");
  const collected = runCli(state, "collect", ["--run", run.runId], env); assert.equal(collected.status, 0, collected.stderr || collected.stdout);
  const result = runCli(state, "integrate", ["--run", run.runId], env); assert.equal(result.status, 4);
  assert.equal(result.json.run.workers[0].status, "conflict"); assert.deepEqual(result.json.conflicts, ["src/conflict.txt"]);
  validApproval(state, run.runId, "birlestir", run.plannedAt);
  const rejected = runCli(state, "merge", ["--cleanup-approved", "--run", run.runId], env); assert.notEqual(rejected.status, 0);
});

test("failed independent verifier can be retried and doctor emits JSON checks", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-verify-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-task043-verifier", scenario: "verifier-blocked" });
  const integration = run.integrationWorktree; git(repo, "worktree", "add", "-b", run.integrationBranch, integration);
  fs.writeFileSync(path.join(integration, "src.txt"), "integration\n"); git(integration, "add", "src.txt"); git(integration, "commit", "-m", "integrated change");
  const recordPath = path.join(path.dirname(state), "team-runs", `${run.runId}.json`), record = JSON.parse(fs.readFileSync(recordPath, "utf8"));
  fs.mkdirSync(run.worktreeRoot, { recursive: true }); fs.writeFileSync(path.join(run.worktreeRoot, "TASK-043.prompt.md"), brief);
  record.status = "integrated"; record.workers[0].status = "integrated"; record.integration = { commit: git(integration, "rev-parse", "HEAD"), merged: [record.workers[0].taskId], conflicts: [], checks: [], ok: true }; fs.writeFileSync(recordPath, JSON.stringify(record));
  const verified = verifyWithLead(state, "verify", ["--run", run.runId], env); assert.equal(verified.status, 4, verified.stderr || verified.stdout);
  assert.equal(verified.json.run.status, "integrated");
  assert.equal(JSON.parse(fs.readFileSync(state, "utf8")).tasks[0].evidence.some((entry) => /verified-by:/.test(entry.text || entry)), false);
  const report = fs.readFileSync(path.join(path.dirname(state), "team-runs", run.runId, "reports", `verification-${run.runId}-test_verifier.md`), "utf8");
  assert.match(report, /Outcome: fixture complete/); assert.match(report, /read-only fixture evidence/); assert.match(report, /fixture risk/);
  env.FAKE_CODEX_SCENARIO = "verifier-pass";
  const retried = verifyWithLead(state, "verify", ["--run", run.runId], env); assert.equal(retried.status, 0, retried.stderr || retried.stdout);
  assert.equal(retried.json.run.status, "verified");
  assert.ok(JSON.parse(fs.readFileSync(state, "utf8")).tasks[0].evidence.some((entry) => /verified-by: test_verifier - pass/.test(entry.text || entry)));
  const rejected = runCli(state, "merge", ["--cleanup-approved", "--run", run.runId], env); assert.notEqual(rejected.status, 0);
  validApproval(state, run.runId, "birlestir", run.plannedAt);
  const merged = runCli(state, "merge", ["--cleanup-approved", "--run", run.runId], env); assert.equal(merged.status, 0, merged.stderr || merged.stdout);
  const doctor = runCli(state, "doctor", [], { ...env, FAKE_CODEX_LOGIN: "fail" });
  assert.ok(doctor.json && Array.isArray(doctor.json.checks));
  assert.equal(doctor.json.checks.find((entry) => entry.id === "codex.login").status, "fail");
  assert.doesNotThrow(() => JSON.parse(doctor.stdout));
});

test("status watch JSON emits one parseable document with all snapshots", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-watch-json-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-watch-json" });
  const result = runCli(state, "status", ["--run", run.runId, "--watch-seconds", "1", "--json"], env);
  assert.equal(result.status, 0, result.stderr); const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.snapshots.length >= 1); assert.ok(parsed.snapshots.every((snapshot) => snapshot.run.runId === run.runId));
});

test("warning verdict remains verifiable and can merge only with the explicit flag", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-verify-warn-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-verify-warn" });
  validApproval(state, run.runId, "baslat", run.plannedAt); assert.equal(runCli(state, "start", ["--run", run.runId], env).status, 0);
  await waitForWorker(state, run.runId);
  assert.equal(runCli(state, "collect", ["--run", run.runId], env).status, 0);
  assert.equal(runCli(state, "integrate", ["--run", run.runId, "--check", "node --version"], env).status, 0);
  await waitForSupervisorStopped(state, run.runId, t);
  env.FAKE_CODEX_SCENARIO = "verifier-warn";
  const verified = verifyWithLead(state, "verify", ["--run", run.runId], env);
  assert.equal(verified.status, 0, verified.stderr || verified.stdout); assert.equal(verified.json.run.verification.verdict, "warn");
  const runApproval = runCli(state, "status", ["--run", run.runId], env).json.run;
  validApproval(state, run.runId, "birlestir", runApproval.plannedAt);
  assert.notEqual(runCli(state, "merge", ["--cleanup-approved", "--run", run.runId], env).status, 0);
  const failCleanup = path.join(temp, "fail-worktree-remove.cjs");
  fs.writeFileSync(failCleanup, `const cp=require("node:child_process");const original=cp.execFileSync;cp.execFileSync=function(command,args,...rest){if(command==="git"&&args?.[0]==="worktree"&&args?.[1]==="remove")throw new Error("fixture cleanup failure");return original.call(this,command,args,...rest)};`);
  env.NODE_OPTIONS = [process.env.NODE_OPTIONS, `--require=${failCleanup}`].filter(Boolean).join(" ");
  const merged = runCli(state, "merge", ["--cleanup-approved", "--run", run.runId, "--accept-warn"], env);
  assert.equal(merged.status, 0, merged.stderr || merged.stdout); assert.equal(merged.json.run.status, "merged");
  assert.match(merged.json.cleanupWarning, /worktree cleanup failed/);
});

// C1: a repository with uncommitted work could not run a team run at all ("--repo must have a clean worktree").
test("plan --snapshot bases a dirty repository on a private ref without touching its branch or index", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-snapshot-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  fs.writeFileSync(path.join(repo, "README.md"), "base\nuser edit\n"); fs.writeFileSync(path.join(repo, "notes.txt"), "untracked user notes\n");
  fs.writeFileSync(path.join(repo, "staged.txt"), "staged\n"); git(repo, "add", "staged.txt");
  const head = git(repo, "rev-parse", "HEAD"), statusBefore = git(repo, "status", "--porcelain"), cachedBefore = git(repo, "diff", "--cached", "--name-only");
  const refused = planRun({ temp, state, repo, runId: "R-snapshot-refused", allowFailure: true });
  assert.notEqual(refused.planned.status, 0); assert.match(refused.planned.stdout + refused.planned.stderr, /--snapshot/);
  const { run } = planRun({ temp, state, repo, runId: "R-snapshot", planArgs: ["--snapshot"] });
  assert.equal(run.snapshot.ref, "refs/agentchef/snapshots/R-snapshot");
  assert.equal(git(repo, "rev-parse", run.snapshot.ref), run.baseCommit);
  assert.equal(run.baseHead, head); assert.notEqual(run.baseCommit, head);
  assert.equal(git(repo, "rev-parse", `${run.baseCommit}^`), head);
  assert.deepEqual(git(repo, "ls-tree", "-r", "--name-only", run.baseCommit).split("\n").sort(), ["README.md", "notes.txt", "staged.txt"]);
  assert.equal(git(repo, "show", `${run.baseCommit}:README.md`).replace(/\r/g, ""), "base\nuser edit");
  assert.equal(git(repo, "rev-parse", "HEAD"), head, "HEAD must not move");
  assert.equal(git(repo, "status", "--porcelain"), statusBefore, "working tree and index must be unchanged");
  assert.equal(git(repo, "diff", "--cached", "--name-only"), cachedBefore);
});

test("plan --snapshot refuses untracked credential-like files and creates no ref", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-snapshot-secret-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  git(repo, "config", "core.excludesFile", path.join(temp, "no-global-excludes")); // a global .gitignore may already ignore .env
  fs.writeFileSync(path.join(repo, ".env"), "PLACEHOLDER=1\n");
  const { planned } = planRun({ temp, state, repo, runId: "R-snapshot-secret", planArgs: ["--snapshot"], allowFailure: true });
  assert.notEqual(planned.status, 0); assert.match(planned.stdout + planned.stderr, /credential files/);
  assert.equal(spawnSync("git", ["rev-parse", "--verify", "--quiet", "refs/agentchef/snapshots/R-snapshot-secret"], { cwd: repo, windowsHide: true }).status, 1);
});

test("plan --snapshot refuses a tracked credential file with local edits, not an unchanged one", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-snapshot-tracked-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  fs.writeFileSync(path.join(repo, ".env"), "PLACEHOLDER=1\n"); git(repo, "add", "-f", ".env"); git(repo, "commit", "-m", "tracked env");
  fs.writeFileSync(path.join(repo, "notes.txt"), "work\n");
  assert.equal(planRun({ temp, state, repo, runId: "R-snapshot-same", planArgs: ["--snapshot"], allowFailure: true }).planned.status, 0);
  fs.writeFileSync(path.join(repo, ".env"), "PLACEHOLDER=2\n");
  const secondState = path.join(temp, "board2.json"); writeBoard(secondState);
  const { planned } = planRun({ temp, state: secondState, repo, runId: "R-snapshot-changed", planArgs: ["--snapshot"], allowFailure: true });
  assert.notEqual(planned.status, 0); assert.match(planned.stdout + planned.stderr, /new or changed \.env look like credential files/);
});

// C2: delivery used to require a clean base and always created a merge commit on the owner's branch.
test("merge --as-patch delivers a snapshot run to the working tree without a commit", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-as-patch-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"), runId = "R-as-patch"; initRepo(repo); writeBoard(state);
  fs.writeFileSync(path.join(repo, "README.md"), "base\nuser edit\n"); fs.writeFileSync(path.join(repo, "notes.txt"), "untracked user notes\n");
  const head = git(repo, "rev-parse", "HEAD"), cachedBefore = git(repo, "diff", "--cached", "--name-only");
  const { env } = planRun({ temp, state, repo, runId, planArgs: ["--snapshot"] });
  validApproval(state, runId, "baslat", runCli(state, "status", ["--run", runId]).json.run.plannedAt);
  assert.equal(runCli(state, "start", ["--run", runId], env).status, 0);
  await waitForWorker(state, runId);
  assert.equal(runCli(state, "collect", ["--run", runId], env).status, 0);
  const integrated = runCli(state, "integrate", ["--run", runId], env); assert.equal(integrated.status, 0, integrated.stderr || integrated.stdout);
  assert.doesNotMatch(fs.readFileSync(path.join(path.dirname(state), "team-runs", runId, "integration.diff"), "utf8"), /user edit|untracked user notes/, "the snapshot itself is not part of the delivered diff");
  const verified = verifyWithLead(state, "verify", ["--run", runId], env); assert.equal(verified.status, 0, verified.stderr || verified.stdout);
  const run = runCli(state, "status", ["--run", runId]).json.run;
  validApproval(state, runId, "birlestir", run.plannedAt);
  const plainMerge = runCli(state, "merge", ["--cleanup-approved", "--run", runId], env);
  assert.notEqual(plainMerge.status, 0); assert.match(plainMerge.stdout + plainMerge.stderr, /--as-patch/);
  const delivered = runCli(state, "merge", ["--cleanup-approved", "--run", runId, "--as-patch"], env); assert.equal(delivered.status, 0, delivered.stderr || delivered.stdout);
  assert.equal(git(repo, "rev-parse", "HEAD"), head, "no commit on the base branch");
  assert.equal(git(repo, "diff", "--cached", "--name-only"), cachedBefore, "the index is not touched");
  assert.match(fs.readFileSync(path.join(repo, "src", "change.txt"), "utf8"), /worker output/);
  assert.equal(fs.readFileSync(path.join(repo, "README.md"), "utf8").replace(/\r/g, ""), "base\nuser edit\n", "the owner's uncommitted edit survives");
  assert.ok(fs.existsSync(path.join(repo, "notes.txt")));
  assert.deepEqual(delivered.json.paths, ["src/change.txt"]);
  assert.equal(delivered.json.run.status, "merged"); assert.equal(delivered.json.run.delivery.mode, "patch");
  assert.ok(JSON.parse(fs.readFileSync(path.join(path.dirname(state), "approvals", `${runId}.birlestir.json`), "utf8")).kullanildi);
  await waitForSupervisorStopped(state, runId, t);
  const cleaned = runCli(state, "cleanup", ["--approved", "--run", runId], env); assert.equal(cleaned.status, 0, cleaned.stderr || cleaned.stdout);
  assert.equal(cleaned.json.removedSnapshotRef, `refs/agentchef/snapshots/${runId}`);
  assert.equal(spawnSync("git", ["rev-parse", "--verify", "--quiet", `refs/agentchef/snapshots/${runId}`], { cwd: repo, windowsHide: true }).status, 1, "cleanup deletes the private snapshot ref");
  assert.equal(git(repo, "rev-parse", "HEAD"), head);
});

test("merge --as-patch refuses a working tree that diverged and consumes nothing", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-as-patch-conflict-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"), runId = "R-as-patch-conflict"; initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId });
  validApproval(state, runId, "baslat", run.plannedAt); assert.equal(runCli(state, "start", ["--run", runId], env).status, 0);
  await waitForWorker(state, runId); assert.equal(runCli(state, "collect", ["--run", runId], env).status, 0);
  assert.equal(runCli(state, "integrate", ["--run", runId], env).status, 0);
  assert.equal(verifyWithLead(state, "verify", ["--run", runId], env).status, 0);
  fs.mkdirSync(path.join(repo, "src"), { recursive: true }); fs.writeFileSync(path.join(repo, "src", "change.txt"), "owner wrote this meanwhile\n");
  validApproval(state, runId, "birlestir", run.plannedAt);
  const refused = runCli(state, "merge", ["--cleanup-approved", "--run", runId, "--as-patch"], env);
  assert.notEqual(refused.status, 0); assert.match(refused.stdout + refused.stderr, /does not apply cleanly/);
  assert.equal(fs.readFileSync(path.join(repo, "src", "change.txt"), "utf8"), "owner wrote this meanwhile\n");
  assert.equal(runCli(state, "status", ["--run", runId], env).json.run.status, "verified");
  assert.equal(JSON.parse(fs.readFileSync(path.join(path.dirname(state), "approvals", `${runId}.birlestir.json`), "utf8")).kullanildi, "");
  await waitForSupervisorStopped(state, runId, t);
});

// C3: the cap was a fixed 4 whatever the machine had free; now it follows the live recommendation.
test("worker cap follows the live capacity recommendation and refuses a request above it", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-capacity-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const capacityFile = path.join(temp, "kapasite.json");
  const writeCapacity = (onerilen, ts = new Date().toISOString()) => fs.writeFileSync(capacityFile, JSON.stringify({ v: 1, ts, onerilen, tavan: 8, bosRamGB: 1.2, commitYuzde: 91, neden: "boş RAM 1,2 GB · commit %91" }));
  const workers = (count, base) => Array.from({ length: count }, (_, index) => ({ taskId: `TASK-${base + index}`, role: "code_mapper", briefFile: "brief.md", checks: [] }));
  const extraEnv = { AGENTCHEF_TEAM_RESOURCE_FILE: capacityFile };
  writeCapacity(1);
  const above = planRun({ temp, state, repo, runId: "R-cap-above", scenario: "read-only", workers: workers(3, 100), planArgs: ["--max-workers", "3"], extraEnv, allowFailure: true });
  assert.notEqual(above.planned.status, 0);
  assert.match(above.planned.stdout + above.planned.stderr, /above the live capacity recommendation of 1 \(beyin: boş RAM 1,2 GB · commit %91\)/);
  const capped = planRun({ temp, state, repo, runId: "R-cap-default", scenario: "read-only", workers: workers(3, 110), extraEnv });
  assert.equal(capped.run.maxWorkers, 1); assert.equal(capped.run.capacity.source, "beyin");
  writeCapacity(6);
  const wide = planRun({ temp, state, repo, runId: "R-cap-six", scenario: "read-only", workers: workers(6, 120), extraEnv });
  assert.equal(wide.run.maxWorkers, 6, "six workers run together when the machine has room for six");
  const lowered = planRun({ temp, state, repo, runId: "R-cap-lowered", scenario: "read-only", workers: workers(6, 130), planArgs: ["--max-workers", "2"], extraEnv });
  assert.equal(lowered.run.maxWorkers, 2); assert.equal(lowered.run.capacity.requested, 2);
  writeCapacity(0);
  // Owner decision 2026-10-19: a recommendation of 0 refuses the plan with the measured reason; one worker runs only
  // on an explicit --max-workers 1, recorded as an owner override.
  const zero = planRun({ temp, state, repo, runId: "R-cap-zero", scenario: "read-only", workers: workers(2, 170), extraEnv, allowFailure: true });
  assert.notEqual(zero.planned.status, 0);
  assert.match(zero.planned.stdout + zero.planned.stderr, /recommendation is 0 \(beyin: boş RAM 1,2 GB · commit %91\).*--max-workers 1/);
  const one = planRun({ temp, state, repo, runId: "R-cap-one", scenario: "read-only", workers: workers(2, 160), planArgs: ["--max-workers", "1"], extraEnv });
  assert.equal(one.run.maxWorkers, 1); assert.equal(one.run.capacity.ownerOverride, true); assert.equal(one.run.capacity.recommended, 0);
  const two = planRun({ temp, state, repo, runId: "R-cap-two", scenario: "read-only", workers: workers(2, 180), planArgs: ["--max-workers", "2"], extraEnv, allowFailure: true });
  assert.notEqual(two.planned.status, 0, "the override at 0 is exactly one worker");
  writeCapacity(6, new Date(Date.now() - 60 * 60_000).toISOString());
  const stale = planRun({ temp, state, repo, runId: "R-cap-stale", scenario: "read-only", workers: workers(2, 140), extraEnv, allowFailure: true });
  if (stale.planned.status === 0) assert.equal(stale.run.capacity.source, "local", "a stale recommendation falls back to the local free-RAM measurement");
  else assert.match(stale.planned.stdout + stale.planned.stderr, /\(local: /, "a stale recommendation falls back to the local measurement, which may itself be 0 on a busy machine");
  const ceiling = planRun({ temp, state, repo, runId: "R-cap-ceiling", scenario: "read-only", workers: workers(9, 150), extraEnv, allowFailure: true });
  assert.notEqual(ceiling.planned.status, 0); assert.match(ceiling.planned.stdout + ceiling.planned.stderr, /1-8 workers/);
});

// Run R20261019-4384: with core.autocrlf=true the worker worktree checks out CRLF while the owner's files may be LF. A
// worker edit must stay a line-level diff and must be delivered in the owner's line endings, whichever they are.
for (const eol of ["\n", "\r\n"]) {
  const label = eol === "\n" ? "LF" : "CRLF";
  test(`merge --as-patch keeps line-level edits and the owner's ${label} endings under core.autocrlf=true`, async (t) => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), `team-run-eol-${label}-`)); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
    const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"), runId = `R-eol-${label}`; initRepo(repo); writeBoard(state);
    git(repo, "config", "core.autocrlf", "true");
    const fixture = path.join(repo, "src", "change.txt"); fs.mkdirSync(path.dirname(fixture), { recursive: true });
    const lines = (...items) => items.map((item) => `${item}${eol}`).join("");
    fs.writeFileSync(fixture, lines("context line", "worker original neighbor", "last line"));
    git(repo, "add", "src/change.txt"); git(repo, "commit", "-m", "fixture");
    fs.writeFileSync(fixture, lines("context line", "worker original neighbor", "last line")); // the owner's copy keeps its endings
    fs.writeFileSync(path.join(repo, "notes.txt"), "owner notes\n");
    const head = git(repo, "rev-parse", "HEAD");
    const { env } = planRun({ temp, state, repo, runId, scenario: "fixture-context", planArgs: ["--snapshot"], extraEnv: { FAKE_CODEX_CONTEXT_LINE: "context line" } });
    validApproval(state, runId, "baslat", runCli(state, "status", ["--run", runId]).json.run.plannedAt);
    assert.equal(runCli(state, "start", ["--run", runId], env).status, 0);
    await waitForWorker(state, runId);
    assert.equal(runCli(state, "collect", ["--run", runId], env).status, 0);
    assert.equal(runCli(state, "integrate", ["--run", runId], env).status, 0);
    const diff = fs.readFileSync(path.join(path.dirname(state), "team-runs", runId, "integration.diff"), "utf8");
    const changed = diff.split(/\r?\n/).filter((line) => /^[+-](?![+-])/.test(line));
    assert.deepEqual(changed, ["-worker original neighbor", "-last line", "+worker updated the fixture neighbor"], "only the lines the worker changed, no whole-file line-ending rewrite");
    assert.equal(verifyWithLead(state, "verify", ["--run", runId], env).status, 0);
    validApproval(state, runId, "birlestir", runCli(state, "status", ["--run", runId]).json.run.plannedAt);
    const delivered = runCli(state, "merge", ["--cleanup-approved", "--run", runId, "--as-patch"], env); assert.equal(delivered.status, 0, delivered.stderr || delivered.stdout);
    assert.equal(git(repo, "rev-parse", "HEAD"), head);
    assert.equal(fs.readFileSync(fixture, "utf8"), lines("context line", "worker updated the fixture neighbor"), `applied in the owner's ${label} endings`);
    await waitForSupervisorStopped(state, runId, t);
  });
}

// Owner decision 2026-10-19: start re-measures capacity. The approved cap may only go down; a recommendation of 0
// without an owner override refuses the start before the approval is consumed; an override of one worker survives.
test("start re-measures capacity: lowers the cap, refuses at 0 without an override, keeps a one-worker override", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-start-cap-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const capacityFile = path.join(temp, "kapasite.json");
  const writeCapacity = (onerilen) => fs.writeFileSync(capacityFile, JSON.stringify({ v: 1, ts: new Date().toISOString(), onerilen, tavan: 8, neden: `measured ${onerilen}` }));
  const workers = (count, base) => Array.from({ length: count }, (_, index) => ({ taskId: `TASK-${base + index}`, role: "code_mapper", briefFile: "brief.md", checks: [] }));
  const extraEnv = { AGENTCHEF_TEAM_RESOURCE_FILE: capacityFile };
  const approvalFile = (runId) => path.join(path.dirname(state), "approvals", `${runId}.baslat.json`);

  writeCapacity(3);
  const lowered = planRun({ temp, state, repo, runId: "R-start-lower", scenario: "read-only", workers: workers(3, 200), extraEnv });
  assert.equal(lowered.run.maxWorkers, 3);
  writeCapacity(1);
  validApproval(state, "R-start-lower", "baslat", lowered.run.plannedAt);
  const started = runCli(state, "start", ["--run", "R-start-lower"], lowered.env); assert.equal(started.status, 0, started.stderr || started.stdout);
  const afterStart = runCli(state, "status", ["--run", "R-start-lower"]).json.run;
  assert.equal(afterStart.maxWorkers, 1, "the cap follows the lower start-time recommendation");
  assert.equal(afterStart.capacity.atStart.recommended, 1);
  assert.ok(afterStart.history.some((item) => item.event === "capacity_lowered" && item.from === 3 && item.to === 1 && item.reason === "measured 1"));
  await waitForAllWorkers(state, "R-start-lower"); await waitForSupervisorStopped(state, "R-start-lower", t);

  writeCapacity(2);
  const refused = planRun({ temp, state, repo, runId: "R-start-zero", scenario: "read-only", workers: workers(1, 210), extraEnv });
  writeCapacity(0);
  validApproval(state, "R-start-zero", "baslat", refused.run.plannedAt);
  const zero = runCli(state, "start", ["--run", "R-start-zero"], refused.env);
  assert.notEqual(zero.status, 0); assert.match(zero.stdout + zero.stderr, /recommendation is 0 \(beyin: measured 0\)/);
  assert.equal(runCli(state, "status", ["--run", "R-start-zero"]).json.run.status, "planned");
  assert.equal(JSON.parse(fs.readFileSync(approvalFile("R-start-zero"), "utf8")).kullanildi, "", "a refused start consumes nothing");

  const override = planRun({ temp, state, repo, runId: "R-start-override", scenario: "read-only", workers: workers(1, 220), planArgs: ["--max-workers", "1"], extraEnv });
  assert.equal(override.run.capacity.ownerOverride, true);
  validApproval(state, "R-start-override", "baslat", override.run.plannedAt);
  const overrideStart = runCli(state, "start", ["--run", "R-start-override"], override.env); assert.equal(overrideStart.status, 0, overrideStart.stderr || overrideStart.stdout);
  assert.equal(runCli(state, "status", ["--run", "R-start-override"]).json.run.maxWorkers, 1);
  await waitForAllWorkers(state, "R-start-override"); await waitForSupervisorStopped(state, "R-start-override", t);
});

test('serialized owners inherit prior patches and integrate without worker commits', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'team-ordered-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, 'repo'), state = path.join(temp, 'board.json'); initRepo(repo); writeBoard(state);
  const workers = ['TASK-FIRST', 'TASK-SECOND'].map(taskId => ({ taskId, role: 'docs_author', briefFile: 'brief.md', writeScope: ['src/'] }));
  const { run, env } = planRun({ temp, state, repo, runId: 'R-ordered', workers, planArgs: ['--serialize-overlaps'], extraEnv: { FAKE_CODEX_APPEND_TASK: '1' } });
  assert.deepEqual(run.workers[1].dependsOn, ['TASK-FIRST']);
  validApproval(state, run.runId, 'baslat', run.plannedAt);
  const started = runCli(state, 'start', ['--run', run.runId], env); assert.equal(started.status, 0, started.stderr || started.stdout);
  const deadline = Date.now() + scaledTimeout(30000); let current;
  while (Date.now() < deadline) {
    current = readRun(state, run.runId);
    if (current.workers.every(w => ['finished', 'collected', 'failed'].includes(w.status))) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(current.workers[1].status, 'finished', JSON.stringify(current.workers));
  const collected = runCli(state, 'collect', ['--run', run.runId], env); assert.equal(collected.status, 0, collected.stderr || collected.stdout);
  for (const worker of collected.json.run.workers) assert.equal(git(worker.worktree, 'rev-parse', 'HEAD'), run.baseCommit);
  const integrated = runCli(state, 'integrate', ['--run', run.runId], env); assert.equal(integrated.status, 0, integrated.stderr || integrated.stdout);
  assert.equal(fs.readFileSync(path.join(run.integrationWorktree, 'src/change.txt'), 'utf8').replace(/\r/g, ''), 'TASK-FIRST\nTASK-SECOND\n');
  const cleanupDenied = runCli(state, 'cleanup', ['--run', run.runId], env); assert.notEqual(cleanupDenied.status, 0);
  await waitForSupervisorStopped(state, run.runId, t);
});

// Runs a two-step plan to the end of both workers and returns the collected run plus the second worker's prompt.
async function runChain(t, { name, workers, extraEnv = {}, planArgs = [] }) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), `team-${name}-`));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, 'repo'), state = path.join(temp, 'board.json'), prompts = path.join(temp, 'prompts');
  fs.mkdirSync(prompts); initRepo(repo); writeBoard(state);
  const { run, env } = planRun({ temp, state, repo, runId: `R-${name}`, workers, planArgs, extraEnv: { FAKE_CODEX_PROMPT_DIR: prompts, FAKE_CODEX_FILE_BY_TASK: '1', ...extraEnv } });
  validApproval(state, run.runId, 'baslat', run.plannedAt);
  const started = runCli(state, 'start', ['--run', run.runId], env); assert.equal(started.status, 0, started.stderr || started.stdout);
  const deadline = Date.now() + scaledTimeout(30000); let current;
  while (Date.now() < deadline) {
    current = readRun(state, run.runId);
    if (current.workers.every(w => ['finished', 'collected', 'failed'].includes(w.status))) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  const collected = runCli(state, 'collect', ['--run', run.runId], env);
  await waitForSupervisorStopped(state, run.runId, t);
  return { run, current, collected, prompt: id => fs.readFileSync(path.join(prompts, `${id}.txt`), 'utf8') };
}
const writer = (taskId, extra = {}) => ({ taskId, role: 'docs_author', briefFile: 'brief.md', writeScope: [`src/${taskId}/`], ...extra });

test('a declared dependency orders the run and hands over the earlier result', async t => {
  const { run, current, collected, prompt } = await runChain(t, { name: 'declared', workers: [writer('TASK-LATER', { dependsOn: ['TASK-EARLY'] }), writer('TASK-EARLY')] });
  assert.deepEqual(run.workers.map(w => w.taskId), ['TASK-EARLY', 'TASK-LATER']);
  assert.deepEqual(run.workers.map(w => w.dependsOn), [[], ['TASK-EARLY']]);
  assert.deepEqual(current.workers.map(w => w.error || null), [null, null]);
  assert.equal(collected.status, 0, collected.stderr || collected.stdout);
  assert.doesNotMatch(prompt('TASK-EARLY'), /Results of the tasks you build on/);
  assert.match(prompt('TASK-LATER'), /## Results of the tasks you build on[\s\S]*### TASK-EARLY \(docs_author\)\nOutcome: /);
  assert.match(prompt('TASK-LATER'), /Changed: src\/TASK-EARLY\/change\.txt/);
});

test('a predecessor that changed nothing does not fail the task that follows it', async t => {
  const { current, collected } = await runChain(t, { name: 'noop', workers: [writer('TASK-EARLY'), writer('TASK-LATER', { dependsOn: ['TASK-EARLY'] })], extraEnv: { FAKE_CODEX_SCENARIO_BY_TASK: JSON.stringify({ 'TASK-EARLY': 'noop-pass' }) } });
  assert.deepEqual(current.workers.map(w => w.error || null), [null, null]);
  assert.equal(collected.status, 0, collected.stderr || collected.stdout);
});

test('a read-only reviewer that inherits a patch is not charged with it', async t => {
  const { current, collected } = await runChain(t, { name: 'reader', workers: [writer('TASK-EARLY'), { taskId: 'TASK-LATER', role: 'code_reviewer', briefFile: 'brief.md', dependsOn: ['TASK-EARLY'] }], extraEnv: { FAKE_CODEX_SCENARIO_BY_TASK: JSON.stringify({ 'TASK-LATER': 'read-only' }) } });
  assert.deepEqual(current.workers.map(w => w.error || null), [null, null]);
  assert.equal(collected.status, 0, collected.stderr || collected.stdout);
  assert.deepEqual(collected.json.run.workers[1].changedPaths || [], []);
});

test('a declared dependency orders overlapping scopes without --serialize-overlaps', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'team-declared-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, 'repo'), state = path.join(temp, 'board.json'); initRepo(repo); writeBoard(state);
  const workers = dependsOn => [{ taskId: 'TASK-FIRST' }, { taskId: 'TASK-SECOND', ...(dependsOn && { dependsOn }) }].map(w => ({ role: 'docs_author', briefFile: 'brief.md', writeScope: ['src/'], ...w }));
  const refused = planRun({ temp, state, repo, runId: 'R-undeclared', workers: workers(), allowFailure: true });
  assert.match(JSON.stringify(refused), /Write scopes overlap/);
  const { run } = planRun({ temp, state, repo, runId: 'R-declared', workers: workers(['TASK-FIRST']) });
  assert.deepEqual(run.workers[1].dependsOn, ['TASK-FIRST']);
});

test('serialized workers cannot inherit an unrelated active card overlap', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'team-unrelated-overlap-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, 'repo'), state = path.join(temp, 'board.json'); initRepo(repo); writeBoard(state);
  const created = runNode(boardCli, ['create', '--state', state, '--id', 'TASK-EXTERNAL', '--title', 'External owner', '--owner-coordinator', 'qa_coordinator', '--write-repo', 'repo', '--write-paths', 'src/']);
  assert.equal(created.status, 0, created.stderr || created.stdout);
  const todo = runNode(boardCli, ['transition', '--state', state, '--task', 'TASK-EXTERNAL', '--status', 'todo']);
  assert.equal(todo.status, 0, todo.stderr || todo.stdout);
  const planned = planRun({ temp, state, repo, runId: 'R-unrelated-overlap', workers: [{ taskId: 'TASK-OWN', role: 'docs_author', briefFile: 'brief.md', writeScope: ['src/'] }], allowFailure: true });
  assert.notEqual(planned.planned.status, 0);
  assert.match(planned.planned.stderr + planned.planned.stdout, /TASK-EXTERNAL/);
});

test('failed integration commit reverses its patch and permits a safe retry', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'team-commit-retry-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, 'repo'), state = path.join(temp, 'board.json'); initRepo(repo); writeBoard(state);
  const { run, env } = planRun({ temp, state, repo, runId: 'R-commit-retry' });
  validApproval(state, run.runId, 'baslat', run.plannedAt);
  assert.equal(runCli(state, 'start', ['--run', run.runId], env).status, 0);
  await waitForWorker(state, run.runId);
  assert.equal(runCli(state, 'collect', ['--run', run.runId], env).status, 0);
  git(repo, 'config', 'user.name', '');
  const failed = runCli(state, 'integrate', ['--run', run.runId], env);
  assert.notEqual(failed.status, 0); assert.match(failed.stderr + failed.stdout, /patch was reverted/);
  assert.equal(git(run.integrationWorktree, 'status', '--porcelain'), '');
  assert.equal(runCli(state, 'status', ['--run', run.runId], env).json.run.status, 'collected');
  git(repo, 'config', 'user.name', 'AgentChef Test');
  const retried = runCli(state, 'integrate', ['--run', run.runId], env);
  assert.equal(retried.status, 0, retried.stderr || retried.stdout);
  await waitForSupervisorStopped(state, run.runId, t);
});

test('integration reconciles a committed patch after its run-record write fails', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'team-record-retry-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, 'repo'), state = path.join(temp, 'board.json'); initRepo(repo); writeBoard(state);
  const { run, env } = planRun({ temp, state, repo, runId: 'R-record-retry' });
  validApproval(state, run.runId, 'baslat', run.plannedAt);
  assert.equal(runCli(state, 'start', ['--run', run.runId], env).status, 0);
  await waitForWorker(state, run.runId);
  assert.equal(runCli(state, 'collect', ['--run', run.runId], env).status, 0);
  const hook = path.join(temp, 'fail-record.cjs');
  fs.writeFileSync(hook, `const fs=require('node:fs'); const original=fs.writeFileSync; fs.writeFileSync=function(file,data,...args){ if(String(file).endsWith('.tmp') && typeof data==='string' && data.includes('worker_integrated')) throw new Error('simulated post-commit state failure'); return original.call(this,file,data,...args); };`);
  const failed = runCli(state, 'integrate', ['--run', run.runId], { ...env, NODE_OPTIONS: [process.env.NODE_OPTIONS, `--require=${hook}`].filter(Boolean).join(' ') });
  assert.notEqual(failed.status, 0); assert.match(failed.stderr + failed.stdout, /simulated post-commit state failure/);
  const interrupted = runCli(state, 'status', ['--run', run.runId], env).json.run;
  assert.equal(interrupted.status, 'collected'); assert.ok(interrupted.integrationIntent);
  assert.equal(git(run.integrationWorktree, 'status', '--porcelain'), '');
  const retried = runCli(state, 'integrate', ['--run', run.runId], env);
  assert.equal(retried.status, 0, retried.stderr || retried.stdout);
  assert.equal(git(run.integrationWorktree, 'rev-list', '--count', `${run.baseCommit}..HEAD`), '1');
  assert.ok(retried.json.run.history.some(entry => entry.event === 'integration_commit_recovered'));
  await waitForSupervisorStopped(state, run.runId, t);
});

test('integration recovers an abrupt process exit immediately after applying its patch', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'team-apply-crash-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, 'repo'), state = path.join(temp, 'board.json'); initRepo(repo); writeBoard(state);
  const { run, env } = planRun({ temp, state, repo, runId: 'R-apply-crash' });
  validApproval(state, run.runId, 'baslat', run.plannedAt);
  assert.equal(runCli(state, 'start', ['--run', run.runId], env).status, 0);
  await waitForWorker(state, run.runId);
  assert.equal(runCli(state, 'collect', ['--run', run.runId], env).status, 0);
  const hook = path.join(temp, 'exit-after-apply.cjs');
  fs.writeFileSync(hook, `const cp=require('node:child_process'); const original=cp.execFileSync; cp.execFileSync=function(command,args,...rest){ const result=original.call(this,command,args,...rest); if(command==='git' && args[0]==='apply' && args[1]==='--index') process.exit(73); return result; };`);
  const interrupted = runCli(state, 'integrate', ['--run', run.runId], { ...env, NODE_OPTIONS: [process.env.NODE_OPTIONS, `--require=${hook}`].filter(Boolean).join(' ') });
  assert.equal(interrupted.status, 73, interrupted.stderr || interrupted.stdout);
  assert.ok(runCli(state, 'status', ['--run', run.runId], env).json.run.integrationIntent);
  assert.notEqual(git(run.integrationWorktree, 'status', '--porcelain'), '');
  const retried = runCli(state, 'integrate', ['--run', run.runId], env);
  assert.equal(retried.status, 0, retried.stderr || retried.stdout);
  assert.equal(git(run.integrationWorktree, 'rev-list', '--count', `${run.baseCommit}..HEAD`), '1');
  assert.equal(git(run.integrationWorktree, 'status', '--porcelain'), '');
  await waitForSupervisorStopped(state, run.runId, t);
});

test("plan refuses a write scope on a read-only role and suggests a writing role from the routing catalog", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-readonly-scope-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const workers = [{ taskId: "TASK-061", role: "code_mapper", briefFile: "brief.md", writeScope: ["src/"], checks: [] }];
  const { planned } = planRun({ temp, state, repo, runId: "R-readonly-scope", workers, allowFailure: true });
  assert.notEqual(planned.status, 0);
  assert.match(`${planned.stderr}${planned.stdout}`, /code_mapper is read-only but the plan gives it a write scope\. Use a writing role such as [a-z_]+/);
});

test("G04 plan keeps each worker's tier in the run record", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-tier-")); const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const planned = planRun({ temp, state, repo, runId: "R-tier", workers: [{ taskId: "TASK-T1", role: "docs_author", tier: "strong", briefFile: "brief.md", writeScope: ["src/"] }, { taskId: "TASK-T2", role: "code_reviewer", briefFile: "brief.md" }] });
  const workers = planned.run.workers;
  assert.equal(workers.find((w) => w.taskId === "TASK-T1").tier, "strong");
  assert.equal(workers.find((w) => w.taskId === "TASK-T2").tier, null);
});

test("a plan that fails part-way cancels the board tasks it already created", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-plan-rollback-")); const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  // OTHER holds docs/, so TASK-A is created and TASK-B then fails on its scope.
  const card = runNode(boardCli, ["create", "--state", state, "--id", "OTHER", "--title", "Holds docs", "--owner-coordinator", "qa_coordinator", "--owner-agent", "codex", "--write-repo", "repo", "--write-paths", "docs", "--json"]);
  assert.equal(card.status, 0, card.stderr || card.stdout);
  const todo = runNode(boardCli, ["transition", "--state", state, "--task", "OTHER", "--status", "todo", "--json"]);
  assert.equal(todo.status, 0, todo.stderr || todo.stdout);
  const planned = planRun({ temp, state, repo, runId: "R-rollback", allowFailure: true, workers: [{ taskId: "TASK-A", role: "docs_author", briefFile: "brief.md", writeScope: ["src/"] }, { taskId: "TASK-B", role: "docs_author", briefFile: "brief.md", writeScope: ["docs/"] }] });
  assert.notEqual(planned.planned.status, 0);
  assert.match(planned.planned.stdout + planned.planned.stderr, /OTHER/);
  assert.equal(boardTask(state, "TASK-A").status, "cancelled");
});

test("T3: a taken task id is refused before any card or run record is created", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-plan-taken-")); const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const existing = runNode(boardCli, ["create", "--state", state, "--id", "TASK-B", "--title", "Already on the board", "--owner-coordinator", "qa_coordinator", "--json"]);
  assert.equal(existing.status, 0, existing.stderr || existing.stdout);
  const planned = planRun({ temp, state, repo, runId: "R-taken", allowFailure: true, workers: [{ taskId: "TASK-A", role: "code_reviewer", briefFile: "brief.md" }, { taskId: "TASK-B", role: "code_reviewer", briefFile: "brief.md" }] });
  assert.notEqual(planned.planned.status, 0);
  assert.match(planned.planned.stdout + planned.planned.stderr, /Task already exists: TASK-B/);
  assert.equal(boardTask(state, "TASK-A"), undefined);
  assert.equal(fs.existsSync(path.join(temp, "team-runs", "R-taken.json")), false);
});

test("T3: the same brief can be planned again after an abort, and the old card is kept", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-replan-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env } = planRun({ temp, state, repo, runId: "R-first", workers: oneWorker("TASK-SAME") });
  assert.equal(runCli(state, "abort", ["--run", "R-first", "--reason", "replan"], env).status, 0);
  const oldHistory = boardTask(state, "TASK-SAME").history;
  planRun({ temp, state, repo, runId: "R-second", workers: oneWorker("TASK-SAME") });
  assert.equal(JSON.parse(fs.readFileSync(state, "utf8")).tasks.length, 1);
  assert.equal(boardTask(state, "TASK-SAME").status, "todo");
  assert.deepEqual(boardTask(state, "TASK-SAME").replaced.map((old) => [old.status, old.history]), [["cancelled", oldHistory]]);
  // Aborting the old run again must not cancel the card the new run owns.
  runCli(state, "abort", ["--run", "R-first", "--reason", "again"], env);
  assert.equal(boardTask(state, "TASK-SAME").status, "todo");
});

test("T1: a bulleted, backticked write scope is stored as clean paths and overlap is detected", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-bullets-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const bulleted = (list) => brief.replace("Write scope: src/", `Write scope:\n${list}`);
  fs.writeFileSync(path.join(temp, "list.md"), bulleted("- `src/a.txt`\n* docs/**\n1. `lib/`"));
  const first = planRun({ temp, state, repo, runId: "R-bullets", workers: [{ taskId: "TASK-LIST", role: "docs_author", briefFile: "list.md" }] });
  assert.deepEqual(first.run.workers[0].writeScope, ["src/a.txt", "docs", "lib"]);
  fs.writeFileSync(path.join(temp, "overlap.md"), bulleted("- `src/`"));
  const second = planRun({ temp, state, repo, runId: "R-bullets-overlap", workers: [{ taskId: "TASK-OVERLAP", role: "docs_author", briefFile: "overlap.md" }], allowFailure: true });
  assert.notEqual(second.planned.status, 0);
  assert.match(second.planned.stdout + second.planned.stderr, /scope/i);
});

function boardTask(state, id) { return JSON.parse(fs.readFileSync(state, "utf8")).tasks.find((task) => task.id === id); }
const oneWorker = (taskId) => [{ taskId, role: "docs_author", briefFile: "brief.md", writeScope: ["src/"] }];

test("T2: aborting a planned run releases its write scope", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-abort-scope-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env } = planRun({ temp, state, repo, runId: "R-abort-planned", workers: oneWorker("TASK-OLD") });
  assert.equal(runCli(state, "abort", ["--run", "R-abort-planned", "--reason", "not needed"], env).status, 0);
  assert.equal(boardTask(state, "TASK-OLD").status, "cancelled");
  planRun({ temp, state, repo, runId: "R-abort-next", workers: oneWorker("TASK-NEXT") });
});

test("T2: collecting a failed worker releases its write scope and keeps the card history", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-failed-scope-")); t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json"); initRepo(repo); writeBoard(state);
  const { env, run } = planRun({ temp, state, repo, runId: "R-failed", scenario: "outside-scope", workers: oneWorker("TASK-OLD") });
  validApproval(state, run.runId, "baslat", run.plannedAt);
  assert.equal(runCli(state, "start", ["--run", run.runId], env).status, 0);
  await waitForWorker(state, run.runId);
  assert.equal(runCli(state, "collect", ["--run", run.runId], env).status, 4);
  assert.equal(boardTask(state, "TASK-OLD").status, "cancelled");
  assert.ok(boardTask(state, "TASK-OLD").history.length > 1);
  await waitForSupervisorStopped(state, run.runId, t);
  planRun({ temp, state, repo, runId: "R-failed-next", workers: oneWorker("TASK-NEXT") });
});

test('R1: a run with a failed worker is verified, lead-reviewed and merged after --covers', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'team-covers-verify-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, 'repo'), state = path.join(temp, 'board.json'), runId = 'R-covers-verify'; initRepo(repo); writeBoard(state);
  const { env } = planRun({ temp, state, repo, runId, workers: [writer('TASK-OK'), writer('TASK-BAD')], extraEnv: { FAKE_CODEX_FILE_BY_TASK: '1', FAKE_CODEX_SCENARIO_BY_TASK: JSON.stringify({ 'TASK-BAD': 'crash' }) } });
  validApproval(state, runId, 'baslat', readRun(state, runId).plannedAt);
  assert.equal(runCli(state, 'start', ['--run', runId], env).status, 0);
  const deadline = Date.now() + scaledTimeout(30000);
  while (Date.now() < deadline && !readRun(state, runId).workers.every(w => ['finished', 'failed'].includes(w.status))) await new Promise(resolve => setTimeout(resolve, 20));
  const collected = runCli(state, 'collect', ['--run', runId], env); assert.equal(collected.status, 4, collected.stderr || collected.stdout);
  await waitForSupervisorStopped(state, runId, t);
  assert.equal(boardTask(state, 'TASK-BAD').status, 'cancelled');
  const integrated = runCli(state, 'integrate', ['--run', runId], env); assert.equal(integrated.status, 4, integrated.stderr || integrated.stdout);
  const worktree = readRun(state, runId).integrationWorktree;
  fs.mkdirSync(path.join(worktree, 'src', 'TASK-BAD'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'src', 'TASK-BAD', 'change.txt'), 'conductor repair\n');
  git(worktree, 'add', '-A'); git(worktree, 'commit', '-m', 'conductor repair');
  const covered = runCli(state, 'integrate', ['--run', runId, '--recheck', '--covers', 'TASK-BAD'], env); assert.equal(covered.status, 0, covered.stderr || covered.stdout);
  env.FAKE_CODEX_SCENARIO = 'verifier-pass';
  const verified = verifyWithLead(state, 'verify', ['--run', runId], env); assert.equal(verified.status, 0, verified.stderr || verified.stdout);
  const run = readRun(state, runId);
  assert.equal(run.status, 'verified');
  assert.ok(run.leadReview?.evidence?.length, 'the lead review stays on the run record');
  assert.ok(boardTask(state, 'TASK-OK').evidence.some(entry => entry.text.startsWith('verified-by: ')));
  assert.ok(!boardTask(state, 'TASK-BAD').evidence.some(entry => /verified-by|lead review/.test(entry.text)));
  validApproval(state, runId, 'birlestir', run.plannedAt);
  const merged = runCli(state, 'merge', ['--cleanup-approved', '--run', runId], env); assert.equal(merged.status, 0, merged.stderr || merged.stdout);
  assert.match(fs.readFileSync(path.join(repo, 'src', 'TASK-BAD', 'change.txt'), 'utf8'), /conductor repair/);
});

test('R3: abort cancels only cards stamped with its run session, including one that was never assigned', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'team-card-owner-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, 'repo'), state = path.join(temp, 'board.json'), runId = 'R-card-owner'; initRepo(repo); writeBoard(state);
  const { env } = planRun({ temp, state, repo, runId, workers: [writer('TASK-NOOWNER'), writer('TASK-HAND'), writer('TASK-UNASSIGNED')] });
  const board = JSON.parse(fs.readFileSync(state, 'utf8')), card = id => board.tasks.find(task => task.id === id);
  card('TASK-NOOWNER').owner = null;
  card('TASK-HAND').owner = { agent: 'claude', session: null };
  // What a plan that died right after createTask leaves behind: the card is in backlog, stamped but never assigned.
  card('TASK-UNASSIGNED').status = 'backlog';
  fs.writeFileSync(state, JSON.stringify(board));
  const aborted = runCli(state, 'abort', ['--run', runId, '--reason', 'owner check'], env); assert.equal(aborted.status, 0, aborted.stderr || aborted.stdout);
  assert.equal(boardTask(state, 'TASK-NOOWNER').status, 'todo');
  assert.equal(boardTask(state, 'TASK-HAND').status, 'todo');
  assert.equal(boardTask(state, 'TASK-UNASSIGNED').status, 'cancelled');
});

test('R6: a plan refused for a taken task id leaves no snapshot ref', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'team-taken-snapshot-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const repo = path.join(temp, 'repo'), state = path.join(temp, 'board.json'); initRepo(repo); writeBoard(state);
  planRun({ temp, state, repo, runId: 'R-first' });
  fs.writeFileSync(path.join(repo, 'notes.txt'), 'work\n');
  const { planned } = planRun({ temp, state, repo, runId: 'R-second', planArgs: ['--snapshot'], allowFailure: true });
  assert.notEqual(planned.status, 0); assert.match(planned.stdout + planned.stderr, /Task already exists: TASK-043/);
  assert.equal(git(repo, 'for-each-ref', 'refs/agentchef/snapshots'), '');
});
