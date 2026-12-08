import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { validateRoleRegistryParity } from "../validate-role-registry-parity.mjs";

test("role registry parity accepts aligned registries and rejects a mismatched Claude description", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-role-parity-"));
  try {
    fs.mkdirSync(path.join(root, "catalog"), { recursive: true });
    fs.mkdirSync(path.join(root, "templates/codex/agents"), { recursive: true });
    fs.mkdirSync(path.join(root, "plugins/agentchef/agents"), { recursive: true });
    const role = { name: "test_role", title: "Test Uzmanı", description: "Use proactively when tests need validation." };
    fs.writeFileSync(path.join(root, "catalog/agents.json"), JSON.stringify({ agents: [role], coordinators: [] }));
    fs.writeFileSync(path.join(root, "templates/codex/agents/test_role.toml"), `name = "test_role"\ndescription = "${role.description}"\nmodel = "gpt-6-luna"\nnickname_candidates = ["Test Uzmanı", "Tester", "Verifier"]\ndeveloper_instructions = """\ninstructions\n"""\n`);
    const claudePath = path.join(root, "plugins/agentchef/agents/test-role.md");
    fs.writeFileSync(claudePath, `---\nname: test-role\ndescription: "${role.title} - ${role.description} (TR: test doğrulama kalite)"\n---\n`);
    assert.deepEqual(validateRoleRegistryParity(root), []);
    fs.writeFileSync(claudePath, `---\nname: test-role\ndescription: "${role.title} - Different description (TR: test doğrulama kalite)"\n---\n`);
    assert.ok(validateRoleRegistryParity(root).some((error) => error.includes("Claude description differs")));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
