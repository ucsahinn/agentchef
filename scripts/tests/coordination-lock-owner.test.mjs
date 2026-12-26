import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { acquireCoordinationStateLock } from "../lib/coordination-runtime.mjs";
import { tempDir } from "./fixtures/temp-dir.mjs";

function deadPid() {
  const child = spawnSync(process.execPath, ["-e", "0"]);
  return child.pid;
}

function staleLock(pid, ageMs = 600_000) {
  const dir = tempDir("agentchef-lock-");
  const state = path.join(dir, "board.json");
  const lockPath = `${path.resolve(state)}.coordination.lock`;
  fs.mkdirSync(lockPath);
  fs.writeFileSync(path.join(lockPath, "owner.json"), JSON.stringify({ token: "old", pid, at: new Date(Date.now() - ageMs).toISOString() }));
  return { state, lockPath };
}

test("an expired lock whose owner is still alive is not reclaimed", () => {
  const { state, lockPath } = staleLock(process.pid);
  assert.throws(() => acquireCoordinationStateLock(state, { attempts: 3, waitMs: 5 }), (error) => error.code === "COORDINATION_LOCKED");
  assert.equal(fs.existsSync(lockPath), true);
});

test("a lock hours old is reclaimed only when its PID belongs to a later process", () => {
  const { state } = staleLock(process.pid, 2 * 3_600_000);
  const since = (ageMs) => () => new Date(Date.now() - ageMs).toISOString();
  for (const createdAt of [since(3 * 3_600_000), () => null]) {
    assert.throws(() => acquireCoordinationStateLock(state, { attempts: 2, waitMs: 5, createdAt }), (error) => error.code === "COORDINATION_LOCKED");
  }
  acquireCoordinationStateLock(state, { attempts: 5, waitMs: 5, createdAt: since(3_600_000) }).release();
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
  const dir = tempDir("agentchef-lock-");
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
