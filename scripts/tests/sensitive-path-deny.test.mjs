import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { sensitivePathDenyRules } from "../lib/emitters/claude-sensitive-paths.mjs";

const fragment = JSON.parse(fs.readFileSync(new URL("../../templates/claude/settings.fragment.json", import.meta.url), "utf8"));

test("G4: the Claude settings fragment denies reads and edits of credential stores and env files", () => {
  for (const rule of ["Read(~/.ssh/**)", "Read(~/.aws/**)", "Read(~/.azure/**)", "Read(**/.env)", "Edit(~/.ssh/**)", "Edit(**/.env)"]) {
    assert.ok(fragment.permissions.deny.includes(rule), `missing deny rule ${rule}`);
  }
});

test("G4: templates such as .env.example stay readable", () => {
  for (const rule of sensitivePathDenyRules()) assert.doesNotMatch(rule, /\.env\.\*\)|\.env\*\)/, `${rule} would also block .env.example`);
});

test("G4: no sensitive deny rule is also allowed or asked", () => {
  const deny = new Set(sensitivePathDenyRules());
  for (const rule of [...fragment.permissions.allow, ...fragment.permissions.ask]) assert.ok(!deny.has(rule), rule);
});
