import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const cli = path.join(root, "scripts", "coordination-board.mjs");
const state = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "receipt-")), "board.json");
const run = (args) => spawnSync(process.execPath, [cli, ...args, "--state", state, "--json"], { cwd: root, encoding: "utf8", env: { ...process.env, AGENTCHEF_BOARD_STATE: "" } });
const ok = (result) => { assert.equal(result.status, 0, result.stderr); return JSON.parse(result.stdout); };
const brief = ["Goal: g", "Evidence: e", "Write scope: none", "Boundaries: b", "Done when: `npm run validate` -> exit 0", "Return format: Outcome, Evidence, Changed scope, Risks, Open questions, Next verification", "User's words: \"x\""].join("\n");
const digest = crypto.createHash("sha256").update(fs.readFileSync(path.join(root, "package.json"))).digest("hex");

function toReview(id, contract) {
  ok(run(["create", "--id", id, "--title", id, "--owner-coordinator", "qa_coordinator", "--owner-agent", "codex", ...(contract ? ["--verifier-command", "npm run validate", "--artifact", "package.json"] : [])]));
  ok(run(["transition", "--task", id, "--status", "todo"]));
  ok(run(["brief", "--task", id, "--brief", brief]));
  ok(run(["transition", "--task", id, "--status", "in_progress"]));
  ok(run(["add-evidence", "--task", id, "--evidence", "Verdict: pass. Mutation check: none - fixture. validate passed"]));
  ok(run(["transition", "--task", id, "--status", "review"]));
  ok(run(["attach-report", "--task", id, "--report-id", `${id}-report.md`]));
}

test("R12: a contract task cannot be marked done by hand", () => {
  ok(run(["init"]));
  toReview("C-1", true);
  const manual = run(["transition", "--task", "C-1", "--status", "done", "--verified-by", "claude"]);
  assert.notEqual(manual.status, 0);
  assert.match(manual.stderr, /contract task/);
});

test("R12: a receipt with a wrong artifact digest is refused; the right one closes the task and is stored", () => {
  const wrong = run(["transition", "--task", "C-1", "--status", "done", "--verified-by", "claude", "--receipt-outcome", "pass", "--receipt-summary", "validate passed", "--receipt-artifact-sha256", "0".repeat(64)]);
  assert.notEqual(wrong.status, 0);
  assert.match(wrong.stderr, /does not match/);
  ok(run(["transition", "--task", "C-1", "--status", "done", "--verified-by", "claude", "--receipt-outcome", "pass", "--receipt-summary", "validate passed", "--receipt-artifact-sha256", digest]));
  const task = ok(run(["show", "--task", "C-1"])).task;
  assert.equal(task.receipt.artifactSha256, digest);
  assert.equal(task.receipt.verifierCommand, "npm run validate");
});

test("R12: ordinary tasks keep the existing done path", () => {
  toReview("T-1", false);
  ok(run(["transition", "--task", "T-1", "--status", "done", "--verified-by", "claude"]));
});
