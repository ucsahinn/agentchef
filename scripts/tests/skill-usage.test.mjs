import assert from "node:assert/strict";
import test from "node:test";
import { usageRecord } from "../../plugins/agentchef/scripts/skill-usage.mjs";
import { summarize } from "../skill-usage-report.mjs";

test("R5: only the skill id, time, and outcome are recorded", () => {
  const record = usageRecord({ tool_name: "Skill", tool_input: { skill: "agentchef:seo", args: "secret prompt text" }, tool_response: { success: true } }, new Date(0));
  assert.deepEqual(record, { t: "1970-01-01T00:00:00.000Z", skill: "agentchef:seo", ok: true });
  assert.ok(!JSON.stringify(record).includes("secret"));
});

test("R5: non-Skill tools and odd ids are ignored; errors are recorded as failures", () => {
  assert.equal(usageRecord({ tool_name: "Bash", tool_input: { command: "x" } }), null);
  assert.equal(usageRecord({ tool_name: "Skill", tool_input: { skill: "../../etc/passwd" } }), null);
  assert.equal(usageRecord({ tool_name: "Skill", tool_input: { skill: "seo" }, tool_response: { is_error: true } }).ok, false);
});

test("R5: a skill with no data is 'not measured', not 'unused'", () => {
  const rows = summarize([JSON.stringify({ skill: "agentchef:seo", ok: true }), "{torn"], ["seo", "fetch"]);
  assert.deepEqual(rows.find((row) => row.name === "seo"), { name: "seo", uses: 1, failures: 0, measured: true });
  assert.equal(rows.find((row) => row.name === "fetch").measured, false);
});
