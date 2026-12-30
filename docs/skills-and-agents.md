# Skills, Plugins, And Specialist Agents

[English](skills-and-agents.md) | [Türkçe](skills-and-agents.tr.md)

This page used to hold every agent and skill in one long list. It is now a
short map so you can reach the useful part without scrolling through the whole
project.

## Skills

Skills are reusable workflows. Codex can select one from the task description,
or you can name it directly when you want a specific workflow.

- [See every skill and how it is installed](skills.md)
- [Open the machine-readable skill catalog](../catalog/skills.json)
- [Read the official Codex skills guide](https://developers.openai.com/codex/skills)

The bundled workflows live under
[`plugins/agentchef/skills`](../plugins/agentchef/skills).
The public catalog also lists optional skills; being listed does not mean every
skill is installed automatically.

## Team Runs

Workers write every progress message and handoff in the language configured by
`workers.language` in `catalog/subscription-team-mode.json` (default: `tr`),
while keeping code, paths, and commands verbatim. On Windows, run Node tests as
`node --test --test-isolation=none <files>` (Node.js 22.8 or later) because the
sandbox can block test-runner child processes with `spawn EPERM`; if this still
fails, report it under Risks rather than treating it as a code failure.

The `team-conductor` skill, which starts a run only when you ask for one, lets
an interactive Claude Code session coordinate Codex workers sized to the live capacity recommendation
(`beyin kapasite`, hard ceiling 8). "Takım koşusu" (team run) means this
skill and `beyin takim`, not the Claude Code Workflow tool. Team mode is available on every
install from 1.6.0. Set `AGENTCHEF_TEAM_MODE=off` to switch team execution off
for a process; the skill never changes this variable for you. Start and merge
still require the user's typed approvals. See the
[team-conductor skill](../plugins/agentchef/skills/team-conductor/SKILL.md)
for the user-gated operating procedure.

**Fan-out.** The conductor uses one worker per independent write scope. It runs
several workers only when their write scopes are disjoint and no task needs
another task's output, and puts dependent work in a later run. How many run at
once follows the live capacity recommendation; `plan --max-workers <n>` above
it is refused with the measured reason. A repository with uncommitted work
plans with `--snapshot` and is delivered with `merge --as-patch`, which creates
no commit.

**With dual-agent-brain.** The start and merge approvals come from the
[dual-agent-brain](https://github.com/ucsahinn/dual-agent-brain) (Beyin) chat
hook, so a team run needs both installs. Beyin finds this checkout under your
home, Documents, Desktop or a common code folder (`source/repos`, `src`, `dev`,
`code`, `projects`, `repos`, `git`, `github`), or wherever
`beyin ayar BEYIN_AGENTCHEF_KOK <path>` points. Run team commands as
`beyin takim <command>`: it uses Beyin's board, creates it when missing, and
opens the run overview and worker panels in Windows Terminal. `doctor` reports
`board` and `approval-writer` so a mismatch is visible before `plan`.

Run commands from the AgentChef repository root:

| Command | Purpose |
| --- | --- |
| `plan` | Validate briefs, roles, scopes, and create a planned run |
| `start` | Consume the user's start gate and launch the supervisor and workers |
| `status` / `watch` | Read worker and event state |
| `collect` | Validate handoffs, actual changes, and board evidence |
| `integrate` | Merge worker branches on the integration branch and run checks |
| `verify` | Run independent, read-only `test_verifier` against integration |
| `merge` | Consume the user's merge gate and merge into the original branch |
| `abort` / `cleanup` | Stop owned workers / reclaim selected run resources |
| `doctor` | Inspect prerequisites and the last run |

CLI shape: `node scripts/team-run.mjs <command> --state <board.json> --json`.
`status --watch-seconds N --json` returns one JSON document containing a
`snapshots` array; text mode prints one readable snapshot per interval. A start
lock with a dead or reused PID is recovered automatically; active-lock errors
include the lock path and owner PID when available.
Exit codes are 0 success, 1 refused/operational failure, 2 usage error, 3
missing or invalid user gate, and 4 partial completion. A run record is stored
at `<state-directory>/team-runs/<runId>.json`. The integration branch is
`takim/<runId>`, worker branches are `takim/<runId>-<TASK>`, and the default
worktree root is the repository sibling
`.agentchef-worktrees/<runId>/` (outside the repo and not in a temporary
directory).

Workers with a read-only sandbox are collected as reports and do not create a
worker commit. Integration `--check` commands run as local host processes in
the integration worktree; review them as executable code before starting a
run. Git merge hooks are disabled for the engine's integration and final merge
operations.

Verification runs that return `partial`, `blocked`, or `fail` remain integrated
and can be verified again; merge still requires a passing result (or an
explicitly accepted warning). With no configured checks, the verifier compares
the integration diff with the worker briefs and may read files and run
read-only commands. Its outcome, evidence, and risks are included in the report.
Write workers that make no Git changes remain failed because there is no
inspectable worker commit to integrate.

Supported environment controls are `AGENTCHEF_TEAM_MODE`,
`AGENTCHEF_TEAM_MAX_WORKERS`, `AGENTCHEF_TEAM_WORKTREE_ROOT`,
`AGENTCHEF_TEAM_PANE`, `AGENTCHEF_TEAM_CODEX_COMMAND`, and
`AGENTCHEF_BOARD_STATE`. Workers cannot push or spawn more agents. A usage limit
pauses a worker for reporting; after the limit resets, `resume --run <runId>`
continues it on its saved Codex thread with the same plan and worktree;
`resume --wait` sleeps until the reset time read from the limit message (or 30
minutes when none is given, at most 12 hours), and `status` shows that time as
`resumeAt`. When verification fails, `fix --run <runId>` sends the findings to the worker
that owns the named files, commits its repair on the integration branch and reruns the
checks; lead review and verification then start over (at most three rounds, two attempts each).
A worker may name the tasks it builds on with `dependsOn` in the plan file; its prompt then
carries their results, decisions, assumptions and open questions.
After a conductor repair of a failed integration or verification, `integrate --recheck`
reruns the checks on the committed integration branch; `--covers TASK-x` records that
the conductor completed a failed worker's scope there (only that worker's write scope, nothing
outside the plan), so the run can still go to verification and the user's merge approval. The supervisor also holds queued workers while free RAM is short
(about 1.5 GB per worker plus a 2 GB reserve, `AGENTCHEF_TEAM_MIN_FREE_MB`
overrides the reserve, `AGENTCHEF_TEAM_MEMORY_GUARD=off` disables it); one
worker always starts when none is running. The same
command recovers a run left `running` after a sleep, crash or restart once its
supervisor heartbeat is older than a minute. The
engine owns the Codex process; the terminal tab is only a viewer. Use `abort`
to stop a run and request `cleanup` separately.

There are two separate, single-use user gates. After `plan`, the conductor
shows the plan and asks for the exact chat sentence `baslat <runId>`; after a
passing verification it asks for `birlestir <runId>`. The Beyin approval hook
writes the corresponding JSON file under the state directory's `approvals/`
directory; the engine only reads and consumes it. The approval must match the
run and gate, have `approvedAt` later than the relevant `plannedAt`, and be no
more than seven days old. The engine never creates approval files. A missing,
stale, or mismatched gate exits 3; do not retry around it.

Codex resume is deliberately constrained: the worker runner reuses the saved
thread and worktree, and supplies only `-c`, `--json`, `-m`, `-o`/
`--output-schema`, and stdin (`-`) options. It does not change directory,
sandbox, or profile through resume flags. Windows child processes use hidden
consoles; the optional viewer tab uses Windows Terminal (`wt`, including its
resolved executable alias). POSIX workers run in their own process group.

Collection releases a task lease when a worker cannot be collected, times out,
or violates its declared write scope. A write-capable worker that finishes
without Git changes is intentionally marked `failed`: there is no inspectable
commit to integrate. Read-only workers return reports and do not acquire a
write lease. Workers cannot create subagents; a request for further expertise
must be returned as `needs: <role> - <why>` for the conductor to decide.

## Plugins

The local plugin packages AgentChef's own workflows so they can be installed
and updated together:

- [Plugin manifest](../plugins/agentchef/.codex-plugin/plugin.json)
- [Marketplace entry](../.agents/plugins/marketplace.json)
- [Bundled workflow sources](../plugins/agentchef/skills)

Restart Codex after installing the plugin, then use `/plugins` to inspect it.

## Specialist Agents

Agents are focused roles for work that benefits from a separate reviewer,
researcher, mapper, or verifier. A matching role is a recommendation, not a
reason to open a subagent for every small task.

- [See the 7 coordinators and all 21 specialist workers](agent-catalog.md)
- [Open the machine-readable agent catalog](../catalog/agents.json)
- [Read the official Codex subagents guide](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [Read the official Claude Code subagents guide](https://code.claude.com/docs/en/sub-agents)

Subagents inherit the current approval and sandbox boundaries. They do not get
extra authority just because the work was delegated.

From 1.3.2, roles run on a cheaper worker model while the
session you open keeps its own; see [Model Tiers](agent-catalog.md#model-tiers).
Agents do not chat with each other. From 1.3.3 there are
two routes, both at most two levels deep: Direct, where the main session briefs the specialists the task needs,
and Team, where for a board task the main session briefs that task's
coordinator and the coordinator briefs its own workers. Size the workers per task to the work and to the live capacity recommendation (a coordinator is not counted); each agent returns one handoff.
From 1.3.4, an agent starts only when one of four conditions
holds (a routing profile that requires a verifier matched and files changed;
independent parallel work; noisy logs or research to isolate; you asked for it),
and at most 4 agents start per task without you naming them; see
[Routing profiles and automatic use](agent-catalog.md#routing-profiles-and-automatic-use). Codex and
Claude Code have no direct tool between them; see
[How Agents Talk To Each Other](agent-catalog.md#how-agents-talk-to-each-other).

## Explicit Coordination Board Workflow

Creating a task explicitly is the only coordination-state trigger. Opening a
pane, selecting an agent, or matching a routing profile does not start work.
From 1.3.3 the main session runs every board command;
coordinators and workers never do.
The coordinator may select only its cataloged workers; each worker returns six
labeled handoff fields: Outcome, Evidence, Changed scope, Risks, Open
questions, and Next verification. The parent/main session relays cross-domain
handoffs. Evidence must be attached and checked by an agent other than the
owner before the task becomes done; there is no auto-start or auto-complete
behavior.

Use a user-chosen, repository-local state path. Initializing or creating a task
records coordination state only; it does not start a coordinator or worker.

```bash
npm run coordination:board -- init --state .coordination-board.json
npm run coordination:board -- create --state .coordination-board.json --id TASK-001 --title "Investigate API timeout" --owner-coordinator backend_coordinator
```

Since 1.3.0 (state schema v3) a task can also name who works it and what it
may write, and work starts only from a complete brief:

- `create … --owner-agent codex --owner-session <name> --write-repo <repo> --write-paths scripts/lib,docs`
  records the owner and a repository-relative write scope.
- `brief --task <id> --brief-file brief.md` stores the brief. A brief has
  seven labeled fields, in English or Turkish: Goal, Evidence, Write scope,
  Boundaries, Done when, Return format, and the user's words verbatim.
  `brief-check --brief-file brief.md` checks one before it is sent, with no
  board needed. The bundled `agent-brief` skill writes this brief and checks
  the handoff that comes back; bilingual labels such as
  `Kapsam / Yazma kapsamı` also parse.
- Starting work (`in_progress`) needs a complete brief, and a task with a write scope
  also needs a live lease: `renew-lease --task <id> --minutes 90` (at most 24
  hours). Other agents read the scope and lease to see what is taken.
- `add-evidence --task <id> --evidence "<command>: <result>"` attaches evidence.
- Without `--state`, `AGENTCHEF_BOARD_STATE` names the board file.

### Board Changes In 1.3.3

From 1.3.3 the board stores state schema 4. A v1, v2, or v3
board is read and migrated in memory, and the next write stores v4; AgentChef
1.3.2 and earlier then refuse that file instead of misreading it.

Statuses are `backlog`, `todo`, `in_progress`, `review`, `done`, `blocked`,
and `cancelled`. The allowed moves:

| Move | Needs |
| --- | --- |
| `backlog` -> `todo` | nothing |
| `todo` -> `in_progress` | an owner, a complete brief, a live lease when the task has a write scope, and no other open task holding a live lease on an overlapping path |
| `in_progress` -> `review` | at least one evidence entry; the latest one carries a `Verdict` and a `Mutation check` (`Verdict: pass. Mutation check: none - documentation only.` works on one line) |
| `review` -> `done` | evidence, a linked report, every handoff that needs a decision resolved, and `--verified-by <agent>` |
| `review` -> `in_progress` (rework) | `--reason`; the `in_progress` checks apply again |
| `in_progress` -> `todo` (release) | `--reason`; clears the lease |
| any open status -> `blocked` | `--reason`; a blocked task returns only to the status it was blocked from, and that status's checks apply |
| any open or `blocked` status -> `cancelled` | `--reason`; final, but a new task may reuse the id and keeps the old card under `replaced` |

- Paths overlap when they are in the same repository and one path equals the
  other or starts with it followed by `/`; repository and path compare
  case-insensitively. `renew-lease` refuses an overlapping lease too.
- `assign --task <id> --owner-agent <agent> [--owner-session <name>] [--owner-coordinator <coordinator>] [--by <actor>]`
  sets or changes the owner.
- `--verified-by` must not be the owner agent, the owner session, or the owner
  coordinator; names compare case-insensitively, and `-` and `_` count as the
  same (`root-cause-debugger` is `root_cause_debugger`). `show` lists the
  verifier and time under `verification`. The names are typed by the caller,
  so this stops slips, not impersonation.
- Since 1.14.0: `create --verifier-command <cmd> --artifact <path>`
  makes a contract task. Its `done` also needs `--receipt-outcome pass`,
  `--receipt-summary <text>`, and `--receipt-artifact-sha256 <hex>`, which must
  equal the digest the board computes from the artifact on disk; `show` lists
  the stored receipt. A contract task cannot be closed by hand.
- `done` and `cancelled` tasks accept no further change, and their lease is
  cleared.
- `renew-lease --task <id> --minutes <1-1440> [--by <agent>]` refuses a `--by`
  that is not the owner.
- `handoff --task <id> --source-coordinator <a> --target-coordinator <b> --question "<text>" [--decision-needed "<text>"]`
  records a handoff with an id (`H1`, `H2`, ...) and a time. Source and target
  must be different catalog coordinators, and one of them must be the task's
  owner coordinator. `resolve-handoff --task <id> --handoff H1 --answer "<text>"`
  resolves it.
- Every change appends a `history` entry (`at`, `action`, and `from`, `to`,
  `by`, `reason` when they apply) and sets `updatedAt`; `create` sets
  `createdAt`.
- `show [--task <id>] [--status <list>|open] [--owner <agent>]` adds two
  computed fields: `leaseState` (`none`, `live`, or `expired`) and `stale`
  (an `in_progress` or `review` task whose write-scope lease is not live, or
  that nobody changed for 24 hours). `--status open` includes `blocked`.
- Each command rejects options it does not accept, `--help` prints usage,
  `add-evidence` also takes `--evidence-file`, and
  `handoff-check --handoff-file handoff.md` (or `--handoff`) checks a returned
  handoff with no board needed; it exits 1 when a field is missing.
- Brief and handoff labels may be numbered (`1. Goal:`), bold with a
  parenthesized alias (`**Goal** (Hedef):`), or in capitals (`EVIDENCE:`).
  Handoffs also accept `Risks`/`Riskler`, `Open questions`/`Açık sorular`/
  `Unresolved questions`, and `Next verification need`/`Sonraki doğrulama`.
- A lock left by a crashed process (older than 30 seconds) is taken over; a
  busy lock is retried for about two seconds before the command fails.
- Text that looks like a credential is refused, now including Bearer tokens,
  JWTs, and credentials inside URLs.
- `attach-report --task <id> --report-path <file>` accepts a non-empty Markdown
  report inside the state file's directory (up to 64 KB) after secret scanning;
  its filename supplies `--report-id` and must start with `<TASK>-`. The older
  `--report-id`-only form remains available. `show` derives `evidenceMissing`
  for open tasks without storing it. `create` and `assign` reject active
  `scopeConflicts` by default; `claim` follows the same rule. Use
  `--allow-overlap` to opt out. `ready` lists
  `todo` cards without active scope conflicts (the current schema has no
  dependency field). Glob scopes compare conservatively from
  their literal prefix, and moving to `blocked` releases the lease.
- Board and run-record writes retry a brief Windows sharing violation (`EPERM`,
  `EACCES`, `EBUSY`) instead of failing, and the team supervisor fails a run only
  after five consecutive failed ticks, so a status panel reading the run record
  cannot stop healthy workers.

## Enterprise Routing Profiles

Routing profiles connect a task type with useful agents, skills, MCPs, checks,
and safety boundaries. They help Codex choose a sensible route; they do not
silently run every matching surface.

From 1.3.4, `catalog/routing-profiles.json` (version 0.4.0)
had 19 profiles, including the then-new `code-review` profile. Later releases
add more; the catalog file is the current list. Each profile names a
verifier and an auto-skill. The verifier is required for the five `autoVerify`
profiles (`security-sensitive`, `release-or-publish`, `mcp-connector-change`,
`frontend-ui`, `data-systems`) once files changed, and only suggested for the
rest. The auto-skill is loaded first, or suggested when the skill is explicit-only
(see [Skills](skills.md#explicit-only-skills)). The profile list in the routing
skill's `references/global-working-agreements.md` is rendered from the catalog,
not hand-written. Prefer a single lookup for a request:
`npm run chef -- --routing --task "<request>"`.

```bash
npm run chef -- --routing
npm run chef -- --routing --profile starter-health
```

- [Routing profiles](../catalog/routing-profiles.json)
- [Workflow surface map](workflow-surface-map.md)
- [MCP catalog](mcp-catalog.md)

## Manual External Deep Review

The bundled `external-review-workflow` can prepare a tracked, public-safe
snapshot for a review performed elsewhere and verify the returned JSON report.
It does not upload anything or call an external model by itself.

```bash
npm run chef -- review pack --target <repo>
npm run chef -- review verify --target <repo> --manifest <manifest> --report <json>
```

Preview is the default. Applying a handoff still requires an explicit command,
and any real upload remains outside this repository's automatic workflow.

## GPT Pro Project Review

The bundled `gptpro` and `gptpro-handoff` skills build on that same review ID:
the first creates text bundles for a manually managed GPT Pro Project, and the
second writes a bounded prompt plus verifies a returned report. Neither skill
chooses a provider, opens a browser, or uploads source files. The exporter
re-applies the review-pack sensitive-path and binary checks to every manifest
entry on its own, and the handoff ends with a triage record that classifies
every finding as implement-now, needs-decision, or discard.
