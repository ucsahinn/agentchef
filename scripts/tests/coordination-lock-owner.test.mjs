import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { acquireCoordinationStateLock } from "../lib/coordination-runtime.mjs";

function deadPid() {
  const child = spawnSync(process.execPath, ["-e", "0"]);
  return child.pid;
}

function staleLock(pid) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-lock-"));
  const state = path.join(dir, "board.json");
  const lockPath = `${path.resolve(state)}.coordination.lock`;
  fs.mkdirSync(lockPath);
  fs.writeFileSync(path.join(lockPath, "owner.json"), JSON.stringify({ token: "old", pid, at: new Date(Date.now() - 600_000).toISOString() }));
  return { state, lockPath };
}

test("an expired lock whose owner is still alive is not reclaimed", () => {
  const { state, lockPath } = staleLock(process.pid);
  assert.throws(() => acquireCoordinationStateLock(state, { attempts: 3, waitMs: 5 }), (error) => error.code === "COORDINATION_LOCKED");
  assert.equal(fs.existsSync(lockPath), true);
});

test("an expired lock whose owner is dead is reclaimed", () => {
  const { state } = staleLock(deadPid());
  const held = acquireCoordinationStateLock(state, { attempts: 5, waitMs: 5 });
  held.release();
});

test("an expired lock with no readable pid falls back to age", () => {
  const { state, lockPath } = staleLock(undefined);
  fs.writeFileSync(path.join(lockPath, "owner.json"), JSON.stringify({ token: "old", at: new Date(Date.now() - 600_000).toISOString() }));
  acquireCoordinationStateLock(state, { attempts: 5, waitMs: 5 }).release();
});

test("a transient EPERM while creating the lock directory is retried", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-lock-"));
  const state = path.join(dir, "board.json");
  let calls = 0;
  const mkdir = (target) => {
    calls += 1;
    if (calls < 3) throw Object.assign(new Error("denied"), { code: "EPERM" });
    fs.mkdirSync(target);
  };
  acquireCoordinationStateLock(state, { attempts: 6, waitMs: 5, mkdir }).release();
  assert.equal(calls, 3);
});
