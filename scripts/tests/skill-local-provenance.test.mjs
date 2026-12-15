import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { LOCAL_PROVENANCE_FILE, isLocalOnlySkill, readLocalSkillProvenance, writeLocalSkillProvenance } from "../lib/skill-provenance.mjs";

function skillDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-prov-"));
  fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: x\ndescription: y\n---\nbody\n");
  return dir;
}

test("a copied skill records source, date, and trust", () => {
  const dir = skillDir();
  const file = writeLocalSkillProvenance(dir, { kind: "copied", source: "https://example.invalid/skills/x", trust: "untrusted", date: "2026-12-15" });
  assert.equal(path.basename(file), LOCAL_PROVENANCE_FILE);
  assert.equal(LOCAL_PROVENANCE_FILE, ".provenance.json");
  const record = readLocalSkillProvenance(dir);
  assert.deepEqual({ kind: record.kind, source: record.source, trust: record.trust, date: record.date, localOnly: record.localOnly }, { kind: "copied", source: "https://example.invalid/skills/x", trust: "untrusted", date: "2026-12-15", localOnly: true });
});

test("a learned skill stays local-only and cannot be marked shareable", () => {
  const dir = skillDir();
  writeLocalSkillProvenance(dir, { kind: "learned", source: "session:abc", trust: "reviewed" });
  assert.equal(isLocalOnlySkill(dir), true);
  assert.equal(readLocalSkillProvenance(dir).localOnly, true);
  assert.throws(() => writeLocalSkillProvenance(skillDir(), { kind: "learned", source: "s", trust: "reviewed", localOnly: false }), /local/i);
});

test("invalid trust, kind, missing source, or secret-looking source is refused", () => {
  assert.throws(() => writeLocalSkillProvenance(skillDir(), { kind: "copied", source: "s", trust: "very" }), /trust/);
  assert.throws(() => writeLocalSkillProvenance(skillDir(), { kind: "stolen", source: "s", trust: "untrusted" }), /kind/);
  assert.throws(() => writeLocalSkillProvenance(skillDir(), { kind: "copied", source: "", trust: "untrusted" }), /source/);
  const token = ["gh", "p_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("");
  assert.throws(() => writeLocalSkillProvenance(skillDir(), { kind: "copied", source: `https://x.invalid/?t=${token}`, trust: "untrusted" }), /secret/i);
});

test("a malformed record reads as null and a skill without one is not local-only", () => {
  const dir = skillDir();
  assert.equal(readLocalSkillProvenance(dir), null);
  assert.equal(isLocalOnlySkill(dir), false);
  fs.writeFileSync(path.join(dir, LOCAL_PROVENANCE_FILE), "{ nope");
  assert.equal(readLocalSkillProvenance(dir), null);
});

test("the provenance file does not change the pinned-skill tree hash", async () => {
  const { hashSkillTree } = await import("../lib/skill-provenance.mjs");
  const dir = skillDir();
  const before = hashSkillTree(dir);
  writeLocalSkillProvenance(dir, { kind: "copied", source: "s", trust: "untrusted" });
  assert.equal(hashSkillTree(dir), before);
});

test("validate-plugin-skills rejects a shipped skill that carries local-only provenance", async () => {
  const { spawnSync } = await import("node:child_process");
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..", "..");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-prov-plugin-"));
  fs.cpSync(path.join(root, "plugins"), path.join(dir, "plugins"), { recursive: true });
  fs.cpSync(path.join(root, "catalog"), path.join(dir, "catalog"), { recursive: true });
  writeLocalSkillProvenance(path.join(dir, "plugins/agentchef/skills/fetch"), { kind: "learned", source: "session:abc", trust: "reviewed" });
  const result = spawnSync(process.execPath, [path.join(root, "scripts/validate-plugin-skills.mjs")], { cwd: dir, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /local-only provenance/);
});
