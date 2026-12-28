import assert from "node:assert/strict";
import test from "node:test";
import {
  allowScriptsCovers,
  inspectClaudeNative,
  MIN_NATIVE_BINARY_BYTES
} from "../lib/doctor-claude-native.mjs";

test("a tiny claude.exe placeholder is a failure", () => {
  const result = inspectClaudeNative({ binarySize: 1078, npmVersion: "12.2.3", allowScripts: "@anthropic-ai/claude-code" });
  assert.equal(result.binary.status, "fail");
  assert.match(result.failures.join("\n"), /placeholder/i);
});

test("a real-sized binary passes and a missing binary is a warning, not a failure", () => {
  assert.equal(inspectClaudeNative({ binarySize: MIN_NATIVE_BINARY_BYTES + 1, npmVersion: "11.0.0" }).binary.status, "ok");
  const missing = inspectClaudeNative({ binarySize: null, npmVersion: "11.0.0" });
  assert.equal(missing.binary.status, "missing");
  assert.equal(missing.failures.length, 0);
});

test("npm >= 12 requires allow-scripts to cover @anthropic-ai/claude-code", () => {
  const big = MIN_NATIVE_BINARY_BYTES + 1;
  assert.equal(inspectClaudeNative({ binarySize: big, npmVersion: "12.0.0", allowScripts: "" }).failures.length, 1);
  assert.equal(inspectClaudeNative({ binarySize: big, npmVersion: "12.0.0", allowScripts: "@anthropic-ai/claude-code,@github/keytar" }).failures.length, 0);
  assert.equal(inspectClaudeNative({ binarySize: big, npmVersion: "11.9.0", allowScripts: "" }).failures.length, 0);
  assert.equal(inspectClaudeNative({ binarySize: big, npmVersion: null, allowScripts: "" }).allowScripts.status, "unknown");
});

test("allowScriptsCovers accepts lists and json arrays, rejects lookalikes", () => {
  assert.equal(allowScriptsCovers("a,@anthropic-ai/claude-code", "@anthropic-ai/claude-code"), true);
  assert.equal(allowScriptsCovers('["@anthropic-ai/claude-code"]', "@anthropic-ai/claude-code"), true);
  assert.equal(allowScriptsCovers("@anthropic-ai/claude-code-x", "@anthropic-ai/claude-code"), false);
  assert.equal(allowScriptsCovers(undefined, "@anthropic-ai/claude-code"), false);
});

test("npm 12 without allow-scripts is not a failure when npm holds no Claude Code binary", () => {
  const result = inspectClaudeNative({ binarySize: null, npmVersion: "12.0.0", allowScripts: "" });
  assert.deepEqual(result.failures, []);
  assert.equal(result.allowScripts.status, "not-required");
});
