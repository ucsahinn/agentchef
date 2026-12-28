import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { scaledTimeout } from "../lib/test-timeouts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const windows = process.platform === "win32";
const bash = windows ? "C:\\Program Files\\Git\\bin\\bash.exe" : "bash";
const script = path.join(root, "scripts", "install.sh").replaceAll("\\", "/");

// Sourced through BASH_ENV. Right after the first journaled write (journal
// active, both locks held) the installer shell sends FAULT_SIGNAL to its own
// PID, once.
const shim = `
node() {
  local status=0
  command node "$@" || status=$?
  case "\${1:-}" in
    */operation-journal.mjs)
      printf '%s %s\\n' "\${2:-}" "\${4:-}" >> "$JOURNAL_LOG"
      if [ "\${2:-}" = "applied" ] && [ -n "\${FAULT_SIGNAL:-}" ] && [ ! -e "$JOURNAL_LOG.sent" ]; then
        : > "$JOURNAL_LOG.sent"
        kill -s "$FAULT_SIGNAL" "$$"
      fi
      ;;
  esac
  return "$status"
}
`;

function fixture(context) {
  if (windows && !fs.existsSync(bash)) {
    context.skip("Git Bash is not installed");
    return null;
  }
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-bash-signal-"));
  context.after(() => fs.rmSync(fixtureRoot, { force: true, recursive: true }));
  const posix = (target) => target.replaceAll("\\", "/");
  const codexHome = path.join(fixtureRoot, "codex");
  const agentsHome = path.join(fixtureRoot, "agents");
  const shimPath = path.join(fixtureRoot, "shim.sh");
  const journalLog = path.join(fixtureRoot, "journal.log");
  fs.writeFileSync(shimPath, shim);
  fs.mkdirSync(path.join(fixtureRoot, "home"));
  return {
    fixtureRoot,
    codexHome,
    agentsHome,
    journalLog,
    env: {
      ...process.env,
      HOME: posix(path.join(fixtureRoot, "home")),
      CODEX_HOME: posix(codexHome),
      AGENTS_HOME: posix(agentsHome),
      CLAUDE_CONFIG_DIR: posix(path.join(fixtureRoot, "claude")),
      AGENTCHEF_CODEX_COMMAND: "agentchef-test-missing-command",
      PATH: windows ? `${path.dirname(process.execPath)};${process.env.PATH || process.env.Path || ""}` : process.env.PATH,
      BASH_ENV: posix(shimPath),
      JOURNAL_LOG: posix(journalLog),
      FORCE_COLOR: "0",
      NO_COLOR: "1"
    }
  };
}

function run(state, args, { signal = "", cwd = root } = {}) {
  return spawnSync(bash, [script, "--plain-output", ...args], {
    cwd,
    env: { ...state.env, FAULT_SIGNAL: signal },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: scaledTimeout(300000),
    windowsHide: true
  });
}

for (const [signal, status] of [["HUP", 129], ["INT", 130], ["TERM", 143]]) {
  test(`Unix installer stops and rolls back once on SIG${signal}`, (context) => {
    const state = fixture(context);
    if (!state) return;
    const result = run(state, [], { signal });
    const text = `${result.stdout}\n${result.stderr}`;
    assert.equal(result.status, status, text);
    assert.doesNotMatch(text, /Next steps/, "installer must not continue after a signal");
    const backups = path.join(state.codexHome, "backups");
    const [backup] = fs.readdirSync(backups);
    const journal = JSON.parse(fs.readFileSync(path.join(backups, backup, ".agentchef-operation-journal.json"), "utf8"));
    assert.equal(journal.state, "failed");
    const calls = fs.readFileSync(state.journalLog, "utf8").split("\n");
    assert.equal(calls.filter((line) => line.startsWith("rollback ")).length, 1, calls.join("\n"));
    assert.deepEqual(calls.filter((line) => line.startsWith("finish ")), ["finish failed"]);
    assert.equal(fs.existsSync(path.join(state.codexHome, "AGENTS.md")), false, "rollback must remove the new file");
    assert.equal(fs.existsSync(path.join(state.codexHome, ".agentchef-operation.lock")), false);
    assert.equal(fs.existsSync(path.join(state.agentsHome, ".agentchef-operation.lock")), false);
  });
}

test("Unix installer preflight works when launched from another directory", (context) => {
  const state = fixture(context);
  if (!state) return;
  const result = run(state, ["--dry-run"], { cwd: state.fixtureRoot });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});
