import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const source = fs.readFileSync(path.join(root, "scripts", "chef-cli.mjs"), "utf8");

test("update treats an equal-semver fetched commit as a source update", () => {
  assert.match(source, /const candidateIsCurrent = candidate\.value === beforeHead\.value;/);
  assert.match(source, /if \(versionOrder === 0 && candidateIsCurrent\) \{/);
  assert.match(source, /versionOrder === 0\s*\? `New source revision found for v\$\{remoteVersion\.value\}`/);
});

test("source update validates the fetched tree before merging and revalidates after", () => {
  const candidateValidation = source.indexOf("const candidateValidation = runFetchedUpdateValidation(candidate.value");
  const merge = source.indexOf('runLoggedCommand("update-merge"');
  const validation = source.indexOf("const validation = runUpdateValidation", merge);

  assert.ok(candidateValidation >= 0, "fetched candidate validation must be present");
  assert.ok(merge > candidateValidation, "merge must follow fetched candidate validation");
  assert.ok(validation > merge, "updated checkout must be revalidated after merge");
});

test("source advance records a durable recovery receipt before managed refresh can fail", () => {
  const merge = source.indexOf('runLoggedCommand("update-merge"');
  const receipt = source.indexOf("const recoveryReceipt = prepareUpdateRecoveryReceipt", 0);
  const sourceAdvanced = source.indexOf('advanceUpdateRecoveryReceipt(recoveryReceipt, "source-advanced"', merge);
  const refreshStarted = source.indexOf('advanceUpdateRecoveryReceipt(recoveryReceipt, "managed-refresh-started"', sourceAdvanced);
  const verified = source.indexOf('advanceUpdateRecoveryReceipt(recoveryReceipt, "verified"', refreshStarted);

  assert.ok(receipt >= 0 && receipt < merge, "the candidate transition must be prepared before the fast-forward");
  assert.ok(sourceAdvanced > merge, "the receipt must record source advancement immediately after the fast-forward");
  assert.ok(refreshStarted > sourceAdvanced, "managed refresh may begin only after source advancement is durable");
  assert.ok(verified > refreshStarted, "only a completed runtime verification may mark the receipt verified");
  assert.match(source, /function atomicWriteUpdateRecoveryReceipt\([\s\S]*?fs\.fsyncSync\(descriptor\)/);
  assert.match(source, /recoveryCommand: "npm run chef -- --update --apply"/);
  assert.match(source, /if \(!preview\.ok\) return recordUpdateRecoveryFailure\(recoveryReceipt, preview, "updated-tree preview"\)/);
  assert.match(source, /if \(!validation\.ok\) return recordUpdateRecoveryFailure\(recoveryReceipt, validation, "updated-tree validation"\)/);
  assert.match(source, /recordUpdateRecoveryFailure\(recoveryReceipt, completed, "managed refresh or runtime verification"\)/);
  assert.match(source, /const resumableReceipt = findRecoverableUpdateReceipt\(beforeHead\.value, beforeVersion, dirty\)/);
});

test("update apply refuses a checkout that is not on main before contacting the remote", () => {
  const guard = source.indexOf('if (branchName !== "main") {');
  const fetch = source.indexOf('runLoggedCommand("update-fetch"');
  const merge = source.indexOf('runLoggedCommand("update-merge"');
  assert.ok(guard >= 0, "the branch guard must be present");
  assert.ok(guard < fetch && fetch < merge, "the guard must run before the fetch and the fast-forward");
  assert.match(source, /spawnSync\("git", \["branch", "--show-current"\]/);
});

// chef-cli runs its menu on import, so the post-installer step is evaluated on
// its own with stand-ins for the processes it starts.
function completeApplied(refresh, { applied = { ok: true, status: 0 }, context = { kind: "update", target: "both" } } = {}) {
  const start = source.includes("const INSTALLER_ATTENTION_EXIT")
    ? source.indexOf("const INSTALLER_ATTENTION_EXIT")
    : source.indexOf("function completeAppliedAction(");
  const code = source.slice(start, source.indexOf("function detectHarnessCli("));
  const steps = [];
  const sandbox = {
    options: { json: true, details: false },
    runNode(action, script, args) {
      steps.push([script, ...args].join(" "));
      return refresh;
    },
    runPostApplyVerification() {
      steps.push("verify");
      return { ok: true };
    },
    buildOperationResult: () => ({}),
    printOperationReceipt: () => {}
  };
  const result = vm.runInNewContext(`${code}\ncompleteAppliedAction(applied, false, context);`, { ...sandbox, applied, context });
  return { result: JSON.parse(JSON.stringify(result)), steps };
}

const report = (value) => ({ ok: true, status: 0, stdout: JSON.stringify(value) });
const retry = "scripts/refresh-installed-plugin.mjs --apply --json";

test("update retries the plugin refresh after the installer and before verification", () => {
  const { result, steps } = completeApplied(report({ status: "refreshed" }));
  assert.deepEqual(steps, [retry, "verify"]);
  assert.equal(result.ok, true);
  assert.equal(result.operation.pluginRefresh, undefined);
});

test("a plugin that still cannot be refreshed is named with the command to run", () => {
  const unavailable = completeApplied(report({ status: "unavailable", warning: "plugin list timed out" })).result;
  assert.deepEqual(unavailable.operation.pluginRefresh, { cause: "plugin list timed out", command: "node scripts/refresh-installed-plugin.mjs --apply" });
  assert.equal(unavailable.applied, true);
  assert.equal(unavailable.ok, false, "an old plugin that may still be active is not a verified update");
  const failed = completeApplied({ ok: false, status: 1, output: "AgentChef plugin refresh error: add failed\n" });
  assert.equal(failed.result.operation.pluginRefresh.cause, "AgentChef plugin refresh error: add failed");
  assert.deepEqual(failed.steps, [retry, "verify"]);
});

test("a missing Codex CLI stays quiet and flows without a Codex install are not refreshed", () => {
  assert.equal(completeApplied(report({ status: "unavailable", reason: "cli-missing" })).result.operation.pluginRefresh, undefined);
  assert.deepEqual(completeApplied(null, { context: { kind: "update", target: "claude" } }).steps, ["verify"]);
  assert.deepEqual(completeApplied(null, { context: { kind: "migrate-identity" } }).steps, ["verify"]);
});

test("an installer that kept the install but could not register the Claude plugin ends as attention", () => {
  const { result, steps } = completeApplied(report({ status: "current" }), { applied: { ok: false, status: 3 } });
  assert.deepEqual(steps, [retry, "verify"]);
  assert.equal(result.ok, false);
  assert.equal(result.applied, true);
  assert.equal(result.operation.claudePluginRegistration, "attention");
});

test("the installers get 900 seconds, and under chef they leave the plugin refresh to chef", () => {
  const limits = [];
  const code = source.slice(source.indexOf("function runPowerShell("), source.indexOf("function isMenuInteraction("));
  vm.runInNewContext(`${code}\nrunPowerShell("a", "install.ps1"); runBash("b", "install.sh");`, {
    runLoggedCommand: (action, command, args, extra) => limits.push(extra.timeout)
  });
  assert.deepEqual(limits, [900000, 900000]);

  const applies = source.split("\n").filter((line) => /run(PowerShell|Bash)\("(update-install|install|reset-apply)"/.test(line));
  assert.equal(applies.length, 8);
  for (const line of applies) assert.match(line, /env: installerRefreshEnv\(/);

  const start = source.indexOf("function installerRefreshEnv(");
  const env = vm.runInNewContext(`${source.slice(start, source.indexOf("\n}\n", start) + 2)}\n[installerRefreshEnv(undefined), installerRefreshEnv("both"), installerRefreshEnv("claude")];`);
  assert.deepEqual(JSON.parse(JSON.stringify(env)), [
    { AGENTCHEF_PLUGIN_REFRESH_DEFERRED: "1" },
    { AGENTCHEF_PLUGIN_REFRESH_DEFERRED: "1" },
    {}
  ]);
  // chef's own refresh must run even when the caller's shell carries the variable.
  assert.match(source, /runNode\("post-apply-plugin-refresh"[^\n]*env: \{ AGENTCHEF_PLUGIN_REFRESH_DEFERRED: "0" \}/);
});
