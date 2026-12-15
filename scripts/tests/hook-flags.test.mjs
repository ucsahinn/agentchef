import assert from "node:assert/strict";
import test from "node:test";
import { HOOK_IDS, hookEnabled, hookProfile } from "../../plugins/agentchef/scripts/hook-flags.mjs";

test("R6: standard is the default and enables every hook", () => {
  assert.equal(hookProfile({}), "standard");
  for (const id of HOOK_IDS) assert.equal(hookEnabled(id, {}), true, id);
});

test("R6: minimal keeps only the safety guards", () => {
  const env = { AGENTCHEF_HOOK_PROFILE: "minimal" };
  assert.equal(hookEnabled("agent-spawn-guard", env), true);
  assert.equal(hookEnabled("git-bypass-guard", env), true);
  for (const id of ["routing-hint", "intent-index", "verifier-gate", "config-protection", "skill-usage"]) assert.equal(hookEnabled(id, env), false, id);
});

test("R6: a disable list turns off named hooks, and an unknown profile falls back to standard", () => {
  assert.equal(hookEnabled("routing-hint", { AGENTCHEF_HOOKS_DISABLED: " routing-hint ,intent-index" }), false);
  assert.equal(hookEnabled("verifier-gate", { AGENTCHEF_HOOKS_DISABLED: "routing-hint" }), true);
  assert.equal(hookEnabled("git-bypass-guard", { AGENTCHEF_HOOKS_DISABLED: "all" }), false);
  assert.equal(hookProfile({ AGENTCHEF_HOOK_PROFILE: "paranoid" }), "standard");
});
