import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { countUnscannable, maskSecret, scanDiffForSecrets, scanGitHistory } from "../lib/leak-gate.mjs";
import { secretLikeCategory } from "../lib/secret-classifier.mjs";
import { tempDir } from "./fixtures/temp-dir.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// Built at runtime so this file itself carries no credential-shaped literal.
const awsKey = ["AKIA", "Q7ZK3M9XWP2T5VHN"].join("");
const ghToken = ["ghp", "_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("");

test("maskSecret never reveals more than 4 characters", () => {
  assert.equal(maskSecret(awsKey), "AKIA***");
  assert.equal(maskSecret("abc"), "***");
  assert.ok(maskSecret(ghToken).replace(/\*/g, "").length <= 4);
});

test("scanDiffForSecrets finds added secrets with file, commit, and masked sample only", () => {
  const diff = [
    "COMMIT:0123456789abcdef0123456789abcdef01234567",
    "diff --git a/src/a.js b/src/a.js",
    "+++ b/src/a.js",
    "@@ -0,0 +1,2 @@",
    `+const k = "${awsKey}";`,
    "-removed line with nothing",
    `+// token ${ghToken}`
  ].join("\n");
  const findings = scanDiffForSecrets(diff);
  assert.deepEqual(findings.map((f) => f.category).sort(), ["aws-access-key", "github-token"]);
  assert.equal(findings[0].commit, "0123456789ab");
  assert.equal(findings[0].file, "src/a.js");
  const printed = JSON.stringify(findings);
  assert.equal(printed.includes(awsKey), false);
  assert.equal(printed.includes(ghToken), false);
  assert.equal(printed.includes(ghToken.slice(0, 5)), false);
});

test("a removed secret line does not count and context lines are ignored", () => {
  const diff = `COMMIT:aaaaaaaaaaaaaaaa\n+++ b/x.txt\n-${awsKey}\n ${awsKey}\n`;
  assert.deepEqual(scanDiffForSecrets(diff), []);
});

test("countUnscannable counts files that are neither scanned text nor allowed media", () => {
  const files = ["a.md", "b.png", "c.bin", "d.exe", "e.mjs"];
  const result = countUnscannable(files, { isText: (f) => /\.(md|mjs)$/.test(f), allowedBinary: new Set([".png"]) });
  assert.equal(result.count, 2);
  assert.deepEqual(result.files, ["c.bin", "d.exe"]);
});

test("scanGitHistory finds a secret that only exists in an old commit", () => {
  const dir = tempDir("agentchef-leak-");
  const git = (...args) => spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "t@example.invalid");
  git("config", "user.name", "t");
  git("config", "core.hooksPath", os.devNull);
  fs.writeFileSync(path.join(dir, "config.txt"), `key=${awsKey}\n`);
  git("add", ".");
  git("commit", "-q", "-m", "add");
  fs.writeFileSync(path.join(dir, "config.txt"), "key=removed\n");
  git("commit", "-qam", "remove");
  const result = scanGitHistory(dir);
  assert.equal(result.ok, true);
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].file, "config.txt");
  assert.equal(JSON.stringify(result).includes(awsKey), false);
});

test("scanGitHistory reports a repository it cannot read as not ok", () => {
  const dir = tempDir("agentchef-leak-nogit-");
  assert.equal(scanGitHistory(dir).ok, false);
});

test("validate-leak-gate prints PASS or FAIL and never the secret", () => {
  const dir = tempDir("agentchef-leak-cli-");
  const git = (...args) => spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "t@example.invalid");
  git("config", "user.name", "t");
  git("config", "core.hooksPath", os.devNull);
  fs.writeFileSync(path.join(dir, "a.txt"), `k=${awsKey}\n`);
  git("add", ".");
  git("commit", "-q", "-m", "x");
  const cli = path.join(root, "scripts", "validate-leak-gate.mjs");
  const fail = spawnSync(process.execPath, [cli], { cwd: dir, encoding: "utf8" });
  assert.equal(fail.status, 1);
  assert.match(fail.stdout + fail.stderr, /FAIL/);
  assert.equal((fail.stdout + fail.stderr).includes(awsKey), false);
  assert.equal((fail.stdout + fail.stderr).includes(awsKey.slice(0, 6)), false);
  fs.writeFileSync(path.join(dir, "a.txt"), "clean\n");
  git("commit", "-qam", "clean");
  // history still holds the secret, so the gate must still fail after the working tree is clean
  assert.equal(spawnSync(process.execPath, [cli], { cwd: dir, encoding: "utf8" }).status, 1);
  const clean = tempDir("agentchef-leak-clean-");
  spawnSync("git", ["init", "-q"], { cwd: clean });
  fs.writeFileSync(path.join(clean, "a.txt"), "clean\n");
  const pass = spawnSync(process.execPath, [cli, "--no-history"], { cwd: clean, encoding: "utf8" });
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(pass.stdout, /PASS/);
});

test("synthetic fixture values and code-shaped labels are not reported", () => {
  const diff = [
    "COMMIT:bbbbbbbbbbbbbbbb",
    "+++ b/scripts/tests/a.test.mjs",
    `+const a = "${["sk", "-abcdefghijklmnopqrstuvwxyz"].join("")}";`,
    `+const b = "${["AKIA", "IOSFODNN7EXAMPLE"].join("")}";`,
    "+const c = AIza" + "x".repeat(35) + ";",
    "+const token = params.something.longvalue.here;",
    "+if (!password) return passwordValueFromPrompt;"
  ].join("\n");
  assert.deepEqual(scanDiffForSecrets(diff), []);
});

test("an added line that itself starts with '++ ' is scanned, not taken as a file header", () => {
  const diff = [
    "COMMIT:0123456789abcdef0123456789abcdef01234567",
    "diff --git a/notes.md b/notes.md",
    "+++ b/notes.md",
    "@@ -0,0 +1 @@",
    `+++ key ${awsKey}`
  ].join("\n");
  const findings = scanDiffForSecrets(diff);
  assert.deepEqual(findings.map((f) => [f.category, f.file]), [["aws-access-key", "notes.md"]]);
});

test("a labelled key is reported as the key it is; JSON and prefixed names count", () => {
  const key = `AIza${"Sy3dK9fQ2mZx7Lw1Rb8Tn4Vc6Hj0Pg5Ua".padEnd(35, "e")}`;
  assert.equal(secretLikeCategory(`apiKey = "${key}"`), "google-api-key");
  const value = ["hunter2", "correct", "horse"].join("-");
  for (const line of [`DB_PASSWORD=${value}`, `"password": "${value}"`, `"refresh_token": "${value}"`, `PGPASSWORD=${value}`, `AWS_SECRET_ACCESS_KEY=${value}`, `password = process.env.X || "${value}"`, `password: ${value.replaceAll("-", ".")}`, `ŞİFRE=${value}`]) {
    assert.equal(secretLikeCategory(line), "labeled-secret", line.split(/[=:]/)[0]);
  }
  assert.equal(secretLikeCategory("tokenizer: something-longer-here"), null);
  for (const line of ['"input_tokens": 190000', "DB_PASSWORD: process.env.DB_PASSWORD", "next_page_token: response.nextPageToken,", "page_token = response.next_page_token", 'secret = os.environ["X_SECRET"]', "API_TOKEN=${{ secrets.API_TOKEN }}"]) {
    assert.equal(secretLikeCategory(line), null, line);
  }
});
