import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { backoffMs, classifyFailure, isTransientFailure, parseRetryAfterMs, processCreatedAt, retryTransient } from "../lib/codex-exec.mjs";
import { createStuckDetector, detectStuck, nudgePrompt } from "../lib/stuck-detector.mjs";
import { fixOwner, FIX_ROUNDS_MAX, REVIEW_DIFF_CAP, appendRunLedger, capReviewDiff, claimWarnings, claimsTestsPassed, composeWorkerPrompt, contractViolations, nextFixRound, outcomeLabel, parseWorkerHandoff, reasoningEffortFor, renderRunSummary, reviewOutcome, rulingLine, sameShapeWarnings, withOutcome, writeReviewDiff } from "../lib/team-runtime.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const cli = path.join(root, "scripts", "team-run.mjs");
const fakeCodex = path.join(root, "scripts", "tests", "fixtures", "fake-codex", "fake-codex.cjs");
const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
const handoff = (extra = {}) => ({ outcome: "done", evidence: ["a.txt:1 - ok"], changedScope: ["src/a.txt"], risks: [], openQuestions: [], needs: [], nextVerification: "none", verdict: "pass", mutationCheck: { claimedPaths: ["src/a.txt"], outsideScope: [] }, ...extra });

test("H17 fix loop schedules rounds 1-2 as resume, round 3 as new high-effort thread, and never a 4th", () => {
  assert.deepEqual(nextFixRound(0), { round: 1, mode: "resume", reasoningEffort: null });
  assert.deepEqual(nextFixRound(1), { round: 2, mode: "resume", reasoningEffort: null });
  assert.deepEqual(nextFixRound(2), { round: 3, mode: "new-thread", reasoningEffort: "high" });
  assert.equal(nextFixRound(FIX_ROUNDS_MAX), null); assert.equal(nextFixRound(4), null);
});

test("H18 two-verdict review: spec fail or critical/major findings fail, minor findings only reach the ledger", () => {
  assert.deepEqual(reviewOutcome(handoff({ specVerdict: "pass", qualityFindings: [{ severity: "minor", text: "naming nit" }] })), { fail: false, specFail: false, blocking: [], ledger: [{ severity: "minor", text: "naming nit" }] });
  assert.equal(reviewOutcome(handoff({ specVerdict: "fail", qualityFindings: [] })).fail, true);
  assert.equal(reviewOutcome(handoff({ specVerdict: "pass", qualityFindings: [{ severity: "major", text: "race" }] })).fail, true);
  assert.equal(reviewOutcome(handoff()).fail, false);
  const parsed = parseWorkerHandoff(JSON.stringify(handoff({ specVerdict: "pass", qualityFindings: [{ severity: "minor", text: "nit" }] })));
  assert.equal(parsed.data.specVerdict, "pass"); assert.equal(parsed.data.qualityFindings[0].severity, "minor");
  assert.throws(() => parseWorkerHandoff(JSON.stringify(handoff({ specVerdict: "maybe" }))));
  assert.throws(() => parseWorkerHandoff(JSON.stringify(handoff({ qualityFindings: [{ severity: "huge", text: "x" }] }))));
});

test("H19 review diff is written per worker and capped with a truncation note", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-reviewdiff-")); t.after(() => cleanup(dir));
  const small = writeReviewDiff(dir, "TASK-1", Buffer.from("diff --git a/x b/x\n+ok\n"));
  assert.equal(path.basename(small), "review-TASK-1.diff"); assert.match(fs.readFileSync(small, "utf8"), /\+ok/);
  const big = fs.readFileSync(writeReviewDiff(dir, "TASK-2", "x".repeat(REVIEW_DIFF_CAP + 5000)), "utf8");
  assert.ok(Buffer.byteLength(big) < REVIEW_DIFF_CAP + 300); assert.match(big, /review diff truncated/);
  assert.equal(capReviewDiff("short", 100), "short");
});

test("H20 claim check warns on changedScope mismatch and on a tests-passed claim with a failed host check", () => {
  assert.deepEqual(claimWarnings({ handoff: handoff(), actualPaths: ["src/a.txt"] }), []);
  assert.match(claimWarnings({ handoff: handoff(), actualPaths: ["src/a.txt", "src/b.txt"] }).join("\n"), /does not claim: src\/b\.txt/);
  assert.match(claimWarnings({ handoff: handoff(), actualPaths: [] }).join("\n"), /claims paths the actual diff does not contain/);
  assert.match(claimWarnings({ handoff: handoff({ outcome: "all tests passed" }), actualPaths: ["src/a.txt"], checks: [{ command: "npm test", status: 1 }] }).join("\n"), /claims tests passed.*npm test/);
  assert.deepEqual(claimWarnings({ handoff: handoff({ outcome: "all tests passed" }), actualPaths: ["src/a.txt"], checks: [{ command: "npm test", status: 0 }] }), []);
});

test("H21 stuck detector fires on the same command four times and on no file change over N turns, and nudges", () => {
  const cmd = (command) => ({ type: "item.completed", item: { type: "command_execution", command } });
  assert.equal(detectStuck([cmd("npm test"), cmd("npm test"), cmd("npm test")]), null);
  assert.deepEqual(detectStuck([cmd("npm test"), cmd("npm test"), cmd("npm test"), cmd("npm test")]), { kind: "repeated_command", command: "npm test", count: 4 });
  assert.equal(detectStuck([cmd("a"), cmd("b"), cmd("a"), cmd("b"), cmd("a"), cmd("b")]), null);
  assert.equal(detectStuck([cmd("x"), cmd("x"), cmd("x"), { type: "item.completed", item: { type: "file_change" } }, cmd("x")]), null);
  const turns = createStuckDetector({ repeat: 0, noChangeTurns: 2 });
  assert.equal(turns.observe({ type: "turn.completed" }), null);
  assert.deepEqual(turns.observe({ type: "turn.completed" }), { kind: "no_progress", turns: 2 });
  assert.equal(turns.observe({ type: "turn.completed" }), null, "fires once until reset");
  assert.match(nudgePrompt({ kind: "repeated_command", command: "npm test", count: 4 }), /npm test.*4 times/);
});

test("H22 transient failures retry with backoff up to 3, usage-limit stays terminal", async () => {
  assert.equal(isTransientFailure({ kind: "exec_failed", message: "read ECONNRESET" }), true);
  assert.equal(isTransientFailure({ kind: "exec_failed", message: "HTTP 503 service unavailable" }), true);
  assert.equal(isTransientFailure({ kind: "usage_limit", message: "You hit your weekly limit" }), false);
  assert.equal(isTransientFailure({ kind: "usage_limit", message: "rate limit, try again in 2s" }), true);
  assert.equal(isTransientFailure({ kind: "exec_failed", message: "model_not_found" }), false);
  assert.ok(backoffMs(1, { random: () => 0 }) >= 500 && backoffMs(9, { random: () => 1 }) <= 30_000);
  const calls = [], delays = [];
  const flaky = (outcomes) => ({ attempt, threadId }) => { calls.push({ attempt, threadId }); const r = outcomes[Math.min(attempt, outcomes.length - 1)]; return Object.assign(Promise.resolve(r), { child: { pid: attempt } }); };
  const net = { exitCode: 1, threadId: "th-1", failure: { kind: "exec_failed", message: "ECONNRESET" } };
  const ok = await retryTransient(flaky([net, net, { exitCode: 0, threadId: "th-1", failure: null }]), { sleep: async (ms) => { delays.push(ms); }, random: () => 0 });
  assert.equal(ok.exitCode, 0); assert.equal(ok.retries, 2); assert.equal(delays.length, 2); assert.equal(calls[1].threadId, "th-1");
  calls.length = 0;
  const never = await retryTransient(flaky([net]), { sleep: async () => {}, random: () => 0 });
  assert.equal(never.retries, 3); assert.equal(calls.length, 4); assert.equal(never.exitCode, 1);
  calls.length = 0;
  const quota = await retryTransient(flaky([{ exitCode: 1, failure: { kind: "usage_limit", message: "usage limit reached" } }]), { sleep: async () => {} });
  assert.equal(quota.retries, 0); assert.equal(calls.length, 1);
});

test("H22 transient codes are anchored, usage/hour limits never retry, and a Retry-After over 60 s is terminal", () => {
  assert.equal(isTransientFailure({ kind: "exec_failed", message: "401 Unauthorized (request id req_5003abc)" }), false);
  assert.equal(isTransientFailure({ kind: "exec_failed", message: "request id 500 failed with invalid key" }), false);
  assert.equal(isTransientFailure({ kind: "exec_failed", message: "unexpected status 502 from upstream" }), true);
  assert.equal(isTransientFailure({ kind: "exec_failed", message: "usage limit reached. Retry-After: 3600" }), false);
  assert.equal(isTransientFailure({ kind: "exec_failed", message: "429 too many requests, Retry-After: 3600" }), false);
  assert.equal(isTransientFailure({ kind: "exec_failed", message: "HTTP 503, Retry-After: 30" }), true);
  assert.equal(isTransientFailure({ kind: "usage_limit", message: "You hit the 5-hour limit, try again in 2s" }), false);
  assert.equal(isTransientFailure({ kind: "exec_failed", message: "hour limit reached" }), false);
  assert.equal(classifyFailure("5-hour limit reached"), "usage_limit");
  assert.equal(parseRetryAfterMs("Retry-After: 3"), 3000);
  assert.equal(backoffMs(1, { random: () => 0, retryAfterMs: 2000 }), 2000, "never waits less than Retry-After"); assert.equal(backoffMs(5, { random: () => 1, retryAfterMs: 2000 }), 16000); assert.equal(backoffMs(1, { random: () => 0, retryAfterMs: 90_000 }), 60_000);
});

test("H20 claim check handles negations and extracts real path tokens", () => {
  for (const outcome of ["tests did not pass", "the tests didn't pass", "tests are not passing", "tests never passed"]) assert.equal(claimsTestsPassed(handoff({ outcome })), false, outcome);
  assert.equal(claimsTestsPassed(handoff({ outcome: "tests passed", evidence: [] })), true);
  assert.equal(claimWarnings({ handoff: handoff({ outcome: "tests didn't pass" }), actualPaths: ["src/a.txt"], checks: [{ command: "npm test", status: 1 }] }).length, 0);
  assert.deepEqual(claimWarnings({ handoff: handoff({ changedScope: ["Edited src/a.txt (new file)"], mutationCheck: { claimedPaths: ["modified `./src/a.txt`"], outsideScope: [] } }), actualPaths: ["src/a.txt"] }), []);
});

test("H27 status writes summary.md only on plain status and only when its content changed", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-summary-")); t.after(() => cleanup(temp));
  const { state, env } = seedIntegratedRun(temp, "ok", "R-summary");
  const summary = path.join(path.dirname(state), "team-runs", "R-summary", "reports", "summary.md");
  assert.equal(run(state, "status", ["--run", "R-summary"], env).status, 0); assert.ok(fs.existsSync(summary));
  const past = new Date(Date.now() - 3_600_000); fs.utimesSync(summary, past, past);
  assert.equal(run(state, "status", ["--run", "R-summary"], env).status, 0);
  assert.equal(fs.statSync(summary).mtimeMs, past.getTime(), "unchanged content is not rewritten");
  fs.rmSync(summary);
  assert.equal(run(state, "status", ["--run", "R-summary", "--watch-seconds", "1"], env).status, 0);
  assert.ok(!fs.existsSync(summary), "watch ticks do not write the summary");
});

test("H23 run ledger starts with the run identity and appends Ruling lines", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-ledger-")); t.after(() => cleanup(dir));
  appendRunLedger(dir, "R-1", "Plan: 2 worker(s)", "repo x | base main@abc12345");
  appendRunLedger(dir, "R-1", rulingLine("TASK-1 integrated"), "ignored");
  const lines = fs.readFileSync(path.join(dir, "progress.md"), "utf8").trim().split("\n");
  assert.equal(lines[0], "Run R-1 | repo x | base main@abc12345"); assert.equal(lines[1], "Plan: 2 worker(s)");
  assert.match(lines[2], /^Ruling: \d{4}-\d\d-\d\dT.* TASK-1 integrated$/); assert.equal(lines.length, 3);
});

test("H24 a non-empty Exact change brief field runs the worker at low effort", () => {
  const base = ["Goal: x", "Evidence: e", "Write scope: src/", "Boundaries: b", "Done when: y", "Return format: JSON.", "User's words: z"];
  assert.equal(reasoningEffortFor({ briefText: [...base, "Exact change: replace foo with bar in src/a.txt"].join("\n") }), "low");
  assert.equal(reasoningEffortFor({ briefText: [...base, "Exact change:"].join("\n") }), null);
  assert.equal(reasoningEffortFor({ briefText: base.join("\n") }), null);
  assert.equal(reasoningEffortFor({ briefText: "Exact change: a", worker: { reasoningEffort: "high" } }), "high");
  assert.match(composeWorkerPrompt({ roleInstructions: "r", runId: "R", taskId: "T", role: "docs_author", brief: [...base, "Exact change: edit a"].join("\n") }), /Exact change/);
});

test("H25 contract files are lead-owned: touching them or anything below them is a violation", () => {
  assert.deepEqual(contractViolations(["src/a.txt", "api/schema.json", "api\\types/x.ts"], ["api/schema.json", "./api/types/"]), ["api/schema.json", "api\\types/x.ts"]);
  assert.deepEqual(contractViolations(["src/a.txt"], ["api/"]), []); assert.deepEqual(contractViolations(["api/x"], []), []);
});

test("H26 three or more same-shape tasks produce one warning, different shapes do not", () => {
  const w = (taskId, role, dir, goal) => ({ taskId, role, writeScope: [dir], briefText: goal });
  const same = sameShapeWarnings([w("T1", "docs_author", "docs/", "write page one"), w("T2", "docs_author", "docs/", "write page two"), w("T3", "docs_author", "docs/", "write page three")]);
  assert.equal(same.length, 1); assert.match(same[0], /T1, T2, T3/);
  assert.deepEqual(sameShapeWarnings([w("T1", "docs_author", "docs/", "a"), w("T2", "docs_author", "docs/", "b"), w("T3", "backend", "api/", "c")]), []);
  const near = sameShapeWarnings(["T1", "T2", "T3"].map((id, i) => ({ taskId: id, role: "backend", writeScope: [`d${i}/`, "x/"], briefText: "add the audit log column to the user table and update the tests" })));
  assert.equal(near.length, 1);
});

test("H27 summary lists one line per worker with role, status, tokens, turns and verdict; G15 outcome labels", () => {
  const run = { runId: "R-1", status: "integrated", workers: [{ taskId: "T1", role: "docs_author", status: "integrated", verdict: "pass", usage: { input_tokens: 10, output_tokens: 5, turns: 2 } }, { taskId: "T2", role: "backend", status: "conflict", verdict: null, usage: null }] };
  const lines = renderRunSummary(run).split("\n").filter((line) => line.startsWith("- "));
  assert.equal(lines.length, 2); assert.match(lines[0], /T1 \| docs_author \| integrated \| tokens in 10 out 5 \| turns 2 \| verdict pass/);
  assert.equal(outcomeLabel(run.workers[0]), "accepted"); assert.equal(outcomeLabel(run.workers[1]), "rejected");
  assert.equal(outcomeLabel({ status: "collected", verdict: "fail" }), "rework"); assert.equal(outcomeLabel({ status: "running" }), null);
  assert.equal(withOutcome({ status: "running", outcome: null }).outcome, null);
});

// CLI level: a seeded integrated run with a failing independent verifier, driven through `team-run verify`.
function run(state, command, args, env) {
  const result = spawnSync(process.execPath, [cli, command, "--state", state, "--json", ...args], { encoding: "utf8", timeout: 60_000, env: { ...process.env, ...env }, windowsHide: true });
  let json; try { json = JSON.parse(result.stdout); } catch { /* reported by the caller */ }
  return { ...result, json };
}
const git = (cwd, ...args) => { const r = spawnSync("git", args, { cwd, encoding: "utf8", windowsHide: true }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
function wrapper(dir) {
  const windows = process.platform === "win32", file = path.join(dir, windows ? "fake-codex.cmd" : "fake-codex");
  if (windows) fs.writeFileSync(file, `@echo off\r\n"${process.execPath}" "${fakeCodex}" %*\r\nexit /b %ERRORLEVEL%\r\n`);
  else { fs.writeFileSync(file, `#!/bin/sh\nexec node ${JSON.stringify(fakeCodex)} "$@"\n`); fs.chmodSync(file, 0o755); }
  return file;
}
function seedIntegratedRun(temp, scenario, runId, planExtra = {}) {
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json");
  fs.mkdirSync(repo, { recursive: true }); git(repo, "init", "-b", "main"); git(repo, "config", "user.name", "T"); git(repo, "config", "user.email", "t@example.invalid");
  fs.writeFileSync(path.join(repo, "README.md"), "base\n"); git(repo, "add", "README.md"); git(repo, "commit", "-m", "base");
  assert.equal(spawnSync(process.execPath, [path.join(root, "scripts", "coordination-board.mjs"), "init", "--state", state, "--json"], { encoding: "utf8", windowsHide: true }).status, 0);
  fs.writeFileSync(path.join(temp, "brief.md"), ["Goal: Complete the fixture task.", "Evidence: Test handoff.", "Write scope: src/", "Boundaries: Do not touch other files.", "Done when: The report is attached.", "Return format: JSON.", "User's words: Complete this task."].join("\n"));
  const capacity = path.join(temp, "cap.json"); fs.writeFileSync(capacity, JSON.stringify({ v: 1, ts: new Date().toISOString(), onerilen: 8, tavan: 8, neden: "test" }));
  const os_temp = path.join(temp, "os-temp"); fs.mkdirSync(os_temp);
  const env = { AGENTCHEF_TEAM_MODE: "experimental", AGENTCHEF_TEAM_CODEX_COMMAND: wrapper(temp), FAKE_CODEX_SCENARIO: scenario, AGENTCHEF_TEAM_PANE: "off", TEMP: os_temp, TMP: os_temp, TMPDIR: os_temp, AGENTCHEF_TEAM_RESOURCE_FILE: capacity };
  fs.writeFileSync(path.join(temp, "plan.json"), JSON.stringify({ workers: [{ taskId: "TASK-043", role: "docs_author", briefFile: "brief.md", writeScope: ["src/"], checks: ["node --version"] }], ...planExtra }));
  const planned = run(state, "plan", ["--repo", repo, "--plan-file", path.join(temp, "plan.json"), "--run", runId], env);
  assert.equal(planned.status, 0, planned.stderr || planned.stdout);
  return { repo, state, env, planned: planned.json.run, planOut: planned.json };
}
function markIntegrated(state, planned, repo) {
  git(repo, "worktree", "add", "-b", planned.integrationBranch, planned.integrationWorktree);
  fs.writeFileSync(path.join(planned.integrationWorktree, "src.txt"), "integration\n"); git(planned.integrationWorktree, "add", "src.txt"); git(planned.integrationWorktree, "commit", "-m", "integrated");
  const file = path.join(path.dirname(state), "team-runs", `${planned.runId}.json`), record = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.mkdirSync(planned.worktreeRoot, { recursive: true }); fs.writeFileSync(path.join(planned.worktreeRoot, "TASK-043.prompt.md"), "brief");
  record.status = "integrated"; record.workers[0].status = "integrated"; record.workers[0].codexThreadId = "thread-w1";
  record.integration = { commit: git(planned.integrationWorktree, "rev-parse", "HEAD"), merged: ["TASK-043"], conflicts: [], checks: [], ok: true };
  fs.writeFileSync(file, JSON.stringify(record));
}
function leadVerify(state, runId, env) {
  const file = path.join(path.dirname(state), "team-runs", `${runId}.json`), record = JSON.parse(fs.readFileSync(file, "utf8"));
  const review = path.join(path.dirname(state), `${runId}.review.json`);
  fs.writeFileSync(review, JSON.stringify({ engine: "claude", reviewer: "fixture-lead", verdict: "pass", integrationCommit: record.integration.commit, evidence: ["fixture-review.md:1 - checked"] }));
  assert.equal(run(state, "lead-review", ["--run", runId, "--review-file", review], env).status, 0);
  return run(state, "verify", ["--run", runId], env);
}

// A fix round lands a new integration commit; record it as the commit the next verification covers.
function advanceIntegration(state, planned, runId, n) {
  fs.writeFileSync(path.join(planned.integrationWorktree, `fix-${n}.txt`), `fix ${n}\n`); git(planned.integrationWorktree, "add", `fix-${n}.txt`); git(planned.integrationWorktree, "commit", "-m", `fix ${n}`);
  const file = path.join(path.dirname(state), "team-runs", `${runId}.json`), record = JSON.parse(fs.readFileSync(file, "utf8"));
  record.integration.commit = git(planned.integrationWorktree, "rev-parse", "HEAD"); fs.writeFileSync(file, JSON.stringify(record));
}

test("H17 re-verifying an unchanged integration commit, or a partial/blocked verdict, does not consume a fix round (CLI)", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-fixloop-same-")); t.after(() => cleanup(temp));
  const { repo, state, env, planned } = seedIntegratedRun(temp, "verifier-fail", "R-same");
  markIntegrated(state, planned, repo);
  const readRun = () => JSON.parse(fs.readFileSync(path.join(path.dirname(state), "team-runs", "R-same.json"), "utf8"));
  leadVerify(state, "R-same", env); assert.equal(readRun().fixLoop.rounds, 1);
  leadVerify(state, "R-same", env); leadVerify(state, "R-same", env);
  assert.equal(readRun().fixLoop.rounds, 1, "same commit, same round"); assert.equal(readRun().history.filter((e) => e.event === "fix_round_scheduled").length, 1);
  assert.equal(readRun().status, "integrated");
  advanceIntegration(state, planned, "R-same", 1);
  for (const scenario of ["verifier-partial", "verifier-blocked"]) {
    leadVerify(state, "R-same", { ...env, FAKE_CODEX_SCENARIO: scenario });
    assert.equal(readRun().fixLoop.rounds, 1, `${scenario} must not consume a round`);
  }
  leadVerify(state, "R-same", env); assert.equal(readRun().fixLoop.rounds, 2, "a real fail on a new commit does");
});

test("H17 verify failure schedules fix rounds 1-3 and the fourth failure stops the run as failed (CLI)", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-fixloop-")); t.after(() => cleanup(temp));
  const { repo, state, env, planned } = seedIntegratedRun(temp, "verifier-fail", "R-fixloop");
  markIntegrated(state, planned, repo);
  const readRun = () => JSON.parse(fs.readFileSync(path.join(path.dirname(state), "team-runs", "R-fixloop.json"), "utf8"));
  const expected = [["resume", null], ["resume", null], ["new-thread", "high"]];
  expected.forEach(([mode, effort], i) => {
    if (i) advanceIntegration(state, planned, "R-fixloop", i);
    const verified = leadVerify(state, "R-fixloop", env); assert.notEqual(verified.status, 0);
    const record = readRun(); assert.equal(record.status, "integrated");
    assert.equal(record.fixLoop.rounds, i + 1); assert.equal(record.fixLoop.scheduled.mode, mode); assert.equal(record.fixLoop.scheduled.reasoningEffort, effort);
    assert.equal(record.fixLoop.scheduled.resumeThreadId, mode === "resume" ? "thread-w1" : null);
  });
  advanceIntegration(state, planned, "R-fixloop", 3);
  leadVerify(state, "R-fixloop", env);
  const record = readRun(); assert.equal(record.status, "failed"); assert.equal(record.fixLoop.exhausted, true); assert.equal(record.fixLoop.rounds, 3);
  assert.ok(record.history.some((entry) => entry.event === "fix_loop_exhausted"));
  assert.equal(record.history.filter((entry) => entry.event === "fix_round_scheduled").length, 3);
  const ledger = fs.readFileSync(path.join(path.dirname(state), "team-runs", "R-fixloop", "progress.md"), "utf8");
  assert.match(ledger.split("\n")[0], /^Run R-fixloop \| /); assert.match(ledger, /Ruling: .*fix round 1 scheduled \(resume\)/); assert.match(ledger, /fix loop exhausted/);
});

test("H25 plan stores lead-owned contracts and tells the worker; H23 plan writes the ledger identity; H26 plan warns on same-shape tasks (CLI)", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-contracts-")); t.after(() => cleanup(temp));
  const workers = ["TASK-1", "TASK-2", "TASK-3"].map((taskId) => ({ taskId, role: "docs_author", briefFile: "brief.md", writeScope: [`src/${taskId}/`], checks: ["node --version"] }));
  const { state, planned, planOut } = seedIntegratedRun(temp, "ok", "R-contracts", { contracts: ["api/schema.json"], workers });
  assert.deepEqual(planned.contracts, ["api/schema.json"]);
  const ledger = fs.readFileSync(path.join(path.dirname(state), "team-runs", "R-contracts", "progress.md"), "utf8");
  assert.match(ledger.split("\n")[0], /^Run R-contracts \| repo repo \| base main@[0-9a-f]{8}/); assert.match(ledger, /lead-owned contracts: api\/schema\.json/);
  assert.ok(planOut.briefWarnings.some((w) => /TASK-1, TASK-2, TASK-3 have the same shape/.test(w)));
});

test("F09 run metrics compute accept rate, tokens per accepted task and flag thresholds", async () => {
  const { runMetrics, renderRunSummary, PILOT_THRESHOLDS } = await import("../lib/team-runtime.mjs");
  const run = { runId: "r1", status: "done", workers: [
    { taskId: "a", role: "x", status: "integrated", verdict: "pass", usage: { input_tokens: 100000, output_tokens: 20000 }, brief: "b".repeat(400), diff: "d".repeat(4000) },
    { taskId: "b", role: "x", status: "failed", usage: { input_tokens: 50000, output_tokens: 0 }, brief: "b".repeat(400), diff: "" },
  ] };
  const m = runMetrics(run);
  assert.equal(m.accepted, 1); assert.equal(m.acceptRate, 0.5); assert.equal(m.tokensPerAccepted, 170000);
  assert.equal(m.flags.acceptRate, "watch"); assert.equal(m.flags.tokensPerAccepted, "ok"); assert.equal(m.flags.briefDiffRatio, "ok");
  assert.match(renderRunSummary(run), /Pilot metrics \(F09\)/); assert.ok(PILOT_THRESHOLDS.minAcceptRate > 0);
  assert.equal(runMetrics({ workers: [] }).acceptRate, null);
});

test("G04 worker tier picks the model and effort; exact-change briefs default to cheap", async () => {
  const { WORKER_TIERS, resolveWorkerTier, tierModel, reasoningEffortFor } = await import("../lib/team-runtime.mjs");
  assert.equal(resolveWorkerTier(undefined), null);
  assert.equal(resolveWorkerTier(undefined, { briefText: "Exact change: rename foo to bar" }), "cheap");
  assert.equal(resolveWorkerTier("strong"), "strong");
  assert.throws(() => resolveWorkerTier("turbo"), /Unknown worker tier/);
  assert.equal(tierModel("strong"), WORKER_TIERS.strong.model);
  assert.equal(tierModel(null), null);
  assert.equal(reasoningEffortFor({ worker: { tier: "cheap" } }), "low");
  assert.equal(reasoningEffortFor({ worker: { tier: "strong", reasoningEffort: "high" } }), "high");
});

// The scheduled round is executable: fix runs the owning worker on the integration branch and records one commit.
const recordOf = (state, runId) => JSON.parse(fs.readFileSync(path.join(path.dirname(state), "team-runs", `${runId}.json`), "utf8"));
function failedVerification(t, runId) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-fix-")); t.after(() => cleanup(temp));
  const seeded = seedIntegratedRun(temp, "verifier-fail", runId); markIntegrated(seeded.state, seeded.planned, seeded.repo);
  assert.notEqual(leadVerify(seeded.state, runId, seeded.env).status, 0);
  return { ...seeded, cwd: seeded.planned.integrationWorktree, fix: (scenario, extra = {}) => run(seeded.state, "fix", ["--run", runId], { ...seeded.env, ...extra, FAKE_CODEX_SCENARIO: scenario }) };
}

test("fix applies the scheduled round as one commit and reopens the review and verification gates (CLI)", (t) => {
  const { state, env, cwd, fix } = failedVerification(t, "R-fix");
  const before = recordOf(state, "R-fix"), result = fix("ok");
  assert.equal(result.status, 0, result.stderr || result.stdout); assert.deepEqual(result.json.changedPaths, ["src/change.txt"]);
  const after = recordOf(state, "R-fix");
  assert.notEqual(after.integration.commit, before.integration.commit); assert.equal(after.integration.commit, git(cwd, "rev-parse", "HEAD"));
  assert.equal(git(cwd, "rev-list", "--count", `${before.integration.commit}..HEAD`), "1"); assert.equal(git(cwd, "status", "--porcelain"), "");
  assert.equal(after.fixLoop.scheduled, null); assert.equal(after.fixLoop.last.by, "TASK-043"); assert.equal(after.fixLoop.rounds, 1);
  assert.ok(after.history.some((entry) => entry.event === "fix_round_applied"));
  assert.notEqual(run(state, "verify", ["--run", "R-fix"], env).status, 0, "the old lead review does not cover the new commit");
  assert.notEqual(fix("ok").status, 0, "an applied round cannot run twice");
  assert.equal(leadVerify(state, "R-fix", { ...env, FAKE_CODEX_SCENARIO: "verifier-pass" }).status, 0);
});

test("fix folds a worker's own commit into the round commit (CLI)", (t) => {
  const { state, cwd, fix } = failedVerification(t, "R-fix-own"), base = recordOf(state, "R-fix-own").integration.commit;
  const result = fix("commit-dirty"); assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(git(cwd, "rev-list", "--count", `${base}..HEAD`), "1"); assert.match(git(cwd, "log", "-1", "--format=%s"), /^fix\(team-mode\): TASK-043/);
});

test("fix rejects out-of-scope, empty and crashed rounds, restores the branch and stops after two attempts (CLI)", (t) => {
  const { state, cwd, fix } = failedVerification(t, "R-fix-bad"), base = recordOf(state, "R-fix-bad").integration.commit;
  const outside = fix("outside-scope"); assert.equal(outside.status, 4, outside.stderr || outside.stdout); assert.match(outside.json.failure, /outside the plan's write scopes: escape\.txt/);
  assert.equal(git(cwd, "rev-parse", "HEAD"), base); assert.equal(git(cwd, "status", "--porcelain"), ""); assert.equal(fs.existsSync(path.join(cwd, "escape.txt")), false);
  assert.ok(fs.existsSync(path.join(path.dirname(state), "team-runs", "R-fix-bad", "fix-1", "rejected-1.patch")));
  const crashed = fix("crash"); assert.equal(crashed.status, 4); assert.equal(recordOf(state, "R-fix-bad").fixLoop.scheduled.attempts, 2); assert.equal(recordOf(state, "R-fix-bad").fixLoop.scheduled.runnerPid, null);
  const refused = fix("ok"); assert.notEqual(refused.status, 0); assert.match(refused.stderr + refused.stdout, /failed 2 times/);
});

test("fix rejects an added secret without keeping the patch (CLI)", (t) => {
  const { state, cwd, fix } = failedVerification(t, "R-fix-secret");
  const before = git(cwd, "rev-parse", "HEAD"), result = fix("sensitive-output", { FAKE_CODEX_REJECT_TASK: "TASK-043" });
  assert.equal(result.status, 4, result.stderr || result.stdout); assert.equal(result.json.rejectedPatch, false);
  assert.equal(git(cwd, "rev-parse", "HEAD"), before); assert.equal(git(cwd, "status", "--porcelain"), "");
  assert.equal(fs.existsSync(path.join(path.dirname(state), "team-runs", "R-fix-secret", "fix-1", "rejected-1.patch")), false);
});

test("fix refuses a dirty worktree and an empty change (CLI)", (t) => {
  const { state, cwd, fix } = failedVerification(t, "R-fix-none");
  fs.writeFileSync(path.join(cwd, "loose.txt"), "x\n"); const dirty = fix("ok"); assert.notEqual(dirty.status, 0); assert.match(dirty.stderr + dirty.stdout, /uncommitted changes/);
  assert.ok(fs.existsSync(path.join(cwd, "loose.txt")), "a file the engine did not write stays"); fs.rmSync(path.join(cwd, "loose.txt"));
  const empty = fix("read-only"); assert.equal(empty.status, 4); assert.match(empty.json.failure, /changed nothing/);
  assert.equal(recordOf(state, "R-fix-none").integration.ok, true);
});

// A killed engine leaves its process ids in the record; write them the way the start of a round does.
function leaveRunner(state, runId, cwd, runner) {
  const file = path.join(path.dirname(state), "team-runs", `${runId}.json`), record = recordOf(state, runId);
  Object.assign(record.fixLoop.scheduled, { attempts: 1, branch: git(cwd, "branch", "--show-current"), ...runner });
  fs.writeFileSync(file, JSON.stringify(record, null, 2));
}

test("fix sets an interrupted round's leftovers aside and runs the next attempt (CLI)", (t) => {
  const { state, env, cwd, fix } = failedVerification(t, "R-fix-cut"), base = recordOf(state, "R-fix-cut").integration.commit;
  const dead = spawnSync(process.execPath, ["-e", "0"]).pid;
  leaveRunner(state, "R-fix-cut", cwd, { runnerPid: dead, runnerCreatedAt: "2020-01-01T00:00:00.000Z" });
  fs.writeFileSync(path.join(cwd, "half.txt"), "half done\n");
  const recheck = run(state, "integrate", ["--run", "R-fix-cut", "--recheck"], env);
  assert.notEqual(recheck.status, 0); assert.match(recheck.stderr + recheck.stdout, /interrupted fix round/);
  const result = fix("ok"); assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(fs.existsSync(path.join(cwd, "half.txt")), false); assert.equal(git(cwd, "rev-list", "--count", `${base}..HEAD`), "1");
  assert.match(fs.readFileSync(path.join(path.dirname(state), "team-runs", "R-fix-cut", "fix-1", "rejected-1.patch"), "utf8"), /half done/);
  assert.ok(recordOf(state, "R-fix-cut").history.some((entry) => entry.event === "fix_round_interrupted"));
});

test("fix waits for a live runner but not for a process that only reuses its id (CLI)", (t) => {
  const { state, cwd, fix } = failedVerification(t, "R-fix-pid"), createdAt = processCreatedAt(process.pid);
  leaveRunner(state, "R-fix-pid", cwd, { runnerPid: process.pid, runnerCreatedAt: createdAt });
  const waiting = fix("ok"); assert.notEqual(waiting.status, 0); assert.match(waiting.stderr + waiting.stdout, /A fix round is running/);
  if (!createdAt) return;
  leaveRunner(state, "R-fix-pid", cwd, { runnerPid: process.pid, runnerCreatedAt: "2020-01-01T00:00:00.000Z" });
  const reused = fix("ok"); assert.equal(reused.status, 0, reused.stderr || reused.stdout);
});

test("a conductor repair after a failed verification is recorded with integrate --recheck (CLI)", (t) => {
  const { state, env, cwd } = failedVerification(t, "R-fix-lead"), recheck = () => run(state, "integrate", ["--run", "R-fix-lead", "--recheck"], env);
  const unchanged = recheck(); assert.notEqual(unchanged.status, 0); assert.match(unchanged.stderr + unchanged.stdout, /no repair commit/);
  fs.mkdirSync(path.join(cwd, "src"), { recursive: true }); fs.writeFileSync(path.join(cwd, "src", "repair.txt"), "repair\n"); git(cwd, "add", "-A"); git(cwd, "commit", "-m", "repair");
  const result = recheck(); assert.equal(result.status, 0, result.stderr || result.stdout);
  const record = recordOf(state, "R-fix-lead"); assert.equal(record.integration.commit, git(cwd, "rev-parse", "HEAD")); assert.equal(record.fixLoop.scheduled, null); assert.equal(record.fixLoop.last.by, "conductor");
  assert.notEqual(recheck().status, 0, "a passing integration without a scheduled round still cannot be rechecked");
});

test("fixOwner sends the round to the worker whose files the findings name", () => {
  const workers = [{ taskId: "A", sandbox: "workspace-write", changedPaths: ["src/a.mjs"], writeScope: ["src/a.mjs"] }, { taskId: "R", sandbox: "read-only" }, { taskId: "B", sandbox: "workspace-write", changedPaths: [], writeScope: ["lib/"] }];
  assert.equal(fixOwner("src/a.mjs was read\n- [critical] lib\\x.mjs:4 loses data", workers).taskId, "B");
  assert.equal(fixOwner("- [major] src/a.mjs:1 wrong", workers).taskId, "A");
  assert.equal(fixOwner("- [major] mylib/x.mjs wrong", workers).taskId, "A", "a partial path segment is not a match");
  assert.equal(fixOwner("- [critical] lib/x.mjs:4 loses data", workers.map((w) => ({ ...w, status: w.taskId === "B" ? "failed" : "integrated" }))).taskId, "A", "a worker whose change never landed does not own the repair");
  assert.equal(fixOwner("", workers).taskId, "A"); assert.equal(fixOwner("x", [workers[1]]), null);
});
