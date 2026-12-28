import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Regression tests for defects found in the 1.14.8 sweep of the team-run engine. Workers are the fake Codex fixture.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const cli = path.join(root, "scripts", "team-run.mjs");
const boardCli = path.join(root, "scripts", "coordination-board.mjs");
const fakeCodex = path.join(root, "scripts", "tests", "fixtures", "fake-codex", "fake-codex.cjs");
const scale = Number(process.env.AGENTCHEF_TEST_TIMEOUT_SCALE || 1);

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", windowsHide: true, timeout: 30_000 * scale });
  assert.equal(result.status, 0, `git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function fixture(t, { writeScope = ["src/"], config = [], seed } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-sweep-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const repo = path.join(temp, "repo"), state = path.join(temp, "board.json");
  fs.mkdirSync(repo);
  git(repo, "init", "-b", "main");
  git(repo, "config", "user.name", "AgentChef Test");
  git(repo, "config", "user.email", "agentchef-test@example.invalid");
  git(repo, "config", "core.autocrlf", "false");
  fs.writeFileSync(path.join(repo, "README.md"), "base line one\nbase line two\n\n");
  seed?.(repo);
  git(repo, "add", "."); git(repo, "commit", "-m", "base");
  for (const [key, value] of config) git(repo, "config", key, value);
  fs.writeFileSync(path.join(temp, "brief.md"), ["Goal: Complete the fixture task.", "Evidence: Test handoff.", "Write scope: src/", "Boundaries: none.", "Done when: The report is attached.", "Return format: JSON.", "User's words: Complete this task."].join("\n"));
  fs.writeFileSync(path.join(temp, "plan.json"), JSON.stringify({ routingProfiles: [], workers: [{ taskId: "TASK-001", role: "docs_author", briefFile: "brief.md", writeScope, checks: ["node --version"] }] }));
  const wrapper = path.join(temp, process.platform === "win32" ? "fake-codex.cmd" : "fake-codex");
  if (process.platform === "win32") fs.writeFileSync(wrapper, `@echo off\r\n"${process.execPath}" "${fakeCodex}" %*\r\nexit /b %ERRORLEVEL%\r\n`);
  else { fs.writeFileSync(wrapper, `#!/bin/sh\nexec node ${JSON.stringify(fakeCodex)} "$@"\n`); fs.chmodSync(wrapper, 0o755); }
  fs.writeFileSync(path.join(temp, "capacity.json"), JSON.stringify({ v: 1, ts: new Date().toISOString(), onerilen: 4, tavan: 4, neden: "test" }));
  // The engine refuses a worktree root inside the temp folder, so the engine gets its own.
  const own = path.join(temp, "tmp");
  fs.mkdirSync(own);
  const env = { ...process.env, TEMP: own, TMP: own, TMPDIR: own, CODEX_HOME: path.join(temp, "codex-home"), AGENTS_HOME: path.join(temp, "agents-home"), CLAUDE_CONFIG_DIR: path.join(temp, "claude-home"), AGENTCHEF_TEAM_MODE: "experimental", AGENTCHEF_TEAM_CODEX_COMMAND: wrapper, FAKE_CODEX_SCENARIO: "ok", AGENTCHEF_TEAM_PANE: "off", AGENTCHEF_TEAM_RESOURCE_FILE: path.join(temp, "capacity.json") };
  const node = (file, args) => {
    const result = spawnSync(process.execPath, [file, ...args, "--state", state, "--json"], { env, encoding: "utf8", windowsHide: true, timeout: 90_000 * scale });
    let json;
    try { json = JSON.parse(result.stdout); } catch { /* reported by the assertion message */ }
    return { status: result.status, json, text: `${result.stdout}${result.stderr}` };
  };
  const run = (command, ...args) => node(cli, [command, ...args]);
  assert.equal(node(boardCli, ["init"]).status, 0);
  const runFile = path.join(temp, "team-runs", "run-001.json");
  const read = () => JSON.parse(fs.readFileSync(runFile, "utf8"));
  const patchRun = (change) => { const record = read(); change(record); fs.writeFileSync(runFile, JSON.stringify(record)); };
  const plan = (...args) => run("plan", "--repo", repo, "--plan-file", path.join(temp, "plan.json"), "--run", "run-001", ...args);
  async function start() {
    const planned = plan();
    assert.equal(planned.status, 0, planned.text);
    fs.mkdirSync(path.join(temp, "approvals"), { recursive: true });
    fs.writeFileSync(path.join(temp, "approvals", "run-001.baslat.json"), JSON.stringify({ v: 2, taskId: "run-001", runId: "run-001", tur: "baslat", nonce: "n", approvedAt: new Date().toISOString(), kanal: "sohbet", ajan: "claude", session: "t", kullanildi: "", kullanan: "" }));
    const started = run("start", "--run", "run-001");
    assert.equal(started.status, 0, started.text);
    const deadline = Date.now() + 45_000 * scale;
    while (Date.now() < deadline) {
      const record = read();
      if (record.workers.every((worker) => ["finished", "failed", "paused_limit", "timed_out", "aborted"].includes(worker.status))) return record.workers[0].worktree;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("the fake worker did not finish");
  }
  const collect = () => run("collect", "--run", "run-001");
  const integrate = (...args) => run("integrate", "--run", "run-001", ...args);
  const integration = () => read().integrationWorktree || path.join(read().worktreeRoot, "_integration");
  return { temp, repo, run, read, patchRun, plan, start, collect, integrate, integration, runFile };
}

test("a rename out of the write scope is a scope violation", async (t) => {
  const f = fixture(t);
  const worktree = await f.start();
  git(worktree, "mv", "README.md", "src/README.md");
  f.collect();
  assert.equal(f.read().workers[0].status, "scope_violation");
});

test("diff.noprefix does not move delivered files", async (t) => {
  const f = fixture(t, { config: [["diff.noprefix", "true"]] });
  await f.start();
  assert.equal(f.collect().status, 0);
  const result = f.integrate();
  assert.equal(result.status, 0, result.text);
  assert.deepEqual(git(f.integration(), "ls-files").split("\n").sort(), ["README.md", "src/change.txt"]);
});

test("a src/** write scope means the src folder, and other globs are refused at plan", async (t) => {
  const refused = fixture(t, { writeScope: ["src/*.txt"] }).plan();
  assert.notEqual(refused.status, 0);
  assert.match(refused.text, /Invalid repository-relative write scope/);
  const f = fixture(t, { writeScope: ["src/**"] });
  await f.start();
  const collected = f.collect();
  assert.equal(collected.status, 0, collected.text);
  assert.equal(f.read().workers[0].status, "collected");
});

test("npm resolves as a check and long output keeps its end", async (t) => {
  const f = fixture(t, { seed: (repo) => fs.writeFileSync(path.join(repo, "long.cjs"), "process.stdout.write('x'.repeat(20000) + 'THE-END');\n") });
  await f.start();
  assert.equal(f.collect().status, 0);
  const result = f.integrate("--check", "npm --version", "--check", "node long.cjs");
  assert.equal(result.status, 0, result.text);
  assert.match(result.json.checks[1].stdout, /THE-END$/);
});

test("a percent sign handed to a cmd shim fails the check without reaching cmd.exe", { skip: process.platform !== "win32" }, async (t) => {
  const f = fixture(t);
  await f.start();
  assert.equal(f.collect().status, 0);
  const result = f.integrate("--check", "npm view %PATH%");
  assert.equal(result.status, 4, result.text);
  assert.match(result.json.checks[0].error, /Refusing to pass/);
});

test("integrate can be run again after a conflict without applying a patch twice", async (t) => {
  const f = fixture(t);
  await f.start();
  assert.equal(f.collect().status, 0);
  const integration = f.integration();
  fs.mkdirSync(path.join(integration, "src"), { recursive: true });
  fs.writeFileSync(path.join(integration, "src", "change.txt"), "conflicting\n");
  git(integration, "add", "."); git(integration, "commit", "-m", "conflict");
  assert.equal(f.integrate().status, 4);
  assert.match(f.read().workers[0].failure, /integration failed/);
  git(integration, "revert", "--no-edit", "HEAD");
  // The lead applies the delivery by hand; the retry must notice and leave it alone.
  git(integration, "apply", "--index", "--whitespace=nowarn", f.read().workers[0].patchFile);
  git(integration, "commit", "-m", "by hand");
  const byHand = git(integration, "rev-parse", "HEAD");
  const retried = f.integrate();
  assert.equal(retried.status, 0, retried.text);
  assert.equal(f.read().workers[0].status, "integrated");
  assert.equal(git(integration, "rev-parse", "HEAD"), byHand);
});

test("apply.whitespace=error does not strand a delivery with trailing blanks", async (t) => {
  const f = fixture(t, { config: [["apply.whitespace", "error"]] });
  const worktree = await f.start();
  fs.writeFileSync(path.join(worktree, "src", "trailing.txt"), "value   \n\n");
  assert.equal(f.collect().status, 0);
  const result = f.integrate();
  assert.equal(result.status, 0, result.text);
});

test("an added line that starts with two plus signs is still scanned for secrets", async (t) => {
  const f = fixture(t);
  const worktree = await f.start();
  fs.writeFileSync(path.join(worktree, "src", "change.txt"), `++ ${["pass", "word"].join("")}: ${"q".repeat(16)}\n`);
  f.collect();
  assert.equal(f.read().workers[0].status, "rejected_content");
});

test("status does not report a predecessor's inherited files as outside the scope", async (t) => {
  const f = fixture(t);
  const worktree = await f.start();
  fs.mkdirSync(path.join(worktree, "docs"));
  fs.writeFileSync(path.join(worktree, "docs", "inherited.md"), "from the predecessor\n");
  git(worktree, "add", "docs/inherited.md");
  const inherited = git(worktree, "write-tree");
  f.patchRun((record) => { record.workers[0].deliveryBase = inherited; });
  const result = f.run("status", "--run", "run-001");
  assert.equal(result.status, 0, result.text);
  assert.doesNotMatch(result.text, /inherited\.md/);
});

test("aborting a merged run fails and changes nothing", async (t) => {
  const f = fixture(t);
  await f.start();
  f.patchRun((record) => { record.status = "merged"; });
  const before = fs.readFileSync(f.runFile, "utf8");
  const result = f.run("abort", "--run", "run-001", "--reason", "test");
  assert.notEqual(result.status, 0);
  assert.match(result.text, /already merged/);
  assert.equal(fs.readFileSync(f.runFile, "utf8"), before);
});

async function interruptedFix(t, prepare) {
  const f = fixture(t);
  await f.start();
  assert.equal(f.collect().status, 0);
  assert.equal(f.integrate().status, 0);
  const integration = f.integration();
  const head = git(integration, "rev-parse", "HEAD");
  fs.writeFileSync(path.join(integration, "README.md"), "changed by the fix round\nbase line two\n\n");
  prepare(integration);
  f.patchRun((record) => { record.integration.commit = head; record.fixLoop = { scheduled: { round: 1, taskId: "TASK-001", runnerPid: 999_999_999, attempts: 99, branch: git(integration, "rev-parse", "--abbrev-ref", "HEAD") } }; });
  const result = f.run("fix", "--run", "run-001");
  return { f, integration, head, result, patch: path.join(f.temp, "team-runs", "run-001", "fix-1", "rejected-99.patch") };
}

test("the set-aside patch of an interrupted fix restores text and binary changes", async (t) => {
  const bytes = Buffer.from([0, 1, 2, 3, 0]);
  const { integration, patch } = await interruptedFix(t, (cwd) => fs.writeFileSync(path.join(cwd, "data.bin"), bytes));
  assert.equal(git(integration, "status", "--porcelain"), "");
  git(integration, "apply", "--index", "--whitespace=nowarn", patch);
  assert.deepEqual(fs.readFileSync(path.join(integration, "data.bin")), bytes);
  assert.equal(fs.readFileSync(path.join(integration, "README.md"), "utf8"), "changed by the fix round\nbase line two\n\n");
});

test("a set-aside patch that cannot reproduce the change blocks the reset", async (t) => {
  const { integration, result } = await interruptedFix(t, (cwd) => {
    const nested = path.join(cwd, "nested");
    fs.mkdirSync(nested);
    git(nested, "init", "-b", "main");
    git(nested, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "--allow-empty", "-m", "nested");
    // This setting hides the new gitlink from diff, so the saved patch would silently miss it.
    git(cwd, "config", "diff.ignoreSubmodules", "all");
  });
  assert.notEqual(result.status, 0);
  assert.match(result.text, /nothing was reset/);
  assert.equal(fs.readFileSync(path.join(integration, "README.md"), "utf8"), "changed by the fix round\nbase line two\n\n");
});

test("a snapshot takes an env template but still refuses a real env file and a template holding a secret", (t) => {
  const template = fixture(t);
  fs.writeFileSync(path.join(template.repo, ".env.example"), "API_URL=\n");
  const accepted = template.plan("--snapshot");
  assert.equal(accepted.status, 0, accepted.text);

  const real = fixture(t);
  fs.writeFileSync(path.join(real.repo, ".env.local"), "API_URL=\n");
  assert.match(real.plan("--snapshot").text, /Snapshot refused/);

  const leaking = fixture(t);
  fs.writeFileSync(path.join(leaking.repo, ".env.sample"), `${["PASS", "WORD"].join("")}=${"q".repeat(16)}\n`);
  assert.match(leaking.plan("--snapshot").text, /Snapshot refused/);
});

// Secret-shaped values are built at runtime so this file holds no literal one.
const fakeKey = () => `${["s", "k-"].join("")}${"a1".repeat(16)}`;
const utf16 = (text, order = "le") => {
  const bytes = Buffer.from(`\uFEFF${text}\n`, "utf16le");
  return order === "le" ? bytes : bytes.swap16();
};

test("a secret in a file Git treats as binary is rejected at collect", async (t) => {
  const cases = [
    ["UTF-16LE", "src/notes.txt", utf16(`key ${fakeKey()}`)],
    ["UTF-16BE", "src/notes.txt", utf16(`key ${fakeKey()}`, "be")],
    ["-diff attribute", "src/data.dat", Buffer.from(`key ${fakeKey()}\n`)],
  ];
  for (const [label, name, bytes] of cases) {
    const f = fixture(t, { seed: (repo) => fs.writeFileSync(path.join(repo, ".gitattributes"), "*.dat -diff\n") });
    const worktree = await f.start();
    fs.writeFileSync(path.join(worktree, ...name.split("/")), bytes);
    f.collect();
    const worker = f.read().workers[0];
    assert.equal(worker.status, "rejected_content", label);
    assert.match(worker.failure, new RegExp(`${name.replace(".", "\\.")}:1 contains a openai-key`), label);
  }
});

test("clean binary and UTF-16 files are still delivered", async (t) => {
  const f = fixture(t);
  const worktree = await f.start();
  fs.writeFileSync(path.join(worktree, "src", "image.bin"), Buffer.from([0, 1, 2, 250, 0, 255]));
  fs.writeFileSync(path.join(worktree, "src", "notes.txt"), utf16("plain notes"));
  const collected = f.collect();
  assert.equal(collected.status, 0, collected.text);
  const result = f.integrate();
  assert.equal(result.status, 0, result.text);
});

test("a binary file too large to scan is rejected", async (t) => {
  const f = fixture(t);
  const worktree = await f.start();
  fs.writeFileSync(path.join(worktree, "src", "huge.bin"), Buffer.alloc(16 * 1024 * 1024 + 1));
  f.collect();
  const worker = f.read().workers[0];
  assert.equal(worker.status, "rejected_content");
  assert.match(worker.failure, /huge\.bin:1 contains a binary blob too large to scan/);
});

async function integrated(t) {
  const f = fixture(t);
  await f.start();
  assert.equal(f.collect().status, 0);
  assert.equal(f.integrate().status, 0);
  const integration = f.integration();
  return { f, integration, head: git(integration, "rev-parse", "HEAD") };
}

test("a recheck refuses a UTF-16 secret in a repair commit", async (t) => {
  const { f, integration } = await integrated(t);
  fs.writeFileSync(path.join(integration, "src", "notes.txt"), utf16(`key ${fakeKey()}`));
  git(integration, "add", "."); git(integration, "commit", "-m", "repair");
  // Only a failed integration can be rechecked.
  f.patchRun((record) => { record.integration.ok = false; });
  const result = f.integrate("--recheck");
  assert.notEqual(result.status, 0, result.text);
  assert.match(result.text, /was rejected/);
});

// Runs a scheduled fix round with a Codex stand-in that writes one file into the integration worktree and exits.
async function fixRound(t, bytes, exitCode) {
  const { f, integration, head } = await integrated(t);
  const script = path.join(f.temp, "writing-codex.cjs");
  fs.writeFileSync(script, [
    'const fs = require("node:fs"), args = process.argv.slice(2);',
    `if (!args.includes("-o")) require(${JSON.stringify(fakeCodex)});`,
    "else {",
    `  fs.writeFileSync("src/fixed.txt", Buffer.from(${JSON.stringify(bytes.toString("base64"))}, "base64"));`,
    '  fs.writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify({ outcome: "fixed", evidence: ["e"], changedScope: ["src/fixed.txt"], risks: [], openQuestions: [], needs: [], nextVerification: "none", verdict: "pass", mutationCheck: { claimedPaths: ["src/fixed.txt"], outsideScope: [] } }));',
    `  process.exitCode = ${exitCode};`,
    "}",
  ].join("\n"));
  const wrapper = path.join(f.temp, process.platform === "win32" ? "fake-codex.cmd" : "fake-codex");
  fs.writeFileSync(wrapper, fs.readFileSync(wrapper, "utf8").replace(fakeCodex, script));
  f.patchRun((record) => { record.integration.commit = head; record.fixLoop = { scheduled: { round: 1, taskId: "TASK-001", attempts: 0 } }; });
  const result = f.run("fix", "--run", "run-001");
  return { integration, head, result, patch: path.join(f.temp, "team-runs", "run-001", "fix-1", "rejected-1.patch") };
}

test("a fix round cannot commit a UTF-16 secret", async (t) => {
  const { integration, head, result, patch } = await fixRound(t, utf16(`key ${fakeKey()}`), 0);
  assert.equal(result.status, 4, result.text);
  assert.match(result.json.failure, /src\/fixed\.txt:1 contains a openai-key/);
  assert.equal(git(integration, "rev-parse", "HEAD"), head);
  assert.equal(fs.existsSync(patch), false);
});

test("a failed fix round does not keep a UTF-16 secret in its set-aside patch", async (t) => {
  const { integration, result, patch } = await fixRound(t, utf16(`key ${fakeKey()}`), 1);
  assert.equal(result.status, 4, result.text);
  assert.equal(result.json.rejectedPatch, false);
  assert.equal(fs.existsSync(patch), false);
  assert.equal(git(integration, "status", "--porcelain"), "");
});

test("an interrupted fix that looks like it holds a secret is left in place, not reset", async (t) => {
  const cases = [["text", Buffer.from(`${["pass", "word"].join("")}: ${"q".repeat(16)}\n`)], ["UTF-16", utf16(`key ${fakeKey()}`)]];
  for (const [label, bytes] of cases) {
    const { integration, head, result, patch } = await interruptedFix(t, (cwd) => fs.writeFileSync(path.join(cwd, "half.txt"), bytes));
    assert.notEqual(result.status, 0, label);
    assert.match(result.text, /half\.txt:1.*nothing was reset.*_integration/, label);
    assert.deepEqual(fs.readFileSync(path.join(integration, "half.txt")), bytes, label);
    assert.match(fs.readFileSync(path.join(integration, "README.md"), "utf8"), /changed by the fix round/, label);
    assert.equal(git(integration, "rev-parse", "HEAD"), head, label);
    assert.equal(fs.existsSync(patch), false, label);
  }
});
