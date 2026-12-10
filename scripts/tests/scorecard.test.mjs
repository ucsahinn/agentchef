import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { computeScorecard } from "../lib/scorecard.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(root, "scripts", "eval-scorecard.mjs");

test("the committed snapshot matches the live scorecard, and agents and routing have no failures", () => {
  const live = computeScorecard(root);
  for (const section of ["agents", "routing"]) assert.deepEqual(live[section].failures, [], section);
  const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
});

test("scorecard is deterministic and flags a skill without trigger words", () => {
  assert.deepEqual(computeScorecard(root), computeScorecard(root));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "scorecard-"));
  try {
    for (const dir of ["catalog", "plugins/agentchef/skills/bad", "plugins/agentchef/agents"]) fs.mkdirSync(path.join(temp, dir), { recursive: true });
    fs.writeFileSync(path.join(temp, "catalog", "routing-profiles.json"), JSON.stringify({ profiles: [{ id: "p", agents: ["ghost"], skills: [], autoSkill: null, verifier: "ghost" }] }));
    fs.writeFileSync(path.join(temp, "catalog", "agents.json"), JSON.stringify({ agents: [], coordinators: [] }));
    fs.writeFileSync(path.join(temp, "catalog", "skills.json"), JSON.stringify({ skills: [] }));
    fs.writeFileSync(path.join(temp, "plugins/agentchef/skills/bad/SKILL.md"), "---\nname: bad\ndescription: Nothing helpful\n---\n");
    fs.writeFileSync(path.join(temp, "plugins/agentchef/agents/a.md"), "---\nname: a\ndescription: Use for a\nmodel: sonnet\n---\n");
    const card = computeScorecard(temp);
    assert.match(card.skills.failures[0], /no trigger words/);
    assert.ok(card.agents.failures.some((entry) => /effort is missing/.test(entry)));
    assert.ok(card.routing.failures.some((entry) => /ghost/.test(entry)));
    assert.equal(card.overall.passing, 0);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
