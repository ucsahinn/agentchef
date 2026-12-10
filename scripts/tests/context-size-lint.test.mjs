import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { contextFileMaxLines, lintContextSizes, skillMdMaxBytes } from "../lib/context-size-lint.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-size-lint-"));
  for (const [rel, text] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text, "utf8");
  }
  return root;
}

test("green: files at the limits pass", () => {
  const root = fixture({
    "templates/codex/AGENTS.md": "x\n".repeat(contextFileMaxLines),
    "plugins/p/skills/s/SKILL.md": "x".repeat(skillMdMaxBytes)
  });
  try { assert.deepEqual(lintContextSizes(root), []); } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("red: an oversized context file and SKILL.md are reported with a fix hint", () => {
  const root = fixture({
    "templates/codex/AGENTS.md": "x\n".repeat(contextFileMaxLines + 1),
    "templates/claude/rules/a.md": "x\n".repeat(contextFileMaxLines + 5),
    "plugins/p/skills/s/SKILL.md": "x".repeat(skillMdMaxBytes + 1)
  });
  try {
    const findings = lintContextSizes(root);
    assert.equal(findings.length, 3);
    assert.ok(findings.every((entry) => entry.includes("fix:")));
    assert.ok(findings.some((entry) => entry.startsWith("templates/claude/rules/a.md")));
    assert.ok(findings.some((entry) => entry.includes("SKILL.md")));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("the repository itself is within the limits", () => {
  assert.deepEqual(lintContextSizes(repoRoot), []);
});
