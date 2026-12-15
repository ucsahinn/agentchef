import assert from "node:assert/strict";
import test from "node:test";
import { resolveCodexCommand } from "../lib/codex-exec.mjs";

// npm puts every ancestor node_modules/.bin on PATH; an unrelated package named
// "codex" there (a docs generator, 0.2.3) shadowed OpenAI's CLI and made the
// strict-config check fail only under `npm run`.
const files = {
  "C:\\home\\node_modules\\.bin\\codex.cmd": '@"%~dp0\\..\\codex\\bin\\codex" %*',
  "C:\\npm\\codex.cmd": '"%~dp0\\node_modules\\@openai\\codex\\bin\\codex.js" %*'
};
const fileSystem = {
  statSync: (file) => { if (!(file in files)) throw new Error("ENOENT"); return { isFile: () => true }; },
  readFileSync: (file) => { if (!(file in files)) throw new Error("ENOENT"); return files[file]; }
};

test("an npm shim for an unrelated 'codex' package is skipped in favor of @openai/codex", () => {
  const env = { PATH: "C:\\home\\node_modules\\.bin;C:\\npm" };
  assert.equal(resolveCodexCommand(env, "win32", fileSystem), "C:\\npm\\codex.cmd");
});

test("an explicit override still wins", () => {
  assert.equal(resolveCodexCommand({ AGENTCHEF_TEAM_CODEX_COMMAND: "X:\\codex.exe", PATH: "C:\\npm" }, "win32", fileSystem), "X:\\codex.exe");
});

test("when only the unrelated shim is on PATH it is not returned by the fallback", () => {
  const env = { PATH: "C:\\home\\node_modules\\.bin" };
  assert.equal(resolveCodexCommand(env, "win32", fileSystem), "codex");
});
