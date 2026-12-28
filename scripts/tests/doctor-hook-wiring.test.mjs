import assert from "node:assert/strict";
import test from "node:test";
import { auditHookWiring, extractHookPaths, hookFingerprint } from "../lib/doctor-hook-wiring.mjs";

const settings = (command, event = "PreToolUse") => ({ hooks: { [event]: [{ matcher: "Bash", hooks: [{ type: "command", command }] }] } });

test("extractHookPaths reads quoted Windows paths with spaces", () => {
  const paths = extractHookPaths('node "C:\\Program Files\\x y\\guard.mjs" --flag');
  assert.deepEqual(paths, ["C:\\Program Files\\x y\\guard.mjs"]);
});

test("CLAUDE_CONFIG_DIR and home references are expanded and existence-checked", () => {
  const present = new Set(["/cfg/hooks/a.mjs", "/opt/agent/b.mjs"]);
  const result = auditHookWiring(
    { hooks: { ...settings('node "$CLAUDE_CONFIG_DIR/hooks/a.mjs"').hooks, SessionStart: settings("node ~/b.mjs").hooks.PreToolUse, Stop: settings("node /gone/c.mjs").hooks.PreToolUse } },
    { configDir: "/cfg", home: "/opt/agent", exists: (p) => present.has(p.replaceAll("\\", "/")) }
  );
  assert.equal(result.hookCount, 3);
  assert.deepEqual(result.missing, ["/gone/c.mjs"]);
  assert.equal(result.unchecked, 0);
});

test("unresolvable variables are reported as paths that could not be checked", () => {
  const result = auditHookWiring(settings('node "${SOME_UNKNOWN}/x.mjs"'), { configDir: "/cfg", home: "/opt/agent", exists: () => true });
  assert.equal(result.unchecked, 1);
  assert.match(result.warnings.join("\n"), /1 path\(s\) could not be checked/);
});

test("the hook fingerprint is stable, order-independent, and changes with any command edit", () => {
  const a = hookFingerprint(settings("node a.mjs"));
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, hookFingerprint(settings("node a.mjs")));
  assert.notEqual(a, hookFingerprint(settings("node b.mjs")));
  const drift = auditHookWiring(settings("node a.mjs"), { exists: () => true, expectedFingerprint: "0".repeat(64) });
  assert.match(drift.warnings.join("\n"), /fingerprint drift/i);
});

test("empty settings give an empty audit", () => {
  const result = auditHookWiring({}, { exists: () => true });
  assert.equal(result.hookCount, 0);
  assert.equal(result.fingerprint, hookFingerprint({}));
});

test("an exec-form hook has its arguments checked and fingerprinted", () => {
  const exec = (args, command = "node") => ({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command, args }] }] } });
  const audit = (input) => auditHookWiring(input, { configDir: "/cfg", home: "/opt/agent", exists: () => false });
  assert.deepEqual(audit(exec(["${CLAUDE_CONFIG_DIR}/hooks/gone.mjs", "--mode", "strict"])).missing, ["/cfg/hooks/gone.mjs"]);
  assert.deepEqual(audit(exec(["/opt/my tools/gone.mjs"])).missing, ["/opt/my tools/gone.mjs"], "one argument is one path, spaces included");
  assert.deepEqual(audit(exec(["-c", 'node "/opt/gone.mjs" && true'], "sh")).missing, ["/opt/gone.mjs"]);
  const relative = audit(exec(["--config=x/y.js", "src/index.js", "https://example.invalid/x.js"], "eslint"));
  assert.deepEqual(relative.missing, [], "a path relative to the project cannot be judged from here");
  assert.equal(relative.unchecked, 1);
  assert.notEqual(hookFingerprint(exec(["/a.mjs"])), hookFingerprint(exec(["/b.mjs"])));
});
