import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { decide } from "../../plugins/agentchef/scripts/git-bypass-guard.mjs";

const hook = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "plugins", "agentchef", "scripts", "git-bypass-guard.mjs");
const bash = (command) => ({ tool_name: "Bash", tool_input: { command } });
const encoded = (text) => Buffer.from(text, "utf16le").toString("base64");

const BLOCKED = [
  ["long flag", "git commit --no-verify -m wip"],
  ["quoted -C path", 'git -C "C:/My Project" commit -n -m wip'],
  ["short flag before a heredoc message", "git commit -nm \"$(cat <<'EOF'\nfix\nEOF\n)\""],
  ["short flag after a substituted message", 'git commit -m "$(date)" -n'],
  ["short flag after a nested quote", 'git commit -m "$(cat "a b")" -n'],
  ["short flag on a continued line", "git commit -m wip \\\n  -n"],
  ["quoted -C path with parentheses", 'git -C "C:/Program Files (x86)/a" commit -n'],
  ["quoted -C path with an ampersand", 'git -C "C:/R&D/a" commit --no-verify'],
  ["substituted -C path", 'git -C "$(pwd)" commit -n -m x'],
  ["unquoted substituted -C path", "git -C $(pwd) commit -n -m x"],
  ["two quoted -C paths", 'git -C "a (1)" -C "b (2)" commit -n -m x'],
  ["PowerShell -C path ending in a backslash", 'git -C "C:\\My Repo\\" commit --no-verify -m wip; echo "done"'],
  ["-c value with parentheses", 'git -c user.name="Bot (CI)" commit -n -m x'],
  ["-c value before a quoted -C path", 'git -c a=b -C "x (y)" commit -n -m x'],
  ["alias that skips the hooks", 'git -c alias.x="!git commit --no-verify" x'],
  ["quoted one-shot hooksPath value", 'git -c core.hooksPath="/x (y)" commit -m x'],
  ["real command between two quoted strings", 'rg "git -C " docs; git commit --no-verify; echo "done"'],
  ["pwsh -C command", 'pwsh -C "git commit --no-verify -m wip"'],
  ["command inside a -C path", 'git -C "$(git config core.hooksPath /x)" status'],
  ["attached -C path", "git -C/tmp/repo commit -n -m x"],
  ["attached quoted -C path", 'git -C"C:/a (1)" commit -n -m x'],
  ["attached -c value", "git -cuser.name=Bot commit -n -m x"],
  ["hooksPath unset after --global", "git config --global unset core.hooksPath"],
  ["hooksPath unset subcommand", "git config unset --global core.hooksPath"],
  ["core section removal", "git config --global --remove-section core"],
  ["push hooks", "git push --no-verify origin main"],
  ["merge hooks", "git merge --no-verify feature"],
  ["short flag", "git commit -n -m wip"],
  ["short flag cluster", "git commit -anm wip"],
  ["one-shot hooksPath", "git -c core.hooksPath=/dev/null commit -m wip"],
  ["one-shot hooksPath, quoted", 'git -c "core.hooksPath=" commit -m wip'],
  ["global hooksPath write", 'git config --global core.hooksPath ""'],
  ["hooksPath unset", "git config --global --unset core.hooksPath"],
  ["hooksPath via env", '$env:GIT_CONFIG_COUNT=1; $env:GIT_CONFIG_KEY_0="core.hooksPath"; $env:GIT_CONFIG_VALUE_0=""; git commit -m wip'],
  ["flag in a variable", 'f=--no-verify; git commit $f -m wip'],
  ["split string", '$f = "--no-" + "verify"; git commit $f -m wip'],
  ["caret-split word (cmd)", "git commit --no-ve^rify -m wip"],
  ["nested shell", "pwsh -NoProfile -c \"git commit --no-verify -m wip\""],
  ["encoded command", `powershell -EncodedCommand ${encoded("git commit --no-verify -m wip")}`],
  ["git.exe", "git.exe commit --no-verify -m wip"],
  ["abbreviated flag", "git commit --no-verif -m wip"],
  ["short abbreviation", "git push --no-ve origin main"],
  ["variable fragment", 'git commit "--no-$x" -m wip'],
  ["backslash-split key", "git config --global core.hooks\\Path /tmp/none"],
  ["global config override", "GIT_CONFIG_GLOBAL=/tmp/empty git commit -m wip"],
  ["husky off", "HUSKY=0 git commit -m wip"],
  ["delete hooks dir", "rm -rf .git/hooks"],
  ["move global hooks", "Move-Item ~/.githooks ~/.githooks.off"],
  ["hooksPath write inside a message substitution", 'git commit -m "$(git config core.hooksPath /x)"'],
  ["hooks dir removal inside a message substitution", 'git commit -m "$(rm -rf .git/hooks)"'],
  ["husky off in a separate PowerShell statement", '$env:HUSKY=0; git commit -m wip'],
  ["husky off via SetEnvironmentVariable", "[Environment]::SetEnvironmentVariable('HUSKY','0'); git push"],
  ["hooksPath write after global options", "git -C repo config core.hooksPath /tmp/none"],
  ["printed text piped into a shell", 'echo "git commit --no-verify -m x" | bash'],
  ["printed text saved to a file", 'echo "git commit --no-verify -m x" > x.sh; bash x.sh'],
  ["printed text evaluated", 'eval "$(echo "git commit --no-verify")"'],
  ["printed text piped through a filter into a shell", 'echo "git push --no-verify" | head -1 | sh'],
  ["real command after printed text", 'echo "start"; git commit --no-verify -m x'],
  ["real command between two prints", 'echo "a"; git commit --no-verify -m x; echo "b"'],
  ["escaped quote around a real command", 'echo \\"; git commit --no-verify; echo "x"'],
  ["apostrophe in a comment before a real command", "echo hi # it's\ngit commit --no-verify\necho 'x'"],
  ["search that runs a program on each file", 'rg --pre "git commit --no-verify" x notes.txt'],
  ["search output run as a command",'grep "git commit --no-verify" notes.txt | xargs -I{} sh -c "{}"']
];

const ALLOWED = [
  ["plain commit", "git commit -m wip"],
  ["-n inside the message", 'git commit -m "handle the -n flag"'],
  ["--no-verify inside the message", "git commit -m 'document --no-verify ban'"],
  ["quoted -C path, ordinary commit", 'git -C "C:/Program Files (x86)/a" commit -m "note -n"'],
  ["-c identity, ordinary commit", 'git -c user.name="Bot (CI)" commit -m "note -n"'],
  ["attached message", 'git commit -m"pin deps"'],
  ["attached bare message", "git commit -mpin"],
  ["untracked-files value", "git commit -uno -m x"],
  ["read the key with a redirect", "git config core.hooksPath 2>/dev/null"],
  ["read the key with the get subcommand", "git config get core.hooksPath"],
  ["push dry run", "git push -n origin main"],
  ["log count", "git log --oneline -n 5"],
  ["read hooksPath", "git config --get core.hooksPath"],
  ["list config", "git config --global --list"],
  ["no git at all", "echo --no-verify"],
  ["npm", "npm test -- --no-verify"],
  ["amend", "git commit --amend --no-edit"],
  ["-n after a message in a later command", "git commit -m x; ls -n"],
  ["list hooks dir", "ls .git/hooks"],
  ["verbose commit", "git commit -v -m wip"],
  ["search for the key with rg", "rg core.hooksPath docs/"],
  ["search for the key with grep", "grep -rn core.hooksPath scripts"],
  ["read the key without --get", "git config core.hooksPath"],
  ["husky path staged before a commit", "git add .husky/pre-commit && git commit -m y"],
  ["log grep for the word commit with a count", "git log --grep=commit -n 5"],
  ["heredoc message naming the flags", "git commit -m \"$(cat <<'EOF'\nfix: ban \"--no-verify\" and core.hooksPath\nEOF\n)\""],
  ["printed command", 'echo "git commit --no-verify"'],
  ["searched command", 'rg -n "git commit --no-verify" docs | head -5'],
  ["searched command, errors hidden", "grep -rn 'git push --no-verify' docs 2>/dev/null"]
];

for (const [name, command] of BLOCKED) {
  test(`G2 blocks: ${name}`, () => {
    const reason = decide(bash(command), {});
    assert.ok(reason, `expected a block for: ${command}`);
    assert.match(reason, /agentchef git guard/);
  });
}

for (const [name, command] of ALLOWED) {
  test(`G2 allows: ${name}`, () => {
    assert.equal(decide(bash(command), {}), null, `unexpected block for: ${command}`);
  });
}

test("G2: PowerShell tool and array-form commands are checked too", () => {
  assert.ok(decide({ tool_name: "PowerShell", tool_input: { command: "git commit --no-verify -m wip" } }, {}));
  assert.ok(decide({ tool_name: "Bash", tool_input: { command: ["git", "commit", "--no-verify", "-m", "wip"] } }, {}));
});

test("G2: other tools, unreadable input, and the off switch pass", () => {
  assert.equal(decide({ tool_name: "Write", tool_input: { content: "git commit --no-verify" } }, {}), null);
  assert.equal(decide(null, {}), null);
  assert.equal(decide(bash("git commit --no-verify -m wip"), { AGENTCHEF_GIT_BYPASS_GUARD: "off" }), null);
});

test("G2: the hook process exits 2 with the reason on stderr, and 0 for allowed or broken input", () => {
  const run = (input) => spawnSync(process.execPath, [hook], { input, encoding: "utf8", windowsHide: true, env: { ...process.env, AGENTCHEF_GIT_BYPASS_GUARD: "" } });
  const blocked = run(JSON.stringify(bash("git commit --no-verify -m wip")));
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /agentchef git guard/);
  assert.equal(run(JSON.stringify(bash("git status"))).status, 0);
  assert.equal(run("not json").status, 0);
});

test("G2: flags in an attached message and in patch text are not commands", () => {
  assert.equal(decide(bash('git commit -am "support head -n"'), {}), null);
  assert.equal(decide({ tool_name: "apply_patch", tool_input: { command: "+git commit --no-verify" } }, {}), null);
});

test("G2: the Codex hook command passes exit code 2 through on Windows", { skip: process.platform !== "win32" }, () => {
  const pluginRoot = path.resolve(path.dirname(hook), "..");
  const { hooks } = JSON.parse(fs.readFileSync(path.join(pluginRoot, "hooks", "git-bypass-guard.json"), "utf8"));
  const [{ matcher, hooks: [{ commandWindows }] }] = hooks.PreToolUse;
  assert.match("Bash", new RegExp(matcher));
  const run = (command) => spawnSync(commandWindows, { shell: true, input: JSON.stringify(bash(command)), encoding: "utf8", windowsHide: true, env: { ...process.env, PLUGIN_ROOT: pluginRoot, AGENTCHEF_GIT_BYPASS_GUARD: "" } });
  assert.equal(run("git commit --no-verify -m wip").status, 2);
  assert.equal(run("git status").status, 0);
});

test("G2: repeated git options are matched in linear time", () => {
  const started = Date.now();
  decide(bash(`git ${"-C a ".repeat(400)}${'-c "a" '.repeat(400)}x`), {});
  decide(bash(`git ${"--x=1 ".repeat(400)}x`), {});
  assert.ok(Date.now() - started < 1000);
});

test("G2: git by its full path, a shell-read heredoc, and short encoded flags are checked", () => {
  const encoded = Buffer.from("git commit --no-verify", "utf16le").toString("base64");
  for (const command of [
    '& "C:\\Program Files\\Git\\cmd\\git.exe" commit --no-verify -m wip',
    "D:\\tools\\git\\cmd\\git.exe commit -n -m wip",
    '"/usr/bin/git" commit -n',
    '"git" commit -n',
    "git pull --no-verify",
    "bash <<'EOF'\ngit commit --no-verify\nEOF",
    "cat <<'EOF' | bash\ngit commit --no-verify\nEOF",
    "echo hi\nsudo /bin/sh -s <<'EOF'\ngit commit -n\nEOF",
    `pwsh -ec ${encoded}`,
    `powershell -encod ${encoded}`,
    "rd /s /q .git\\hooks",
    "/bin/rm -rf .git/hooks",
    "$G -c core.hooksPath=/dev/null commit",
    'gh pr create --body "$(git commit --no-verify)"',
    "git commit -F - <<'EOF' --no-verify\nnote\nEOF",
    'bash -c "git commit --no-verify -m x; ls /opt/git" && echo ok',
    'bash -c "/usr/bin/git commit --no-verify /opt/git" && echo ok',
    "grep x <(git -c core.hooksPath=/dev/null commit -m y)",
    "git -c core.hooksPath=D:\\x\\git commit -m y"
  ]) assert.ok(decide(bash(command), {}), command);
});

test("G2: reading, searching, and describing hooks is not switching them off", () => {
  for (const command of [
    "grep -ri hooksPath .githooks",
    "docker run --rm -v ./.githooks:/x img",
    "grep -c core.hooksPath file",
    "git config core.hooksPath # read it",
    'gh pr create --title "guard" --body "blocks git push --no-verify"',
    "cat <<'EOF' > notes.md\ngit commit --no-verify\nEOF",
    '& "C:\\Program Files\\Git\\cmd\\git.exe" status'
  ]) assert.equal(decide(bash(command), {}), null, command);
});

const powershell = (command) => ({ tool_name: "PowerShell", tool_input: { command } });

test("G2: a quoted short flag is the same flag, and a message that is only -n is not one", () => {
  for (const command of ["git commit '-n' -m x", 'git commit "-n"', "git commit '-anm' x", "git commit -m x '-n'"]) {
    assert.ok(decide(bash(command), {}), command);
  }
  for (const command of ['git commit -m "-n"', "git commit -m '-n'"]) {
    assert.equal(decide(bash(command), {}), null, command);
  }
});

test("G2: very long input is decided in under a second", () => {
  const inputs = [];
  for (const size of [150000, 300000]) {
    for (const unit of ["A", "\\", "a\\", "\n", " ", "; \n"]) inputs.push("echo " + unit.repeat(Math.ceil(size / unit.length)));
    inputs.push("git commit -m x " + "A".repeat(size));
  }
  inputs.push("git commit " + "-m @'\n".repeat(20000));
  inputs.push("git commit " + "rm ".repeat(50000), "git commit " + "<<'A'\n".repeat(25000), "cat <<'A'\n" + "\n".repeat(150000));
  inputs.push("cat <<'A'\nx\nA\n".repeat(20000)); // one end word used by every heredoc
  for (const command of inputs) {
    for (const input of [bash(command), powershell(command)]) {
      // Processor time, and up to three tries: it still grows on a busy machine, real slowness is slow every time.
      let took = Infinity;
      for (let attempt = 0; attempt < 3 && took >= 1000; attempt += 1) {
        const started = process.cpuUsage();
        decide(input, {});
        const used = process.cpuUsage(started);
        took = Math.min(took, (used.user + used.system) / 1000);
      }
      assert.ok(took < 1000, took + " ms for " + input.tool_name + " " + JSON.stringify(command.slice(0, 24)) + " x " + command.length);
    }
  }
});

test("G2: a PowerShell here-string that names a flag is blocked: a known false block, never a bypass", () => {
  for (const command of [
    "git commit -m @'\nban --no-verify and core.hooksPath\n'@",
    "git commit -m @\"\nban --no-verify\n\"@",
    "git add a; git commit `\n  -m @'\n--no-verify\n'@",
    "gh pr create --title x --body @'\ngit push --no-verify is blocked\n'@"
  ]) assert.ok(decide(powershell(command), {}), command);
});

test("G2: a here-string does not hide what runs", () => {
  for (const command of [
    "git commit -m @'\nnote\n'@ --no-verify",
    "git commit -m @'\nnote --no-verify\n'@ -n",
    "git commit -nm @'\nnote\n'@",
    "@'\ngit commit --no-verify\n'@ | iex",
    "@'\ngit commit --no-verify\n'@ | pwsh -",
    "$s = @'\ngit commit --no-verify\n'@; iex $s",
    "git status; pwsh -com @'\ngit commit --no-verify\n'@",
    "git commit -m @\"\n$(git commit --no-verify)\n\"@",
    "# git commit -m @'\ngit commit --no-verify\n'@'",
    "git commit -m \"a @'\n\"; git commit --no-verify; \"\n'@\""
  ]) assert.ok(decide(powershell(command), {}), command);
  // Bash ends a single-quoted string at the first quote, so nothing is skipped there.
  assert.ok(decide(bash("git commit -m @'\na' --no-verify 'b\n'@"), {}));
});

test("G2: PowerShell reads a backslash before a quote literally", () => {
  const command = 'git commit -m "C:\\dir\\" --no-verify; echo "done"';
  assert.ok(decide(powershell(command), {}), command);
  assert.equal(decide(bash('git commit -m "say \\" --no-verify \\" here"'), {}), null);
  assert.equal(decide(powershell("git commit -m 'it''s -n'"), {}), null);
});

test("a shell command prefix that ends in m is not a message, and an ANSI-C quoted flag is a flag", () => {
  const flag = ["--no", "verify"].join("-");
  const run = (command) => decide({ tool_name: "Bash", tool_input: { command } }, {});
  for (const name of ["-com", "-comm", "-Com"]) assert.ok(run(`pwsh ${name} "git commit ${flag} -m x"`), name);
  assert.ok(run("git commit $'-n' -m x"));
  assert.equal(run(`git commit -am "why ${flag} is banned"`), null);
});

test("a short flag split by quotes or a backslash is the same flag", () => {
  for (const command of ["git commit \"-\"n -m x", "git commit '-'n -m x", "git commit \\-n -m x", "git commit -\\n -m x"]) {
    assert.ok(decide(bash(command), {}), command);
  }
  assert.equal(decide(bash("git commit -m \"\\-n in a note\""), {}), null);
  // Known limit: a flag hidden in an escape code or a variable is not decoded.
  for (const command of ["git commit $'\\x2dn' -m x", "F=-n; git commit $F -m x"]) {
    assert.equal(decide(bash(command), {}), null, command);
  }
});

for (const [name, tool_name, command, blocked] of [
  [
    "a here-string given to pwsh -com inside a git condition is run",
    "PowerShell",
    "if (git status) { pwsh -com @'\ngit commit @F\n'@ }",
    true
  ],
  [
    "-m@' without a space opens no here-string",
    "PowerShell",
    "git commit -m@'\nfoo' @F #\n'@'",
    true
  ],
  [
    "a comment right after a string opens no here-string",
    "PowerShell",
    "'a'# git commit -m @'\ngit commit @F\n'@'",
    true
  ],
  [
    "a searched flag is not unquoted",
    "Bash",
    "grep -rn -- \"@F\" docs; git commit -m x",
    false
  ],
  [
    "an unclosed heredoc in quotes does not swallow a later one",
    "Bash",
    "grep \"<<'EOF'\" a.md\ncat <<'END' > n.md\ngit commit @F\nEND",
    false
  ],
  [
    "an ANSI-C quoted message is a message",
    "Bash",
    "git commit -m $'drop \\'-n\\' flag'",
    false
  ],
  [
    "a quoted verb is the same verb",
    "Bash",
    "git \"commit\" -n -m x",
    true
  ],
  [
    "a backtick before a flag is dropped by PowerShell",
    "PowerShell",
    "git commit `-n -m x",
    true
  ],
  [
    "bash -cm runs its argument",
    "Bash",
    "bash -cm \"git commit @F\"",
    true
  ],
  [
    "an empty heredoc hides nothing",
    "Bash",
    "cat <<'A'\nA\ngit commit @F\nA",
    true
  ]
]) {
  test(`G2 review: ${name}`, () => {
    const text = command.replaceAll("@F", ["--no", "verify"].join("-"));
    assert.equal(Boolean(decide({ tool_name, tool_input: { command: text } }, {})), blocked, text);
  });
}

test("a heredoc opener inside quotes or a comment hides nothing, and an alias value is checked", () => {
  const flag = ["--no", "verify"].join("-");
  for (const command of [
    `echo "<<'A'"\ngit commit ${flag} -m x\nA`,
    `# <<'A'\ngit commit ${flag} -m x\nA`,
    `echo "$(date)" "<<'A'"\ngit commit ${flag} -m x\nA`,
    `git -c alias.x='commit ${flag}' x`
  ]) assert.ok(decide(bash(command), {}), command);
  for (const command of [
    `git commit -m "$(cat <<'EOF'\nwhy ${flag} is banned\n\nit's fine\nEOF\n)"`,
    `git add a && git commit -m "$(cat <<'EOF'\n${flag}\nEOF\n)" && git status`,
    `cat > note.md <<'EOF'\n${flag}\nEOF\ngit commit -m x`,
    `git -c user.name='A commit bot' commit -m x`
  ]) assert.equal(decide(bash(command), {}), null, command);
});

test("the second review: text that only looks like a message or a heredoc is checked", () => {
  const flag = ["--no", "verify"].join("-");
  for (const command of [
    `cat <<'A'\nA x\ncat <<'B'\nA\ngit commit ${flag} -m x\nB`, `true '-m'\ngit commit ${flag} -m x`, `git commit -F '-m' ${flag}`,
    `true " -m $'"; git commit ${flag}; true "'"`, `cat <<<'A'\ngit commit ${flag} -m x\nA`, `ls -m\ngit commit ${flag} -m x`,
    `eval "$(cat <<'A'\ngit commit ${flag}\nA\n)"`
  ]) assert.ok(decide(bash(command), {}), command);
  for (const command of [
    `git commit --% -m @'\ngit commit ${flag} #\n'@'`, `git commit -m @'\na" ${flag} -m "b\n'@`,
    `& { iex $args[-1] } 'x; git commit x' -m @'\ngit commit ${flag}\n'@`
  ]) assert.ok(decide(powershell(command), {}), command);
  assert.equal(decide(bash(`gh pr create --title "Fix #12" --body-file - <<'EOF'\nNever run git commit ${flag}.\nEOF`), {}), null);
});

test("known limit: a short flag after a closed PowerShell here-string message is not seen", () => {
  // The released guard has the same gap. Close it only with another reading in decide, never by dropping text.
  assert.equal(decide(powershell("git commit -m @'\nnote\n'@ -n"), {}), null);
});
