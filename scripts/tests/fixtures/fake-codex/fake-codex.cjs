const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const args = process.argv.slice(2);
if (args[0] === "login" && args[1] === "status") process.exit(process.env.FAKE_CODEX_LOGIN === "fail" ? 1 : 0);
if (args[0] === "debug" && args[1] === "models") { console.log(JSON.stringify({ models: (process.env.FAKE_CODEX_MODELS || "gpt-6-luna").split(",").map((slug) => ({ slug })) })); process.exit(0); }
if (args[0] === "exec" && args[1] === "--help") { console.log("--json --output-schema -o resume"); process.exit(0); }
// `exec -p <profile> resume <thread>`: the profile goes before the word resume, as Codex 0.179 requires.
if (args.some((arg) => arg.startsWith("profile="))) process.exit(36);
const resumeAt = args[1] === "-p" ? 3 : 1;
const resumed = args[resumeAt] === "resume";
const threadId = args[resumeAt + 1];
// `exec resume <thread>` takes no -C/-s: the worktree is the spawn cwd and the sandbox a config override.
if (resumed && process.env.FAKE_CODEX_RESUME_LOG) fs.appendFileSync(process.env.FAKE_CODEX_RESUME_LOG, `${process.env.AGENTCHEF_TEAM_TASK} ${threadId}\n`);
const worktree = resumed ? process.cwd() : args[args.indexOf("-C") + 1];
const output = args[args.indexOf("-o") + 1];
const schemaPath = args[args.indexOf("--output-schema") + 1];
const prompt = fs.readFileSync(0, "utf8");
if (process.env.FAKE_CODEX_PROMPT_DIR) fs.writeFileSync(path.join(process.env.FAKE_CODEX_PROMPT_DIR, `${process.env.AGENTCHEF_TEAM_TASK}.txt`), prompt);
if ((!resumed && (!args.includes("-C") || !args.includes("-s"))) || !args.includes("-o") || !args.includes("--output-schema") || (process.env.AGENTCHEF_TEAM_TASK !== "TASK-VERIFIER" && !prompt.includes("Team rules"))) process.exit(31);
if (process.env.AGENTCHEF_TEAM_TASK === "TASK-VERIFIER" && prompt.includes("## Team rules")) process.exit(35);
const scenarioFile = path.join(worktree, ".fake-scenario");
const scenario = JSON.parse(process.env.FAKE_CODEX_SCENARIO_BY_TASK || "{}")[process.env.AGENTCHEF_TEAM_TASK] || process.env.FAKE_CODEX_SCENARIO || (fs.existsSync(scenarioFile) ? fs.readFileSync(scenarioFile, "utf8").trim() : "ok");
if (scenario === "crash") { console.error("simulated crash"); process.exit(9); }
if (scenario === "slow") { setTimeout(() => process.exit(0), 30000); return; }
// The first attempt loses its stream; the retry stays busy.
if (scenario === "transient-slow") {
  const seen = path.join(process.env.FAKE_CODEX_STATE_DIR, "lost");
  if (fs.existsSync(seen)) { setTimeout(() => process.exit(0), 30000); return; }
  fs.writeFileSync(seen, "1"); console.log(JSON.stringify({ type: "thread.started", thread_id: "fake-thread-lost" })); console.log(JSON.stringify({ type: "error", message: "stream disconnected before completion" })); process.exit(1);
}
if (scenario === "usage-limit") { console.log(JSON.stringify({ type: "thread.started", thread_id: "fake-thread-limit" })); console.log(JSON.stringify({ type: "error", message: "weekly limit reached" })); process.exit(1); }
// Fix-up edge cases: fixup-still-secret writes a secret on both turns; fixup-limit hits a usage limit on its first
// resumed turn and fixes on the next resume (FAKE_CODEX_STATE_DIR counts turns; FAKE_CODEX_PROMPT_LOG records whether a
// resumed turn got the delivery-check prompt); fixup-slow sleeps in its resumed turn; noop-pass changes nothing and says so.
if (process.env.FAKE_CODEX_PROMPT_LOG && resumed) fs.appendFileSync(process.env.FAKE_CODEX_PROMPT_LOG, `${/Delivery check before collection/.test(prompt) ? "fixup" : "task"}\n`);
if (["fixup-still-secret", "fixup-limit", "fixup-slow", "noop-pass"].includes(scenario)) {
  const file = path.join(worktree, "src", "change.txt");
  const counter = process.env.FAKE_CODEX_STATE_DIR ? path.join(process.env.FAKE_CODEX_STATE_DIR, "turns") : null;
  const turn = counter ? Number(fs.existsSync(counter) ? fs.readFileSync(counter, "utf8") : 0) + 1 : 1;
  if (counter) fs.writeFileSync(counter, String(turn));
  console.log(JSON.stringify({ type: "thread.started", thread_id: resumed ? threadId : "fake-thread-edge" }));
  if (scenario === "fixup-limit" && resumed && turn === 2) { console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 5, cached_input_tokens: 0, output_tokens: 1 } })); console.log(JSON.stringify({ type: "error", message: "weekly limit reached" })); process.exit(1); }
  if (scenario === "fixup-slow" && resumed) { setTimeout(() => process.exit(0), 30000); return; }
  if (scenario === "fixup-still-secret") { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${["pass", "word"].join("")}: ${"q".repeat(16)}\n`); }
  if (scenario === "fixup-limit" && resumed) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, "fixed after the limit\n"); }
  const none = scenario === "noop-pass";
  const value = { outcome: none ? "nothing needed to change" : "turn", evidence: ["fixture evidence"], changedScope: none ? [] : ["src/change.txt"], risks: [], openQuestions: [], needs: [], nextVerification: "none", verdict: "pass", mutationCheck: { claimedPaths: none ? [] : ["src/change.txt"], outsideScope: [] } };
  fs.writeFileSync(output, JSON.stringify(value));
  console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 11, cached_input_tokens: 3, output_tokens: 7 } }));
  process.exit(0);
}
if (process.env.FAKE_CODEX_ARGS_LOG) fs.appendFileSync(process.env.FAKE_CODEX_ARGS_LOG, `${JSON.stringify({ resumed, model: args[args.indexOf("-m") + 1], effort: args.find((arg) => arg.startsWith("model_reasoning_effort=")) || null })}\n`);
// The first turn leaves a literal secret. fixup-fail: the fix-up turn repairs the file, then fails for good and leaves a
// broken handoff. fixup-transient: the first fix-up attempt loses its stream, the retry repairs the file.
if (scenario === "fixup-fail" || scenario === "fixup-fail-clean" || scenario === "fixup-fail-nohandoff" || scenario === "fixup-transient") {
  const file = path.join(worktree, "src", "change.txt");
  const fail = (message) => { console.log(JSON.stringify({ type: "thread.started", thread_id: threadId })); console.log(JSON.stringify({ type: "error", message })); process.exit(1); };
  if (scenario === "fixup-transient" && resumed) {
    const seen = path.join(process.env.FAKE_CODEX_STATE_DIR, "lost");
    if (!fs.existsSync(seen)) { fs.writeFileSync(seen, "1"); fail("stream disconnected before completion"); }
  }
  // fixup-fail-clean and fixup-fail-nohandoff: the fix-up turn fails without touching the worktree.
  if (scenario === "fixup-fail-clean" && resumed) { fs.writeFileSync(output, "{"); fail("bad request"); }
  if (scenario === "fixup-fail-nohandoff" && resumed) { fs.writeFileSync(output, JSON.stringify({ outcome: "failed turn", evidence: ["fixture evidence"], changedScope: ["src/change.txt"], risks: [], openQuestions: [], needs: [], nextVerification: "none", verdict: "pass", mutationCheck: { claimedPaths: ["src/change.txt"], outsideScope: [] } })); fail("bad request"); }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, resumed ? "worker output after fix-up\n" : `${["pass", "word"].join("")}: ${"x".repeat(16)}\n`);
  if (scenario === "fixup-fail" && resumed) { fs.writeFileSync(output, "{"); fail("bad request"); }
  const value = { outcome: resumed ? "fixed" : "first turn", evidence: ["fixture evidence"], changedScope: ["src/change.txt"], risks: [], openQuestions: [], needs: [], nextVerification: "none", verdict: "pass", mutationCheck: { claimedPaths: ["src/change.txt"], outsideScope: [] } };
  if (scenario !== "fixup-fail-nohandoff") fs.writeFileSync(output, JSON.stringify(value));
  console.log(JSON.stringify({ type: "thread.started", thread_id: resumed ? threadId : "fake-thread-fixup" }));
  console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 11, cached_input_tokens: 3, output_tokens: 7 } }));
  process.exit(0);
}
// The early delivery check resumes the same thread once: the first turn leaves a literal secret (fixup-secret) or no
// change at all (fixup-empty); the resumed turn writes clean content.
if (scenario === "fixup-secret" || scenario === "fixup-empty" || scenario === "always-empty") {
  const file = path.join(worktree, "src", "change.txt");
  if (scenario !== "always-empty" && (resumed || scenario === "fixup-secret")) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, resumed ? "worker output after fix-up\n" : `${["pass", "word"].join("")}: ${"x".repeat(16)}\n`); }
  const value = { outcome: resumed ? "fixed" : "first turn", evidence: ["fixture evidence"], changedScope: ["src/change.txt"], risks: [], openQuestions: [], needs: [], nextVerification: "none", verdict: "pass", mutationCheck: { claimedPaths: ["src/change.txt"], outsideScope: [] } };
  fs.writeFileSync(output, JSON.stringify(value));
  console.log(JSON.stringify({ type: "thread.started", thread_id: resumed ? threadId : "fake-thread-fixup" }));
  console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 11, cached_input_tokens: 3, output_tokens: 7 } }));
  process.exit(0);
}
if (scenario === "ok" || scenario === "commit-dirty" || scenario === "fixture-context" || scenario === "sensitive-output" || scenario === "verifier-pass" || scenario === "verifier-fail" || scenario === "verifier-warn" || scenario === "verifier-blocked" || scenario === "verifier-partial" || scenario === "outside-scope" || scenario === "conflict" || scenario === "read-only" || scenario === "no-handoff" || scenario === "invalid-handoff") {
  const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
  void schema;
  const perTask = process.env.FAKE_CODEX_FILE_BY_TASK ? `src/${process.env.AGENTCHEF_TEAM_TASK}/change.txt` : "src/change.txt";
  const file = scenario === "conflict" ? "src/conflict.txt" : perTask;
  if (scenario !== "read-only" && process.env.AGENTCHEF_TEAM_TASK !== "TASK-VERIFIER") { fs.mkdirSync(path.dirname(path.join(worktree, file)), { recursive: true }); const content = scenario === "fixture-context" ? `${process.env.FAKE_CODEX_CONTEXT_LINE}\nworker updated the fixture neighbor\n` : scenario === "sensitive-output" && process.env.AGENTCHEF_TEAM_TASK === process.env.FAKE_CODEX_REJECT_TASK ? `${["to", "ken"].join("")}=${"x".repeat(16)}\n` : `worker output ${scenario}\n`; fs.writeFileSync(path.join(worktree, file), process.env.FAKE_CODEX_APPEND_TASK ? (fs.existsSync(path.join(worktree, file)) ? fs.readFileSync(path.join(worktree, file), 'utf8') : '') + process.env.AGENTCHEF_TEAM_TASK + '\n' : content); if (scenario === "commit-dirty") { execFileSync("git", ["add", file], { cwd: worktree }); execFileSync("git", ["-c", "user.name=Fake Worker", "-c", "user.email=fake@example.invalid", "commit", "-m", "independent worker commit"], { cwd: worktree }); fs.writeFileSync(path.join(worktree, "src", "dirty.txt"), "dirty worker output\n"); } }
  if (scenario === "outside-scope") fs.writeFileSync(path.join(worktree, "escape.txt"), "outside scope\n");
  const changed = scenario === "read-only" || process.env.AGENTCHEF_TEAM_TASK === "TASK-VERIFIER" ? [] : scenario === "conflict" ? ["src/conflict.txt"] : [perTask];
  const verdict = scenario === "verifier-fail" && process.env.AGENTCHEF_TEAM_TASK === "TASK-VERIFIER" ? "fail" : scenario === "verifier-warn" && process.env.AGENTCHEF_TEAM_TASK === "TASK-VERIFIER" ? "warn" : scenario === "verifier-blocked" && process.env.AGENTCHEF_TEAM_TASK === "TASK-VERIFIER" ? "blocked" : scenario === "verifier-partial" && process.env.AGENTCHEF_TEAM_TASK === "TASK-VERIFIER" ? "partial" : process.env.FAKE_CODEX_VERDICT || "pass";
  const value = { outcome: "fixture complete", evidence: process.env.FAKE_CODEX_EVIDENCE_CHARS ? Array.from({ length: Math.ceil(Number(process.env.FAKE_CODEX_EVIDENCE_CHARS) / 900) }, () => "e".repeat(900)) : ["read-only fixture evidence"], changedScope: changed, risks: ["fixture risk"], openQuestions: [], needs: [], nextVerification: "none", verdict, mutationCheck: { claimedPaths: changed, outsideScope: [] } };
  if (scenario === "invalid-handoff") fs.writeFileSync(output, JSON.stringify({ outcome: "invalid" }));
  else if (scenario !== "no-handoff") fs.writeFileSync(output, JSON.stringify(value));
  console.log(JSON.stringify({ type: "thread.started", thread_id: "fake-thread-1" }));
  console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: JSON.stringify(value) } }));
  console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 11, cached_input_tokens: 3, output_tokens: 7 } }));
  process.exit(0);
}
process.exit(32);
