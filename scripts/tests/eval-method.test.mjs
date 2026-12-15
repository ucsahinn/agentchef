import assert from "node:assert/strict";
import test from "node:test";
import { checkPreregistered, evaluatorPromotable, trialMetrics } from "../run-orchestration-evals.mjs";

test("R9: pass@k and pass^k over repeated trials, per prompt variant", () => {
  const trials = [
    { taskId: "a", passed: true }, { taskId: "a", passed: false }, { taskId: "a", passed: true },
    { taskId: "b", passed: true }, { taskId: "b", passed: true }, { taskId: "b", passed: true },
    { taskId: "c", variant: "adversarial", passed: false }, { taskId: "c", variant: "adversarial", passed: false }, { taskId: "c", variant: "adversarial", passed: false }
  ];
  const result = trialMetrics(trials, 3);
  assert.equal(result.passAtK, 2 / 3);
  assert.equal(result.passHatK, 1 / 3);
  assert.ok(result.tasks.some((task) => task.key === "c#adversarial" && task.passAtK === false));
});

test("R9: fewer than k trials is 'not measured', not a failure", () => {
  const result = trialMetrics([{ taskId: "a", passed: true }], 3);
  assert.equal(result.measured, 0);
  assert.equal(result.passAtK, null);
  assert.equal(result.tasks[0].status, "not measured");
});

test("R14: a pre-registered sample refuses widening and reports gaps as not measured", () => {
  const registration = { id: "run-1", registeredAt: "2026-12-15", taskIds: ["a", "b"] };
  assert.throws(() => checkPreregistered(registration, [{ taskId: "a" }, { taskId: "z" }]), /unregistered/);
  assert.deepEqual(checkPreregistered(registration, [{ taskId: "a" }]).notMeasured, ["b"]);
});

test("R14: an evaluator is promotable only after rejecting a known-bad candidate", () => {
  assert.equal(evaluatorPromotable([]), false);
  assert.equal(evaluatorPromotable([{ knownBad: true, verdict: "accept" }]), false);
  assert.equal(evaluatorPromotable([{ knownBad: true, verdict: "reject" }]), true);
});
