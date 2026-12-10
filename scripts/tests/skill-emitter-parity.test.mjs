import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Skills are not rendered per target: both plugin manifests point at the same
// ./skills/ directory, so a skill is emitted for Claude and Codex exactly when
// it is a directory there with a SKILL.md. This proves the two targets agree
// and that the catalog lists every such skill.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
const pluginDir = path.join(root, "plugins", "agentchef");

test("Claude and Codex manifests expose the same skills directory", () => {
  const codex = readJson("plugins/agentchef/.codex-plugin/plugin.json");
  const claude = readJson("plugins/agentchef/.claude-plugin/plugin.json");
  assert.equal(claude.skills, codex.skills);
  assert.ok(fs.existsSync(path.resolve(pluginDir, claude.skills)));
});

test("every bundled plugin skill is in the catalog and has a SKILL.md", () => {
  const skillsDir = path.join(pluginDir, "skills");
  const catalog = new Map(readJson("catalog/skills.json").skills.map((skill) => [skill.name, skill]));
  const dirs = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  assert.ok(dirs.length > 0);
  for (const name of dirs) {
    assert.ok(fs.existsSync(path.join(skillsDir, name, "SKILL.md")), `${name} has SKILL.md`);
    assert.ok(catalog.has(name), `${name} is listed in catalog/skills.json`);
  }
});

test("every catalog skill with a bundled plugin target has a plugin directory", () => {
  for (const skill of readJson("catalog/skills.json").skills) {
    if (skill.retired || !/plugins\/sources\/agentchef\/skills\//.test(skill.directTarget || "")) continue;
    const dir = path.join(pluginDir, "skills", path.basename(skill.directTarget));
    assert.ok(fs.existsSync(path.join(dir, "SKILL.md")), `${skill.name} is emitted from plugins/agentchef/skills`);
  }
});
