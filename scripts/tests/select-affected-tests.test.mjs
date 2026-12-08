import test from "node:test";
import assert from "node:assert/strict";
import { selectAffectedTests } from "../select-affected-tests.mjs";

const all = ["scripts/tests/a.test.mjs", "scripts/tests/b.test.mjs"];

test("affected selection includes direct tests and static importers", () => {
  const result = selectAffectedTests({
    changed: ["scripts/lib/a.mjs"],
    tests: all,
    importerMap: new Map([["scripts/lib/a.mjs", new Set([all[1]])]])
  });
  assert.deepEqual(result.tests, all);
  assert.match(result.reason, /affected tests/);
});

test("test edits map to themselves and broad inputs fall back to every test", () => {
  const direct = selectAffectedTests({ changed: [all[1]], tests: all, importerMap: new Map() });
  assert.deepEqual(direct.tests, [all[1]]);
  const catalog = selectAffectedTests({ changed: ["catalog/agents.json"], tests: all, importerMap: new Map(), catalogConsumers: new Map([["catalog/agents.json", new Set([all[1]])]]) });
  assert.deepEqual(catalog.tests, [all[1]]);
  assert.match(catalog.reason, /affected tests/);
  const broad = selectAffectedTests({ changed: ["templates/codex/AGENTS.md"], tests: all, importerMap: new Map() });
  assert.deepEqual(broad.tests, all);
  assert.match(broad.reason, /broad configuration/);
});

test("catalog/agents.json selects only its scanned consumers", () => {
  const consumers = new Set([all[0]]);
  const result = selectAffectedTests({ changed: ["catalog/agents.json"], tests: all, importerMap: new Map(), catalogConsumers: new Map([["catalog/agents.json", consumers]]) });
  assert.deepEqual(result.tests, [all[0]]);
});

test("shared library importers above the configured threshold trigger full fallback", () => {
  const result = selectAffectedTests({
    changed: ["scripts/lib/shared.mjs"],
    tests: all,
    importerMap: new Map([["scripts/lib/shared.mjs", new Set(all)]]),
    threshold: 1
  });
  assert.deepEqual(result.tests, all);
  assert.match(result.reason, /more than 1/);
});
