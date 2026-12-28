import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { scaledTimeout } from "../lib/test-timeouts.mjs";

const script = fileURLToPath(new URL("../install-pinned-skill.mjs", import.meta.url));
const packageName = "demo-owner/demo-repo";

// A local repository stands in for github.com through git's url.insteadOf.
function fixture() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-pinned-cache-"));
  const origin = path.join(home, "remote", `${packageName}.git`);
  fs.mkdirSync(path.join(origin, "demo-skill"), { recursive: true });
  fs.writeFileSync(path.join(origin, "demo-skill", "SKILL.md"), "---\nname: demo-skill\ndescription: demo\n---\n# demo\n");
  const gitConfig = path.join(home, "gitconfig");
  fs.writeFileSync(gitConfig, "");
  const env = { ...process.env, GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: origin, env, encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git("init", "--quiet");
  git("add", ".");
  git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "--quiet", "-m", "skill");
  const commit = git("rev-parse", "HEAD");
  const codexHome = path.join(home, ".codex");
  const key = crypto.createHash("sha256").update(`${packageName}@${commit}:shallow`).digest("hex");
  return { home, env, commit, codexHome, cache: path.join(codexHome, "cache", "pinned-skill-sources", key) };
}

function verify(state, { offline = false, preload = null } = {}) {
  const remote = offline ? path.join(state.home, "no-such-remote") : path.join(state.home, "remote");
  return spawnSync(process.execPath, [
    ...(preload ? ["--import", `data:text/javascript,${encodeURIComponent(preload)}`] : []),
    script, "--package", packageName, "--commit", state.commit, "--skill", "demo-skill", "--cli-version", "1.0.0", "--verify-only"
  ], {
    encoding: "utf8",
    windowsHide: true,
    timeout: scaledTimeout(60_000),
    env: {
      ...state.env,
      CODEX_HOME: state.codexHome,
      AGENTS_HOME: path.join(state.home, ".agents"),
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: `url.${pathToFileURL(remote).href}/.insteadOf`,
      GIT_CONFIG_VALUE_0: "https://github.com/"
    }
  });
}

test("the source cache is published when the temporary directory is on another volume", () => {
  const state = fixture();
  // Windows and Linux both refuse a rename across volumes with EXDEV.
  const crossVolume = `
    import fs from "node:fs";
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (String(from).includes("agentchef-pinned-skill-") && String(to).includes("pinned-skill-sources")) {
        throw Object.assign(new Error("EXDEV: cross-device link not permitted"), { code: "EXDEV" });
      }
      return rename(from, to);
    };`;
  const first = verify(state, { preload: crossVolume });
  assert.equal(first.status, 0, first.stderr);
  assert.ok(fs.existsSync(path.join(state.cache, "demo-skill", "SKILL.md")));
  assert.deepEqual(fs.readdirSync(path.dirname(state.cache)), [path.basename(state.cache)], "no staging directory is left");
  const cached = verify(state, { offline: true });
  assert.equal(cached.status, 0, cached.stderr);
  fs.rmSync(state.home, { recursive: true, force: true });
});

test("a changed source cache of ours is replaced; a directory without our receipt is left alone", () => {
  const state = fixture();
  assert.equal(verify(state).status, 0);
  fs.writeFileSync(path.join(state.cache, "demo-skill", "SKILL.md"), "tampered\n");
  const refetched = verify(state);
  assert.equal(refetched.status, 0, refetched.stderr);
  assert.match(fs.readFileSync(path.join(state.cache, "demo-skill", "SKILL.md"), "utf8"), /name: demo-skill/);
  const cached = verify(state, { offline: true });
  assert.equal(cached.status, 0, cached.stderr);

  fs.rmSync(path.join(state.cache, ".agentchef-pinned-source.json"));
  fs.writeFileSync(path.join(state.cache, "mine.txt"), "mine\n");
  assert.equal(verify(state).status, 0);
  assert.equal(fs.readFileSync(path.join(state.cache, "mine.txt"), "utf8"), "mine\n");
  fs.rmSync(state.home, { recursive: true, force: true });
});
