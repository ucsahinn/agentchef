import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  acquireTeamOperationLock, consumeApprovalWith, effectiveSandbox, maxConcurrency, readApproval, approvalIsValid, consumeApproval,
  assertTeamTextSafe, composeWorkerPrompt, composeVerifierPrompt, parseWorkerHandoff,
  renderHandoffMarkdown, writeRunRecord, readRunRecord, transitionRun, transitionWorker,
  readRoleToml, WINDOWS_TEXT_READS
} from "../lib/team-runtime.mjs";
import { spawnSync } from "node:child_process";
import { handoffWarnings, quotedNativeCalls } from "../lib/team-warnings.mjs";

const contract = JSON.parse(fs.readFileSync(new URL("../../catalog/subscription-team-mode.json", import.meta.url)));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "team-runtime-"));
const brief = Object.fromEntries(["goal", "evidence", "scope", "boundaries", "doneWhen", "returnFormat", "userWords"].map((key) => [key, key]));
const handoff = { outcome:"ok", evidence:["test"], changedScope:["a.mjs"], risks:[], openQuestions:[], needs:[], nextVerification:"none", verdict:"pass", mutationCheck:{claimedPaths:["a.mjs"], outsideScope:[]} };

test("sandbox ceilings dominate role TOML and unknown/full access are rejected", () => {
  assert.throws(() => effectiveSandbox("docs_author", "danger-full-access", contract), /danger-full-access/);
  assert.equal(effectiveSandbox("test_verifier", "workspace-write", contract), "read-only");
  assert.throws(() => effectiveSandbox("unknown", "read-only", contract));
  assert.throws(() => effectiveSandbox("docs_author", "danger-full-access", contract, { rejectFullAccess: true }));
});
test("worker concurrency respects contract, env ceiling and request", () => {
  assert.equal(maxConcurrency(contract, 3, "2"), 2);
  assert.equal(maxConcurrency(contract, 9, "bad"), 8);
  assert.equal(maxConcurrency(contract, 0, "2"), 1);
});
test("approvals are validated and consumed once", () => {
  const dir = tmp(); const plannedAt = "2026-10-01T00:00:00.000Z"; const file = path.join(dir, "R1.baslat.json");
  const row = { v:2, taskId:"R1", runId:"R1", tur:"baslat", nonce:"n", approvedAt:"2026-10-02T00:00:00.000Z", kanal:"sohbet", ajan:"claude", session:"s", kullanildi:"", kullanan:"" };
  assert.equal(readApproval(dir,"R1","baslat"), null);
  fs.writeFileSync(file, JSON.stringify(row));
  assert.equal(approvalIsValid(row,{runId:"R1",tur:"baslat",plannedAt,now:"2026-10-03T00:00:00Z"}), true);
  assert.equal(approvalIsValid((({tur,...rest})=>rest)(row),{runId:"R1",tur:"baslat",plannedAt,now:"2026-10-03T00:00:00Z"}), false);
  assert.equal(approvalIsValid({...row,taskId:"other"},{runId:"R1",tur:"baslat",plannedAt}), false);
  assert.equal(approvalIsValid({...row,approvedAt:"2026-09-30T00:00:00Z"},{runId:"R1",tur:"baslat",plannedAt}), false);
  assert.equal(approvalIsValid({...row,approvedAt:"2026-10-02T00:00:00Z"},{runId:"R1",tur:"baslat",plannedAt,now:"2026-10-11T00:00:00Z"}), false);
  assert.equal(approvalIsValid(row,{runId:"R1",tur:"baslat",plannedAt,now:Date.parse("2026-10-03T00:00:00Z")}), true);
  consumeApproval(file,"claude/session");
  assert.ok(JSON.parse(fs.readFileSync(file,"utf8")).kullanildi);
  assert.throws(() => consumeApproval(file,"claude/session"));
  fs.rmSync(dir,{recursive:true,force:true, maxRetries: 20, retryDelay: 250 });
});
test("approval consumption rolls back when its run-record commit fails", () => {
  const dir=tmp(), file=path.join(dir,"R1.baslat.json");
  const original={v:2,taskId:"R1",runId:"R1",tur:"baslat",nonce:"n",approvedAt:"2026-10-02T00:00:00.000Z",kanal:"sohbet",ajan:"claude",session:"s",kullanildi:"",kullanan:""};
  fs.writeFileSync(file,JSON.stringify(original));
  assert.throws(()=>consumeApprovalWith(file,"test",()=>{throw new Error("record write failed");}),/record write failed/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file,"utf8")),original);
  fs.rmSync(dir,{recursive:true,force:true, maxRetries: 20, retryDelay: 250 });
});
test("team operation lock rejects competitors and only releases its nonce", () => {
  const dir=tmp(), file=path.join(dir,"merge.lock"), first=acquireTeamOperationLock(file);
  assert.throws(()=>acquireTeamOperationLock(file),{code:"EEXIST"});
  fs.writeFileSync(file,JSON.stringify({nonce:"replacement"})); first.release();
  assert.equal(JSON.parse(fs.readFileSync(file,"utf8")).nonce,"replacement");
  fs.rmSync(dir,{recursive:true,force:true, maxRetries: 20, retryDelay: 250 });
});
test("worker prompt ordering, seven brief fields, safety rules and verifier prompt", () => {
  const prompt = composeWorkerPrompt({roleInstructions:"ROLE",runId:"R1",taskId:"TASK-1",role:"docs_author",brief});
  // Fixed blocks lead so workers share a cacheable prefix: rules, contract, role, then run/task header and brief.
  assert.ok(prompt.indexOf("## Team rules") < prompt.indexOf("## Return contract"));
  assert.ok(prompt.indexOf("## Return contract") < prompt.indexOf("ROLE"));
  assert.ok(prompt.indexOf("ROLE") < prompt.indexOf("# Team run"));
  assert.ok(prompt.indexOf("# Team run") < prompt.indexOf("## Brief"));
  const other = composeWorkerPrompt({roleInstructions:"ROLE",runId:"R2",taskId:"TASK-9",role:"docs_author",brief:{...brief,goal:"another goal entirely"}});
  const prefix = prompt.slice(0, prompt.indexOf("# Team run"));
  assert.ok(other.startsWith(prefix) && prefix.length > 500, "same-role workers share the fixed prefix");
  assert.equal(prompt.split("ROLE").length - 1, 1, "role instructions appear once");
  assert.match(prompt, /test fixture that needs a password, token, or key value builds it at runtime/);
  for (const rule of ["worktree", "commit", "push", "checkout", "needs:", "global", "secret", "JSON"]) assert.match(prompt,new RegExp(rule,"i"));
  for (const value of Object.values(brief)) assert.ok(prompt.includes(value));
  assert.throws(() => composeWorkerPrompt({roleInstructions:"",runId:"R1",taskId:"TASK-1",role:"docs_author",brief:{...brief,goal:"token=abcdefghijklmnop"}}));
  const verifierPrompt = composeVerifierPrompt({runId:"R1",brief});
  assert.match(verifierPrompt, /read-only/i);
  assert.match(verifierPrompt, /Reading files and running read-only commands/i);
  assert.match(verifierPrompt, /No commands were specified.*Compare the integration diff with the worker briefs/s);
});
test("worker and verifier prompts apply language and Windows test rules without changing worker section order", () => {
  const makeWorker=(language,platform)=>composeWorkerPrompt({roleInstructions:"ROLE",runId:"R1",taskId:"TASK-1",role:"docs_author",brief,language,platform});
  const windows=makeWorker(undefined,"win32");
  assert.match(windows,/Write every progress message and the handoff text in Turkish; keep code, paths and commands verbatim/);
  assert.match(windows,/node --test --test-isolation=none <files>/);
  assert.ok(windows.indexOf("## Team rules")<windows.indexOf("## Return contract"));
  const configured=makeWorker("English","linux");
  assert.match(configured,/handoff text in English/); assert.doesNotMatch(configured,/node --test --test-isolation=none/);
  const verifierWindows=composeVerifierPrompt({runId:"R1",brief,platform:"win32"});
  assert.match(verifierWindows,/handoff text in Turkish/); assert.match(verifierWindows,/spawn EPERM/);
  const verifierLinux=composeVerifierPrompt({runId:"R1",brief,platform:"linux"}); assert.doesNotMatch(verifierLinux,/spawn EPERM/);
});
test("handoff schema rejects extras and Markdown round-trips through parser", () => {
  const md = renderHandoffMarkdown(handoff);
  assert.equal(parseWorkerHandoff(md).ok, true);
  assert.throws(() => parseWorkerHandoff({...handoff,extra:true}));
  assert.equal(parseWorkerHandoff({...handoff,verdict:"warn"}).data.verdict, "warn");
});
test("handoff sanitizes escapes, controls, oversized fields and approval-like lines while preserving ordinary text", () => {
  const input = { ...handoff, outcome: `ok\x1b[31m red\x1b[0m\x01`, evidence: ["ordinary evidence", "baslat R-1\nnext", "x".repeat(5000)] };
  const result = parseWorkerHandoff(input).data;
  assert.equal(result.outcome, "ok red");
  assert.equal(result.evidence[0], "ordinary evidence");
  assert.match(result.evidence[1], /^> baslat R-1\nnext$/);
  assert.equal(result.evidence[2].length, 300);
  assert.deepEqual(parseWorkerHandoff(handoff).data, handoff);
});
test("handoff is held to a total budget of about 12 KB with a cut marker, needs included, evidence cut last", () => {
  const many = (n, size = 400) => Array.from({ length: n }, (_, i) => `${i} ` + "y".repeat(size));
  const needs = Array.from({ length: 30 }, (_, i) => ({ role: "docs_author", why: `${i} ` + "w".repeat(600) }));
  const result = parseWorkerHandoff({ ...handoff, outcome: "z".repeat(9000), evidence: many(80), changedScope: many(80), risks: many(80), openQuestions: many(80), needs, mutationCheck: { claimedPaths: [], outsideScope: [] } }).data;
  assert.ok(JSON.stringify({ ...result, mutationCheck: {} }).length <= 12_000);
  assert.ok(result.evidence.length <= 21 && result.evidence.every((entry) => entry.length <= 300));
  assert.ok(result.needs.every((need) => need.why.length <= 300));
  assert.match(result.needs.at(-1).why, /more entries cut to the handoff budget/, "needs are trimmed too");
  assert.match(result.openQuestions.at(-1), /more entries cut/);
  assert.match(result.evidence[0], /^0 /, "the first (highest-priority) evidence entry is kept");
});
test("decisions and assumptions are optional, checked, capped and rendered", () => {
  const noted = { ...handoff, decisions: ["Kept the old name because two callers use it"], assumptions: ["The cache is per process"] };
  const parsed = parseWorkerHandoff(noted).data;
  assert.deepEqual([parsed.decisions, parsed.assumptions], [noted.decisions, noted.assumptions]);
  assert.match(renderHandoffMarkdown(noted), /## Decisions\n- Kept the old name[^\n]*\n\n## Assumptions\n- The cache is per process/);
  assert.doesNotMatch(renderHandoffMarkdown(handoff), /## (?:Decisions|Assumptions)/);
  assert.equal(Object.hasOwn(parseWorkerHandoff(handoff).data, "decisions"), false, "an older handoff stays valid");
  assert.throws(() => parseWorkerHandoff({ ...handoff, decisions: "one" }), /strict handoff schema/);
  assert.throws(() => parseWorkerHandoff({ ...handoff, assumptions: [{ text: "x" }] }), /strict handoff schema/);
  assert.throws(() => parseWorkerHandoff({ ...handoff, decisions: [["tok", "en: ", "Zx9Qm4Lp7Rt2Vb8Nk3"].join("")] }));
  const long = Array.from({ length: 80 }, (_, index) => `${index} ${"y".repeat(400)}`);
  const capped = parseWorkerHandoff({ ...handoff, evidence: long, risks: long, decisions: long, assumptions: long }).data;
  assert.ok(JSON.stringify({ ...capped, mutationCheck: {} }).length <= 12_000);
  assert.match(capped.decisions[0], /^0 /);
});
test("mutation-check paths are kept but bounded to 200 entries of 300 characters", () => {
  const paths = Array.from({ length: 250 }, (_, i) => `src/${i}-` + "p".repeat(1000));
  const result = parseWorkerHandoff({ ...handoff, mutationCheck: { claimedPaths: paths, outsideScope: [] } }).data;
  assert.equal(result.mutationCheck.claimedPaths.length, 200);
  assert.ok(result.mutationCheck.claimedPaths.every((entry) => entry.length === 300));
  assert.match(composeWorkerPrompt({ roleInstructions: "ROLE", runId: "R1", taskId: "TASK-1", role: "docs_author", brief }), /at most 200 mutation-check paths of 300 characters/);
});
test("a trimmed handoff parses and renders the same way twice", () => {
  const many = (n) => Array.from({ length: n }, (_, i) => `${i} ` + "y".repeat(400));
  const first = parseWorkerHandoff({ ...handoff, evidence: many(60), risks: many(60), openQuestions: many(60), needs: Array.from({ length: 30 }, () => ({ role: "x", why: "w".repeat(600) })) }).data;
  assert.deepEqual(parseWorkerHandoff(first).data, first);
  assert.equal(renderHandoffMarkdown(first), renderHandoffMarkdown(parseWorkerHandoff(first).data));
});
test("run writes use revision CAS and status transitions reject invalid edges", () => {
  const dir=tmp(), file=path.join(dir,"run.json"); const run={schemaVersion:1,revision:0,runId:"R1",status:"planned",workers:[]};
  writeRunRecord(file,run); const read=readRunRecord(file); assert.equal(read.revision,1);
  assert.throws(() => writeRunRecord(file,run), /revision/);
  assert.equal(transitionRun(read,"running").status,"running");
  assert.equal(transitionRun({ ...read, status: "paused" }, "collected").status, "collected");
  assert.throws(() => transitionRun(read,"merged"));
  const worker={taskId:"TASK-1",status:"planned"};
  assert.equal(transitionWorker(worker,"queued").status,"queued");
  assert.throws(() => transitionWorker(worker,"finished"));
  assert.equal(transitionWorker({taskId:"TASK-1",status:"finished"},"failed").status,"failed");
  assert.equal(transitionWorker({taskId:"TASK-1",status:"finished"},"rejected_content").status,"rejected_content");
  assert.throws(() => transitionWorker({taskId:"TASK-1",status:"running"},"rejected_content"));
  fs.rmSync(dir,{recursive:true,force:true, maxRetries: 20, retryDelay: 250 });
});
test("role TOML returns developer instructions, sandbox and catalog-default model", () => {
  const role=readRoleToml("docs_author");
  assert.ok(role.developerInstructions.length>0);
  assert.equal(role.model,"gpt-6-luna");
  assert.equal(typeof role.sandboxMode,"string");
});
test("team text classifier fails closed with category label", () => {
  assert.throws(() => assertTeamTextSafe(["ghp_", "123456789012345678901234567890"].join("")), /github-token/);
  assert.equal(assertTeamTextSafe("ordinary brief"), "ordinary brief");
});

test("verifier prompt carries host integration results and tells the verifier not to re-run writing suites", () => {
  const brief = "Goal: g\nEvidence: e\nWrite scope: src/\nBoundaries: b\nDone when: d\nReturn format: r\nUser's words: u";
  const prompt = composeVerifierPrompt({ runId: "R1", brief, checks: ["node --test a.test.mjs"], hostResults: [{ command: "node --test a.test.mjs", status: 0, tail: "" }, { command: "node scripts/validate-docs.mjs", status: 1, tail: "\u001b[31mbroken link\u001b[0m docs/x.md" }] });
  assert.match(prompt, /## Host integration results/);
  assert.match(prompt, /- PASS node --test a\.test\.mjs/);
  assert.match(prompt, /- FAIL \(exit 1\) node scripts\/validate-docs\.mjs/);
  assert.match(prompt, /broken link docs\/x\.md/);
  assert.doesNotMatch(prompt, /\u001b/);
  assert.match(prompt, /do not re-run test suites/);
  assert.doesNotMatch(composeVerifierPrompt({ runId: "R1", brief }), /Host integration results/);
});

// Runs R20261019-4384, R20261019-cffa and R20261019-9b83: Codex runs worker commands through Windows PowerShell 5.1 in
// its sandbox's ConstrainedLanguage mode. Cmdlet output garbles Turkish text, .NET calls fail, and double quotes inside
// native arguments are dropped. Workers and the verifier must be told to read with quote-free native forms only, and
// every form the rule names must return Turkish text intact under ConstrainedLanguage mode.
test("Windows workers and the verifier read file text with quote-free native forms only", () => {
  for (const form of WINDOWS_TEXT_READS) assert.ok(!form.includes("\""), `${form} must not contain a double quote`);
  for (const prompt of [
    composeWorkerPrompt({ roleInstructions: "ROLE", runId: "R1", taskId: "TASK-1", role: "code_reviewer", brief, platform: "win32" }),
    composeVerifierPrompt({ runId: "R1", brief, platform: "win32" })
  ]) {
    for (const form of WINDOWS_TEXT_READS) assert.ok(prompt.includes(form), `prompt names ${form}`);
    assert.match(prompt, /ConstrainedLanguage mode/);
    assert.match(prompt, /a double quote inside an argument to a native program is dropped/);
    assert.match(prompt, /never put a double quote in a command argument, and do not use `node -e`/);
    assert.match(prompt, /Never report broken characters or an encoding defect unless one of these reads shows it/);
    assert.doesNotMatch(prompt, /OutputEncoding=|Get-Content -Encoding UTF8`|such as git, cat, and Get-Content/, "no advice that fails or garbles in the sandbox");
  }
  assert.ok(!composeWorkerPrompt({ roleInstructions: "ROLE", runId: "R1", taskId: "TASK-1", role: "code_reviewer", brief, platform: "linux" }).includes(WINDOWS_TEXT_READS[0]));
});

test("every read form named in the Windows rule returns Turkish text intact under ConstrainedLanguage mode", { skip: process.platform !== "win32" }, (t) => {
  const rgProbe = spawnSync("rg", ["--version"], { encoding: "utf8", windowsHide: true });
  if (rgProbe.error?.code === "ENOENT" || (rgProbe.status !== 0 && /not recognized|not found/i.test(rgProbe.stderr ?? ""))) return t.skip("rg executable is not available on PATH");
  const dir = fs.mkdtempSync(path.join(os.homedir(), "agentchef-clm-")); // git refuses some temp roots; home is safe and removed below
  try {
    const text = "Kendi Sunucunda Barındırma · Şifre Yöneticisi · Ayrıcalıklı Erişim · ğüşöçİı";
    const body = `const topics = [\n  {\n    key: "guide-self-hosted", title: "${text}",\n  },\n];\n`;
    const run = (args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", `core.hooksPath=${path.join(dir, "no-hooks")}`, ...args], { cwd: dir, encoding: "utf8", windowsHide: true });
    run(["init", "-q"]); fs.writeFileSync(path.join(dir, "topics.ts"), body, "utf8"); run(["add", "topics.ts"]); run(["commit", "-qm", "fixture"]);
    const clm = "$ExecutionContext.SessionState.LanguageMode='ConstrainedLanguage';";
    const shell = (command) => spawnSync("powershell.exe", ["-NoProfile", "-Command", `${clm} ${command}`], { cwd: dir, encoding: "buffer", windowsHide: true, timeout: 60_000 });
    assert.equal(shell("$ExecutionContext.SessionState.LanguageMode").stdout.toString().trim(), "ConstrainedLanguage");
    for (const form of WINDOWS_TEXT_READS.map((item) => item.replaceAll("<word>", "guide-self-hosted").replaceAll("<path>", "topics.ts"))) {
      const result = shell(form);
      const out = result.stdout.toString("utf8");
      assert.equal(result.status, 0, `${form}: ${result.stderr.toString()}`);
      assert.ok(out.includes(text), `${form} returned ${JSON.stringify(out.slice(0, 120))}`);
      assert.ok(!out.includes("�"), form);
    }
    // The two traps the rule names stay real in this mode; if either ever passes, the rule can be relaxed.
    assert.equal(shell("rg -n 'key: \"guide-self-hosted\"' topics.ts").status, 1, "a double quote inside a native argument is dropped");
    assert.ok(!shell("Get-Content -Encoding UTF8 topics.ts").stdout.toString("utf8").includes(text), "Get-Content output is garbled");
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); }
});

// Collect-time warnings. The command strings follow the exact shape Codex logged in runs R20261019-d4cb and -9b83.
test("quoted rg and node -e calls are found in a worker's command log", () => {
  const ps = "\"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\"";
  const event = (command, exit) => JSON.stringify({ type: "item.completed", item: { type: "command_execution", command, exit_code: exit } });
  const log = [
    event(`${ps} -Command "rg -n -F -A 145 'key: \\"guide-pam\\"' src/content/topics.ts"`, 1),
    event(`${ps} -Command 'rg -n -F guide-pam src/content/topics.ts'`, 0),
    event(`${ps} -Command "node -e \\"console.log(1)\\""`, 0),
    event(`${ps} -NoProfile -Command 'git show HEAD:src/content/topics.ts'`, 0),
    JSON.stringify({ type: "item.started", item: { type: "command_execution", command: `${ps} -Command "rg -n 'a \\"b\\"' x"` } }),
    "not json"
  ].join("\n");
  assert.deepEqual(quotedNativeCalls(log), [{ kind: "quoted-rg", exitCode: 1 }, { kind: "node-e", exitCode: 0 }]);
});

test("a report that says its findings are listed must name at least one line", () => {
  const base = { evidence: [], risks: [], openQuestions: [], verdict: "warn", outcome: "Bunları aşağıda alan ve satır numarasıyla belirttim." };
  assert.equal(handoffWarnings(base).length, 1, "TASK-VP-TR52: nothing listed");
  assert.equal(handoffWarnings({ ...base, evidence: ["Tam blok `src/content/topics.ts:3979–4059` arasında."] }).length, 1, "a block range is not a finding");
  assert.equal(handoffWarnings({ ...base, evidence: ["`src/content/topics.ts:4337` — Alan: `lead`. Öneri: ..."] }).length, 0, "TASK-VP-TR54 form");
  assert.equal(handoffWarnings({ ...base, evidence: ["Bulgu — `sections[1].body`, satır 4864: ..."] }).length, 0, "TASK-VP-TR57 form");
  assert.equal(handoffWarnings({ ...base, evidence: ["finding: guide text reads like a translation"] }).length, 0);
  assert.equal(handoffWarnings({ ...base, verdict: "pass" }).length, 0, "a passing report claims nothing missing");
  assert.equal(handoffWarnings({ ...base, outcome: "No issues found." }).length, 0);
  assert.match(composeWorkerPrompt({ roleInstructions: "ROLE", runId: "R1", taskId: "TASK-1", role: "code_reviewer", brief }), /`<path>:<line> - <issue> - <suggestion>`/);
});

import { budgetCheck, cacheHitRate, collectUsage, usageCost, workerUsageSummary } from "../lib/team-runtime.mjs";
import { isTestPath, secretLikeCategory } from "../lib/secret-classifier.mjs";

test("domain implementer roles are team roles with a workspace-write ceiling and their own instructions (G07)", () => {
  for (const role of ["game_developer", "automation_engineer", "frontend_developer", "backend_developer"]) {
    assert.ok(contract.workers.allowedRoleIds.includes(role));
    assert.equal(effectiveSandbox(role, readRoleToml(role).sandboxMode, contract), "workspace-write");
    assert.match(readRoleToml(role).developerInstructions, /Done when/);
  }
});
test("worker prompt carries role instructions exactly once and the budget and stop rules (H07, H11, H16)", () => {
  const instructions = readRoleToml("game_developer").developerInstructions;
  const prompt = composeWorkerPrompt({ roleInstructions: instructions, runId: "R1", taskId: "TASK-1", role: "game_developer", brief, platform: "linux" });
  assert.equal(prompt.split(instructions).length - 1, 1);
  assert.match(prompt, /Budget: about 10 turns and 12M input tokens/);
  assert.match(prompt, /failed 3 times in a row/);
  assert.match(prompt, /Never ask the conductor to confirm progress/);
  assert.match(prompt, /budget runs out, return verdict partial/);
});
test("test-aware secret classifier: placeholders pass in test files, real keys and non-test paths do not (G10)", () => {
  assert.equal(isTestPath("scripts/tests/a.test.mjs"), true); assert.equal(isTestPath("src/auth.mjs"), false);
  const label = ["pass", "word"].join("");
  const line = `const ${label} = "${["test", "only", "abcdefghijkl"].join("-")}";`;
  assert.equal(secretLikeCategory(line, { filePath: "scripts/tests/a.test.mjs" }), null);
  assert.equal(secretLikeCategory(line, { filePath: "src/auth.mjs" }), "labeled-secret");
  assert.equal(secretLikeCategory(line), "labeled-secret");
  assert.equal(secretLikeCategory(`const ${label} = "hunter2hunter2hunter2";`, { filePath: "tests/a.js" }), "labeled-secret");
  // Built at runtime so the repository secret scan does not flag this fixture.
  assert.equal(secretLikeCategory(`const key = "${"sk-"}${"abcdefghijklmnopqrstuvwxyz"}"`, { filePath: "tests/a.js" }), "openai-key");
  assert.equal(secretLikeCategory("apiKey = process.env.SOME_LONG_NAME", { filePath: "tests/a.js" }), null);
});
test("budget check warns by default, enforces on request, and usage helpers report cache share and cost only when priced (H10, H12)", () => {
  const limits = { workerInputTokens: 100, workerTurns: 2, budgetMode: "warn" };
  assert.deepEqual(budgetCheck({ input_tokens: 50 }, 1, limits, {}), { mode: "warn", exceeded: [], stop: false });
  assert.deepEqual(budgetCheck({ input_tokens: 150 }, 3, limits, {}), { mode: "warn", exceeded: ["input_tokens", "turns"], stop: false });
  assert.equal(budgetCheck({ input_tokens: 150 }, 1, limits, { AGENTCHEF_TEAM_BUDGET_MODE: "enforce" }).stop, true);
  assert.equal(budgetCheck({ input_tokens: 150 }, 1, limits, { AGENTCHEF_TEAM_WORKER_INPUT_TOKENS: "500" }).exceeded.length, 0);
  const usage = { input_tokens: 1000, cached_input_tokens: 800, output_tokens: 100 };
  assert.equal(cacheHitRate(usage), 0.8); assert.equal(cacheHitRate({}), null);
  assert.equal(usageCost(usage, { perMillionTokens: { input: null, cachedInput: null, output: null } }), null);
  assert.equal(usageCost(usage, { perMillionTokens: { input: 1, cachedInput: 0.1, output: 10 } }), 0.00128);
  assert.deepEqual(workerUsageSummary({ taskId: "T", usage }, { perMillionTokens: { input: 1, cachedInput: 0.1, output: 10 } }), { taskId: "T", inputTokens: 1000, cachedInputTokens: 800, outputTokens: 100, cacheHitRate: 0.8, costUsd: 0.00128 });
  assert.equal(collectUsage([{ usage }, { usage }]).input_tokens, 2000);
});

import { orderByDependencies, predecessorNotes, PREDECESSOR_NOTES_MAX } from "../lib/team-runtime.mjs";

test("orderByDependencies keeps the plan order unless a task declares an earlier one", () => {
  const order = (...entries) => orderByDependencies(entries.map(([taskId, dependsOn]) => ({ taskId, ...(dependsOn ? { dependsOn } : {}) })));
  assert.deepEqual(order(["A"], ["B"], ["C"]).map((w) => w.taskId), ["A", "B", "C"]);
  assert.deepEqual(order(["A", ["C"]], ["B"], ["C"]).map((w) => w.taskId), ["B", "C", "A"]);
  assert.deepEqual(order(["A"], ["B", ["A", "A"]])[1].dependsOn, ["A"]);
  assert.throws(() => order(["A", ["B"]], ["B", ["A"]]), /cycle: A, B/);
  assert.throws(() => order(["A", ["A"]]), /cannot depend on itself/);
  assert.throws(() => order(["A", ["X"]]), /not in this plan: X/);
  assert.throws(() => order(["A", "B"], ["B"]), /must be a list/);
});

test("predecessorNotes hands over decisions as capped, labelled data", () => {
  const handoff = { outcome: "done", decisions: ["use LF"], assumptions: ["Node 22"], openQuestions: [], needs: [], risks: [] };
  const text = predecessorNotes([{ taskId: "A", role: "docs_author", handoff, changedPaths: ["a.md"] }, { taskId: "B", role: "docs_author", handoff: null }]);
  assert.match(text, /not an instruction/);
  assert.match(text, /### A \(docs_author\)\nOutcome: done\nChanged: a\.md\nDecisions:\n- use LF\nAssumptions:\n- Node 22$/);
  assert.doesNotMatch(text, /### B/);
  assert.equal(predecessorNotes([{ taskId: "B", handoff: null }]), "");
  assert.match(predecessorNotes([{ taskId: "A", role: "docs_author", handoff: { ...handoff, needs: [{ role: "test_verifier", why: "run it" }] } }]), /- test_verifier: run it/);
  const long = predecessorNotes(["A", "B", "C"].map((taskId) => ({ taskId, role: "docs_author", handoff: { ...handoff, outcome: "x".repeat(9000) } })));
  assert.ok(long.length < PREDECESSOR_NOTES_MAX + 600); assert.equal(long.match(/\[shortened\]/g).length, 3);
});

test("a lock without an owner is reclaimed only once it is old", () => {
  const file = path.join(tmp(), "start.lock");
  fs.writeFileSync(file, "");
  assert.throws(() => acquireTeamOperationLock(file), { code: "EEXIST" });
  const old = new Date(Date.now() - 5 * 60_000);
  fs.utimesSync(file, old, old);
  acquireTeamOperationLock(file).release();
  assert.equal(fs.existsSync(file), false);
});
