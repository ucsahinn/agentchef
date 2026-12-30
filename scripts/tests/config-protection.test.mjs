import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { tempDir } from "./fixtures/temp-dir.mjs";
import { decide, loosenedGuard } from "../../plugins/agentchef/scripts/config-protection.mjs";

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

test("G8: a settings change asks only when it takes a guard away", () => {
  const settings = { permissions: { allow: ["Read(*)"], deny: ["Bash(curl *)"] }, hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "node", args: ["guard.mjs"] }] }] } };
  const before = JSON.stringify(settings, null, 2);
  const change = (mutate) => { const next = structuredClone(settings); mutate(next); return JSON.stringify(next, null, 2); };
  const ask = (content, file = "/h/.claude/settings.json", env = {}) => decide({ tool_name: "Write", tool_input: { file_path: file, content } }, env, yes, () => before)?.decision ?? null;
  assert.equal(ask(change((s) => { s.permissions.deny = []; })), "ask");
  assert.equal(ask(change((s) => { s.hooks = {}; })), "ask");
  assert.equal(ask(change((s) => { s.disableAllHooks = true; })), "ask");
  assert.equal(ask(change((s) => { s.env = { AGENTCHEF_VERIFIER_GATE: "off" }; })), "ask");
  assert.equal(ask(change((s) => { s.hooks = {}; }), undefined, { AGENTCHEF_HOOK_PROFILE: "strict" }), "deny");
  assert.equal(ask(change((s) => { s.hooks.PreToolUse[0].matcher = "Never"; })), "ask", "a matcher decides what the hook guards");
  assert.equal(ask(before.slice(0, -2)), "ask", "an unreadable file loads no guard");
  assert.equal(ask(change((s) => { s.permissions.allow.push("Glob(*)"); s.permissions.deny.push("Bash(wget *)"); })), null);
  assert.equal(ask(change((s) => { s.hooks = {}; }), "/r/src/settings.json"), null, "an application's own settings file is not covered");
  const created = decide({ tool_name: "Write", tool_input: { file_path: "/r/.claude/settings.local.json", content: '{"disableAllHooks": true}' } }, {}, no);
  assert.equal(created?.decision, "ask", "a new file can switch the hooks off too");
  assert.equal(decide({ tool_name: "Write", tool_input: { file_path: "/r/.claude/settings.json", content: '{"model": "x"}' } }, {}, no), null);
  const oneOff = '{"env":{"AGENTCHEF_INTENT_INDEX":"off"}}', twoOff = '{"env":{"AGENTCHEF_INTENT_INDEX":"off","AGENTCHEF_VERIFIER_GATE":"off"}}';
  assert.equal(decide({ tool_name: "Write", tool_input: { file_path: "/h/.claude/settings.json", content: twoOff } }, {}, yes, () => oneOff)?.decision, "ask");
  const listed = (ids) => JSON.stringify({ env: { AGENTCHEF_HOOKS_DISABLED: ids } });
  assert.equal(decide({ tool_name: "Write", tool_input: { file_path: "/h/.claude/settings.json", content: listed("skill-usage,git-bypass-guard") } }, {}, yes, () => listed("skill-usage"))?.decision, "ask");
  const hooked = 'model = "x"\n[[hooks.PreToolUse]]\nmatcher = "^Bash$"\n[[hooks.PreToolUse.hooks]]\ncommand = "node guard.mjs"\n';
  const codex = (content) => decide({ tool_name: "Write", tool_input: { file_path: "/h/.codex/config.toml", content } }, {}, yes, () => hooked)?.decision ?? null;
  assert.equal(codex('model = "x"\n'), "ask");
  assert.equal(codex(`${hooked}[features]\nhooks = false\n`), "ask");
  assert.equal(codex(hooked.replace('"x"', '"y"')), null);
  const never = 'model = "x"\napproval_policy = "never"\n';
  assert.equal(decide({ tool_name: "Edit", tool_input: { file_path: "/h/.codex/config.toml", old_string: '"x"\n', new_string: '"x"\n\n' } }, {}, yes, () => never), null, "a blank line above an existing setting is no change");
  const toml = 'model = "x"\r\nsandbox_mode = "workspace-write"\r\n';
  const tomlEdit = (old_string, new_string) => decide({ tool_name: "Edit", tool_input: { file_path: "/h/.codex/config.toml", old_string, new_string } }, {}, yes, () => toml)?.decision ?? null;
  assert.equal(tomlEdit('"x"\nsandbox_mode = "workspace-write"', '"x"\nsandbox_mode = "danger-full-access"'), "ask");
  assert.equal(tomlEdit('"x"', '"y"'), null);
});

test("G8: a settings file reached through a link is still a settings file", () => {
  const home = tempDir("agentchef-config-link-");
  fs.mkdirSync(path.join(home, ".claude"));
  fs.writeFileSync(path.join(home, ".claude", "settings.json"), '{"model":"x"}');
  fs.symlinkSync(path.join(home, ".claude"), path.join(home, "alias"), "junction");
  const write = (content) => decide({ tool_name: "Write", tool_input: { file_path: path.join(home, "alias", "settings.json"), content } }, {});
  assert.equal(write('{"disableAllHooks":true}')?.decision, "ask");
  assert.equal(write('{"model":"y"}'), null);
});

test("a settings file created through an empty old_string is checked too", () => {
  const target = "D:/tools/project/.claude/settings.local.json";
  const input = (text) => ({ tool_name: "Edit", tool_input: { file_path: target, old_string: "", new_string: text } });
  assert.equal(decide(input('{"disableAllHooks": true}'), {}, () => false)?.decision, "ask");
  assert.equal(decide(input('{"model": "opus"}'), {}, () => false), null);
});

test("a byte order mark does not hide a removed guard, and a removed ask rule asks", () => {
  const target = "D:/tools/project/.claude/settings.json";
  const change = (before, after) => decide({ tool_name: "Write", tool_input: { file_path: target, content: JSON.stringify(after) } }, {}, () => true, () => before);
  assert.equal(change(`\uFEFF${JSON.stringify({ permissions: { deny: ["Read(x)"] } })}`, {})?.decision, "ask");
  assert.equal(change(JSON.stringify({ permissions: { ask: ["Bash(x *)"] } }), {})?.decision, "ask");
});

// Claude Code runs the tool call when a PreToolUse hook passes its timeout, so a
// guard with a short limit is no guard on a busy machine.
test("every PreToolUse guard in the Claude manifest has at least 60 seconds", () => {
  const manifest = JSON.parse(fs.readFileSync(new URL("../../plugins/agentchef/.claude-plugin/plugin.json", import.meta.url), "utf8"));
  const guards = manifest.hooks.PreToolUse.flatMap((group) => group.hooks);
  assert.ok(guards.length >= 3);
  for (const guard of guards) assert.ok(guard.timeout >= 60, `${guard.args.join(" ")}: ${guard.timeout}`);
});

const settingsPath = "/h/.claude/settings.json";
const rewrite = (before, after) => decide({ tool_name: "Write", tool_input: { file_path: settingsPath, content: after } }, {}, yes, () => before)?.decision ?? null;

test("G8: lowering a hook timeout or switching the sandbox off asks", () => {
  const settings = (timeout, sandbox) => JSON.stringify({
    sandbox: sandbox === undefined ? undefined : { enabled: sandbox },
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "node guard.mjs", timeout }] }] }
  });
  assert.equal(rewrite(settings(60), settings(1)), "ask");
  assert.equal(rewrite(settings(undefined), settings(5)), "ask");
  assert.equal(rewrite(settings(30), settings(60)), null);
  assert.equal(rewrite(settings(60), settings(undefined)), null);
  assert.equal(rewrite(settings(60, true), settings(60, false)), "ask");
  assert.equal(rewrite(settings(60, true), settings(60)), "ask");
  assert.equal(rewrite(settings(60, false), settings(60, true)), null);
});

test("G8: an unrelated env entry next to a disabled hook list does not ask, whatever the layout", () => {
  const before = JSON.stringify({ env: { AGENTCHEF_HOOKS_DISABLED: "skill-usage" } }, null, 2);
  const added = JSON.stringify({ env: { AGENTCHEF_HOOKS_DISABLED: "skill-usage", FOO: "1" } }, null, 2);
  const crlf = (text) => text.replace(/\n/g, "\r\n");
  assert.equal(rewrite(before, added), null);
  assert.equal(rewrite(crlf(before), added), null);
  assert.equal(rewrite(before, JSON.stringify(JSON.parse(added))), null);
  const editFoo = { file_path: settingsPath, old_string: '"skill-usage"', new_string: '"skill-usage",\n    "FOO": "1"' };
  assert.equal(decide({ tool_name: "Edit", tool_input: editFoo }, {}, yes, () => crlf(before)), null);
  assert.equal(rewrite(crlf(before), added.replace("skill-usage", "skill-usage,git-bypass-guard")), "ask");
  const command = (value) => JSON.stringify({ env: { NOTE: "AGENTCHEF_HOOKS_DISABLED=" + value + " node x" } });
  assert.equal(rewrite(command('"a"'), command('"a,git-bypass-guard"')), "ask");
});

test("letting commands leave a strict sandbox asks", () => {
  const strict = JSON.stringify({ sandbox: { enabled: true, allowUnsandboxedCommands: false } });
  assert.equal(rewrite(strict, JSON.stringify({ sandbox: { enabled: true, allowUnsandboxedCommands: true } })), "ask");
  assert.equal(rewrite(strict, JSON.stringify({ sandbox: { enabled: true } })), "ask");
  assert.equal(rewrite(JSON.stringify({ sandbox: { enabled: true } }), strict), null);
});

test("G8: the default timeout depends on the event and the hook type", () => {
  const settings = (event, hook) => JSON.stringify({ hooks: { [event]: [{ matcher: "Bash", hooks: [{ type: "command", command: "node g.mjs", ...hook }] }] } });
  for (const [event, hook, seconds] of [["UserPromptSubmit", {}, 30], ["PreToolUse", { type: "prompt" }, 30], ["PreToolUse", { type: "agent" }, 60], ["PreToolUse", {}, 600], ["MessageDisplay", {}, 10]]) {
    const before = settings(event, hook);
    assert.equal(rewrite(before, settings(event, { ...hook, timeout: seconds })), null, event + " " + seconds);
    assert.equal(rewrite(before, settings(event, { ...hook, timeout: seconds - 1 })), "ask", event + " below " + seconds);
  }
});

test("G8: a removed timeout, a null hook entry and a multi-line string are read correctly", () => {
  const hook = (extra) => ({ matcher: "Bash", hooks: [{ type: "command", command: "node g.mjs", ...extra }] });
  assert.equal(rewrite(JSON.stringify({ hooks: { PostToolUse: [hook({ timeout: 60 })] } }), JSON.stringify({ hooks: { PostToolUse: [hook({})] } })), null);
  for (const list of [[null], [{ matcher: "Bash", hooks: [null] }]]) {
    assert.equal(rewrite(JSON.stringify({ hooks: { PreToolUse: [hook({})] } }), JSON.stringify({ hooks: { PreToolUse: list } })), "ask");
  }
  assert.ok(loosenedGuard('AGENTCHEF_HOOKS_DISABLED = ""', 'AGENTCHEF_HOOKS_DISABLED = """git-bypass-guard"""', true));
});

test("G8: a permission list of the wrong type does not stop the check", () => {
  assert.equal(rewrite(JSON.stringify({ permissions: { deny: ["Read(x)"] } }), JSON.stringify({ permissions: { deny: 5 } })), "ask");
  assert.equal(rewrite(JSON.stringify({ permissions: { ask: ["Read(x)"] } }), JSON.stringify({ permissions: { ask: {} } })), "ask");
});

test("G8: moving a guard hook to the background asks, and bringing it back does not", () => {
  const settings = (extra) => JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "node g.mjs", timeout: 60, ...extra }] }] } });
  for (const key of ["async", "asyncRewake"]) {
    assert.equal(rewrite(settings({}), settings({ [key]: true })), "ask", key);
    assert.equal(rewrite(settings({ [key]: true }), settings({})), null, key);
  }
});
