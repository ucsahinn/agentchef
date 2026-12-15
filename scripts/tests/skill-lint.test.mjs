import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  CODEX_FRONTMATTER_ALLOWLIST,
  MAX_SKILL_LINES,
  lintClaudeOnlyTokens,
  lintCodeFences,
  lintFrontmatterKeys,
  lintSkillLength
} from "../lib/skill-lint.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const fence = "```";

test("Claude-only tokens in a Codex skill copy are findings", () => {
  const text = "run ${CLAUDE_PLUGIN_ROOT}/x and ${CLAUDE_SKILL_DIR}/y with $ARGUMENTS";
  const findings = lintClaudeOnlyTokens(text);
  assert.deepEqual(findings.map((f) => f.token).sort(), ["$ARGUMENTS", "${CLAUDE_PLUGIN_ROOT}", "${CLAUDE_SKILL_DIR}"]);
  assert.deepEqual(lintClaudeOnlyTokens("plain text, $ARGUMENTS_LIST is another thing"), []);
});

test("the Codex frontmatter allowlist rejects unknown keys", () => {
  assert.deepEqual([...CODEX_FRONTMATTER_ALLOWLIST].sort(), ["description", "disable-model-invocation", "name"]);
  assert.deepEqual(lintFrontmatterKeys(["name", "description"]), []);
  assert.deepEqual(lintFrontmatterKeys(["name", "description", "allowed-tools", "model"]), ["allowed-tools", "model"]);
});

test("a skill over 800 lines is a finding", () => {
  assert.equal(MAX_SKILL_LINES, 800);
  assert.equal(lintSkillLength("a\n".repeat(800)), null);
  assert.match(lintSkillLength("a\n".repeat(801)), /801 lines/);
});

test("code fences must parse: JSON, JS, and balanced fences", () => {
  const good = `${fence}json\n{"a": 1}\n${fence}\n${fence}js\nconst x = 1;\n${fence}\n${fence}bash\nnot checked ((\n${fence}`;
  assert.deepEqual(lintCodeFences(good), []);
  const badJson = `${fence}json\n{"a": }\n${fence}`;
  assert.match(lintCodeFences(badJson)[0].message, /JSON/);
  const badJs = `${fence}javascript\nconst = ;\n${fence}`;
  assert.match(lintCodeFences(badJs)[0].message, /JavaScript/);
  const unclosed = `${fence}json\n{"a":1}\n`;
  assert.match(lintCodeFences(unclosed)[0].message, /unclosed/i);
  const esm = `${fence}js\nimport fs from "node:fs";\nexport const a = fs;\n${fence}`;
  assert.deepEqual(lintCodeFences(esm), []);
});

test("validate-plugin-skills enforces the new lints on a fixture plugin and passes on the repo", () => {
  const repoRun = spawnSync(process.execPath, ["scripts/validate-plugin-skills.mjs"], { cwd: root, encoding: "utf8" });
  assert.equal(repoRun.status, 0, repoRun.stderr);
  // Fixture: copy the plugin, append a Claude-only token and a broken fence to one skill.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-skilllint-"));
  fs.cpSync(path.join(root, "plugins"), path.join(dir, "plugins"), { recursive: true });
  fs.cpSync(path.join(root, "catalog"), path.join(dir, "catalog"), { recursive: true });
  const skill = path.join(dir, "plugins/agentchef/skills/fetch/SKILL.md");
  fs.appendFileSync(skill, `\nUse \${CLAUDE_PLUGIN_ROOT}/x\n\n${fence}json\n{bad\n${fence}\n`);
  const result = spawnSync(process.execPath, [path.join(root, "scripts/validate-plugin-skills.mjs")], { cwd: dir, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Claude-only token \$\{CLAUDE_PLUGIN_ROOT\}/);
  assert.match(result.stderr, /invalid JSON/);
});
