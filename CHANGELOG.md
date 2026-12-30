# Changelog

## 1.14.10 - 2026-12-30

- Git guard: a quoted or split `-n`, a quoted verb, `bash -cm`, `pwsh -com`, and
  alias values are checked, and very long commands no longer outlast its time
  limit. Commands that write the guard's own flags in a heredoc are blocked more
  often; write such text with the Write tool. A PowerShell here-string message
  that names a flag is still blocked.
- Guard hooks on Claude Code have 60 s; a hook that ran out of time let the call
  through. The Codex hook is unchanged, so it needs no new review.
- Config guard: asks before a hook timeout is lowered, a guard hook is moved to
  the background, or the sandbox is loosened.
- Verifier gate: finds the prompt of a very long turn, counts edits by a
  coordinator's worker, and ignores failed edits and failed verifier runs.
- Team runs: a stopped or failed worker no longer keeps its write scope locked, a
  cancelled task id can be planned again, and write scopes written as a markdown
  list work. A failed follow-up turn no longer discards the finished first turn.
  Stopping a worker or a timed-out check on Windows stops its child processes too,
  but only those proven to belong to it.
  A worker that could not be stopped keeps its write scope until it is gone and the
  run is aborted again.
- Routing hint: words inside a link no longer choose the route; a bot that fails on
  a YouTube link is a bug, not channel work.

## 1.14.9 - 2026-12-28

- Team runs: a worker that moves a file out of its write scope is caught; the old
  copy was deleted and the run reported success. Patches no longer depend on your
  `diff.noprefix` setting, which put files in the wrong folder. Set-aside work is
  checked before the worktree is reset, a failed integration can be run again, and
  `npm` checks work on Windows. `writeScope` accepts `folder/**`.
- Reviewer agents end with `PASS`, `WARN`, or `BLOCKED`, the words the board
  accepts; `Approve` and `Block` were rejected.
- Git guard: `git` called by its full path, a heredoc read by a shell, `git pull
  --no-verify`, `rd`, and short `-EncodedCommand` forms are checked. Searching for
  or describing the flags is no longer blocked. Its time limit is 30 s, because a
  busy machine ran out of 10 s and the command passed unchecked.
- Serena: a slow start no longer costs the session its Serena server, errors name
  their cause, and a session opened in the home folder is refused instead of
  indexing all of it.
- Permission rules: `Get-Content` and `Select-String` lose their allow rule on
  Claude Code, and `rg`, `Where-Object`, `git diff`, `git log`, and `git show` on both CLIs, because it
  skipped the CLI's own path and `--output` checks. `git push --prune` asks. An
  allow rule you removed stays removed on update. Your own `forbidden` and `prompt`
  rules in Codex's `default.rules` survive an update; it dropped them before. Allow
  rules are not carried over, and the installer says how many stayed in the backup.
- Session end: the settings fragment gives Claude Code's session-end hooks 15 s;
  a plugin hook had 1.5 s, too little for the process sweep.
- Update: the installer may take 15 minutes instead of 5, and the Codex plugin is
  refreshed once instead of twice.
- Installer: a warning on stderr no longer aborts or rolls back a good install, a
  failed install releases its locks and restores files, and Ctrl+C or a hangup stops
  `install.sh` instead of letting it continue.
- Migration, repair, and removal: a `config.toml` with Windows line endings keeps
  your tables, and skills you edited are no longer removed. Multi-line approval rules
  are checked. A doctor that cannot read `settings.json` says so.
- Codex workers: MCP servers written inline are switched off too, and database
  connection variables are no longer passed on. Of the `CODEX_*` and `AGENTCHEF_*`
  variables with a secret-like name, only Codex's own login variables remain.
- Secret scan of team work: files Git treats as binary, such as UTF-16 text, are
  scanned too, and one over 16 MiB is rejected. A match while an interrupted fix is
  recovered stops the run instead of resetting the worktree. Long runs of text no
  longer stall the scan.
- `install.sh`: a signal that arrives while the lock is taken leaves none behind, and
  a failed install without backup restores the global Git settings.
- Routing: "projeyi zip yap", "sitenin guvenligini kontrol et", "godot projesini
  commit et", and sequence diagrams reach the right tool or none.

## 1.14.8 - 2026-12-28

- Codex settings: an update keeps your values in `features`, `memories`, `agents`,
  and `windows`, and your own `shell_environment_policy.exclude` entries. It
  replaced those tables whole before. A table written as `features.x = ...` or
  `windows = { ... }` no longer ends up defined twice, and a table header inside a
  multi-line value is no longer taken for a table.
- Team runs: resuming an interrupted Codex worker works on current Codex, which
  rejects the old `-c profile=` form.
- Install and update: a Codex plugin refresh that timed out is tried again before
  the result is checked, and a failure names its cause and the command to run. When
  Claude Code's plugin registration fails, the installer keeps the files, reports
  `attention`, and exits 3; it reported success before.
- Install checks: scripts run from a folder reached through a junction or symlink
  no longer exit 0 without doing anything. The install check names Codex tables it
  cannot manage because they have no `[table]` header.
- Process cleanup: `--cleanup-stale --apply` no longer selects a program that only
  mentions an MCP server's name, or a server whose parent is still running, and a
  tree kill no longer reaches a process that is not an MCP server.
- Rollback: partially written files are restored, with a copy kept, and a target is
  no longer deleted before its backup is in place. One entry that cannot be restored
  no longer stops the rest. Repair reports `attention` when the Codex plugin cache
  is still stale.
- Codex profiles: the launcher no longer fails when a server the profile lists was
  removed from `config.toml`.
- Status: the repair hint names the Codex home it inspected, not the default one,
  and the Serena probe sends its token only to a proven manager.
- Serena pool: Codex and Claude copies at different versions no longer shut down
  each other's manager; each version runs its own until idle. A tool call that
  timed out or lost its connection after being sent is no longer run a second time.
- Token use: the agent guide moved from `docs/agents.md` to `docs/agent-catalog.md`.
  On Windows, Claude Code read the old name as a folder's `AGENTS.md` and loaded
  the whole page. A short pointer stays at the old address.
- Routing: requests about token savings or memory leaks no longer suggest a
  security review.
- CI: `actions/setup-node` v7.2.0.
- Verifier gate: an edit by a helper that a later prompt resumed counts in that
  later turn, and hook records written out of time order no longer affect it.

## 1.14.7 - 2026-12-26

- Claude Code permissions: the `git push <remote> :<ref>` ask rule from 1.14.6 is
  gone, and an update removes it. Claude Code read its trailing `:*` as a literal
  prefix, so it never matched and printed a warning. That form of remote branch
  deletion now follows the permission mode; `--delete` and `-d` still ask.
- Verifier gate: files a helper agent changed count as edits, so the verifier is
  required for them too.

## 1.14.6 - 2026-12-26

- Codex git guard: on Windows the hook now blocks. PowerShell turned its exit
  code 2 into 1, which Codex does not treat as a block. The guard also covers
  every Codex shell tool, sees `-n` around a heredoc or substituted message, on a
  continued line, and after a quoted `git -C "path"`, and catches
  `git config unset core.hooksPath`. Attached messages (`-m"text"`), `-uno`, and
  patch text no longer block.
- Claude Code permissions: the `-f`, `-uf`, `-fu`, and refspec forms of
  force push and remote branch deletion ask too, also after `git -C <dir>`.
  `rg --hostname-bin` and `gitleaks --redact=` ask, and the critical questions
  also cover the PowerShell tool.
- Claude Code permissions: the credential-file deny rules cover every drive, not
  only the opened folder, and add the GitHub, Codex, and Claude sign-in files.
- Config protection asks before a settings edit that removes a hook or deny rule,
  switches hooks off, or opens the sandbox or approval policy.
- Secret detection: names such as `DB_PASSWORD`, quoted JSON names, and Turkish
  names count; a key-shaped value is reported as the key it is. A plain
  environment lookup is no longer reported.
- Team runs: a paused run still applies abort, time limits, and lease renewal; a
  worker the supervisor stopped is not started again; output above 1 MiB no
  longer fails a step; one failed progress write no longer ends the supervisor.
- Team runs: a process check that times out no longer makes a live worker or
  supervisor count as dead, which could start a second one.
- Locks: a lock left without an owner, or whose process id now belongs to another
  program, is taken over. Coordination notes keep ordinary sentences that contain
  "session" or "memory".
- Updates: `agentchef update` verifies the target it updated, retries a slow
  Codex plugin list once, and names the command that finishes the refresh.
  Verification no longer reports comments or retired tables as drift.
- The request map is not loaded again when a session resumes, and the spawn guard
  recognizes Turkish words at a word boundary.
- Tests remove their scratch directories.

## 1.14.5 - 2026-12-26

- Codex agreement: helpers start with `fork_turns="none"` and a self-contained
  brief. The default copies the whole parent history into every helper.
- Routing skill: the per-task agent limit now lives only in the working
  agreement; the skill named a different number.
- `godot-patterns` yields to a project's own Godot rules skill.
- Codex rules and Claude Code settings: `ForEach-Object` is no longer allowed
  without a check, because it runs any script block.
- Windows Codex config: the Serena bridge starts with `node` directly. The
  `powershell.exe` wrapper stayed open for every session at about 60 MB each.
- Claude Code permissions: `rg --pre`, `git diff/log/show --output`,
  `gitleaks --report-path`, and `npm pack --pack-destination` ask again. The
  allow rule matched them too, so they ran a program or wrote a file unchecked.
- `team-run plan --snapshot` also refuses a tracked credential file with local edits;
  it checked only new files.
- Session-end cleanup keeps its newest 50 outcome records instead of all of them,
  and repository validation skips the local `.beyin` folder.

## 1.14.4 - 2026-12-25

- Routing: a speaker's own "söylemiyorum" no longer reads as a fault report, and a sentence that
  only mentions a connection to a server no longer routes to `mcp-connector-change`
  with high confidence. A request that names an MCP server connection now does.
- Checks: the expected-output pages list all 50 routing profiles; the 1.14.3 CI
  run failed on the old count. The installer smoke test for a machine without
  Codex also works when Codex is installed next to Node: it runs with a
  directory that holds Node alone.

## 1.14.3 - 2026-12-19

- Routing: two new profiles. `game-design-balance` sends balance, economy, drop
  rate, EXP curve, dungeon and boss prompts to the `oyun-tasarimcisi` agent with
  the `game-designer` skill. `3d-asset-pipeline` sends Blender, glTF/GLB/FBX, UV,
  LOD, rig and MPFB prompts to the `varlik-uzmani` agent with the
  `threejs-asset-pipeline` skill.
- Routing: `video-edit-render` now names `video-kurgucu` for the edit and render
  ahead of `kare-dogrulayici` for the frame check, and adds `video-kontrol`.
- Evals: ten routing corpus cases cover the new profiles and the video companion.

## 1.14.2 - 2026-12-17

- Codex agents: nickname candidates are ASCII again. Codex accepts only letters,
  digits, spaces, hyphens and underscores there and ignores the whole role file
  otherwise, so 24 of the 36 agents were not loading and each one raised a
  startup warning. The config validator now rejects such names.
- Team runs: workers on Windows no longer see the Microsoft Store aliases
  (`WindowsApps`) on `PATH`. The sandbox cannot start the Store `pwsh.exe`
  (`CreateProcessAsUserW failed: 5`), so every command of a worker could fail.
- Team runs: a worker that reports `blocked` leaves its card blocked with the
  report id as the reason. The card used to move to review and ask for approval.
- Codex config: the templates no longer write `features.multi_agent`. Codex turns
  it on by default and now warns at startup about the key as deprecated.

## 1.14.1 - 2026-12-17

- Routing: the Codex hint now names the user's own specialist agents, as the
  Claude Code hint already did. It looks for `agents/<name>.toml` under
  `CODEX_HOME` and the project's `.codex`, and skips a name that is missing.
- Routing: cutting Shorts out of a long video has its own profile,
  `youtube-shorts`. Four more everyday Turkish phrases find their route:
  designing a thumbnail, re-editing a video, asking whether Beyin is healthy
  and asking for a plan.

## 1.14.0 - 2026-12-16

- Routing: watching, listening to or summarizing a video has its own profile,
  `video-watch-summary`, which names the `kulak-goz` skill when it is installed;
  it no longer lands on channel planning. "release çıkarma" and "veritabanına
  dokunma" now count as refusals, and turning a recording into a video or
  making a video Turkish goes to video editing.
- Status: the Beyin line now gets 45 seconds. The old 20 second limit equalled
  Beyin's own check budget, so the line was usually missing. It is also skipped
  with `--skip-runtime` and when another home is inspected, where it only cost
  20 seconds per run.
- Routing: work that is left for later ("yarın bakarız"), taken back
  ("vazgeçtim") or only mentioned in passing ("by the way") no longer gets a
  hint, while a real request in the same sentence still does. Forty-two more
  everyday phrases were added, and the corpus grew by 130 requests and
  47 chat lines.
- Routing: a general "add a feature" match no longer speaks with full
  confidence when a specific subject is also clear; the hint names both.
  Postponed work ("sonra bakarım") and passing remarks about price or taste
  stay quiet. Some eighty everyday phrases were added across the profiles, and
  the corpus grew by 88 requests and 24 chat lines.
- Routing: an everyday commit, push or pull request has its own light profile,
  `commit-and-push`. It suggests a check instead of requiring the release
  verifier; tag, release, publish and deploy requests still take the release
  route. Plain competitor questions ("rakiplerimiz ne yapıyor") get a hint.
- Routing: the hint process now exits when the host leaves stdin open, a long
  run of punctuation no longer stalls the matcher, and plain work typed inside
  a game project folder takes that engine's route. Noun uses ("release date",
  "tag filter") and a "later version" remark no longer look like a release.
- Routing: some forty more everyday Turkish imperatives ("küçült", "gizle",
  "sırala", "onar") count as a request for work, "güvenlik açısından" and
  "performans açısından" decide the route of a review, and menu or button work
  inside a game folder takes the game route unless the message names the web.
- Routing: Godot work now names the `godot-kurallari` companion skill and text
  translation names `ceviri-lokalizasyon`, each only when it is installed.
- Routing: impact questions ("what depends on", "nereleri etkiler"), version
  moves, ordered plans, language files and clip edits find their route, and talk
  about a word ("refactor kelimesi") or turned-down work ("yeni özellik
  istemiyorum") no longer triggers one.
- Routing: new profiles `dependency-upgrade`, `code-cleanup`,
  `skill-agent-authoring` and `visual-asset-design`, and many everyday Turkish
  and English ways of asking for work the catalog already covered.
- Routing: the matcher now reads the sentence, not only its words. A reported
  fault takes the debugging route, a plain request needs less evidence, and a
  report of finished work ("deploy iyi gitmişti"), a refusal ("testleri
  çalıştırma şimdi") or an approval ("evet ekle") no longer gets a confident
  hint.
- Routing: a refusal is read per clause, so "push etme önce testleri çalıştır"
  still gets the test route while "testleri çalıştırma ben bakarım" stays
  silent. Questions about a word, praise and small talk stay silent too.
- Routing: work that is not needed ("deploy etmeye gerek yok testleri
  çalıştır") leaves the route to the work that is, and a trouble of the speaker
  ("karar veremiyorum") is no software fault. The routing corpus grows to 430
  requests and 158 sentences that must stay silent, now also checked at the hook.
- Routing hint: a C++ or CMake project counts as a game only with a game folder
  in it, and a folder that merely holds several projects is never searched.
- Routing hint: for a game or a general feature request the hook looks at file
  names in the working folder, so "ejderha markası ekle" takes the game route
  inside a Godot or native game project.
- Repository validation no longer fails in CI on `results.sarif`, the report the
  Gitleaks step leaves in the repository root; the file is also git-ignored.
- Team runs: `fix --run <runId>` carries out the fix round that a failed
  verification only recorded before. The worker that owns the files named in the
  findings repairs the integration branch in one commit, checks rerun, and lead
  review and verification start over. `integrate --recheck` now also accepts a
  conductor repair after a failed verification. A round that was interrupted can
  be started again: its uncommitted leftovers are kept as a patch in the run
  directory first, and a reused process id no longer looks like a live round.
- Team runs: overlapping write scopes are accepted when the plan orders the two
  workers with `dependsOn`.
- Hooks: `git-bypass-guard` no longer treats `rg --pre` and `--hostname-bin`,
  which run a program, as plain text search.
- Team runs: workers pass context on. Handoffs carry `decisions` and
  `assumptions`; a plan may declare `dependsOn` per worker (cycles and unknown
  ids are refused); a dependent worker's prompt includes its predecessors'
  results. A report-only or unchanged predecessor no longer fails its dependents,
  and a read-only dependent is no longer flagged for patches it inherited.
- Claude agents: descriptions and role bodies name other roles by the name
  Claude lists (`agentchef:test-verifier`), not the catalog id, and the Turkish
  trigger words are everyday phrases ("çalışmıyor", "test et", "yavaş").
- Hooks: `git-bypass-guard` (PreToolUse, Bash/PowerShell) blocks `--no-verify`
  and its prefixes, `core.hooksPath` overrides, `HUSKY=0`, hook-directory
  removal and encoded or split variants; text that is only printed or searched
  for is let through. `config-protection` asks before an
  existing lint, format or tsconfig file is edited. `skill-usage` records
  skill runs locally. `AGENTCHEF_HOOK_PROFILE` (minimal, standard, strict) and
  `AGENTCHEF_HOOKS_DISABLED` tune the hooks.
- Working agreement: the main session delegates without asking first when a
  spawn condition holds, up to 4 agents per task instead of 2. It keeps working
  while agents run and never polls with `sleep`. Restoring dependencies a
  lockfile already declares needs no approval; new, upgraded and system-wide
  installs still do. Small direct tasks no longer need the two routing lines.
- Spawn guard: the main session is no longer blocked when it starts
  `general-purpose`; it gets one line naming fitting specialists instead, and
  brief warnings now reach the model. Coordinator and worker rules are
  unchanged.
- Routing: a `verification-run` profile covers "run the tests, lint and build and
  tell me the result". Reports of finished work and refusals ("hatayı düzelttim",
  "testleri çalıştırma") no longer count as requests for longer verbs either.
- Routing hint: short everyday requests are routed, the line reads as a direct
  instruction with a written way out, two strong candidates are both named, a
  profile is named again after 12 prompts, and pasted hook errors are ignored.
  The line limit is 400 characters; extra skills are left out when the line
  would be longer. On Claude, skills and agents are named with the
  `agentchef:` prefix the tools expect.
- Phrase matching: short verbs match in their spoken forms ("prd yazalım"),
  up to two filler words may stand inside a phrase ("siteyi bi tara"), and a
  refusal or a report of finished work ("yazma", "yazdım") is not a request.
- Session-start map: lists every routing profile except the explicit-only
  ones, names companion agents, and may use 44 lines and 4 KB.
- Routing profiles: sixteen new ones (backend API, database, server
  operations, Windows automation, performance, animation, planning, native game
  client, localization, product requirements, content writing, competitor
  analysis, diagrams, slide decks, agent loops, site perimeter audit) and
  everyday Turkish phrases; the corpus grew to 127 cases and 35 negatives.
- Verifier gate: only counts prompts whose own turn edited files; warns on
  gate-evasion attempts.
- Claude settings fragment: deny rules for credential paths (`~/.ssh`,
  `~/.aws`, `.env*`, `*.pem`, `*.key` and others).
- Git pre-commit template: fails closed when gitleaks is missing
  (`AGENTCHEF_ALLOW_NO_GITLEAKS=1` to opt out).
- Routing: Turkish trigger terms; routing-quality corpus with thresholds;
  guard corpus with zero bypasses.
- Skills: 18 skills Claude could not load on its own are unlocked; eight stay
  explicit-only. `team-conductor` says when a team run is the right choice; role templates and references gain
  review verdicts, lane and stop rules, and an untrusted-repo protocol.
- Tests: `npm test` runs every test file, and the harness inventory counts in
  the docs are checked.
- Gates: leak gate over git history, package-closure gate, skill lints
  (description length, code fences), local-provenance refusal, MCP default
  policy, install-plan module fields, reviewed IOC exceptions.
- Doctor: native Claude binary and npm `allow-scripts`, MCP version pins, hook
  wiring and fingerprint, live-status ladder; status shows unmeasured signals
  as unknown.
- Coordination: contract tasks need a verifier receipt bound to the artifact
  digest; locks are reclaimed only when the owner is dead.
- Skill lifecycle: publish readiness needs a passed eval for the same digest.
- Evals: pass@k and pass^k metrics, preregistration check.
- Fixes: npm 12 pack output shape; an unrelated npm package named `codex` on
  PATH no longer shadows the Codex CLI.

## 1.13.1 - 2026-12-13

- Scripts: entry-point guards compare real paths, so `mcp-launch`,
  `serena-pool`, `codex-process-hygiene`, `refresh-installed-plugin`,
  `install-claude-target` and `remove-install` run when invoked through a
  symlink or a differently cased path.
- Codex profile: the shell-metacharacter check is stricter; spawned processes
  get `NoDefaultCurrentDirectoryInExePath=1`.
- Serena pool: token-file reads retry; request-body reads are guarded.
- Process hygiene: a malformed JSON state file no longer crashes the run.
- Verifier gate: block checks run in the documented order (new test).
- Plugin refresh: the `codex` CLI runs with the requested `CODEX_HOME`.
- Serena pool: bearer tokens are compared in constant time.
- Serena pool: the bridge proves the manager holds the pool token (HMAC
  challenge on `/hello`) before sending it, so a process squatting the port
  cannot collect the token.
- MCP launch: a cached `npx` entry point is used only when its cache
  manifest names exactly the requested package and version.
- Process hygiene: on Unix the sweep-state directory must be private, owned
  by the user and not a symlink.
- Codex profile: relative PATH entries are skipped when resolving `codex`,
  and the `codex.cmd` shim runs through `cmd.exe` by absolute path without
  relative PATH entries.
- Windows CLI resolution skips relative PATH entries; every `.cmd` shim runs
  through `cmd.exe` by absolute path.
- Serena bridge: the proof binds the port and runs before every authenticated
  request; npx caret-range manifests match.

## 1.13.0 - 2026-12-10

- Team runs: each worker takes a model tier (`cheap`/`standard` on
  gpt-6-luna, `strong` on gpt-6.2-sol); a brief that spells out the exact
  change defaults to `cheap`. The tier is kept in the run record.
- Team runs: a plan that fails part-way cancels the board tasks it already
  created, so the same plan can be created again.
- Team runs: retry backoff honours `Retry-After` (capped at 60 s); a stuck
  detector stops idle workers; the run summary carries pilot metrics (accept
  rate, scope violations, tokens per accepted task, brief/diff ratio) with
  `briefBytes`/`diffBytes` per worker.
- Plugin: verifier-gate Stop hook, intent index and spawn-guard updates.
- Skills: `fetch`, `gptpro`, `gptpro-handoff` and `offline-diagram-triplet`
  are explicit-only (`disable-model-invocation`, `allow_implicit_invocation:
  false`); the gptpro routing profiles suggest them instead of loading them.
  The validator accepts `implicitInvocation: false` only when the Codex
  metadata agrees.
- Evals: scorecard (`eval-scorecard`), context-size lint, repo map, skill
  emitter parity test and spec templates.
- The working agreement stays under 10 KB; ADR 010 records the cross-family
  cold review gate.

## 1.12.0 - 2026-12-10

- Tests: team-run test cleanup retries `rmSync` (`maxRetries`) so Windows
  EPERM from a still-exiting supervisor no longer fails a passing test under
  concurrent runs.

- Team runs: add domain implementer roles `game_developer`, `automation_engineer`,
  `frontend_developer` and `backend_developer` to the team contract
  (`workers.domainRoles`, workspace-write ceiling, own instructions); the
  validator requires them in `allowedRoleIds` and `roleModeCeilings`.
- Test-aware secret classifier: in test and fixture paths a labeled value that
  is a placeholder (`test-only-`, example, dummy, fake, environment read,
  runtime-built or a repeated character) is accepted; key-shaped tokens and
  unmarked literals are still rejected, so the early fix-up turn fires only on a
  real finding. Team rules say so.
- Per-worker budget: `limits.workerInputTokens` and `limits.workerTurns` are
  checked at every `turn.completed`; the default `warn` mode records
  `budgetExceeded` and a history event, `AGENTCHEF_TEAM_BUDGET_MODE=enforce`
  stops the worker as `budget_exceeded`. Worker prompts carry a budget line, the
  four stop conditions, a ban on check-ins and a 3-failure counter.
- `status` reports tokens and cache hit rate per worker (cost in USD once
  `pricing` is filled in; it stays null while prices are unverified) and takes
  `--wait-change`; `collect --summary` prints one line per worker.
- `brief-check` refuses a Done when without a command and, with
  `--worktree`, referenced files that do not exist; `plan` refuses a brief
  that references a file missing from the worktree and warns on a commandless
  Done when. `agent-brief` and `team-conductor` skills carry the rules
  (diagnosis and implementation are separate briefs, split past 15 minutes).
- Verifier prompt no longer repeats the first worker brief.

## 1.11.1 - 2026-12-09

- Move per-role runtime settings into `catalog/agents.json` (ADR 009): Codex
  role files pin `model_reasoning_effort` by risk (low for read-only roles and
  coordinators, medium for writers, high for reviewers, security, release,
  debugging, and planning), team-run workers use the same value, and
  `claudeRuntime` renders Claude `model`/`effort`/`maxTurns`/
  `autoCompactWindow`/`omitClaudeMd` (security-auditor and engineering-planner
  on opus). test-verifier loses `Edit`; role instructions cap reports at 300
  words (reviewers 600 words, 15 findings).

- Ship the spawn guard's specialist list in the plugin's routing index, so the
  general-purpose nudge works from the installed plugin cache; it fails open
  and logs the reason once, leads with a user's own domain agent (Godot:
  oyun-gelistirici), and sends search work to Explore or code-mapper.
- Pass the routing-hint target from each hook (`--target codex` for Codex,
  `--target claude` for Claude); the Claude hint line is now a direct
  instruction ("Skill aracıyla X yükle", "Agent: Y").
- Add Godot, video editing, YouTube, reverse-engineering and Beyin routing
  profiles with Turkish and English triggers and companion agents, skills and
  MCP servers; extend research triggers.
- Shorten the always-loaded working agreement without dropping a rule: board
  field lists and context placement move to skill references, a render test
  maps every 1.11.0 rule; add the specialist-over-general-purpose and Godot
  rules.
- Drop dead bare `mcp__serena__*`/`mcp__context7` grants from agent tool
  lists, drop coordinator title prefixes, and give qa-lead,
  root-cause-debugger and performance-auditor `maxTurns: 150` and
  `autoCompactWindow: 200000`.
- Team runs: keep usage and thread id when a worker fails collection; check
  delivery early and give one fix-up turn for a literal secret or an empty
  write worktree; lean worker exec arguments (no reasoning summary, low
  verbosity, effort by role, max_threads=1); disable every non-allowed user
  MCP server and plugin for workers only; put fixed prompt blocks first for
  cache reuse; refuse a write scope on a read-only role at plan time with a
  role suggestion; hold handoffs to about 12 KB.
- Review follow-ups: handoff trimming covers needs and keeps the first evidence; worker paths are
  bounded; Windows workers call the codex node entry directly so quoted plugin and MCP keys
  survive; the fix-up turn survives usage limits and aborts; the spawn guard reports each new
  fail-open cause once; validators require thread ceilings of at least the team-run maximum.
- Recommend a 20-skill `skillOverrides` "on" set (ADR-008); not applied.

## 1.11.0 - 2026-12-09

- Select tests that consume changed catalog files instead of forcing the full
  suite; avoid repeated Windows CIM queries while waiting for team supervisors.
- Split verification into full and affected-test fast gates; add board ready
  queries and strict active write-scope conflict checks with `--allow-overlap`.
- Improve sandbox-aware process and runtime diagnostics in tests.
- Require Claude main-session Agent calls targeting `general-purpose` or no
  target to choose a suggested AgentChef specialist or explain the deliberate
  fallback with `genel-gerekce:`; format routing-hint agent names for each CLI.

## 1.10.0 - 2026-10-28

- Add Claude's unchanged twenty-task model evaluation set and English rubric,
  plus a Turkish rubric and gate-aware scoring with category and unavailable
  observation reports. Smoke execution remains separate from model assessment.
- Check documented team-run, coordination-board and chef commands against their
  actual parsers in the standard check chain; correct the unsupported strict
  handoff CLI hint.
- Document user-owned remote requests and permission boundaries for Claude Code
  Channels and Remote Control in English and Turkish. No accounts are connected.
- Model-run results remain operator evidence, separate from scorer tests.

## 1.9.0 - 2026-10-27

- Extend the existing team-run engine with ordered file ownership, setup approval
  journaling, scanned patch delivery and interruption-safe integration recovery.
- Keep worker capacity and MCP restrictions in per-process overrides. The
  repository-only worker profile is excluded from installation and managed-file
  accounting; interactive role templates retain their normal capacity.
- Add canonical brief/handoff JSON schemas, an engine capability registry,
  approved skill-readiness ledgers with engine-view reconciliation, and three
  evaluation seeds using the existing test runner.

### Breaking changes

- **BREAKING:** Cleanup requires explicit `cleanup --approved` consent.
- **BREAKING:** Merge retains worktrees by default; remove them only with
  `merge --cleanup-approved` or a later approved cleanup.
- **BREAKING:** Write runs require a passing Claude `lead-review` bound to the
  exact integration commit before verify; merge enforces the same review gate.
- **BREAKING:** Verify runs the default verifier plus every selected routing
  profile's required verifier. Callers must handle multiple verifier results.
- **BREAKING:** Integration applies scanned delivery patches with
  `git apply --index` instead of merging worker history. Worker commits are
  folded into the patch with a warning; integration creates delivery commits.
  The final merge into the user's branch still needs its existing human gate.

### Verification scope

- **Measured in a real Windows run:** The lead reported run `R20261027-c1ef`:
  integrate using `git apply --index` with `core.autocrlf=true`, LF/CRLF files
  and `.gitattributes` eol rules; commit-bound `lead-review`; independent
  `verify`; and `serialize-overlaps` ordering.
- **Verified by tests only:** `merge` and `merge --as-patch`. They were not
  exercised in that real Windows run; the runtime evidence above does not claim
  either final delivery path was measured live.

## 1.8.6 - 2026-10-20

- Running `collect` on a `completed` read-only run recomputes `completion.partial` and `completion.reason` from the current worker verdicts. It adds no worker events, and writes a `completion_recomputed` history entry only when a value changes. Runs that 1.8.4 completed with `partial: false` can be corrected this way without editing their records.

## 1.8.5 - 2026-10-20

- `completion.partial` on a completed read-only run now answers "did the work finish". It is true when a worker did not reach `collected` or its own verdict is `partial`, `fail` or `blocked`. In 1.8.4 it only checked the worker status, so runs R20261019-cffa, -9b83 and -d4cb completed with `partial: false` although their only worker said the work was not done.

## 1.8.4 - 2026-10-20

- A read-only team run ends. When every worker has a read-only sandbox, `collect` moves the run from `collected` to the new terminal status `completed`, with `completion` = {at, reason "read-only, reports collected", partial} and a `completed_read_only` history event. Such runs used to stay `collected` forever, and `beyin merkez` kept offering `integrate`. Running `collect` again completes a run an older engine left `collected`. `cleanup` accepts `completed`.
- Collect-time warnings (`scripts/lib/team-warnings.mjs`). They do not fail collection. They are recorded as `warnings` on the worker and shown in a `Collect warnings` section of its report. A warning is raised when the worker's command log shows a double quote passed to `rg` or a `node -e` call (run R20261019-d4cb retried a quoted rg seven times), or when the outcome says findings are listed but no evidence or risk entry names a line (run R20261019-acd4, TASK-VP-TR52). The worker return contract now asks for one `<path>:<line> - <issue> - <suggestion>` evidence entry per finding.

## 1.8.3 - 2026-10-19

- Windows workers read with quote-free forms only. Windows PowerShell 5.1 drops double quotes inside arguments it passes to native programs, so in run R20261019-9b83 every `rg 'key: "x"'` matched nothing and every `node -e "..."` broke. Measured in a real Codex read-only sandbox, `rg -n 'key: "guide-pam"'` exits 1 while `rg -n -F guide-pam` finds the line. The Windows rule now names only `rg -n -F <word>` (with `-A`/`-B` for context), `rg -n . <path>` and `git show HEAD:<path>`. It tells workers to search for a plain word inside the quotes, never to put a double quote in a command argument or use `node -e`, and to ignore profile load errors. A test checks that no named form contains a double quote and that each returns Turkish text intact under ConstrainedLanguage mode.

## 1.8.2 - 2026-10-19

- Windows workers can read files again. 1.8.1 told workers to set `[Console]::OutputEncoding` and use `Get-Content -Encoding UTF8`, but Codex runs worker commands in the sandbox's ConstrainedLanguage mode, where that .NET call fails and cmdlet output still garbles non-ASCII text; run R20261019-cffa read nothing. Workers and the verifier now read file text only with native programs (`rg -F`, `git show`, `git grep -F`, `node`, `cmd /c type`), use `rg -F` for Windows paths, and ignore profile load errors. A test runs every named form under ConstrainedLanguage mode and checks Turkish text. The verifier prompt no longer suggests `cat` or `Get-Content`.
- A live capacity recommendation of 0 refuses `plan` with the measured reason. `--max-workers 1` runs one worker anyway and is recorded as `capacity.ownerOverride`. Previously the plan silently ran one worker while `beyin merkez` showed 0.
- `start` re-measures capacity (`capacity.atStart`). The approved cap can only go down (`capacity_lowered` in the run history); at 0 without an owner override the start is refused before the approval is consumed.

## 1.8.1 - 2026-10-19

- Windows workers read UTF-8 correctly. Codex runs worker commands through Windows PowerShell 5.1 with `-NoProfile`, whose `Get-Content` reads a UTF-8 file without a BOM as ANSI. A reviewer in run R20261019-4384 reported Turkish text as corrupted when the file was intact. Every Windows worker and verifier prompt now carries the UTF-8 console prefix, `Get-Content -Encoding UTF8`, and a rule to confirm an encoding defect from the file bytes before reporting it. A test round-trips Turkish text through `powershell.exe -NoProfile` with that exact prefix.
- `merge --as-patch` keeps each file's line endings. Under `core.autocrlf=true`, `git apply` rewrote a whole LF working file as CRLF. LF-only files are now applied with conversion off and the rest with git's defaults; every group is checked first, and a failure reverts the groups already applied. The patch is built with `--no-renames`.

## 1.8.0 - 2026-10-19

- `team-run plan --snapshot`: a repository with uncommitted work no longer blocks a team run. The working tree (tracked changes plus untracked, non-ignored files) is written through a temporary index into a commit on `refs/agentchef/snapshots/<runId>`, and the workers branch from it. The user's branch, HEAD, index and files are not touched. Untracked credential-like files (`.env`, keys, `auth.json`, ...) refuse the snapshot. A dirty repository without `--snapshot` gets a refusal that names the flag. `cleanup` deletes the snapshot ref.
- `team-run merge --as-patch`: delivery without a commit. After the same `birlestir` and verification gates, the verified integration diff is applied to the working tree as unstaged changes, after `git apply --check`, and only while the base branch still points at the planned commit. The approval is consumed only after a clean apply. A snapshot run must be delivered this way; a plain merge of it is refused.
- Dynamic worker cap: `maxWorkers` follows the live capacity recommendation (Beyin `kapasite.json` v1 from `beyin kapasite`, fresh for 10 minutes; otherwise free RAM at 1.5 GB per worker plus a 2 GB reserve). The hard ceiling is 8 (was a fixed 4). `plan --max-workers <n>` may lower the cap or raise it up to the recommendation; a higher number is refused with the measured reason. The run record carries `capacity` (recommended, source, reason, requested).
- "Takım koşusu" (team run) means `beyin takim` through the `team-conductor` skill, not the Claude Code Workflow tool; the Workflow tool is for work a team run cannot do, with the reason said first. The working agreement (both targets), the team-conductor, agent-brief and adaptive-agent-routing skills, the seven coordinators, the routing catalog and the docs no longer carry the fixed four-worker wording.
- `validate-subscription-team-mode.mjs` now also fails if fixed four-worker wording returns anywhere in templates, the plugin, catalogs, docs or READMEs, or if the team-run meaning is missing from either rule target or the skill.

## 1.7.10 - 2026-10-16

- Every `team-run` command printed `[object Object]` without `--json`: `output()` stringified the result object. The plain form is now a short human summary: ok / not ok, the run line (id, status, repo, base), one line per worker (task, role, status, verdict), supervisor liveness and heartbeat age, scope warnings, checks, and any remaining fields. `--json` is unchanged. Regression test runs `status` without `--json` against a run record.

## 1.7.9 - 2026-10-15

- `team-run integrate --recheck --covers TASK-x` records that the conductor completed a failed worker's scope in the integration branch (seen live in R20261015-4368: a root_cause_debugger worker only diagnosed and produced no changes, so the run could never reach verification). Accepted only for a failed, timed-out or rejected worker, only when the repair commits since the recorded integration touch that worker's write scope, and refused when they touch anything outside the plan's write scopes. The integration record and history carry `coveredByConductor`; independent verification and the user's merge approval are unchanged.
- The team-conductor skill tells the conductor to ask implementing roles to change code, not only diagnose, and how to recover when one does not.

## 1.7.8 - 2026-10-14

- `team-run integrate --recheck` reruns the run's checks on the integration branch after the conductor commits a repair of a failed integration. It refuses a passing integration, one with merge conflicts, or a worktree with uncommitted changes; it rescans the added diff and records `integration_rechecked`. Before this, a repaired run could not reach verification.
- Regression tests from team run R20261014-d760 (two Codex workers, conductor repair, independent verification: pass): supervisor-level memory guard (one worker always starts under a huge reserve and `memory_hold` is recorded; `AGENTCHEF_TEAM_MEMORY_GUARD=off` suppresses it) and usage-limit parser edge cases (ISO without zone, past ISO plus relative hint, far-future ISO, latest reset wins, missing `finishedAt`).

## 1.7.7 - 2026-10-14

- `team-run resume --wait` sleeps until the usage limit resets, then resumes. The reset time is read from the paused workers' limit messages (clock times, relative hours/minutes, ISO timestamps; the latest wins, plus a 2-minute margin), falling back to 30 minutes and capped at 12 hours. `status` shows it as `resumeAt` for paused runs. New pure module `scripts/lib/usage-limit-reset.mjs`.
- Memory guard: the supervisor holds queued workers while free RAM is short (about 1.5 GB per worker plus a 2 GB reserve). One worker always starts when none is running, so a low-memory machine slows the run instead of deadlocking it. The run history records `memory_hold` once per hold. `AGENTCHEF_TEAM_MIN_FREE_MB` overrides the reserve and `AGENTCHEF_TEAM_MEMORY_GUARD=off` disables the guard. New pure module `scripts/lib/memory-guard.mjs`.
- Fix (from 1.7.6): resuming a paused run could fail with "The run changed while resuming" when its exiting supervisor wrote a last heartbeat; the heartbeat comparison now applies only to crash recovery.

## 1.7.6 - 2026-10-14

- `team-run resume` recovers a run left `running` after a sleep, crash or restart. When the supervisor process is gone and its heartbeat is older than 60 seconds, orphaned workers (queued, spawning, running or paused) return to the queue and continue their saved Codex thread in the same worktree; a worker without a saved thread starts fresh there. A live worker process blocks recovery, the plan hash is still checked, and the run history records `recovered`. Worker transitions `spawning -> queued` and `running -> queued` exist only for this path.

## 1.7.5 - 2026-10-14

- The team-conductor skill and the skills guide (EN/TR) state a deterministic fan-out rule: one worker per independent write scope; several workers only when write scopes are disjoint and no task needs another's output; dependent work goes to a later run; at most four; a one-file change stays with one worker; implementing roles are told to change code, not only diagnose.

## 1.7.4 - 2026-10-14

- The independent verifier's prompt now carries the host integration results (PASS/FAIL per check, a sanitized tail for failures) and tells it not to re-run test suites that need to write. The read-only Codex sandbox cannot create temp directories, so every verification of a run with test checks used to come back `partial` and had to be repeated on the host.

## 1.7.3 - 2026-10-14

- `team-run resume --run <runId>` continues a run that a usage limit paused: it checks the plan hash, renews the paused workers' leases, requeues only those workers, and each continues its saved Codex thread (`codex exec resume <thread>`). No second approval is needed because the approved plan is unchanged; collecting a paused run instead remains available. `pause` stays reserved.
- The conductor skill, run protocol, skills guide and security model (EN/TR) describe resuming after a usage limit.

## 1.7.2 - 2026-10-14

Fixes from an independent security audit and two code reviews, built by team run R20261014-0b90 and finished by the conductor.

- Supervisor: a failed abort or pause no longer leaves the supervisor hanging (the timer is cleared before the stopping check); after five failed ticks every spawning or running worker is failed and releases its lease; a failure after spawn keeps the child tracked.
- Collection: changed paths are the union of the worker's commits and dirty files, and the secret scan covers the index against the base commit, so a worker that commits a file itself cannot skip the scope and secret checks; evidence and the report are recorded before the review transition; a board rejection marks only that worker and collection continues; re-running collect on a collected run is safe; board evidence is never cut inside a surrogate pair.
- Plan integrity: `plan` stores a SHA-256 of every worker's task, role, scope and brief, and `start` refuses briefs changed after approval; `briefFile` must stay inside the plan directory.
- `AGENTCHEF_TEAM_MODE`: only empty, `on`, `1`, `true`, `yes`, `enabled` or `experimental` keep team execution on; any other value switches it off and doctor names it. Doctor compares board paths with realpath (case-folded only on Windows).
- Worker isolation: workers no longer inherit secret-named environment variables (tokens, keys, passwords, credentials, cookies, sessions); `OPENAI_API_KEY`, `CODEX_*` and `AGENTCHEF_*` stay, and `AGENTCHEF_TEAM_WORKER_ENV_ALLOW` allows more by name. Handoff text is stripped of control and ANSI sequences, capped per field, and approval-like lines are neutralised before it reaches the conductor, the board or the panels.
- Board: the review gate splits only the leading Verdict and Mutation check labels, so quoted labels in worker evidence no longer block review; `Mutation check` must be `none - <reason>` or a path list; glob scope conflicts compare by plain prefix and an empty prefix overlaps everything; `--report-path` refuses the approvals directory and non-Markdown files; Windows file-sharing retries are capped at about one second.
- Known limit: the read-only Codex verifier cannot create temp directories in its sandbox, so suites that need them must be re-run on the host; this release was verified that way (109/109 and 39/39).

## 1.7.1 - 2026-10-14

- Team doctor: `last-run` is informational on a fresh install instead of failing; `codex.login` says to run `codex login`; new `board` check shows the state file and approvals directory (or the init command when it is missing); new `approval-writer` check passes only when the dual-agent-brain chat hook writes approvals for this board.
- The team-conductor skill and run protocol run every command through `beyin takim` when dual-agent-brain is installed, and stop with a clear reason when no approval writer exists.
- `start` without a Codex login now says to run `codex login` instead of "Codex login status failed.".
- Install guide, README and skills guide (EN/TR) describe installing AgentChef together with dual-agent-brain, how Beyin finds the checkout, and `beyin ayar BEYIN_AGENTCHEF_KOK` for other locations.

## 1.7.0 - 2026-10-14

- Coordination board report gate: `attach-report --report-path <file>` accepts only a non-empty Markdown report (up to 64 KB) inside the board state directory whose name matches the report id, after secret scanning; `show` derives `evidenceMissing` for open tasks. (TASK-059)
- Write-scope conflicts: `scopeConflicts` lists every conflicting task with its repo and path, glob scopes compare by their literal prefix without a dependency, `create` reports live conflicts and `--strict-scope` rejects them, and `blocked` releases the lease. (TASK-059)
- agent-brief: optional `Verdict` (VERIFIED, REFUTED, UNMEASURED and the team verdicts, with Turkish labels) and `Mutation check` handoff fields, optional `Environment traps` and `Isolation` brief fields, `--strict`, `validateVerdictAndMutation`, and conflict-notice, QA-attempt and escalation templates; the working agreement names Beyin's `beyin pano` and kill guard. (TASK-060)
- Board review gate: moving a task to `review` requires a `Verdict` and a `Mutation check` in its latest evidence; one-line evidence is accepted, and the team runner writes both first so board truncation keeps them. (K4b)
- Process-kill approvals: Codex rules and the Claude critical ask profile now ask before `taskkill`, `tskill`, `kill`, `pkill`, `killall` and `wmic process`, including PowerShell-wrapped `taskkill`; AgentChef's own process cleanup is unaffected. (TASK-061)
- Windows file sharing: board and run-record writes retry `EPERM`/`EACCES`/`EBUSY` on the atomic rename, and the team supervisor fails a run only after five consecutive failed ticks. A status panel holding the run record open made a live run mark three healthy workers as failed.

## 1.6.0 - 2026-10-14

- Update the team-mode guides to describe its stable, enabled-by-default behavior and process-level off switch.
- Team mode is available on every install: the team-mode contract sets `execution.enabled` to true and `stability` to stable. `AGENTCHEF_TEAM_MODE` is now the off switch (`off`, `0`, `false` or `disabled` switch team execution off for a process; `experimental` is accepted and has no effect). Start and merge still require the user's typed approvals.
- Doctor reports an `execution` check instead of `opt-in`, and no longer launches wt.exe to detect Windows Terminal: Windows Terminal 1.24 answers unknown flags with a modal Help dialog, so every doctor run left a dialog on the screen.
- `codex status` reports the team mode as enabled (stable) unless the switch is off.

## 1.5.1 - 2026-10-13

- Scan only added diff lines during team collection and integration, with file and line diagnostics for rejected content.
- Reject unsafe worker content individually, release its lease, and continue collecting other workers; add worker language and Windows test guidance.
- Make collection repeatable: validate the report and board evidence before the delivery commit, truncate board evidence to the board limit instead of failing after the commit, and reuse an existing delivery commit on a clean worktree instead of failing the worker for having no changes.
- List untracked files individually when checking worker changes against the write scope, so a new directory inside the scope is not reported as a scope violation.
- Restore the Turkish characters in the 1.5.0 section of the Turkish release notes.
- Document the experimental team-run approval gates, recovery and rollback,
  worker lease outcomes, constrained Codex resume behavior, and platform
  process handling in the paired English and Turkish operator guides.

## 1.5.0 - 2026-10-12
Team mode v2 adds a disabled-by-default experimental team runner with isolated Codex workers, approval-gated start and merge, collection, integration, verification, and supervision.

- TASK-039: Add the v2 team-mode contract, validator, and 1.5.0 skeleton.
- TASK-040: Add Codex exec workers with JSONL event and usage capture.
- TASK-041: Add team runtime state, approvals, prompts, and coordination helpers.
- TASK-042: Add team run planning, supervision, status, and abort flows.
- TASK-043: Add collection, integration, verification, merge, and cleanup.
- TASK-044: Add the Claude conductor skill, status reporting, and paired docs.
- TASK-045: Complete package checks, release notes, and Windows Codex argument handling.
- Fix review findings: persist Codex event output as it arrives, handle closed prompt pipes, and pass the correct AgentChef root and board path to the viewer.
- Fix supervisor lease and worker settlement paths, collect read-only worker reports without commits, and align approval timing and worker branch names with the contract.
- DUZELTME-6: Stop POSIX worker process groups with creation-time checks, and hide Windows child process consoles.
- Disable Git hooks for engine merge operations and document that integration checks execute as local host processes.
- Fix second-review and live-run findings: correct opt-in diagnostics, Windows Terminal alias discovery, NUL-safe status paths, transactional start rollback, read-only scope and lease handling, warning verdict support, Codex resume arguments, and supervisor test cleanup.
- Fix third-review and live-run findings: retry blocked or partial verification from the integrated state, include verifier evidence in reports, clear stale run controls, release leases for uncollectable workers, serialize starts, stop the identified supervisor tree on rollback, and make the viewer exit when its worker finishes. Keep a write worker with no Git changes failed: the collection contract requires an inspectable commit for integration.
- Fix fourth-review findings: recover stale start locks, keep aborted cards restartable, identify POSIX child processes during rollback, release failed-worker leases, write verifier evidence only for passing verdicts, discard stale verifier output, return one JSON document for watched status, and report post-merge worktree cleanup failures without misreporting the merge.
- Fix Linux team-run cleanup detection for exited supervisor zombies and resolve Windows CLI aliases using Windows PATH semantics on every host.

## 1.3.5 - 2026-10-12

The Serena pool starts on a machine whose port range is reserved, Claude Code
asks only about what cannot be taken back, and Codex runs on `gpt-6-luna`.

- Serena pool port fallback. Windows reserves port ranges that no listing
  shows (Hyper-V, WSL, WinNAT exclusions); on one machine every port from
  44787 to 48715 refused to bind, which covers the whole derived range, so
  every session reported `serena CONNECTION_CLOSED` while every other check
  was green. When the preferred port cannot be bound, the manager now walks a
  fixed sequence of fallback ports (the preferred port, then every 1009th
  port above it), binds the first free one, and records it in
  `CODEX_HOME/serena-pool/port`; the bridges read that record before the
  preferred port. The sequence is the same for every manager of one state
  directory, so two managers started at once reach the same port and the
  second one finds the first instead of running beside it. A reply at the
  preferred port that is not a pool manager (another service, a manager of
  another state directory) is skipped instead of being shut down or reported
  as an error. On shutdown the manager closes its keep-alive sockets and
  exits, so a stopped manager no longer holds its port while a bridge keeps a
  connection open. `AGENTCHEF_SERENA_POOL_PORT` is still the preferred port.
  `scripts/tests/serena-pool.test.mjs` takes its ports from the operating
  system instead of a fixed range, and a failed shutdown in a test's cleanup
  no longer hides the assertion that failed first.
- `codex-status` prints a `Serena pool:` line from a read-only probe
  (`scripts/lib/serena-pool-probe.mjs`): the installed bridge's preferred
  port, whether this machine can bind it, the recorded manager port, and
  whether a manager answers. It is an attention item only when the port
  cannot be bound and the installed bridge has no fallback.
- Claude ask rules: Claude Code asks on every `permissions.ask` rule in every
  permission mode, including `bypassPermissions`, so the 176 ask rules the
  fragment carried (every Codex prompt plus the option guards) were 176
  questions per kind of command, and the ones the user deleted came back on
  the next update and were counted as missing by `codex-status`. The
  generated fragment now keeps 56 ask rules, the ones for what cannot be taken
  back or leaves the machine (force, delete, and mirror pushes; branch, tag,
  repository, and release deletion; `gh auth` and token commands; publishing;
  `Stop-Process`; the deploy, destroy, migrate, seed, prune, release, reset,
  and repair scripts). The other prompts, and the ten prompted browser tools
  of Playwright and chrome-devtools (navigate, screenshot, snapshot, close,
  network requests), are neither allowed nor asked on Claude Code; `deny`
  rules are unchanged. The previous full lists are gone: `emitClaudePermissions`
  and `emitClaudeMcpPermissions` emit only this ask list, and no install flag
  brings the old one back. On an update (`--refresh-managed`, which
  `npm run chef -- --update --apply` passes), a dropped rule still in
  `settings.json` is retired with the usual backup, a dropped rule the user
  already removed is released from the merge receipt, and the Claude target
  check no longer reports a rule the fragment dropped as missing.
- Codex main model: `templates/codex/config.{windows,unix}.toml` set `model`
  and `review_model` to `gpt-6-luna` (was `gpt-5.5`); `catalog/agents.json`
  `defaults.model` and its validator follow.
- Routing hint hook: Claude Code delivers a message from another session
  behind the sentence "Another Claude session sent a message:", not behind
  the `<cross-session-message>` tag the synthetic-turn guard knew. The text
  inside scored like a user prompt and produced a `release-or-publish` hint
  for a peer's status report. The sentence is now a synthetic prefix.

## 1.3.4 - 2026-10-06

Skills and roles are used when a request needs them, by
rule and by a one-line routing hint, instead of by guesswork.

- Routing catalog 0.4.0 (`catalog/routing-profiles.json`): every profile names
  its `verifier`, whether that verifier is required after file changes
  (`autoVerify`: security-sensitive, release-or-publish, mcp-connector-change,
  frontend-ui, data-systems), and the one skill to load first (`autoSkill`;
  explicit-only skills such as `security-best-practices` are suggested, not
  loaded). The free-text `owner` field is gone. New `code-review` profile for
  "review this PR" requests, which used to land on release-or-publish because of
  a bare `pr` term. `delegationPolicy` adds `autoSpawnCap: 2` and the
  autoVerify spawn condition. Turkish signals were added to every profile.
- Scorer (`scripts/lib/routing-recommendation.mjs`): the Turkish dotless ı is
  folded ("çalışmıyor" now matches), multi-word `excludeTerms` work (they never
  matched before), confidence is judged against the whole ranking (the last
  shown entry is no longer "high" by default), and a single decisive term
  ("deploy", "güvenlik") can reach "high". `normalize` is exported and reused by
  the validator; `formatRoutingHint` builds the one-line hint from catalog
  identifiers only. 40 Turkish and English golden prompts and 15 negatives are
  tested.
- The routing board prints `Verifier:` and `Auto-skill:` per profile and a
  `[hint]` line for `--task`; `npm run chef -- --routing --task "..."` forwards
  the task. The board's policy, boundary, and visibility sentences live once in
  `scripts/lib/routing-text.mjs` (the board, `codex-status`, and
  `validate-docs` import them; the boundary is built from the catalog's spawn
  conditions). The profile list in the `adaptive-agent-routing` reference is
  rendered from the catalog between markers; it had drifted on six profiles.
- `catalog/skills.json`: `implicitInvocation: false` marks the skills that are
  only used when the user asks for them (fetch, security-best-practices,
  security-threat-model, improve-codebase-architecture).
- Routing hint hook (both CLIs): on prompt submit,
  `plugins/agentchef/scripts/routing-hint.mjs` scores the prompt in memory
  against the plugin's rendered copy of the routing catalog and, on a
  high-confidence match, adds one line of catalog identifiers (profile, skill
  to load or suggest, verifier, roles, auto-spawn cap) to the model's context.
  It keeps no prompt text or matched words, prints nothing on low confidence,
  short or synthetic turns, inside subagents, or on any error, never blocks a
  prompt, never writes to stderr, and remembers only which profiles it already
  hinted in the session (a per-user state file of identifiers and counters that
  it alone cleans up). `AGENTCHEF_ROUTING_HINT=off` disables it. Claude Code
  gets it inline in the plugin manifest; Codex from `hooks/routing-hint.json`
  (trust it in `/hooks`). The security audit now allowlists each hook event
  name per reviewed file, compares the Codex hook file and the Claude manifest
  to the renderer's definitions exactly, requires `plugins/agentchef/hooks` to
  hold exactly the two reviewed files, and checks that the hook script imports
  only inert modules.

## 1.3.3 - 2026-10-05

The agent team works like an office team, with one
protocol, a board that can send work back, and a spawn rule Claude Code
actually enforces.

- Coordination board (state schema 4; v1 to v3 boards still load, and a
  v3-only reader now refuses a v4 file instead of misreading it):
  - New statuses `blocked` and `cancelled`. A failed review goes back
    (`review` to `in_progress`), a claim can be released (`in_progress` to
    `todo`, which frees the lease), `blocked` returns only to where it came
    from, and `cancelled` is final; every backward or sideways move needs
    `--reason`.
  - Starting work needs an owner (new `assign` command), a complete brief,
    and, for a write scope, a live lease that no other open task holds on an
    overlapping path. Review needs evidence. Done needs evidence, a report,
    every open decision resolved (new `resolve-handoff`), and
    `--verified-by` naming an agent other than the owner, its session, or its
    coordinator (`root-cause-debugger` and `root_cause_debugger` count as the
    same agent). A closed task accepts no further change and frees its lease.
  - `renew-lease --by` refuses a non-owner. Every change is recorded in a
    task `history` with `createdAt`/`updatedAt`; handoffs get ids, times,
    and a resolution. `show` adds `leaseState` and `stale` and filters by
    `--status` (or `open`) and `--owner`.
  - Each command rejects options it does not know (a typo such as
    `--owner-agnet` used to create a task without an owner), `--help` prints
    usage, a value may start with `--`, and `--evidence-file` and
    `handoff-check` are new.
  - A lock left by a crashed process (older than 30 seconds) is taken over,
    a busy lock is retried for about two seconds, and a failed rename on
    Windows is retried once without leaving a temporary file.
  - Bearer tokens, JWTs, and credentials in URLs are refused like other
    secrets.
- Brief and handoff parser: labels in capitals (`EVIDENCE`, which Turkish
  lower-casing used to turn into an unknown field), numbered labels, and
  `**Goal** (Hedef):` now parse; handoffs accept `Risks`/`Riskler`,
  `Açık sorular`, `Unresolved questions`, `Next verification need`, and
  `Sonraki doğrulama`.
- Claude Code spawn guard: Claude Code applies a coordinator's
  `Agent(<worker>, ...)` list only under `claude --agent`; as a subagent the
  list is ignored. The plugin now ships a `PreToolUse` hook on the `Agent`
  tool (`scripts/agent-spawn-guard.mjs`) that refuses a spawn by an AgentChef
  coordinator outside its workers (named in full, `agentchef:<worker>`, since a
  bare name resolves to a user agent first) and any spawn by an AgentChef
  worker. It does not block the main session (unless it was started with
  `claude --agent agentchef:<role>`) or non-AgentChef agents, and lets unknown
  input through. `chrome-devtools` is granted by tool name, limited to the
  catalog's reviewed tools.
- One team protocol in the working agreement, the `agent-brief` skill, the
  coordinators, and the docs: two routes (Direct and Team), at most four workers per task (a coordinator is not
  counted), the parent runs every board command, six handoff fields (Outcome, Evidence, Changed scope, Risks, Open questions, Next
  verification), merge rules, and a verifier picked by work type.
- Roles: coordinators state whom they may spawn, how to merge conflicting
  evidence, and when to escalate; every worker is told it never spawns and
  names a needed role under Open questions; every worker's handoff payload sits
  inside the six fields. `qa_lead` hands verification of its own fixes to
  `test_verifier` and asks `frontend_verifier` for browser evidence;
  `performance_auditor` gets `chrome-devtools`; Core Web Vitals belongs to
  `performance_auditor`, not `google_seo_auditor`; the QA coordinator's
  nickname no longer repeats "QA Lead". No role gets the `Skill` tool, since
  a skill can fork a general-purpose subagent outside the role's tool list.

## 1.3.2 - 2026-10-04

- Worker models:
  - `catalog/agents.json` gains `workerModels` (`codex: gpt-6-luna`,
    `claude: sonnet`), and every specialist role now has
    `modelSelection: "worker"` and every coordinator role file is pinned to
    the worker model. Each Codex role file under
    `templates/codex/agents/` carries `model = "gpt-6-luna"`, and each
    generated Claude agent file carries `model: sonnet`.
  - The session the user opens keeps its own model and profile and does the
    orchestration; no role file pins reasoning effort, which stays inherited. `agentRuntimePolicy.modelSelection` in
    `catalog/routing-profiles.json` is now `worker-tier`.
  - The working agreement (Codex `AGENTS.md` and the Claude rule) says so in
    place of the old "no model pins" line. The validators check the model
    line of all 28 roles against the catalog, and a test pins it.
- Documentation:
  - `docs/agents.md` adds "Model Tiers" (which model each tier uses, where it
    is set, which value wins, how to change `workerModels`) and "How Agents
    Talk To Each Other" (main session to coordinator to specialist, at most
    two levels and four workers, one brief and one handoff; the `agent-brief`
    skill, and `prompt-architect` first for vague or multi-step requests as an
    orchestrator rule; no direct Codex-to-Claude tool, `codex exec` from
    Claude, a coordination-board task or Beyin from Codex).
  - `docs/skills.md` documents two pinned-skill limits:
    `improve-codebase-architecture` is user-invoked upstream
    (`disable-model-invocation: true`) and must be called explicitly, and
    `git-workflow-and-versioning`'s "Use when making any code change" trigger
    stays under the never-commit-or-push-unless-asked rule. The
    `adaptive-agent-routing` reference says the same.
  - `docs/mcp-catalog.md` documents that Codex keeps every thread's MCP server
    set until the app exits
    ([openai/codex#30408](https://github.com/openai/codex/issues/30408), open,
    no config knob) with the mitigations: few enabled servers,
    `--profile multi-session`, periodic app restarts.
  - Install, upgrade (a 1.3.x to 1.3.2 section), harness map, how-to, and
    verification pages drop the "role files carry no model pin" claims;
    the process-hygiene page now names the real Codex defaults
    (`openaiDeveloperDocs` and `serena`; six local stdio servers in `full`).
  - The routing skill, working agreement, security model, catalog text,
    token guidance, and ADR-001 (status note) no longer say roles carry no
    model pin. `docs/agents.md` notes that `security-auditor`,
    `code-reviewer`, and `release-verifier` run on the worker tier too, and
    lists the boundaries of a `codex exec` handoff.
- `validate-agent-config` rejects a missing or malformed `workerModels`
  entry, so a role cannot silently lose its model line.
- Tests pin the three 1.3.1 verifier fixes.

## 1.3.1 - 2026-10-04

Fixes found on the first live 1.2.2 → 1.3.0 upgrade:

- A table followed by the "AgentChef merged config blocks" banner (written
  before tables a merge appends) read as managed drift forever, so
  `verify-install-runtime` failed and pointed at `repair --apply` although
  nothing differed. Comment and blank lines at the end of a table now belong
  to the next table, and a retired table still matches its digest either way.
- `verify-install-runtime` warned about every file of every pinned skill in
  the plugin source as an "extra local file". Pinned skills with their
  provenance marker are expected there since 1.3.0; it now skips them, as
  repair already did.
- The verifier told a user to run the migration for a harness skill copy the
  migration will never remove because AgentChef did not write it. It now
  says the copy is the user's own and shadows the plugin's.

## 1.3.0 - 2026-10-04

- Agent brief and handoff contract:
  - New bundled skill `agent-brief` (`$agentchef:agent-brief` in Codex,
    `/agentchef:agent-brief` in Claude Code) writes the fixed brief an
    orchestrator hands to another agent (Goal, Evidence, Write scope,
    Boundaries, Done when, Return format, the user's words verbatim) and
    checks the handoff that comes back (Outcome, Evidence, Changed scope,
    Risk, Open questions, Next verification). The bundled set is now 11
    skills and the harness 29 (11 bundled + 18 pinned).
  - The working agreement (`templates/shared/working-agreement.md`, rendered
    into the Codex `AGENTS.md` and the Claude rule) gains explicit
    "Brief fields" and "Handoff fields" bullets.
  - `coordination-board brief-check` accepts bilingual labels such as
    `Kapsam / Yazma kapsamı`.
- Harness inventory:
  - `npm run chef -- --inventory [--target codex|claude|both] [--json]
    [--details]` is a read-only map of every skill, agent role, and MCP server
    with its source and state on each target (`installed`, `missing`,
    `shadowed`, `migration-pending`, `broken-link`, `user`, `optional`,
    `retired`, `legacy-name`, and the MCP states). It prints a totals line
    computed from the catalog, an `Issues` line that also counts cache drift
    and a pre-1.3.0 plugin name, and exits 1 when AgentChef is installed but a
    harness skill or role is missing on a selected target. See
    [docs/harness-map.md](docs/harness-map.md).
  - The Claude Code plugin cache comparison now also covers the plugin
    manifest, `mcp/`, and `scripts/`, since Claude Code loads the MCP servers
    and the `SessionEnd` hook from them; before, only `agents/` and `skills/`
    were compared.
  - `validate-doc-locales` and `validate-kb-locales` now require the same
    heading structure (heading count and levels, in order) in each EN/TR pair.
    `docs/codex-flags.tr.md` gains the missing "Common Commands" section and
    `docs/security-model.tr.md` the missing "Portable Workspace OS Boundary"
    section.
- Coordination board state schema v3:
  - Tasks record an owner (agent, session), a repository-relative write
    scope, a lease, the task brief, and attached evidence.
  - `todo → in_progress` needs a complete brief, and a task with a write
    scope needs a live lease.
  - New commands: `brief`, `brief-check` (no board needed), `renew-lease`,
    `add-evidence`. `AGENTCHEF_BOARD_STATE` names the board when `--state` is
    omitted. v1 and v2 boards migrate on read; existing commands and their
    JSON output are unchanged apart from the new fields.
  - `scripts/lib/agent-brief.mjs` parses briefs and handoffs with English or
    Turkish field labels.
- Skill catalog:
  - Harness skills are now 10 bundled + 18 commit-pinned upstream skills
    (was 10 + 15). `request-refactor-plan` is replaced by
    `improve-codebase-architecture` (mattpocock/skills@d81f3a1, MIT) and the
    third-party `frontend-skill` copy (nexu-io/open-design) by
    `frontend-design` (anthropics/skills@8a1541c, Apache-2.0). New pins:
    `security-threat-model` (openai/skills@49f948f, Apache-2.0),
    `shipping-and-launch` and `git-workflow-and-versioning`
    (addyosmani/agent-skills@9d0c60d, MIT).
  - Re-pinned: `documentation-and-adrs` (addyosmani/agent-skills@9d0c60d),
    `systematic-debugging` and `test-driven-development`
    (obra/superpowers@8ca22db), `web-quality-audit` and `accessibility`
    (addyosmani/web-quality-skills@afa8da9), `webapp-testing` and
    `mcp-builder` (anthropics/skills@8a1541c), `dependency-upgrade`
    (wshobson/agents@156b7a5).
  - Every pinned entry and its lock entry now record the license measured
    upstream at the pinned commit instead of `source-repository`;
    `verify-skill-sources` compares the lock's `license` and rejects lock
    entries that no installable skill owns.
  - Nineteen overlapping optional references become `compatibilityAliases`
    to an installed skill (for example `git-hygiene` →
    `git-workflow-and-versioning`, `release-verify` → `shipping-and-launch`,
    `impeccable` → `frontend-design`); six are kept as `retired` with
    `replacedBy` naming a skill or agent role. `memory-safety-patterns` is
    recategorized as `systems-programming`.
  - Routing profiles reference only harness skills: `security-sensitive`
    adds `security-threat-model`, `release-or-publish` uses
    `shipping-and-launch` + `git-workflow-and-versioning`,
    `mcp-connector-change` uses `mcp-builder`, and `dependency-upgrade`,
    `improve-codebase-architecture`, and `offline-diagram-triplet` join
    `bounded-feature`, `repo-map-before-change`, and `docs-and-adrs`.
  - New `scripts/validate-catalog-correlation.mjs` (in `npm run check`)
    fails on a routing skill or MCP that does not resolve, an alias or
    retired replacement that is not a harness skill or agent role, a skill
    description over 400 characters, a coordinator worker that is not a
    specialist, or Codex/Claude plugin manifests that disagree. The `gptpro`
    and `gptpro-handoff` descriptions are shortened to fit.
- Approval rules (`templates/codex/rules/default.rules`):
  - An agent starting a pinned npx MCP package by hand (`npx -y <pkg@ver>`,
    `npx.cmd`, `cmd.exe /c npx ...`) is now `prompt` for every bundled
    package; Chrome DevTools, sequential-thinking, and Playwright were
    `allow`. Codex still starts enabled MCP servers itself, outside these
    rules.
  - `git ls-remote` is now `prompt`: it contacts a remote and can run a
    transport or credential helper.
  - `node --check` is now `prompt`: it still loads `--require` / `--import`
    modules.
  - New `prompt` rules for `rg --pre` and `rg --pre-glob`. A prefix rule sees
    them only as the first argument; the Claude Code rules ask on `--pre`
    anywhere.
  - `gh pr check`, which is not a gh subcommand, is corrected to
    `gh pr checks` (`allow`) on both targets.
  - `validate-approval-harmony` confirms each decision with the real
    `codex execpolicy check`.

- Claude Code now gets the process-hygiene `SessionEnd` hook, declared inline
  in `plugins/agentchef/.claude-plugin/plugin.json` (exec form,
  `node ${CLAUDE_PLUGIN_ROOT}/scripts/codex-process-hygiene.mjs --session-end --runtime claude`,
  timeout 15 s, no matcher). It is not in `hooks/hooks.json`, which Claude
  would load on its own, and Codex keeps `hooks/process-hygiene.json` from its
  own manifest, so neither CLI loads the other's hook. With the exec form
  node's parent is the Claude process, so the owner lookup ends at its first
  step; the detached sweep stops only the MCP trees that session started,
  after it exits, with the same identity rechecks as the Codex side.

- MCP servers:
  - The `memory` and `filesystem` servers are removed everywhere; the catalog
    now lists 14 servers. `-Update` drops their Codex config tables when they
    are exactly what AgentChef wrote (`templates/codex/retired-tables.json`);
    an edited table stays and is reported.
  - Pins: `@playwright/mcp@0.0.83`, `chrome-devtools-mcp@1.10.1`.
  - Playwright and Chrome DevTools are off by default on both CLIs; add them
    to a project when a task needs browser evidence. Measured on one machine,
    every Claude Code session started every configured MCP server (11
    sessions, about 41 child processes each), and Claude Code cannot turn off
    a single plugin MCP server, so a browser server that only some tasks need
    is not in the plugin.
  - Codex: the base config sets `[mcp_servers.playwright] enabled = false`
    (`chrome-devtools` was already off); the `full` profile turns both on,
    and `multi-session` and `offline` keep them off. Codex starts with
    `openaiDeveloperDocs` and `serena`.
  - Claude Code gets `context7` and `serena` from the
    `agentchef` plugin (`plugins/agentchef/mcp/claude.mcp.json`, manifest
    `mcpServers`). npx servers start through
    `plugins/agentchef/scripts/mcp-launch.mjs`, which accepts only an exact
    pinned version and on Windows runs `cmd.exe` + `npx.cmd` with
    `NoDefaultCurrentDirectoryInExePath`. Once npx has fetched that exact
    version, the launcher runs the server's entry point in its own node
    process, so each server is 2 processes instead of 6 (measured on Windows);
    Serena runs the plugin's copy of the
    pool bridge with `--project-root ${CLAUDE_PROJECT_DIR}`. The installer no
    longer writes these into `~/.claude.json`, and retires the entries a
    1.0–1.2 install wrote there (proven by the MCP receipt hash), since a
    user-scope entry outranks a plugin server. A same-name entry of your own
    is kept and reported as shadowing; the new `-AdoptMcp` / `--adopt-mcp`
    retires it after a backup. Plugin tools are named
    `mcp__plugin_agentchef_<server>__<tool>`; agent grants carry that and the
    plain `mcp__<server>` form.
  - The Claude settings fragment now carries MCP rules generated from the
    catalog: Codex `approve` → `allow`, `prompt` → `ask`, and `deny` for
    codebase-memory's four admin tools and Playwright's
    `browser_run_code_unsafe`, `browser_evaluate`, and `browser_file_upload`.
    Playwright's rules use the plain `mcp__playwright__<tool>` names, so they
    apply once a project adds the server (catalog `scope: "project"`, for
    example `claude mcp add --scope project playwright -- npx -y
    @playwright/mcp@0.0.83 --isolated --block-service-workers`).
    `frontend-verifier` keeps its `mcp__playwright` and `mcp__chrome-devtools`
    grants.

- Coordinators go from eleven to seven, so the plugin ships 28 roles instead
  of 32:
  - The new `ui_coordinator` owns `frontend_verifier` and `design_reviewer`.
  - `docs_researcher` moves to `backend_coordinator`, `devex_auditor` to
    `devops_coordinator`, and `security_auditor` to `qa_coordinator`.
  - The data, frontend, design, security, and support coordinators are gone.
    `-Update` drops their `[agents.*]` tables when they are exactly what
    AgentChef wrote (`templates/codex/retired-tables.json`).
    `--migrate-identity` backs up and removes their role files under
    `CODEX_HOME/agents` when the content matches a shipped version
    (`templates/codex/retired-files.json`); an edited file stays.
  - The `data-systems` route is owned by `backend_coordinator` and hands
    database performance and runtime health to `devops_coordinator`;
    `onboarding-support` is owned by `devops_coordinator`.
- Claude agent files no longer carry `permissionMode`, which Claude ignores
  on plugin agents. The renderer check now fails on a rendered agent file
  the catalog no longer lists.
- The adaptive-routing reference lists `data-systems` and `onboarding-support`
  once each.

- Every AgentChef skill now reaches both CLIs only through the plugin, so each
  one is listed once instead of twice:
  - The bundled skills ship inside the plugin.
  - The installer writes the pinned upstream skills into the plugin's
    marketplace source, `AGENTS_HOME/plugins/sources/agentchef/skills`, each
    with its provenance record. The new `--skills-root` option of
    `install-pinned-skill.mjs` sets that location.
  - Nothing is copied into `AGENTS_HOME/skills` any more, and nothing is linked
    into `~/.claude/skills`. The `-Adopt*Skill` and `-AdoptSkillLinks` flags
    are still accepted but no longer do anything.
  - When Claude Code's cached copy of the plugin differs from the source, the
    plugin is reinstalled at the same version.
  - The Claude installer retires the skill links its earlier receipt recorded,
    but only after the plugin is registered.
  - `--migrate-identity` backs up and retires AgentChef's own direct copies
    (proven by marker or provenance), and only once the plugin source holds
    that skill. It also removes Claude links into those copies.
  - Repair keeps provenance-marked pinned skills out of the plugin's extra
    files. Removal handles both the new location and the copies from 1.2.
  - `--expect-skills` verifies skills inside the plugin, and warns while a
    direct copy still waits for the migration.
- The agent research corpus was re-dated after re-checking the four supplemental
  sources on a 14-day cadence (ECC, gstack, and the Codex issue tracker are live
  and unarchived; the Skills CLI search entry stays a dated snapshot).
- Status, CLI, process-hygiene, and Serena fixes from a second bug hunt:
  - The SessionEnd cleanup never stopped anything on Windows: `taskkill`
    without `/F` cannot stop a hidden Node process, and reading the whole
    process table took longer than Codex's three-second hook limit. The hook
    now records only the session owner from one minimal process query, and
    the detached sweep reads command lines after the owner exits and stops
    only MCP trees that owner started, with `/T /F`.
  - `--processes --cleanup-stale --apply` reported success and stopped
    nothing, because its candidates carried no session receipt. Each candidate
    is now checked again against a fresh process table and then stopped; when
    candidates existed and none was stopped, it exits non-zero.
  - Two Serena bridges with different `CODEX_HOME` values shared one port
    while holding different tokens, so the second one failed. The port now
    follows the state directory, and a foreign manager on the port is
    reported plainly.
  - A Serena tool call that hung blocked every later call for that project;
    calls now time out after 175 seconds and the backend is dropped.
  - A session started in a subfolder indexed only that subfolder. The
    bridge now uses an explicit `--project-root` or the nearest `.git` or
    `.serena/project.yml` below the home directory.
  - `codex-profile.mjs` assumed a `codex.cmd` shim and failed with a native
    `codex.exe`; it now starts whichever the PATH holds first.
  - `review pack` failed on a tracked file deleted but not yet staged; it
    now lists that file as `deleted` and packs the rest. The token audit keeps
    failing closed there on purpose. Both now raise Node's output buffer for
    large repositories.
  - The Supabase scope check treated a server table with no `enabled` key
    as disabled. Codex treats it as enabled, so the check does too.
  - The security audit missed home paths with non-ASCII user names, and git
    quoted non-ASCII paths past its ignored-directory check.
  - The GPT Pro exporter's preview passed bundles that `--apply` could not
    archive (more than 2000 files, or two names that differ only by case).
  - `ps` start times are read with `LC_ALL=C`, so cleanup works under a
    non-English locale.
  - `chef --doctor --json` reported ok when a stderr line broke the report
    parse. It now parses stdout only, and treats an unreadable report as
    attention.
  - `review verify` failed on a report saved with a byte-order mark.
  - The diagram renderer's Markdown links broke when `--markdown` pointed
    outside `--out-dir`.
  - `codex-doctor --include-global` ignored `CODEX_HOME` and `AGENTS_HOME`.
- The plugin is now called `agentchef` (was `agentchef-workflows`), so
  calls read `agentchef:<name>`: `$agentchef:fetch` in Codex, `/agentchef:fetch`
  in Claude Code, and `agentchef:qa-coordinator` for a role. This also fixes the
  Claude coordinators: their `Agent(agentchef:<worker>)` allowlists named a
  plugin that did not exist, so they matched no worker. `npm run chef --
  --migrate-identity --target both --apply` moves a 1.0 to 1.2 install (plugin
  folders, both marketplaces, the Codex `[plugins.*]` and hook-state tables,
  and the Codex and Claude plugin registrations), as it already did for pre-1.0
  homes. A direct-skill marker written under the old folder name still counts
  as AgentChef's.
- `gptpro` and `gptpro-handoff` hardening and documentation pass:
  - The exporter now applies the `review pack` sensitive-path deny-list and a
    binary check to every manifest entry itself, so a hand-edited or stale
    manifest with a matching hash can no longer carry `.env`, key, session,
    database, or log files into a bundle.
  - A custom bundle map that leaves verified files unassigned fails in the
    preview and names the files, instead of failing late in delivery with a
    generic coverage error.
  - `--out` is canonicalised through its deepest existing ancestor before the
    "outside the worktree" check; a failed exporter spawn now exits 1 instead of
    0; ZIP entry names in the delivery archive go through the same safety check
    as subsystem archives; semantic bundle names and filenames are validated
    against the prefix; source paths with control characters are rejected.
  - Both references stopped assuming the AgentChef checkout lives at
    `Desktop\agentchef`; they now say `$chefRoot` is your checkout and show the
    plain `node scripts/external-review-cli.mjs` form.
  - `export-contract.md` documents `--prefix`, `--max-bundles`,
    `--max-bundle-bytes`, the custom-map coverage rule, which guarantee each
    layer enforces, a troubleshooting table, and the Project limits re-checked
    against the OpenAI help center on 2026-10-02 (40 files, 10 per batch,
    512 MB, 2M tokens, retrieval-based reading, project-only memory).
  - `handoff-contract.md` adds operator settings that stay outside the prompt,
    a report-intake procedure, a `bundles:` line and "say when a file is
    missing" rule in the template, and a triage record format that the skill's
    completion criteria now require.
- `node scripts/external-review-cli.mjs review pack ...` (the form printed by the
  CLI's own usage text and taught by `external-review-workflow`) failed with
  `Unknown review option: pack` when run directly; only the `npm run chef --
  review ...` dispatch worked. The CLI now accepts an optional leading `review`.
- `review pack` secret scan: credential assignments with a prefixed name
  (`POSTGRES_PASSWORD`, `DB_PASSWORD`, `STRIPE_SECRET_KEY`, `master_password`)
  are now caught by the generic scanners; Stripe `sk_live_`/`sk_test_` and
  Google `AIza` keys have explicit patterns; `.htpasswd`, `.pgpass`, and
  `*.tfstate` join the sensitive-path deny-list (mirrored in the exporter).
- Install safety fixes from a bug hunt over the install, migration, and
  removal paths:
  - The Codex config merger did not recognize a table header with a trailing
    comment (`[features] # note`) or an array of tables (`[[x]]`). A sync
    could fold a user table into the managed one before it and replace it,
    and a plain merge could append a second `[features]`, which Codex
    rejects. Headers now parse with comments and arrays, and an array table
    is never folded.
  - Tables an earlier template wrote and the current one dropped can now be
    retired: `templates/codex/retired-tables.json` lists each one with the
    digest of every block AgentChef wrote, and `--sync-managed-tables`
    removes a table only while it still matches. A table the user edited is
    kept and reported.
  - Claude merge receipts and the install receipt were rewritten outside the
    journal, so a rolled-back run left receipts describing entries that were
    no longer there, and AgentChef lost track of its own MCP entry. Receipts
    are now backed up and journaled with the file they describe.
  - A Claude removal that failed after reverting a receipt had already
    deleted that receipt with no backup, so a rerun could never take
    AgentChef's rules back. Receipts are backed up before deletion, a
    receipt with nothing left to revert is retired instead of being reused
    by the next install, and a rollback that cannot restore a deleted file
    now says so instead of reporting a clean rollback.
  - `-Target both` / `--target=both` ran the Codex plugin refresh after
    the Claude helper had finished, so a refresh failure rolled Codex back
    and left Claude installed. The Claude helper is now the last mutating
    step, and the read-only capability board can no longer trip the bash
    rollback trap.
  - The Codex plugin refresh always re-added `agentchef-workflows@agentchef`,
    even for a plugin still listed under the legacy marketplace name, so the
    refresh failed and rolled the install back. It re-adds the id Codex holds.
  - Identity migration failed for good when the Claude install had linked
    both the legacy and the current operator-skill name, and it ran the
    plugin CLI swaps before the local steps that could still fail. It now
    keeps an existing current link and runs the CLI steps last.
  - The installer's lock owner record was written with a byte-order mark on
    Windows PowerShell 5.1, so Node reported a live lock as unreadable and
    told the user to delete it. The record is written without one and read
    either way.
  - `remove-install` exited 0 when `codex plugin remove` failed or was
    skipped. The removal is now reported as incomplete and exits 1, like the
    Claude side.
  - Moving a rule from `ask` to `allow` took two updates: the old `ask`
    copy blocked the new `allow` entry. Retirements are worked out first.
  - A pinned-skill install with any stderr output (a Node warning) broke the
    JSON receipt parse in `install.ps1`; stderr is now kept apart.
  - `~/.claude.json` changes written by Claude Code between planning and
    applying the MCP merge were overwritten; the merge is planned again from
    the current file.

## 1.2.2 - 2026-10-02

- Findings from running every one of the 32 AgentChef agents once, in
  parallel waves:
  - `llms.txt` still said the Claude Code target was "the next release line".
  - The banner's accessible description still said "Codex setup", while the
    visible tagline says "coding agents".
  - The root `AGENTS.md` lacked four rules that its mirror `CLAUDE.md` has:
    scratch homes, `.tr.md` twins for docs and kb, citing Claude Code docs,
    and stating shipped behavior per release line.
  - The agent emitter regex-parsed the Serena pool source for its read
    tools, so a harmless edit to that list could break the build. It now
    imports the exported list.
  - The README called the preview "the first command"; it is the last one
    in its block.
  - Claude roles with no shell are told to use the Grep and Glob tools where
    their shared instructions say `rg`. Before, the only guidance was to ask
    the parent for command output, even for a plain search.

## 1.2.1 - 2026-10-02

- Grant Serena to read-only roles by tool name. `mcp__serena` grants every tool of
  the active Serena entry; the AgentChef pool serves only read tools, but a
  user's own Serena entry (which AgentChef never replaces) also serves its
  editing and memory-writing tools, and `code-mapper` reported having
  `replace_symbol_body` and `write_memory` on a live machine. Roles now get
  `mcp__serena__<tool>` for the pool's read allowlist only.
- Close the remaining low-severity findings from the 1.2.0 audit:
  - `codex-status` treated a `codex doctor --json` that printed nothing as
    zero checks, all passing. It now reports that the checks could not be
    read.
  - The verifier said "claude CLI is not available on PATH" when `claude
    --version` timed out or failed. It now names what happened.
  - `--processes --cleanup-stale --apply` ended "ready" when only the
    name-count fallback audit could run, although nothing was cleaned. It
    now fails and says why.
  - The verifier fails when the Supabase connector is enabled without a
    `project_ref` (account-wide scope) or without `read_only=true`. The
    template only asked for them in a comment.
  - The installer's capability board listed the Codex MCP defaults for a
    Claude-only install. It now shows the Codex lines only for the Codex
    target and adds what the Claude target installs (`context7`, `serena`).
  - The upgrade guide is in release order, has a 1.x → 1.2.0 section, and no
    longer calls the 1.0.0 rename "scheduled".
  - The troubleshooting guide and both READMEs say that under the Windows
    default execution policy `npm` itself is blocked in PowerShell
    ("npm.ps1 cannot be loaded", measured) and that `npm.cmd` works.

## 1.2.0 - 2026-10-01

- Update the Claude Code plugin on an AgentChef upgrade. Applying 1.1.0 live
  left Claude Code on plugin 1.0.0 while Codex moved to 1.1.0:
  `claude plugin install` does nothing for a plugin that is already
  installed, and nothing ran `claude plugin update`. The verifier missed it
  too. The new version was not cached yet, so it compared the old copy,
  whose files happened to match. The installer now runs
  `claude plugin marketplace update` and `claude plugin update` whenever
  Claude Code records a version other than the package version. The verifier
  compares the registered version with the source and names the fix.
- Security hardening from an audit of the install, repair, and MCP surfaces:
  - On Windows a process that spawns a bare command from a project folder
    ran an executable committed to that folder before the one on PATH
    (measured with a stand-in `uvx.exe` and `git.exe`). Setting
    `NoDefaultCurrentDirectoryInExePath` only in the child's env does not
    help. The Serena pool, which starts `uvx` from the project root, the
    global pre-commit hook, which runs `git` and `gitleaks` from the
    repository, and the pinned-skill installer now set it for themselves.
    Claude Code already sets it, and Codex does not search the working
    directory.
  - The pinned-skill installer drops inherited `GIT_DIR`, `GIT_WORK_TREE`,
    and the other Git location variables, which would have pointed its
    `git init`/`fetch`/`checkout` at the caller's own repository.
  - The Serena bridge no longer exposes `activate_project`. It accepted any
    path, was auto-approved, and created `.serena/project.yml` there; the
    pool already starts each backend on its project.
  - `install-claude-target.mjs --no-backup` is creation-only, as its help
    said. A direct call replaced an existing `settings.json` or
    `.claude.json` without a backup, and a later failure then rolled it back
    by deleting it. The journal rollback also never deletes a replaced file
    that has no backup.
  - Claude permissions no longer auto-allow any `npx` launch, because `npx`
    prefers a matching package in the project's `node_modules`. They also
    ask for the gitleaks `-r=`/`--log-opts` forms, for `npm pack` flags that
    run scripts or write elsewhere, and for `gh config get … token`. An
    update retires the dropped allow rules through their receipt.
  - The previous pre-commit hook hash stays in the ownership list, so an
    installed copy is still refreshed by `--install-git-guards`.
- Pin Serena to v1.7.0 (`949a27e`). The previous pin (1.5.4.dev0) is
  affected by GHSA-pp25-4cg4-qcr9: template injection through a project's
  mode config runs code when the project is activated, and the pool activates
  every project it serves. The pin was probed before it was accepted:
  - v1.7.0 adds a writing tool, `replace_in_files`. It is now in the
    read-only mode, so on the pooled backend it answers "not active" and
    leaves the file unchanged, like `write_memory` and `rename_symbol`.
    Without the mode, all three changed the probe project.
  - Every allowlisted read tool still exists.
  - The web dashboard server is now turned off, not only kept from opening.
  - `validate-mcp-config` checks the pool against the catalog's `sourceRef`
    instead of a commit hard-coded in the validator.
- Answer each Serena bridge tool call with the client's own request id. The
  backend's response, which carries the pool's own request id (always 2),
  was spread over the client's id. A client therefore got every answer as
  id 2 and waited out the 180 s tool timeout for any call with another id.
  This dates back to 0.5.x. A test now sends id 7 through a stand-in
  manager, and a real bridge → manager → Serena 1.7.0 run returned
  `find_symbol` as id 3 in 14 s.
- Fixes to what the CLI reports, from a review of the status and verify
  code:
  - `--status`, `--doctor`, and the check after every `--apply` ran under the
    wrapper's 180 s default. Their children take longer on a real home (codex
    doctor alone has 300 s), so the check was killed while still working and
    reported as failed. They now get 10–15 minutes, and the wrapper's output
    buffer is 64 MiB.
  - The check after an install verified the Codex target only. A Claude-only
    install came out red, and the Claude half of `--target both` went
    unchecked. It now verifies the installed target.
  - `--doctor` always expected the optional Git guards, so a default install
    failed its Full checkup. It now expects them only when a hook or
    `core.hooksPath` is present.
  - `--update` and `--status` accept `--target`. Without it, `--update`
    refreshes whatever is installed, using the Claude install receipt and the
    Codex pool file. Before, it only ever updated Codex, so a Claude Code
    install could not be updated from the CLI.
  - `codex-status`:
    - An empty home is reported as not installed. It used to be reported as
      drift, with repair suggested, because `Number()` of a file list is
      `NaN`.
    - A broken Claude target fails the run.
    - `--target claude` skips the Codex runtime, CLI, and doctor checks.
  - The skills screen treats a managed skill with extra local files as valid,
    as the verifier does, so `--install` is no longer blocked.
  - `codex-status`, `verify-install-runtime`, `codex-doctor`, `repair-install`,
    and `plan-install` set their exit code instead of calling
    `process.exit()` right after printing. On a Linux pipe, stdout writes are
    asynchronous, so a large `--json` report was cut off mid-document. Found
    by CI: status read the verifier report as unparseable (`unknown`), and
    `chef --doctor --json` stopped at the 64 KiB pipe buffer; chef now exits
    only after stdout drains.
- More hardening from the same audits:
  - A `.cmd` shim in a folder with a space did not run. cmd.exe `/s /c`
    strips the outer quotes of the line, so a shim path with a space (a
    profile folder whose user name has one, or `D:\tools\node global\claude.cmd`)
    was cut at the space and the CLI looked missing (measured). The command line is now
    built verbatim. An argument holding `"`, `%`, or a newline is refused
    rather than handed to cmd.exe.
  - `codex-status` resolves `codex` from PATH like a shell. A native
    `codex.exe` with no `codex.cmd` shim failed every status probe.
  - `install.sh` fails when merging the config blocks fails. Before, it
    went on and printed "completed".
  - The verifier warns when the AgentChef plugin is not registered in Claude
    Code at all. This happens when the claude CLI was missing at install
    time.
  - Chrome DevTools `take_snapshot` and `take_screenshot` now prompt.
    Their `filePath` accepts an absolute path, so an auto-approved call
    could write a file anywhere. Playwright saves only into its own output
    directory and stays auto-approved.

- Keep the files a kept `config.toml` still points at when removing the Codex
  target. A config merged into your own settings stays after removal and
  still references the Serena bridge and the agent role files. Removing
  those left Codex warning "Ignoring malformed agent role definition ...
  must point to an existing file" for every role on each session (measured)
  and starting a Serena entry whose bridge was gone. Such files now stay as
  `kept-referenced`; once you drop the tables, a second removal deletes them.

- Make "strict config ok" in `codex-status` a real check. The probe was
  `codex --strict-config --version`, which exits 0 without reading
  `config.toml` (measured on 0.158.0 with an invented table), so it could
  never fail. Status now runs `codex exec --strict-config` with a provider
  that does not exist: a valid config stops at "provider not found", and an
  invalid one is reported. The probe runs on a copy of `config.toml` and
  `agents/` in a temporary home, so status still writes nothing to the real
  Codex home.

- Give two Claude specialists the MCP servers their own instructions use.
  `code-mapper` is told to escalate to semantic navigation but had no Serena
  grant. `frontend-verifier` is told to use Playwright or browser MCP tools
  but had neither, and a subagent `tools:` list filters out every MCP server
  it does not name, even after you add the server. It now has `mcp__serena`
  and `mcp__playwright`/`mcp__chrome-devtools` respectively. The surface
  validator allows the two local, account-free browser servers from the
  catalog and still rejects account, path, and local-state servers.

- Redact the paths inside the verifier's error messages. With
  `--redact-paths`, failures and warnings that quote an absolute path (a
  refused managed path, a spawn error naming the resolved `codex.exe`) were
  still printed in full; one report on a linked home held 394 home-path hits.
  Every string in the report is now redacted before it is printed, so status
  and `chef --status`, which embed it, are covered too.

- Keep different Serena pool copies from stopping each other. The Codex and
  Claude targets each install a copy of the pool. With one fixed port, two
  different copies (one target updated, the other not) kept replacing each
  other's manager, and each replacement stopped the other side's backends.
  The default port is now derived from the manager profile: identical copies
  share one manager, and different ones run side by side until they match.
  `AGENTCHEF_SERENA_POOL_PORT` still wins.
- Say in the install guide that `-Update` writes the managed `config.toml`
  tables back to the template (by design, so security approvals and pins
  arrive), and that an edit inside one of them survives only in the backup.

## 1.1.0 - 2026-10-01

- Fixes from a full install → migrate → remove cycle with the real `codex` and
  `claude` CLIs in scratch homes:
  - `-Update` failed when `CODEX_HOME` was long: the backup layout adds ~131
    characters and Windows PowerShell 5.1 still enforces 260 (measured: 264).
    Backups are now copied by Node, which handles long paths.
  - A successful `--remove --apply` was reported as a failure, because it was
    checked with the install verifier ("0/334 current"). It is now verified by
    rerunning both removal plans, labelled "Remove AgentChef", and its next
    step no longer says to reload refreshed files.
  - `--migrate-identity --apply` on a current home ran the plugin swap anyway:
    it installed a Codex plugin the user never had, rewrote `config.toml`, and
    exited 1 on the Claude uninstall of a plugin that was not there. The swap
    now runs only when the legacy plugin is really installed, and "not found"
    on removal counts as done.
  - Codex removal decided on `config.toml` before `codex plugin remove`
    rewrote it, so a config that returned to AgentChef's bytes was left
    behind. The plugin removal now runs first and file decisions are taken at
    apply time; the removal note says which config is removed and which kept.
  - Removal always planned `codex plugin remove`, even for a plugin never
    added to Codex, so its own verification then failed. It now runs only when
    `config.toml` has the plugin table or the plugin cache exists.
  - Removal left AgentChef's pinned-skill source cache behind (5,900 files in
    the scratch cycle). Directories carrying AgentChef's source receipt
    (current or pre-1.0 name) are now removed, without a backup because a
    reinstall fetches them again; anything else there is kept. A
    `marketplace.json` left as AgentChef's empty skeleton is removed too
    (backed up); the removal notes now name the shared Serena pool token
    that stays.
  - From an independent review of the fixes above:
    - Removal verification read a planner's error output (which is also JSON)
      as an empty, clean plan. It now requires exit 0 and the expected plan
      shape.
    - An emptied plugin cache tree left by `codex plugin remove` counted as an
      installed plugin, in removal and in `--migrate-identity`. The migration
      would have re-added a plugin on every later run. Only a cache that
      still holds files counts now, and the legacy cache is judged again
      after the plugin swap.
    - The "already removed" match in `--migrate-identity` held raw U+0008
      bytes where `\b` was meant, so it never matched. It now also requires
      the message to name the plugin being removed.
      `validate-content-safety` now rejects raw control characters.
    - A pinned-source cache delete that failed midway rolled back the whole
      removal. The receipt now goes last, and a failure is reported per
      entry.
    - The Node backup copy follows links like `Copy-Item` did, so a backup
      is a snapshot and needs no symlink privilege.
  - From a security audit of every deletion path:
    - Codex removal deleted a template-identical file even when it was reached
      through a linked subfolder, for example a skill's `references` folder
      linked to a repo checkout for live editing. The file was deleted in the
      checkout (after a backup). Such files are now foreign, and every
      delete re-checks its path.
    - A pinned-source cache entry swapped for a junction between planning
      and deleting would have had its target's contents deleted without a
      backup. The entry is re-checked right before the delete, which is now
      one `rmSync` that does not follow links. A cache directory also has to
      be named by the key derived from its receipt, and the receipt must be a
      regular file.
    - A Claude merge-receipt path taken from the install receipt is now
      confined to `CLAUDE_CONFIG_DIR/agentchef/receipts` before deletion.
    - `--migrate-identity` no longer aborts when `codex plugin remove` has
      already deleted the legacy cache directory.
    - Pruning empty folders is bounded by a path separator, not a string
      prefix.

- Fixes from running every CLI command, MCP server, and skill on a live
  install:
  - The verifier ran `claude mcp list` and `claude plugin validate` with
    `CLAUDE_CONFIG_DIR` forced to `~/.claude`, which makes Claude Code read
    `~/.claude/.claude.json` instead of `~/.claude.json`: the probe saw none of
    the 19 configured MCP servers and left a stray state file behind. The
    variable is now set only for a relocated home (also in
    `--migrate-identity`), and the MCP probe gets a 90 s budget because it
    health-checks every server.
  - AgentChef never overwrites a user's MCP entry, so a user-defined `context7`
    or `serena` silently replaced AgentChef's while the receipts read
    "current". The verifier now warns which defaults are shadowed; for serena
    that means a per-session Serena instead of the shared read-only pool.
  - `codex doctor` integrity-checks every session rollout; it took 137 s on a
    machine with 767 rollouts (14 GB). The verifier's 12 s and status's 120 s
    budgets made `chef --doctor` fail and status warn on a working CLI. Both
    now allow 300 s and name the cause; `--doctor` no longer prints
    "matches target: undefined" when doctor did not report it.
  - `chef --backups` rebuilt the restore allowlist for every file of every
    archive: 110 s for 131 backups, 9.6 s now, identical output.
  - Docs claimed other catalog servers were documented with `claude mcp add`
    commands that did not exist; they now say how to add them and that
    GitHub's remote MCP needs a token header (no dynamic client registration).
  - `--cleanup-stale` help and the process-hygiene docs still named only a
    Codex owner.

- Replace the Serena pool manager whenever its code changes. The launch
  profile only covered the Serena pin and the read-only mode, so a change to the
  manager itself (such as the new session release endpoint) left an older
  manager running until it happened to exit. The profile now also carries a
  hash of the pool script; measured: changing the script moved the profile from
  `...:592a98e1...` to `...:71c1f0f3...` and the next bridge replaced the
  manager.

- Recreate a removed skill link when a Claude removal rolls back. A link has no
  file backup, so the rollback left it deleted even though the journal had
  recorded where it pointed. It is now recreated as a link to the same managed
  directory (junction on Windows), never as a copy. Found by a read-only
  GPT-6-Luna review of journal recovery.

- Release a Serena bridge's sessions when it disconnects. Each bridge client
  got a Serena session per project backend, kept in the manager until that
  backend went idle, so a continuously used project accumulated one session per
  client ever started. A closing bridge now asks the manager to drop its
  sessions (and ends them inside Serena, best effort); another client's
  sessions are untouched. Found by a read-only GPT-6-Luna review.

- Check skills, not only roles, in the Claude plugin cache. The verifier
  compared only `agents/`, so a same-version change to a skill left Claude
  sessions on the stale copy while the check stayed clean. It now compares
  every file under `agents/` and `skills/` (what Claude loads) and ignores the
  Codex-only `scripts/`; the check also moved to `scripts/lib/claude-plugin-cache.mjs`
  and has its first test.

- Refresh the Codex plugin cache when its files change, not only its version.
  Codex keys the cache by version, and the refresher re-added the plugin only
  on a version change, so every same-version fix since 1.0.0 (including the
  process-hygiene owner fixes) never reached the copy Codex runs; the verifier
  reported it clean. Measured here: the cached hygiene script hashed
  `3305755d...` against the source's `a630a051...`, and re-adding the plugin at
  the same version replaced it. The refresher now compares the cached files
  with the local plugin source and re-adds on drift, and the verifier warns
  with the refresh command. The Claude plugin cache check from 1.0.x already
  compared its agent files.

- Stop listing the shared Serena pool as orphaned. The pool manager is detached
  on purpose and reclaims its own backends, but the process audit only knew
  Codex and Claude Code sessions as owners, so a live pooled backend (22
  processes, about 1 GB on this machine) was a cleanup candidate that
  `--processes --cleanup-stale --apply` would have killed under every session
  using it. The audit now treats `serena-pool.mjs manager` as an owner; the
  live audit went from 1 candidate to 0.

- Keep the pooled Serena backend read-only even for a direct connection. The
  bridge exposes only read tools, but each backend listens on a loopback port
  without the pool token. Measured on the pinned build: a local process could
  call 23 tools directly, including `replace_symbol_body`, `rename_symbol`,
  `safe_delete_symbol`, and `write_memory` ("Memory agentchef_probe written.").
  Backends now start with a read-only mode in which every writing tool and
  `switch_modes` is inactive ("Tool 'write_memory' is not active"). A foreign
  `Origin` was already rejected (HTTP 403).

- Replace a Serena pool manager started by an older file. The manager outlives
  the script it was started from and the bridge only checked that it answered,
  so an updated `serena-pool.mjs` never took effect until the manager died. The
  manager now reports a launch profile and the bridge shuts down a mismatched
  one before starting the current one; measured replacing a live old manager.

- Make the Node write flows actually roll back when they fail. The Claude
  install and removal, `--migrate-identity`, and Codex `--remove` marked their
  journal "failed" and then asked for a rollback, but rollback accepted only an
  in-progress journal, so it exited with "Operation journal is already failed"
  and changed nothing; the flows discarded that output, so a half-applied run
  looked rolled back. Rollback now accepts a failed journal, and a shared
  `rollbackAfterFailure` appends anything it could not restore to the original
  error. The Claude flows also allow `~/.claude.json` as an exact rollback
  target: it lives outside both managed roots, so it was refused even once the
  rollback ran. Found while verifying a GPT-6-Luna review of journal recovery;
  a new test injects a failure after the settings and MCP merges and checks
  both files come back byte for byte.

- Explain a lock left by an interrupted run. Any existing lock directory was
  reported as "Another operation is already in progress" with no owner and no
  way out. The message now names the operation, pid, and start time, says
  whether that process is still running, and how to recover; the lock is still
  never removed automatically.

- Stop auto-allowing Claude Code commands that can run code or write files.
  The Claude permissions were translated one to one from the Codex rules, but
  Codex runs them inside its OS sandbox and Claude Code does not, and an
  explicit allow rule also skips Claude Code's own read-only flag analysis.
  Measured on Claude Code 2.1.282 with harmless marker files:
  `node --check --require ./x.js` ran `x.js`, `git log --output=f` wrote `f`,
  and `rg --pre` passed the permission layer; `git ls-remote --upload-pack`
  runs a local command. Claude-only `ask` rules now guard `rg --pre`,
  `git diff/log/show --output` and `--ext-diff`, and `gitleaks --report-path`
  (ask outranks allow, so the plain read-only forms still run), and
  `node --check` and `git ls-remote` move to `ask`. Codex rules are unchanged.
  A GPT-6-Luna review also flagged `ForEach-Object`/`Where-Object` scriptblocks
  and `Get-Content`/`Select-String`; the same measurement showed Claude Code
  already blocks scriptblocks itself, and its built-in `cat`/`head` read the
  same files without a prompt, so those rules are unchanged.

- Close three integrity gaps in pinned third-party skills, found by a
  read-only GPT-6-Luna supply-chain review:
  - A cached checkout was trusted when its `HEAD` matched the pin, without
    checking its files, so an edited or added file in the cache was hashed and
    installed as if it were pinned content. A cache with any change other than
    its own receipt is now discarded and the commit refetched.
  - The tree hash skipped a file named like the provenance marker at every
    depth, so a nested `.agentchef-source.json` in a pinned skill escaped both
    install and drift checks. Only the generated marker at the skill root is
    excluded now; the fifteen installed pinned skills still verify.
  - Restoring the previous version (after a failed activation, or through the
    rollback receipt) copied the backup straight into the active path without
    checking it: a changed backup was restored as is, and a copy failure left a
    partial tree. The backup is now checked against its manifest, copied to a
    staging directory, and swapped in with a rename; a restore that fails keeps
    the original error first.

- Keep Claude Code's local state out of external-review snapshots. The packer
  excluded `.codex`, `.agents`, and `.serena` but not `.claude`, so a tracked
  `.claude/settings.local.json` (per-user permission grants with machine
  paths) or `CLAUDE.local.md` went into the bundle a user uploads to an
  external model, and GPT Pro exports copy the same manifest. `.claude`,
  `.agentspace`, and `CLAUDE.local.md` are now sensitive paths. Found by a
  read-only GPT-6-Luna review of snapshot secret safety; the new test fails
  without the fix.

- Refuse `--update --apply` unless the clone is on `main`. The update fetches
  `origin main` and fast-forwards whatever is checked out, so on a feature
  branch behind main it silently moved that branch to main, and on a detached
  HEAD it moved HEAD. It now stops before contacting the remote, changes
  nothing, and says to run `git switch main`. Proven in a scratch clone on a
  feature branch and on a detached HEAD. Found by a read-only GPT-6-Luna review
  of the update path.

- Find an npm-installed `codex` or `claude` on Windows. Node's spawn ignores
  `PATHEXT` and refuses `.cmd` shims, and `platformCommand` only recognized
  `win32` while the installers pass `windows`, so plugin registration, plugin
  removal during `--remove`, identity migration's plugin step, and interactive
  target detection all spawned the bare name: it worked only when a native
  `.exe` happened to be on `PATH`, and otherwise the step was skipped as
  "CLI not available". A shared `spawnHarnessCli` now resolves the CLI the way
  a shell does (first `PATH` directory with `.exe` or `.cmd`) and runs a shim
  through `cmd.exe`. Proven on this machine by hiding the native binaries:
  bare `codex` gave ENOENT, `codex.cmd` gave EINVAL.

- Fail a Claude removal that left the plugin registered. When the unregister
  commands failed, or the CLI was missing although the receipt recorded a
  registration, `--remove` still deleted its receipt and exited 0, so the
  plugin stayed registered with nothing left to retry from. It now keeps the
  receipt, exits 1, and prints the commands to run; a rerun finishes the job.
  Claude Code's "not found" for an entry that is already gone counts as done.
  Found by a read-only GPT-6-Luna review of the removal path.

- Stop failing local validation on Claude Code's own per-user settings file.
  Claude Code writes permission grants to `.claude/settings.local.json` in any
  project where you approve a command, and this repository ships a `CLAUDE.md`
  for Claude Code sessions, so `validate-repo`, `security-audit`, and
  `validate-installer-alignment` failed for every contributor working that way.
  The repository also did not ignore the file, so it could be committed by
  accident on a machine without a global rule. It is now ignored and skipped
  like AgentSpace's `docs/.agent-notifications`; `.claude/settings.json` is
  still checked.

- Say when `codex doctor` timed out, and how to allow more time. The runtime
  verifier reported "spawnSync cmd.exe ETIMEDOUT", which reads like a broken
  CLI. On this machine `codex doctor --json` took between 11 and 64 seconds
  against a 12-second default; the warning now names the limit and
  `--doctor-timeout-ms`.

- Scan only staged changes in the global pre-commit hook. It ran `gitleaks
  detect` without `--staged`, which scans the whole history: once a secret had
  ever been committed, even one deleted since, every later commit in that
  repository was blocked, and each commit got slower as history grew.
  Reproduced in a scratch repository: a clean commit was refused over a key
  removed two commits earlier. The hook now runs `gitleaks git --staged`
  (gitleaks 8.19+) or `protect --staged` on older releases, still blocks a newly
  staged secret, and the 1.0.0 hook is recognized as AgentChef's own so it is
  upgraded without `--adopt-file`. Found because this machine's owner had
  already patched their own copy for the same reason.

- Make the Codex config compatibility check actually load the config, and drop
  `windows.sandbox_private_desktop`. The check ran `codex --strict-config
  --version`, which exits 0 without reading `config.toml`; it passed even with an
  invented table. Codex 0.156 retired `windows.sandbox_private_desktop`, so the
  shipped Windows template failed a strict load and every session warned about
  it, while the check stayed green. The check now runs `codex exec
  --strict-config` against a provider that does not exist, which stops right
  after a successful load, covers the rendered profiles, and fails if an
  unknown-field canary is not rejected. The template no longer sets the key, and
  config merge and repair remove it from existing installs.

- Retire a pre-1.0.0 ownership marker that repair used to leave behind. A direct
  skill carrying both `.agentchef-managed.json` and `.codex-chef-managed.json`
  counted as current, so the legacy marker stayed forever. Repair now rewrites
  the marker, backs up the legacy one, and removes it inside the same rollback
  transaction.

- Explain why a pre-1.0.0 backup cannot be restored. Such an archive stores paths
  under the old Codex Chef names; restore maps only current AgentChef paths, so
  it blocked with a list of every file and no reason. Blocking is kept on
  purpose, since mapping old names onto a migrated home would mix the two
  identities, but the preview now says so and the JSON reports
  `legacyIdentityEntries`. Both found by an independent review run on
  GPT-6-Luna through Codex.

- Accept the install target in any capitalization, and stop mislabeling a failed
  preflight. PowerShell's `ValidateSet` let `-Target Claude` through, the value
  was forwarded verbatim to a case-sensitive Node parser, and the installer
  reported the rejection as "Managed install surface contains an unsafe linked
  path", a security error pointing at a symlink that did not exist. Bash refused
  the same input outright, so the two installers disagreed. Both installers and
  the shared parser now normalize the value, and the preflight message no longer
  asserts a cause it did not establish. Found by an independent installer
  parity review run on GPT-6-Luna through Codex.

- Give the Claude CLI probes their own switch. `--skip-codex-cli` is documented as
  skipping `codex doctor` and `codex mcp list`, but it also skipped every live
  Claude check: the version, `plugin validate`, `mcp list`, the plugin-cache
  drift check, and even the warning that the `claude` CLI is missing.
  `codex-status` forwarded it into its Claude summary, so
  `--target claude --skip-codex-cli` reported Claude as verified while checking
  none of it. `--skip-claude-cli` now controls those probes in both tools.
  Found by an independent review run on GPT-6-Luna through Codex.

- Recognize a live Claude Code session as an MCP owner in the process-hygiene
  audit. Ownership meant "has a Codex ancestor", so the MCP servers a running
  Claude Code session started were reported as orphans and a manual
  `--cleanup-stale --apply` would have terminated them. On the machine this was
  found on, 42 of 46 MCP trees belonged to seven live Claude sessions and none
  were actually unowned. Both launch styles are recognized, the native binary
  and the npm CLI entry, and `--processes` now reports Claude Code sessions.
  The session-end hook stays Codex-only, since it runs inside a Codex session.

- Report a Claude plugin cache copy that no longer matches the managed source.
  Claude Code serves a plugin from its own cache and refreshes it by version,
  while the plugin source is a local directory whose contents can change without
  a version bump. Every session then loads the previous role definitions even
  though the install verifies clean, which is exactly how an agent change can
  land on disk and never reach a session. The runtime verifier now compares the
  served copy with the source and prints the reinstall command; older cache
  directories are not served and are not reported. A served copy with no agent
  definitions at all counts as full drift rather than being skipped.

- Make the repair preflight timeout visible and adjustable. Repair refuses to
  write when a validator cannot run, which is the right posture, but the budget
  was a hardcoded two minutes and the failure said only `spawnSync ETIMEDOUT`,
  so a busy machine looked like a broken install. The message now names the
  timeout and `AGENTCHEF_PREFLIGHT_TIMEOUT_MS`, and troubleshooting explains it
  in both languages.
- Harden the new surface validator against the failure class it exists for: the
  routing-reference check no longer relies on an id-prefix heuristic that let an
  undefined profile pass, and a granted MCP server is now checked against the
  catalog and against the servers AgentChef installs for Claude, so a typo can
  no longer emit an allowlist entry that silently grants nothing.

- Give a Claude specialist the MCP servers its own instructions depend on. A
  subagent `tools:` list is an allowlist, and one that names no `mcp__` entry
  filters MCP out entirely, so every role told to consult Context7 or the Serena
  bridge could not reach it. 21 roles now declare the servers their role file
  actually references, recorded as `claudeMcp` in `catalog/agents.json` so the
  grant is reviewable data rather than a guess in the emitter.
- Add `scripts/validate-agent-surface-consistency.mjs` to `check`. Each of its
  six checks exists because a real defect reached a release past the structural
  validators: an unreachable specialist, two roles in different coordinator
  domains claiming the same work, a routing profile id the catalog never
  defined, a role asked for command output it cannot produce, a bundled skill
  description that only triggers on one target, and a command naming a binary
  this package does not ship.
- Route `spec_author` and `qa_lead`, which no routing profile could reach, and
  give the Core Web Vitals and edge-case overlaps a boundary clause naming the
  other role, the way `design_reviewer` already did.

- Let an update retire a Claude permission rule it added earlier once the
  fragment no longer asks for it. A version bump used to add the new pinned
  package rule and keep the old one forever, which widened the allowed set on
  every bump. A rule is only taken back under the same ownership proof used for
  MCP entries, and `deny` is never changed.

- Point the external-review skill and the CLI usage at a command that resolves.
  Both told people to run `chef review ...`, but the package is private with no
  bin entry and the skill installs into other repositories, so every step failed
  at the first line. The validator now checks for the runnable form.
- Drop `Codex` from three bundled skill descriptions. Those descriptions are the
  trigger text a Claude Code session matches against, so the routing, context
  budget, and diagram skills were unlikely to fire on the Claude target at all.
- Name real routing profiles in the adaptive-agent-routing reference: two ids it
  used are not defined in `catalog/routing-profiles.json`.
- Tell a Claude subagent that has no execution tool to ask the parent for command
  output. Codex read-only still allows commands, so only the Claude rendering
  loses them, and roles such as the reviewer and the security auditor were being
  told to pull evidence from a diff they cannot produce.

- Let an update refresh the Claude Code MCP entries AgentChef wrote, so a
  catalog version bump reaches an installed home instead of stopping at the
  first install. The entry is only rewritten while its value still hashes to
  what the receipt records; an edited entry, or one AgentChef never wrote, is
  reported and left alone. `-Update` (`--update`) passes the new
  `--refresh-managed` flag, mirroring how the Codex side synchronizes its
  managed config tables. Permission rules remain strictly additive.
- Key object and container receipt entries by pointer when merging receipts, so
  a refreshed value replaces the record of the value it replaced instead of
  leaving a stale entry for removal to trip over.

- Refresh the MCP catalog: `@upstash/context7-mcp` 4.1.1,
  `chrome-devtools-mcp` 1.9.0, `@playwright/mcp` 0.0.82, and the three
  `@modelcontextprotocol/*` servers at 2026.8.31. Each pin was verified by
  starting the server over stdio, completing the handshake, and diffing the
  advertised tool names against the allowlist, rather than from release notes.
- Keep `codebase-memory` pinned at 0.8.1: 0.11.0 refuses to start when the
  user cache directory is writable by another local account, and it forces a
  one-time full reindex.
- Drop `navigate_page_history` from the `chrome-devtools` allowlist and
  approval tables. Probing both the old and the new version shows the tool has
  never existed; page history is a parameter of `navigate_page`.
- Read the Context7 pin from the catalog in the approval-harmony matrix instead
  of repeating the version string, so the case cannot go stale on a bump.
- Re-date the agent, skill, and MCP catalogs after re-checking them: skills by
  resolving all 15 pinned sources online, agents by the Codex config
  compatibility validator against the installed CLI.

- Print `AGENTCHEF` in the operator console header; the colour branch still
  carried the pre-rename `CODEX CHEF` wordmark.
- Introduce the Serena bridge to its backend as `agentchef-serena-pool`.
- Extend `--migrate-identity` to `CODEX_HOME/config.toml`: AgentChef's own
  template and merge banners and its plugin-id keys (including the
  `[hooks.state."<plugin id>:…"]` entry) are rewritten, and an emptied legacy
  plugin-cache directory is removed. Foreign tables, project trust entries, and
  other products' plugin, marketplace, and hook state are left untouched.

## 1.0.0 - 2026-09-18

- Rename the on-disk identity from `codex-chef` to `agentchef`: ownership
  markers (`.agentchef-managed.json`, `.agentchef-source.json`), the
  operation journal and lock names, backup-folder prefixes, receipt and report
  schema strings (`agentchef.<name>.vN`), the plugin folder
  (`plugins/agentchef-workflows`), the operator skill
  (`agentchef-operator`, with a `compatibilityAliases` entry for the old
  name), the personal marketplace name and plugin id
  (`agentchef-workflows@agentchef`), the Git hook banner, the config-merge
  banners, the npm cache folder, and the `AGENTCHEF_*` environment variables.
- Read both spellings everywhere (`scripts/lib/identity.mjs`): legacy markers,
  journals, locks, receipts, backup ids, plugin ids, and `CODEX_CHEF_*`
  variables keep working, and the installed plugin id follows the personal
  marketplace's name until it is migrated.
- Add `npm run chef -- --migrate-identity [--target codex|claude|both] [--apply]`
  (`scripts/migrate-identity.mjs`): a preview-first, journaled, backup-backed
  conversion of markers, folders, marketplace entries, plugin registrations, a
  legacy-banner Git hook (only when its bytes match a shipped template), and
  Claude receipts and links.
- Fix where the Claude target finds the user-scope `.claude.json`:
  `~/.claude.json` by default, and `$CLAUDE_CONFIG_DIR/.claude.json` only when
  that variable (or a relocated `--claude-home`) moves the config directory.
  0.9.0 merged MCP entries into `~/.claude/.claude.json`, which Claude Code
  never reads without the variable; the upgrade guide covers the stray file.
- Link only catalog skills into `~/.claude/skills`: a managed directory that
  left `catalog/skills.json` (such as the retired `codex-chef-brain`) is
  reported as `retired` and never linked, adopted, or removed.
- Follow-ups from review: Codex removal deletes every ownership-marker spelling
  present in a direct skill folder, `plan-install --redact-paths` reports the
  real shape of the `.claude.json` path (an explicit `--claude-json` elsewhere
  shows as `${CLAUDE_JSON}`), and the install contract derives the default
  Claude home from `CLAUDE_CONFIG_DIR` itself.
- Raise the runtime verifier probe buffer: `codex plugin list --available
  --json` on a home with many plugins exceeded the 1 MiB default and the
  plugin-state check reported `ENOBUFS` instead of a result.
- Retitle the shipped global Git ignore template (`# AgentChef global Git
  ignore.`); the previous template hash stays in the legacy ownership list, so
  an installed copy is still recognized and refreshed by `--install-git-guards`.

## 0.9.0 - 2026-09-18

- Add Claude Code as a second install target. Every `manifests/install-plan.json`
  operation now names its target (`codex`, `claude`, or `shared`; schema
  `codex-chef.install-plan.v2`), `plan-install`, the safety preflight, the
  install-surface assertion, and both shell installers take
  `--target codex|claude|both` (`-Target` in PowerShell), and
  `npm run chef -- --install` detects the installed CLIs and confirms the
  target. Non-interactive runs keep the Codex default; the Claude target is
  never selected implicitly.
- Install the Claude surface through one transaction helper,
  `scripts/install-claude-target.mjs`: a user-level rule file rendered from
  the shared working agreement, the Serena bridge, additive `settings.json`
  permission rules and `.claude.json` MCP entries recorded in sidecar receipts,
  junction/symlink skill links into the managed `~/.agents/skills` tree, the
  Claude plugin marketplace manifest, and plugin registration through the
  `claude plugin` CLI. Foreign directories and user content are never
  replaced; AgentChef-marked copies are adopted only with `--adopt-skill-links`.
- Generate the Claude artifacts from the Codex catalog with
  `npm run render:targets` (checked by `npm run check`): 32 namespaced plugin
  subagents (`agentchef:<role>`), the `.claude-plugin/plugin.json` manifest,
  `templates/claude/settings.fragment.json` from `default.rules`, and both
  working-agreement renders from `templates/shared/working-agreement.md`.
- Add `npm run chef -- --remove --target <t>` (preview-first): Claude removal
  reverts only receipt-recorded entries, AgentChef-created links, and
  hash-matching files; Codex removal (`scripts/remove-install.mjs`) deletes
  only byte-identical managed files, marker-carrying skills, source-owned
  plugin files, the marketplace entry, and the plugin cache entry.
- Teach `verify-install-runtime`, `codex-status`, and `codex-doctor` the
  Claude target (`--target claude|both`, `--claude-home`): receipt, link, and
  file verification plus `claude --version`, `claude plugin validate --strict`,
  and `claude mcp list` probes; status also relays the read-only Beyin summary
  line when the launcher exists.
- Let the operation journal record link mutations explicitly
  (`prepareMutation({ link: true })`) and prune merge-created containers on
  removal; add a `claude-target` CI job and `npm run check:claude`.
- The session-end process-hygiene hook stays Codex-only; the Claude plugin
  manifest publishes no hook in this release.

## 0.6.0 - 2026-09-18

- Continue the project as an independent product named AgentChef
  ([ADR-006](docs/decisions/006-agentchef-independent-dual-target-product.md));
  Kitchen is neither modified nor depended on. Visible identity (repository,
  documentation, package metadata, assets) is renamed now; on-disk identity
  (plugin id, ownership markers, marketplace root, backup prefixes, schema
  strings, environment variables, Git hook banner) is unchanged until 1.0.0.
- Retire the built-in Markdown Brain workflow in favor of the separate
  `dual-agent-brain` engine: remove the `codex-chef-brain` bundled skill and
  its direct-install step, `scripts/brain-cli.mjs`, the vault template,
  schemas, validators, tests, the `--continuity`/`--control-brain` operator
  screen, the AGENTS.md Control routing section, and `CODEX_CHEF_BRAIN_HOME`.
  Existing vaults and their `.codex-chef-brain.json` markers are never touched
  (see `docs/brain-retirement.md`).
- Remove Kitchen-era artifacts: `packages/contracts`, the Chef module manifest
  and its validator/test, `docs/enterprise-v3` (the portability contract moves
  to `docs/portability-contract.md`), the tracked agent-result reports and
  their indexer. Supersede ADR-002, ADR-004, and ADR-005.
- Drop the German, Spanish, French, and Brazilian Portuguese README summaries;
  English and Turkish remain at full parity. Rewrite `docs/harness-compatibility.md`
  (formerly `ecc-compatibility.md`) for the dual Codex CLI + Claude Code
  target and add the Claude Code alignment sources.
- Raise the Node.js baseline to `>=22.12.0` (Node 18 and 20 are end-of-life);
  the CI portability matrix now runs Node 22 and 24.
- Speed up real installs: directory syncs verify every target with one helper
  process instead of two Node spawns per copied file, and `Ensure-Dir` results
  are memoized. A full PowerShell install on the maintainer's machine dropped
  from over 300 s to about 110 s. Subprocess timeouts in tests and validators
  can be stretched uniformly with `CODEX_CHEF_TEST_TIMEOUT_SCALE` on slow
  machines; CI defaults are unchanged.
- Wire four previously unrun tests into `npm run check` (agent worker routing
  acceptance, token audit, content-safety boundary, repair-validator
  lifecycle) and add `npm run dev:assert-scratch`, which refuses to run
  installer flows against live homes.
- Rename the `agentSpaceRoles` catalog key to `coordinatorDomains`; archive
  the 0.5.x changelog history in `CHANGELOG-0.5.md`.
- Pin `actions/checkout` to v7.0.1 and `actions/setup-node` to v7.0.0 in the
  validate workflow (the two open Dependabot updates).

## 0.5.74 - 2026-08-14

- Finalize the standalone maintenance release with host-correct repair fixtures,
  executable Unix Git-hook fixtures, and an explicit unavailable Brain-health
  projection branch. These changes make the cross-platform test contract match
  its documented platform behavior without weakening installer or repair gates.

Older 0.5.x entries are archived in [CHANGELOG-0.5.md](CHANGELOG-0.5.md).
