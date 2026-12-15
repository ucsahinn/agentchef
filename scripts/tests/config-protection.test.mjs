import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { decide } from "../../plugins/agentchef/scripts/config-protection.mjs";

const hook = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "plugins", "agentchef", "scripts", "config-protection.mjs");
const edit = (file_path, tool_name = "Edit") => ({ tool_name, tool_input: { file_path } });
const yes = () => true, no = () => false;

test("G8: editing an existing lint, format, or tsconfig file asks first", () => {
  for (const file of ["/r/.eslintrc.json", "/r/eslint.config.mjs", "/r/.prettierrc", "/r/tsconfig.json", "/r/tsconfig.build.json", "/r/biome.json", "/r/ruff.toml"]) {
    assert.equal(decide(edit(file), {}, yes)?.decision, "ask", file);
  }
});

test("G8: creating a new config, ordinary files, and the off switch pass", () => {
  assert.equal(decide(edit("/r/tsconfig.json", "Write"), {}, no), null);
  assert.equal(decide(edit("/r/src/app.ts"), {}, yes), null);
  assert.equal(decide(edit("/r/package.json"), {}, yes), null);
  assert.equal(decide(edit("/r/tsconfig.json"), { AGENTCHEF_CONFIG_PROTECTION: "off" }, yes), null);
  assert.equal(decide({ tool_name: "Read", tool_input: { file_path: "/r/tsconfig.json" } }, {}, yes), null);
});

test("G8: the strict profile blocks instead of asking", () => {
  assert.equal(decide(edit("/r/.eslintrc.json"), { AGENTCHEF_HOOK_PROFILE: "strict" }, yes)?.decision, "deny");
});

test("G9: writes into AgentChef hook state are denied", () => {
  const result = decide(edit("/data/agentchef-routing/session-abc.json", "Write"), {}, no);
  assert.equal(result?.decision, "deny");
});

test("G8/G9: the hook prints an ask decision as JSON, exits 2 on deny, and passes broken input", () => {
  const run = (input) => spawnSync(process.execPath, [hook], { input, encoding: "utf8", windowsHide: true, env: { ...process.env, AGENTCHEF_HOOK_PROFILE: "", AGENTCHEF_CONFIG_PROTECTION: "" } });
  const ask = run(JSON.stringify(edit(path.join(path.dirname(hook), "..", "..", "..", "package.json").replace("package.json", "tsconfig.json"))));
  assert.equal(ask.status, 0);
  const denied = run(JSON.stringify(edit("/x/agentchef-routing/s.json", "Write")));
  assert.equal(denied.status, 2);
  assert.match(denied.stderr, /config protection/);
  assert.equal(run("nope").status, 0);
});
