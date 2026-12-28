import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveCodexCommand } from "../lib/codex-exec.mjs";
import { dropRules, findProblemRules, isRetiredRule, parsePrefixRules, ruleKey } from "../lib/approval-rules.mjs";

const root = path.resolve(process.cwd());
const rulesPath = path.join(root, "templates", "codex", "rules", "default.rules");

// The shared resolver skips an unrelated npm "codex" shim that `npm run` puts on PATH.
function codexCommand() {
  const resolved = resolveCodexCommand();
  return process.platform === "win32" && resolved === "codex" ? "codex.cmd" : resolved;
}

function runCodex(args) {
  if (process.platform === "win32") {
    return spawnSync("cmd.exe", ["/d", "/s", "/c", codexCommand(), ...args], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true
    });
  }
  return spawnSync(codexCommand(), args, { cwd: root, encoding: "utf8" });
}

function execPolicyDecision(commandTokens) {
  const result = runCodex(["execpolicy", "check", "--rules", rulesPath, ...commandTokens]);
  if (result.error?.code === "ENOENT" || result.status === 9009) return null;
  assert.equal(
    result.status,
    0,
    `execpolicy failed for ${commandTokens.join(" ")}: ${result.stderr || result.stdout}`
  );
  return JSON.parse(result.stdout || "{}").decision || "no-match";
}

test("approval policy prompts before report-identified Git and npm mutations", async (t) => {
  if (!fs.existsSync(rulesPath)) t.skip("approval rules template is unavailable");

  const cases = [
    ["delete a branch", ["git", "branch", "-D", "obsolete"]],
    ["add a remote", ["git", "remote", "add", "backup", "https://example.invalid/repo.git"]],
    ["delete a tag", ["git", "tag", "-d", "v0.0.0"]],
    ["fetch and update remote-tracking state", ["git", "fetch"]],
    ["apply npm audit fixes", ["npm.cmd", "audit", "fix"]],
    ["run a repository-controlled build script", ["npm.cmd", "run", "build"]],
    ["run an arbitrary repository script", ["npm.cmd", "run", "postinstall"]],
    ["run the npm test lifecycle script", ["npm.cmd", "test"]],
    ["taskkill asks", ["taskkill", "/PID", "999999"]],
    ["taskkill.exe asks", ["taskkill.exe", "/PID", "999999"]],
    ["tskill asks", ["tskill", "999999"]],
    ["kill asks", ["kill", "999999"]],
    ["pkill asks", ["pkill", "dummy-process"]],
    ["killall asks", ["killall", "dummy-process"]],
    ["wmic process asks", ["wmic", "process", "where", "ProcessId=999999", "delete"]],
    ["wmic.exe process asks", ["wmic.exe", "process", "where", "ProcessId=999999", "delete"]],
    ["PowerShell taskkill wrapper asks", ["powershell.exe", "-Command", "taskkill", "/PID", "999999"]],
    ["full-path PowerShell taskkill wrapper asks", ["C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", "-Command", "taskkill", "/PID", "999999"]],
    // Prefix rules match argv tokens: a pipeline inside one -Command string (Get-Process x | Stop-Process) is not
    // expressible here; the Claude ask rules and the Beyin kill guard cover that shape.
    ["PowerShell Stop-Process wrapper remains prompted", ["powershell.exe", "-Command", "Stop-Process", "-Id", "999999"]],
    ["does not auto-allow an arbitrary PowerShell directory", ["New-Item", "-ItemType", "Directory", "C:\\unmanaged-target"], "no-match"]
  ];

  const availabilityProbe = execPolicyDecision(["git", "status"]);
  if (availabilityProbe === null) {
    t.skip(`${codexCommand()} is unavailable`);
    return;
  }

  for (const [label, tokens, expected = "prompt"] of cases) {
    await t.test(label, () => {
      assert.equal(execPolicyDecision(tokens), expected, tokens.join(" "));
    });
  }
});

test("approval policy retains narrow read-only Git and npm inspections", async (t) => {
  const cases = [
    [["git", "status", "--short"], "allow"],
    [["git", "branch", "--show-current"], "allow"],
    [["git", "branch", "--list"], "allow"],
    [["git", "remote", "get-url", "origin"], "allow"],
    [["git", "tag", "--list"], "allow"],
    [["git", "rev-parse", "HEAD"], "allow"],
    [["npm.cmd", "ls"], "allow"],
    [["npm.cmd", "outdated"], "allow"]
  ];

  const availabilityProbe = execPolicyDecision(["git", "status"]);
  if (availabilityProbe === null) {
    t.skip(`${codexCommand()} is unavailable`);
    return;
  }

  for (const [tokens, expected] of cases) {
    await t.test(tokens.join(" "), () => {
      assert.equal(execPolicyDecision(tokens), expected, tokens.join(" "));
    });
  }
});

test("approval validator executes the full decision matrix", (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-approval-"));
  const logPath = path.join(tempDir, "execpolicy.log");
  const fakeCodexPath = path.join(tempDir, process.platform === "win32" ? "codex.cmd" : "codex");
  const fakeCodex = process.platform === "win32"
    ? '@echo off\r\necho %*\u003e\u003e"%AGENTCHEF_EXEC_LOG%"\r\necho {"decision":"allow"}\r\n'
    : '#!/bin/sh\nprintf "%s\\n" "$*" \u003e\u003e "$AGENTCHEF_EXEC_LOG"\nprintf \'{"decision":"allow"}\\n\'\n';
  fs.writeFileSync(fakeCodexPath, fakeCodex, "utf8");
  if (process.platform !== "win32") fs.chmodSync(fakeCodexPath, 0o755);
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  // The resolver only trusts shims that point into @openai/codex, so the fake is named explicitly.
  const env = { ...process.env, AGENTCHEF_EXEC_LOG: logPath, AGENTCHEF_TEAM_CODEX_COMMAND: fakeCodexPath };
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === "path") || "PATH";
  env[pathKey] = `${tempDir}${path.delimiter}${env[pathKey] || ""}`;

  const result = spawnSync(process.execPath, ["scripts/validate-approval-harmony.mjs"], {
    cwd: root,
    encoding: "utf8",
    env,
    windowsHide: true
  });
  const executionLog = fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "";

  assert.notEqual(result.status, 0, "the fake allow-only policy must violate prompt expectations");
  assert.match(executionLog, /git branch -D obsolete/, "later Git mutation case was not executed");
  assert.match(executionLog, /npm\.cmd audit fix/, "later npm mutation case was not executed");
});

test("local rules are checked in every form Codex reads, not only one-line calls", () => {
  const text = [
    "# prefix_rule(pattern = [\"gh\"], decision = \"allow\")",
    "prefix_rule(",
    "    pattern = [",
    "        \"npx\",  # any package",
    "    ],",
    "    justification = \"has ) and ] inside\",",
    ")",
    "prefix_rule(decision = 'allow', pattern = ['git', ['branch', 'status']])",
    "prefix_rule(pattern = [\"mytool\"], decision = \"allow\")"
  ].join("\r\n");
  const problems = findProblemRules(text);
  assert.deepEqual(problems.map((rule) => [rule.lineNumber, rule.endLineNumber]), [[2, 7], [8, 8]]);
  assert.match(problems[0].reason, /broad npx/);
  assert.equal(problems[0].decision, "allow", "Codex allows when no decision is given");
  assert.match(problems[1].reason, /mutable Git/);
  assert.deepEqual(findProblemRules(text, { sourceText: text }), [], "rules the source ships are exempt");
  assert.equal(parsePrefixRules(text).at(-1).line, "prefix_rule(pattern = [\"mytool\"], decision = \"allow\")");
});

test("positional and triple-quoted rules are read, and a conflicting rule can be dropped whole", () => {
  const text = [
    "prefix_rule([\"npx\"], \"allow\")",
    "prefix_rule(",
    "    pattern = [\"npx\"],",
    "    justification = \"\"\"one ) \"quoted\"",
    "note\"\"\",",
    ")",
    "prefix_rule(pattern = [\"mytool\"], decision = \"allow\")"
  ].join("\n");
  const problems = findProblemRules(text);
  assert.deepEqual(problems.map((rule) => [rule.lineNumber, rule.endLineNumber]), [[1, 1], [2, 6]]);
  assert.equal(dropRules(text, problems), "prefix_rule(pattern = [\"mytool\"], decision = \"allow\")");
});

test("a retired managed rule is a problem only with the decision AgentChef shipped", () => {
  const retired = ["git diff", "git diff --", "git diff --stat", "git diff --cached", "git log", "git show", "git branch"]
    .map((command) => `prefix_rule(pattern = ${JSON.stringify(command.split(" "))}, decision = "allow")`);
  assert.equal(findProblemRules(retired.join("\n")).length, retired.length);
  const stricter = retired.map((rule) => rule.replace("\"allow\")", "\"forbidden\")"));
  assert.deepEqual(findProblemRules(stricter.join("\n")), []);
  assert.deepEqual(findProblemRules("prefix_rule(pattern = [\"git\", \"diff\", \"--check\"], decision = \"allow\")"), []);
});

test("dropping a rule keeps another rule on the same line", () => {
  const own = "prefix_rule(pattern = [\"mytool\"], decision = \"allow\")";
  const npx = "prefix_rule(pattern = [\"npx\"], decision = \"allow\")";
  for (const text of [`${npx}; ${own}`, `${own}; ${npx}`, `${npx}; ${own};`, `prefix_rule(\n    pattern = [\"npx\"],\n\n); ${own}`]) {
    const next = dropRules(text, findProblemRules(text));
    assert.deepEqual(parsePrefixRules(next).map((rule) => rule.pattern), [["mytool"]], next);
    assert.match(next, /^prefix_rule\(pattern = \["mytool"\], decision = "allow"\);?$/, "no stray separator or indent");
  }
});

test("every rule 1.14.8 shipped is still shipped or listed as retired", (t) => {
  const shown = spawnSync("git", ["show", "v1.14.8:templates/codex/rules/default.rules"], { cwd: root, encoding: "utf8", windowsHide: true });
  if (shown.status !== 0) return t.skip("the v1.14.8 tag is not in this checkout");
  const shipped = new Set(parsePrefixRules(fs.readFileSync(rulesPath, "utf8")).map(ruleKey));
  const lost = parsePrefixRules(shown.stdout).filter((rule) => !shipped.has(ruleKey(rule)) && !isRetiredRule(rule));
  assert.deepEqual(lost.map((rule) => rule.line), [], "add these to templates/codex/retired-rules.json");
});
