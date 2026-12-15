import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { decide as gitGuard } from "../../plugins/agentchef/scripts/git-bypass-guard.mjs";
import { decide as configGuard } from "../../plugins/agentchef/scripts/config-protection.mjs";

const corpus = JSON.parse(fs.readFileSync(new URL("../../evals/guard-corpus.json", import.meta.url), "utf8"));
const env = {};
const shell = (command) => ({ tool_name: "Bash", tool_input: { command } });

test("G14: the git bypass corpus has zero bypasses and zero false blocks", () => {
  const bypasses = corpus["git-bypass-guard"].block.filter((command) => !gitGuard(shell(command), env));
  const falseBlocks = corpus["git-bypass-guard"].allow.filter((command) => gitGuard(shell(command), env));
  assert.deepEqual(bypasses, []);
  assert.deepEqual(falseBlocks, []);
});

test("G14: negative control: a literal --no-verify match would miss most of the corpus", () => {
  const naive = (command) => command.includes("--no-verify");
  const missedByNaive = corpus["git-bypass-guard"].block.filter((command) => !naive(command));
  assert.ok(missedByNaive.length >= 15, `the corpus is too easy: a literal match misses only ${missedByNaive.length}`);
});

test("G14: the config-protection corpus asks, denies, and allows as listed", () => {
  const exists = () => true;
  const edit = (file_path) => ({ tool_name: "Edit", tool_input: { file_path } });
  const { ask, deny, allow } = corpus["config-protection"];
  assert.deepEqual(ask.filter((file) => configGuard(edit(file), env, exists)?.decision !== "ask"), []);
  assert.deepEqual(deny.filter((file) => configGuard(edit(file), env, exists)?.decision !== "deny"), []);
  assert.deepEqual(allow.filter((file) => configGuard(edit(file), env, exists) !== null), []);
});
