import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { KNOWN_LEGACY_FILE_SHA256 } from "../lib/global-git-guards.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const template = path.join(repoRoot, "templates", "git", "pre-commit");

function gitDirectory() {
  const lookup = spawnSync(process.platform === "win32" ? "where" : "which", ["git"], { encoding: "utf8", windowsHide: true });
  const first = (lookup.stdout || "").split(/\r?\n/).map((line) => line.trim()).find(Boolean);
  return first ? path.dirname(first) : null;
}

// A repository with one staged, harmless file and a PATH that has node and git but no gitleaks.
function stagedRepository(t) {
  const gitDir = gitDirectory();
  if (!gitDir) { t.skip("git is not on PATH"); return null; }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-precommit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
  assert.equal(git("init", "-q").status, 0);
  fs.writeFileSync(path.join(root, "readme.txt"), "hello\n");
  assert.equal(git("add", "readme.txt").status, 0);
  const binDirs = [path.dirname(process.execPath), gitDir];
  const gitleaksOnPath = binDirs.some((dir) => ["gitleaks", "gitleaks.exe"].some((name) => fs.existsSync(path.join(dir, name))));
  if (gitleaksOnPath) { t.skip("gitleaks shares a directory with node or git; cannot hide it"); return null; }
  return { root, pathValue: binDirs.join(path.delimiter) };
}

function runHook(repo, extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  for (const key of Object.keys(env)) if (key.toUpperCase() === "PATH") delete env[key];
  env.PATH = repo.pathValue;
  return spawnSync(process.execPath, [template], { cwd: repo.root, env, encoding: "utf8", windowsHide: true });
}

test("G3: a missing gitleaks blocks the commit instead of skipping the secret scan", (t) => {
  const repo = stagedRepository(t);
  if (!repo) return;
  const result = runHook(repo);
  assert.equal(result.status, 1, `expected a blocked commit, got ${result.status}: ${result.stdout}${result.stderr}`);
  assert.match(result.stderr, /gitleaks/i);
  assert.match(result.stderr, /AGENTCHEF_ALLOW_NO_GITLEAKS=1/);
});

test("G3: AGENTCHEF_ALLOW_NO_GITLEAKS=1 is the explicit, visible escape", (t) => {
  const repo = stagedRepository(t);
  if (!repo) return;
  const result = runHook(repo, { AGENTCHEF_ALLOW_NO_GITLEAKS: "1" });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.stderr, /not scanned/i);
});

test("G3: the 1.13.1 hook (allowed commits without gitleaks) stays a known AgentChef-owned version", () => {
  const shipped = spawnSync("git", ["show", "3b303e5:templates/git/pre-commit"], { cwd: repoRoot, encoding: "buffer", windowsHide: true });
  const known = KNOWN_LEGACY_FILE_SHA256["pre-commit-hook"];
  assert.ok(known.includes("19bcc15d7759a5d621e59ccd31747a3991a1eb71def5c33d79a0ba1f863c73bc"));
  if (shipped.status === 0) {
    assert.ok(known.includes(crypto.createHash("sha256").update(shipped.stdout).digest("hex")));
  }
  const current = crypto.createHash("sha256").update(fs.readFileSync(template)).digest("hex");
  assert.ok(!known.includes(current), "the current template must not be listed as a legacy version");
});
