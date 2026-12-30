import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { isProcessAlive } from "../lib/codex-exec.mjs";
import { runCheck } from "../lib/check-runner.mjs";

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "team-run-check-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  return dir;
}

test("T7: quotes inside an argument are removed, not passed to the check", (t) => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, "args.cjs"), "console.log(JSON.stringify(process.argv.slice(2)))\n");
  const result = runCheck('node args.cjs --test-name-pattern="lock takeover" "two words" plain', dir, 60_000);
  assert.equal(result.status, 0, result.stderr || result.error);
  assert.deepEqual(JSON.parse(result.stdout), ["--test-name-pattern=lock takeover", "two words", "plain"]);
});

test("a check reports its exit code, its output and a missing program", (t) => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, "fail.cjs"), "console.error('broken'); process.exit(3)\n");
  const result = runCheck("node fail.cjs", dir, 60_000);
  assert.equal(result.status, 3); assert.match(result.stderr, /broken/); assert.equal(result.error, null);
  const missing = runCheck("agentchef-no-such-program", dir, 60_000);
  assert.notEqual(missing.status, 0); assert.match(`${missing.error} ${missing.stderr}`, /agentchef-no-such-program/);
});

test("T8: a check that times out leaves no process behind", async (t) => {
  const dir = temp(t), pidFile = path.join(dir, "pid");
  fs.writeFileSync(path.join(dir, "hang.cjs"), "require('node:fs').writeFileSync('pid', String(process.pid)); setTimeout(() => {}, 60000)\n");
  // As an npm script runs on Windows: a .cmd shim whose node child does the work.
  let command = "node hang.cjs";
  if (process.platform === "win32") { fs.writeFileSync(path.join(dir, "hang.cmd"), `@"${process.execPath}" hang.cjs\r\n`); command = `"${path.join(dir, "hang.cmd")}"`; }
  t.after(() => { try { process.kill(Number(fs.readFileSync(pidFile, "utf8"))); } catch { /* already stopped */ } });
  const started = Date.now();
  const result = runCheck(command, dir, 8_000);
  assert.notEqual(result.status, 0);
  assert.match(String(result.error), /ETIMEDOUT/);
  assert.ok(Date.now() - started < 30_000, "the check must not wait for its children");
  const pid = Number(fs.readFileSync(pidFile, "utf8"));
  for (let i = 0; i < 50 && isProcessAlive(pid); i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(isProcessAlive(pid), false);
});
