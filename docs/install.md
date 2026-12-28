# Installation Guide

AgentChef installs into the current user's Codex home. That is `~/.codex` by
default; when `CODEX_HOME` is set, the installer respects that path instead.
Start with a preview so the first real write is never a surprise.

AgentChef can also manage the Claude Code home (`~/.claude`, or
`CLAUDE_CONFIG_DIR`). The Codex target stays the default; the Claude Code
target is selected explicitly with `--target claude` or `--target both`, or
confirmed interactively. See [Choosing A Target](#choosing-a-target).

An app-managed or account-specific Codex profile is an independent Codex home;
it does not inherit root settings from `~/.codex/config.toml`. AgentSpace worker
profiles must therefore carry `sandbox_mode = "workspace-write"`,
`approval_policy = "on-request"`, and `approvals_reviewer = "auto_review"` in
their own `config.toml`. Restart the worker in a new pane after changing that
profile. Point `CODEX_HOME` at an alternate profile only when you intentionally
want the preview and installer to target it.

## Prerequisites

- Codex CLI or Codex app installed for the Codex target.
- Claude Code installed (`claude --version`) for the Claude Code target; the
  file-side install works without it, but plugin registration then prints the
  `claude plugin` commands for you to run later.
- Git installed.
- Node.js 22.12 or newer for validation and optional skill installation.
- `npx` available for the default stdio MCP servers and verified public skill
  installation.
- Gitleaks, if you install the global Git guards: their pre-commit hook blocks
  commits when Gitleaks is missing (escape: `AGENTCHEF_ALLOW_NO_GITLEAKS=1`).
- Optional on Windows: `winget` and current Windows 11 for the best native
  sandbox path.
- `uvx` for the pinned Serena backend. The installed bridge itself is Node-based
  and starts without `uvx`; `uvx` is needed only when semantic navigation is
  actually requested.

## Choosing A Target

| Selection | What is managed |
| --- | --- |
| `codex` (default) | `~/.codex` files, the shared `~/.agents` plugin source and marketplace (every AgentChef skill lives in the plugin source), optional Git guards |
| `claude` | the shared `~/.agents` trees plus the Claude Code surface: a user-level rule file, additive `settings.json` permissions (shell and MCP tool rules) recorded in a receipt, the Claude plugin marketplace, and plugin registration through the `claude plugin` CLI; the plugin ships the `context7` and `serena` MCP servers (Playwright and Chrome DevTools are added per project, see [MCP Catalog](mcp-catalog.md)), and `.claude.json` entries a 1.0–1.2 install wrote for them are retired. Since 1.14.6 the permissions also ask before more force-push and remote-deletion spellings, in the PowerShell tool too, and deny credential files on every drive (see [Security Model](security-model.md)) |
| `both` | everything above; shared operations run once |

`npm run chef -- --install` detects which CLIs are on `PATH`, proposes a
target, and asks you to confirm it. Direct installer runs and non-interactive
runs never select the Claude target implicitly:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -All -Target both -WhatIf
node scripts/plan-install.mjs --all --target claude --summary --redact-paths
npm run chef -- --install --target both
```

```bash
./scripts/install.sh --all --target=claude --dry-run
```

On the Claude target the installer registers the plugin with
`claude plugin marketplace add` and
`claude plugin install agentchef@agentchef --scope user`. Claude Code caches a
plugin per version, so when the cached copy differs from the source (for
example right after pinned skills were written into it), the installer
reinstalls the plugin (uninstall, then install). On the Codex side the
cache-drift check re-adds the plugin when its cache differs from the source.
When the `claude` CLI is present but the registration fails, the installed files
stay, the installer reports `attention`, and it exits 3; the message names the
command to run.

Claude-side details, ownership, and removal live in
[Claude Code surfaces](claude-surfaces.md); the mapping between the two targets
is in the [target capability map](target-capability-map.md).

## PowerShell Install

Preview without writing:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -All -WhatIf
```

Inspect the manifest-backed operation plan without invoking either installer:

```bash
node scripts/plan-install.mjs --all --summary --redact-paths
node scripts/plan-install.mjs --all --json
```

List available manifest profiles and operations before reviewing the full JSON:

```bash
node scripts/plan-install.mjs --list-profiles
node scripts/plan-install.mjs --list-operations
```

The summary keeps normal previews short; the JSON and full human plan list
managed targets, optional global Git changes, curated skill commands, collision
policy, backup behavior, and risk level.
The selected manifest profile is the normative operation contract used by the
planner and installers. Its ordered operations include copied files, generated
`full`/`multi-session`/`offline` profiles, the plugin source that carries every
AgentChef skill, installed-plugin cache refresh, and the Unix hook-permission step instead of
leaving those mutations as undocumented installer behavior.
The profile operation includes `development.config.toml`,
`review.config.toml`, `ci.config.toml`, `token-safe.config.toml`,
`full.config.toml`, and `multi-session.config.toml`.
`full` and `multi-session` are generated from the installed platform-specific
MCP transport blocks, then change only the bundled local servers' `enabled`
states. This avoids profile-layer table replacement dropping Sequential
Thinking, Serena, or their launch details.

Default-enabled MCPs still have launcher prerequisites. Node/npx-backed MCPs
start after Node can download their pinned packages. Serena is default-enabled
through `serena-pool.mjs`, a local bridge installed beside `config.toml`. It
starts no Serena or language server at Codex startup. On the first allowlisted
semantic tool call it starts one pinned, loopback-only backend for that
canonical project; same-project sessions reuse it, while separate worktrees
remain isolated. The bridge uses an owner-only local token and an isolated UV
cache under the Codex home, never in project source or config. If `uvx` is
missing, only that first semantic call fails; install `uvx` or disable Serena.

### MCP disable list

A server is enabled by default only if it is universal (no account, project
setup, or local state) and better than its CLI or skill alternative; the
catalog records both answers in each server's `defaultPolicy`. The default-on
servers are `openaiDeveloperDocs` and `serena`. To turn one off after
install, set `enabled = false` under its `[mcp_servers.<name>]` table in the
Codex `config.toml`; preview the change with `npm run chef -- --preview` and
re-check with `npm run codex:doctor`. The Claude Code plugin cannot switch off a
single plugin server (only `--strict-mcp-config` disables every server), so on
Claude Code remove or avoid the plugin instead.

Install after the preview is correct:

```powershell
git clone https://github.com/ucsahinn/agentchef.git
cd agentchef
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -All -Interactive
```

Automation-friendly install without questions:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -All
```

Repair an existing global Codex setup:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -Repair -WhatIf
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -Repair
```

Repair mode is for machines that already have a Codex setup. It previews or
applies backup-backed reconciliation for AgentChef-managed guidance, rules,
agent/profile files, the bundled plugin and its 31 bundled skills,
`serena-pool.mjs`, missing config blocks, and the local plugin
marketplace entry. The launcher, Serena bridge, generated/copied profiles,
ownership markers, marketplace, and every other selected source and target are
preflighted before the first managed write; a missing, linked, or unsafe path
fails closed. It
preserves unrelated marketplace plugins and never deletes user skills; extra
or duplicate global skills are reported as cleanup candidates. If the
namespaced AgentChef plugin is already installed, preview reports a stale
versioned plugin cache and apply refreshes it in place. Repair never installs
the plugin for a user who has not already installed it.

Update an existing checkout and managed setup through the guided CLI:

```powershell
npm run chef -- --update
npm run chef -- --update --verbose-plan
npm run chef -- --update --apply
```

Without `--apply`, update mode does not change managed/global files; normal
CLI logs are still repo-local unless `--no-log` is supplied. The default
preview is concise; `npm run chef -- --update --verbose-plan` prints the full
install dry-run evidence. Apply mode requires a clean worktree and runs
`git pull --ff-only`. If the pull advances the repo, the same approved CLI
prints a fresh preview, runs the bounded update-integrity validation and managed refresh, then
verifies installed-runtime parity. If the repo is already current, apply refreshes managed
files through the backup-backed update mode. The broad `npm run check` suite remains a CI/release
gate; Update does not make routine users wait for installer-smoke scenarios.
Update synchronizes source-owned files after backup and preserves unrelated
extras in managed directories. It also synchronizes managed config tables and
preserves user-owned `config.toml` settings:

- `features`, `memories`, `agents`, `windows`: your values stay and only missing
  keys are added. That includes values that loosen a limit, such as a higher
  `agents` limit or `windows.sandbox = "unelevated"`. `features.hooks` is turned
  back on, because the guards run as hooks.
- `shell_environment_policy`, `sandbox_workspace_write`: your extra keys stay, and
  the keys AgentChef ships return to its limits. Your excluded variables stay in
  the list; a config that uses `filters` instead gets AgentChef's added there. An extra
  key can widen access: `writable_roots` lets agents and team workers write there,
  and `set` can put a hidden variable back.
- `agents.<role>`, `mcp_servers.*`: written back to the template, so security
  approvals and new pins always reach you. The backup taken first keeps an edit
  you made there; put lasting changes in a table of your own or in a profile.
- A table you defined without a header, such as `windows = { ... }`, is left as it
  is, limits and `hooks` included. The merge and the install check name it.

Update does not install curated global skills
or optional global Git guards; use `--install --apply` or `--skills --apply`
when you want those explicit surfaces. An already-installed namespaced AgentChef
plugin is refreshed and version-verified after its managed source is
synchronized; update leaves an uninstalled plugin uninstalled.

Inspect or restore AgentChef backup archives through the same CLI:

```powershell
npm run chef -- --backups
npm run chef:backups
npm run chef -- --backups --backup <id>
npm run chef -- --backups --backup <id> --restore
npm run chef -- --backups --backup <id> --delete
npm run chef -- --backups --backup <id> --restore --apply
npm run chef -- --backups --backup <id> --delete --apply
```

The list and inspect commands are metadata-only: they show backup archive
locations, manifest status, verified-restorable file counts, sizes, and hashes
without printing file contents. An archive is not labelled restorable until its
manifest, full file set, hashes, and target allowlist all pass. Restore is a
preview unless `--apply` is supplied. The apply path reads and verifies the
exact source bytes, creates a new rollback backup of current targets, and then
copies known AgentChef-managed files back as a rollback-protected transaction.
Commit-pinned skill replacement backups use a namespaced manifest and restore
the previous skill tree exactly, rather than leaving files from the replacement.
Restore fails
closed unless a valid `agentchef.backup.v1` manifest exactly matches every
archive file by path, size, and SHA-256; missing, extra, altered, or unsupported
control-plane files such as auth, hook, session, memory, and cache state are
rejected. `--json` follows the same behavior: write requests report explicit
`applyRequested`, `applied`, and `outcome` fields and do not return a preview as
an applied result. Delete is also preview-first: `--delete` prints the resolved
archive path without removing it, and `--delete --apply` removes only the
selected AgentChef backup archive under the canonical backup root.

## AgentChef CLI Reference

The root README keeps the first-run path short. Use this section when you need
the full operator reference.

```powershell
npm run chef
npm run chef -- --status
npm run chef -- --status --details
npm run chef -- --status --repo-only
npm run chef -- --preview
npm run chef -- --preview --verbose-plan
npm run chef -- --update
npm run chef -- --update --verbose-plan
npm run chef -- --backups
npm run chef:backups
npm run chef -- --backups --backup <id> --delete
npm run chef -- --reset --apply
npm run chef -- --repair --apply
npm run chef -- --install --apply
npm run chef -- --install --target both --apply
npm run chef -- --preview --target claude
npm run chef -- --remove --target claude
npm run chef -- --remove --target claude --apply
npm run chef -- --migrate-identity --target both
npm run chef -- --migrate-identity --target both --apply
npm run chef -- --skills
npm run chef -- --mcp
npm run chef -- --routing
npm run chef -- --inventory
npm run chef -- --inventory --target claude --details
npm run chef -- --diagnostics
npm run chef -- --processes
npm run chef -- --processes --cleanup-stale
npm run chef -- --auth
npm run chef -- --logs
npm run chef -- --help --lang tr
npm run chef -- --status --repo-only --no-log
```

Repair records the modules it applied in `.agentchef-modules.json` inside the
Codex home, only after every step succeeded. If that record names a module the
current manifest dropped and `moduleCompat` has no mapping for it, repair
refuses before writing anything; reinstall with the matching AgentChef version.

The command center is state-aware. Before an interactive full install, it reads
the existing managed-file and curated-skill state and prints a compact preview.
A fresh or incomplete setup can continue to typed `APPLY`; an already complete
setup exits successfully without reinstalling; managed drift is directed to the
backup-backed repair flow instead of being presented as a clean first install.
Direct commands remain preview-first unless their documented `--apply` flag is
present.

The bundled plugin also installs one reviewed `SessionEnd` process-hygiene
hook. Start a new Codex session after install or refresh, open `/hooks`, inspect
the exact source/hash, and trust it only when it matches this repository. Hook
trust is intentionally not bypassed by the installer. Claude Code gets the same
hook from the `agentchef` plugin manifest and runs it once the plugin is
enabled; inspect it with `/hooks`. From 1.3.4, the plugin adds
a second Codex hook, `hooks/routing-hint.json`, which also needs trust in
`/hooks`: Codex trusts a hook by the hash of its definition, which covers the
command line, not the script or index it runs (`npm run chef -- --inventory`
compares the installed plugin with the install source). Claude Code needs a new
session. See [multi-session process hygiene](process-hygiene.md) for profiles, audit fields,
the 45-second grace period, and the separately gated cleanup command.

`Skill status & catalog` separates commit-pinned upstream skills, bundled/direct
AgentChef skills, other user-installed skills, and the total visible global
inventory. A same-named directory is not enough: upstream entries need matching
source provenance and bundled entries need valid managed ownership. Only
missing or invalid upstream entries are offered for individual installation;
bundled/direct drift routes to repair. User-installed skills are counted and
preserved.

`MCP connectors` reads the installed `CODEX_HOME/config.toml` and separates
configured-and-enabled, configured-but-disabled, cataloged-but-not-configured,
and user-added connectors. These are configuration states, not live-health
claims. `codex mcp list --json` proves configuration discovery only; live
server/tool health remains unprobed until `/mcp` in a restarted Codex session
or another actual initialization probe succeeds.

The default status board is compact. Add `--details` to restore the per-MCP
inventory, routing controls, context budget, setup notes, target/ambient Codex
comparison, and log metadata.

`--routing` shows the task-shape map, expected skills and MCPs, and the
operator reporting contract. Use `/agent` to inspect and close completed agent threads;
use `/ps` and `/stop` for live terminal work started by the current
Codex session. `--diagnostics` includes the Serena/MCP process-audit command
and other read-only evidence commands, but it does not stop processes or mutate
global files.

`--inventory` is read-only too: it lists every harness skill, agent role, and
MCP server with its source and state on each target, a totals line from the
catalog, and an `Issues` line. Add `--target codex|claude|both`, `--json`, or
`--details` (every row, including the ones already in their expected state).
It exits 1 when AgentChef is installed but a harness skill or role is missing
on a selected target. See the [harness map](harness-map.md) for the states and
what to do about each.

Installed and ready skills do not execute by themselves. A skill enters Codex
context when the user names it or the task clearly matches its description.
Repo-side proof of routing is
`npm run chef -- --routing --task "<request>"`, which shows the matched profile
and a `[hint]` line (from 1.3.4); in a session, the proof is
the `Routing plan:` line the assistant prints before acting.

If GitHub release, push, or workflow checks fail because local GitHub
authentication is stale, refresh GitHub CLI or Git Credential Manager according
to your organization policy. Keep account-scoped credential repair outside this
repository and never paste tokens into repo files, logs, prompts, skills, rules,
or shell history.

Useful switches:

- `-All`: install Codex templates, the local AgentChef plugin, specialist
  agents, profiles, rules, and verified public/first-party skills. It does not
  change global Git config.
- Since 1.3.0 every AgentChef skill reaches both CLIs only as a plugin skill.
  The 31 bundled skills ship inside the plugin and are installed into the
  marketplace source `AGENTS_HOME/plugins/sources/agentchef/skills/<name>`.
  The installer no longer copies them into `AGENTS_HOME/skills` and no longer
  links anything into `~/.claude/skills`, so each skill is listed once per
  CLI. Call them as `$agentchef:<skill>` in Codex (the `$seo` workflow, for
  example, is `$agentchef:seo`, and `$evidence-research` is
  `$agentchef:evidence-research`) and `/agentchef:<skill>` in Claude Code (bare `/<skill>` also works there when no other command has
  that name). Fetch disables implicit invocation; SEO and Evidence Research
  allow it only for unambiguous matching requests. An install from 1.0–1.2
  still has direct copies; see [Upgrade](upgrade.md) for the migration.
- The personal marketplace entry makes `agentchef` discoverable; it
  does not install or enable the plugin. To use
  `$agentchef:<skill-name>`, run `codex plugin add
  agentchef@agentchef --json` (or use `/plugins`) and start a new
  Codex session. After that explicit first install, later installer, update,
  and repair applies refresh a stale versioned plugin cache in place and verify
  the active version. They do not install the plugin before that opt-in.
- The personal marketplace reads its plugin mirror from
  `AGENTS_HOME/plugins/sources/agentchef` through a path relative to
  the marketplace root. A custom `AGENTS_HOME` is an installer destination,
  not proof that the active Codex host discovers that marketplace. For a
  non-default root, register it with `codex plugin marketplace add <root>` and
  verify the resolved root with `codex plugin marketplace list --json`.
- `-AdoptFetchSkill`, `-AdoptSeoSkill`, `-AdoptEvidenceResearchSkill`,
  `-AdoptDirectSkill <name>`, and `-AdoptSkillLinks` (Bash:
  `--adopt-fetch-skill`, `--adopt-seo-skill`,
  `--adopt-evidence-research-skill`, `--adopt-direct-skill=<name>`,
  `--adopt-skill-links`): accepted so older scripts keep running, but they
  have no effect since 1.3.0 and print a warning. There are no direct skill
  targets or skill links left to adopt.
- `-AdoptMcp` (Bash: `--adopt-mcp`; requires `-Target claude` or `both`):
  retire a user-scope `~/.claude.json` entry you added yourself under the name
  of a server the plugin ships (`context7`, `serena`). The file is
  backed up first. Without it such an entry is kept, reported as shadowing the
  plugin's server, and wins over it, because a user-scope entry outranks a
  plugin server. Entries AgentChef 1.0–1.2 wrote (proven by the hash in the MCP
  receipt) are retired without this switch.
- `-InstallSkills`: install `catalog/skills.json` entries that have
  `install: true`, a verified `package` in `owner/repo` format, a full commit
  SHA, and a matching `skill` name. The installer fetches that exact commit,
  verifies the selected skill, stages and hashes a native copy, then atomically
  activates it inside the plugin source
  (`AGENTS_HOME/plugins/sources/agentchef/skills/<name>`) with its
  `.agentchef-source.json` provenance record, so it is listed with the bundled
  skills under the one plugin. It does not execute fetched repository code or a
  registry-delivered installer. A matching valid AgentChef provenance marker
  permits a backup-backed managed upgrade. An unmarked, foreign, or locally
  drifted same-name target is preserved and reported as skipped.
  `--adopt-existing` is intentionally not a broad installer flag: after
  reviewing that exact target, rerun only its printed
  `install-pinned-skill.mjs` command with `--adopt-existing`.
- `-InstallGitGuards`: install global Git ignore, global pre-commit hook, and
  set `core.excludesfile` plus `core.hooksPath`. This is intentionally separate
  because it affects every Git repository for the current user. Existing
  foreign file or key state fails closed unless the exact conflict is adopted
  with `-AdoptGitIgnore`, `-AdoptGitHook`, `-AdoptGitExcludesFile`, or
  `-AdoptGitHooksPath`. Each switch grants authority only for its named file or
  key; it does not adopt the other three surfaces.
- `-Force`: after creating backups, replace managed individual files and
  synchronize only source-owned entries in managed directories. Unrelated
  directory extras are preserved. Use this for deliberate upgrades only after
  reviewing `-WhatIf`; without it, existing
  `config.toml` is backed up and receives only missing AgentChef blocks, while
  existing agent files and rules are skipped. The personal plugin marketplace
  file is not replaced; only the AgentChef entry is added or updated after
  backup and unrelated plugin entries are preserved.
- `-Repair`: repair an existing setup with the shared repair engine. With
  `-WhatIf`, it prints a no-write repair plan. Without `-WhatIf`, it backs up
  and repairs managed drift. It does not delete user skills.
- `-NoBackup`: compatibility switch accepted only for a fully creation-only
  apply into empty targets. If any selected action would merge, replace,
  delete, prune, adopt, refresh a cache, change global Git state, or touch an
  existing managed target, preflight rejects the run before the first write.
- `-WhatIf`: preview file, Git, and skill operations without changing the real
  setup.
- `-Interactive`: ask before using custom Codex/Agents home values and before
  enabling optional global Git guards. It also asks whether to install the
  reviewed skills, whether to force-replace managed files after backup, and
  whether to continue after the plan summary. It never asks for tokens or
  credentials.
- `-PlainOutput`: use ASCII status markers instead of emoji, useful for older
  Windows consoles, CI logs, and terminals that render Unicode poorly.

## Bash Install (macOS, Linux, Or WSL)

Preview without writing:

```bash
./scripts/install.sh --all --dry-run
```

Install after the preview is correct:

```bash
git clone https://github.com/ucsahinn/agentchef.git
cd agentchef
chmod +x scripts/install.sh
./scripts/install.sh --all --interactive
```

Useful flags:

- `--all`: recommended full AgentChef setup without global Git config changes.
- `--install-skills`
- `--adopt-fetch-skill`, `--adopt-seo-skill`,
  `--adopt-evidence-research-skill`, `--adopt-direct-skill=<name>`, and
  `--adopt-skill-links`: accepted for older scripts, no effect since 1.3.0
  (a warning is printed).
- `--adopt-mcp`: retire your own `~/.claude.json` entry for `context7` or
  `serena` after a backup so the plugin's server takes effect
  (requires `--target=claude` or `--target=both`).
- `--install-git-guards`: opt in to global Git ignore and hook settings.
- `--adopt-git-ignore`, `--adopt-git-hook`,
  `--adopt-git-excludes-file`, and `--adopt-git-hooks-path`: grant adoption
  authority for exactly one conflicting Git-guard file or key. Unselected
  foreign state still fails closed.
- `--force`: after backup, replace managed individual files and synchronize
  only source-owned directory entries while preserving unrelated extras;
  without it, existing
  `config.toml` is merged and other existing managed files are skipped. The
  personal plugin marketplace file is not replaced; only the AgentChef entry
  is added or updated after backup and unrelated plugin entries are preserved.
- `--repair`: preview or apply backup-backed repair for an existing global
  Codex setup. Use it with `--dry-run` for a no-write plan.
- `--no-backup`: creation-only compatibility mode. It fails before any write
  when an existing target or any merge, replacement, deletion, adoption,
  cache refresh, or global mutation is selected.
- `--dry-run`
- `--plain-output`: use ASCII status markers.
- `--interactive`: guided macOS/Linux/WSL setup with the same path, skills, force,
  Git-guard, and continue prompts.

Both installers finish with a capability board that lists the specialist
agents, default-ready MCP servers, disabled opt-in MCP connectors, bundled
plugin skills, reviewed global skills, enterprise routing profiles, and MCP
setup notes. The setup notes call out local tooling, OAuth authorization,
broad/destructive graph-indexing, and
Supabase project/read-only requirements before a task needs that connector. Account,
database, production, broad filesystem, and broad/destructive graph-indexing
connectors remain disabled unless you explicitly enable them later. Local
codebase graph reads are enabled only with destructive/admin graph tools
disabled.
From 1.3.2, every agent role file carries the catalog
worker model (`model = "gpt-6-luna"` in `~/.codex/agents/*.toml`,
`model: sonnet` in the Claude plugin's agent files) and, from 1.11.1, a per-role reasoning-effort
pin, so the model/reasoning split is: worker model fixed, effort set by role risk.
The session you open keeps the model and profile you chose; see
[Model Tiers](agent-catalog.md#model-tiers) for how to change the worker model. Use
`token-safe.config.toml` for broad or long-running work that needs lower
verbosity and tighter tool-output limits without disabling skills, agents, or
MCPs.

AgentChef treats its template as the canonical managed baseline and the
existing machine configuration as a user-owned overlay. Normal install and
repair preserve the user's model and reasoning choice, approval and sandbox
settings, project trust entries, custom MCP servers, and unrelated personal
plugin marketplace entries. Chef-managed agent/MCP safety tables are merged
and validated; `--force` remains the explicit backup-backed synchronization
boundary and never authorizes removal of unrelated directory extras. This keeps
the package global and reusable without turning one machine's profile or trust
state into a distributable default.

## What Gets Backed Up

Existing files are copied into:

```text
~/.codex/backups/agentchef-YYYYMMDD-HHMMSS-<pid>/
```

New backups also include `.agentchef-backup.json`, a small manifest with the
operation, package version, platform, backup-relative paths, sizes, hashes, and
any archive issues detected while writing metadata.

Before the first managed write, the installer creates an atomic
`.agentchef-operation-journal.json` and takes separately owned operation locks
under both canonical managed homes when they are distinct. A write is durably
prepared in the journal before mutation, then marked applied only after the
write completes. If a later installer step fails, only targets that still match
the installer-written hash are restored or removed; a target changed after the
write is preserved and the journal remains as recovery evidence. Completed
commit-pinned skill installs are also rolled back from their compensation
receipts before journal recovery. An interrupted journal can supply the same
hash-validated restore inventory when the final manifest was not written.

On Unix, the installer prepares a missing managed home before taking its atomic
lock. Any lock-directory collision fails closed as a concurrent operation.
Normal completion explicitly finishes the journal and releases only locks whose
owner identity matches the current installer; the exit trap retains the same
cleanup path for failures and interruptions.

The installer backs up managed targets before replacing them:

- `AGENTS.md`
- `config.toml`
- `rules/default.rules`; your own `forbidden` and `prompt` rules are added back to
  the new file, your own `allow` rules stay in the backup and are counted
- `agents/*.toml`
- managed profile files in `CODEX_HOME`
- personal plugin marketplace file
- both managed plugin mirrors

Managed directory updates synchronize source-owned entries and preserve
unrelated extras. A destructive prune remains a separate, explicit,
backup-backed operation. Before any write, the installer rejects symlink or
junction components below the configured homes so a managed-looking path
cannot escape to another directory.

Global Git guards use a separate typed recovery receipt because their two files
and two Git config keys are outside the ordinary managed-file archive. Before
mutation, apply records the exact prior bytes, file mode, presence/absence, and
ordered key values in `agentchef.global-git-guards-receipt@1`. It also binds
the expected managed file hashes, Unix modes, and Git config values produced by
apply. If apply fails, the transaction rolls back from that receipt. Keep the receipt and use the
exact restore command printed by the installer; the underlying form is:

```bash
node scripts/manage-global-git-guards.mjs restore --home <home> --receipt <receipt-path> --json
```

Restore validates the receipt schema, recorded home, exact two-file/two-key
allowlist, size, paths, and link safety before restoring prior values or
removing targets that were previously absent. Restore refuses to write if a
managed file, mode, or key changed after apply, so later user edits are not
clobbered and the original repository templates are not needed. It is intentionally separate
from the `agentchef.backup.v1` archive flow.

## Post-Install Checks

Restart Codex, then run:

```bash
codex doctor --summary
npm run codex:routing
npm run codex:status
npm run verify:install:runtime
codex exec --strict-config "Summarize the active Codex setup."
```

`npm run codex:routing` prints the enterprise routing board from
`catalog/routing-profiles.json`: task shapes, matching subagents, skills, MCPs,
and config/profile flags. The board is a visible routing contract, not a hidden
execution hook; risky account, deployment, database, destructive, and broad
filesystem actions still require explicit approval.

`npm run codex:status` is the end-user status board. It combines repo-only
starter health, installed-runtime drift, direct Codex doctor check summaries,
skill context-budget warnings, routing board summary, effective control summary,
and MCP setup notes. Use `npm run codex:status:all` when the real install
intentionally included curated skills and optional Git guards.

`npm run verify:install:runtime` is read-only. It checks the installed
`~/.codex` and `~/.agents` targets, checks managed agent, rule, profile, and
plugin files plus the installed `serena-pool.mjs` bridge for source drift, then
runs Codex CLI checks with `CODEX_HOME`
explicitly pointed at the installed target. If the ambient shell is reading a
sandbox or alternate `CODEX_HOME`, the verifier reports that drift as a warning
while still proving whether the installed target exposes the expected MCP
config.

Live probes print progress and use short per-probe timeouts. Add `--offline`
when live/network checks are unavailable, or `--no-mcp-probe` to validate the
managed install and Codex CLI without starting the MCP probe.

Inside Codex, use:

```text
/mcp
/skills
/plugins
/hooks
```

After a Claude Code target install, start a new Claude Code session and run:

```bash
npm run verify:install:runtime -- --target claude
npm run codex:status -- --target both
claude plugin list
claude mcp list
```

Inside Claude Code, `/context` lists the AgentChef rule file under memory
files, `/plugin` shows the `agentchef` marketplace, and `/skills` lists the
plugin skills once each.

Claude Code gets its MCP servers from the `agentchef` plugin, not from
`.claude.json`: the plugin manifest points at `mcp/claude.mcp.json`, which
starts `context7` through `scripts/mcp-launch.mjs` (exact
pinned versions only; on Windows through `cmd.exe` and `npx.cmd` with
`NoDefaultCurrentDirectoryInExePath`) and Serena through the plugin's copy of
the shared pool bridge with `--project-root ${CLAUDE_PROJECT_DIR}`. `/mcp` and
`claude mcp list` show them as plugin servers, and their tools are named
`mcp__plugin_agentchef_<server>__<tool>`. Claude Code cannot disable one plugin
server on its own (only `--strict-mcp-config` turns every server off), so the
plugin does not ship `playwright` or `chrome-devtools`; add them to a project
that needs browser evidence (`claude mcp add --scope project ...`, see
[MCP Catalog](mcp-catalog.md)), where the generated permission rules deny
Playwright's riskiest tools. If
`verify-install-runtime --target claude` warns that your own `.claude.json`
entry shadows a plugin server, rerun the installer with `-AdoptMcp` /
`--adopt-mcp` to retire it with a backup.

## Test Without Touching Your Real Setup

PowerShell:

```powershell
$env:CODEX_HOME = "$PWD\tmp\codex-home"
$env:AGENTS_HOME = "$PWD\tmp\agents-home"
$env:CLAUDE_CONFIG_DIR = "$PWD\tmp\claude-home"
.\scripts\install.ps1 -Force -Target both -WhatIf
```

Bash:

```bash
CODEX_HOME="$PWD/tmp/codex-home" AGENTS_HOME="$PWD/tmp/agents-home" \
CLAUDE_CONFIG_DIR="$PWD/tmp/claude-home" \
  ./scripts/install.sh --force --target=both --dry-run
```

`npm run dev:assert-scratch` refuses to continue when any of the three homes
still points into your live `~/.codex`, `~/.agents`, or `~/.claude`.

Use non-dry-run temp homes only when you intentionally want a smoke install.
Remove `tmp/` only when you created it intentionally.

### Portable Workspace OS Boundary

This is a portable Workspace OS install test: `CODEX_HOME` and `AGENTS_HOME`
are explicit, repository-relative targets, so the same commands work on another
PC without copying a user's real Codex state. AgentChef installs only its own
Codex runtime templates, agents, skills, MCP configuration, and backup-backed
managed files into those targets. It installs only its own managed surfaces;
separately installed companion tools such as a memory engine or a control plane
remain separate authority layers.

For an isolated, non-dry-run smoke install, choose a fresh folder you own and
review the plan before adding `--apply`:

```powershell
$portableRoot = Join-Path $PWD ".agentchef-portable"
$env:CODEX_HOME = Join-Path $portableRoot "codex"
$env:AGENTS_HOME = Join-Path $portableRoot "agents"
node .\scripts\repair-install.mjs --preview --redact-paths --json
```

Do not reuse another person's home, copy `auth.json`, memory-engine notes,
sessions, or companion-tool databases into this folder. A fresh machine can instead run the
same preview with its own empty portable root, then opt into a real user-home
install only after reviewing its backup-backed plan.

If you already have a Codex setup, inspect the repair plan first:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -Repair -WhatIf
```

If repair is clean, continue with the normal install command. Existing
`config.toml` is backed up and merged; existing user tables are preserved.
Other existing managed files are skipped unless you use `-Force` / `--force`
after reviewing the preview. Force replaces only managed individual files and
synchronizes source-owned directory entries; unrelated extras remain. The
personal plugin marketplace keeps unrelated
entries and receives only the AgentChef entry upsert after backup. When managed
drift exists, `-Repair` / `--repair` is the safer first step before force
synchronization.

## Using AgentChef With dual-agent-brain

[dual-agent-brain](https://github.com/ucsahinn/dual-agent-brain) (Beyin) adds
shared memory, the shared task board (`beyin pano`) and team runs
(`beyin takim`). Install order does not matter:

```powershell
git clone https://github.com/ucsahinn/agentchef.git
cd agentchef
npm run chef -- --install --apply
codex login
git clone https://github.com/ucsahinn/dual-agent-brain.git Beyin
powershell -NoProfile -ExecutionPolicy Bypass -File .\Beyin\kurulum\kur.ps1
beyin takim doctor
```

Beyin finds this checkout under your home, Documents, Desktop or a common code
folder. If you cloned it elsewhere, run `beyin ayar BEYIN_AGENTCHEF_KOK <path>`
once. Every `doctor` check should pass; `last-run` is informational before the
first run.

## Removing AgentChef

```powershell
npm run chef -- --remove --target both          # preview: what is removed and kept
npm run chef -- --remove --target both --apply  # remove, with backups first
```

Removal deletes only what AgentChef can prove it owns: files still identical
to its templates, folders with its ownership marker, receipt-recorded settings
and MCP entries, its marketplace entry, the plugin registration, and its
pinned-skill download cache. Everything is backed up first, except the
download cache, which a reinstall fetches again.

What stays, by design:

- A `config.toml` merged into your own settings keeps its AgentChef tables.
  While it does, the Serena bridge and the agent role files it points at stay
  too (`kept-referenced`), so Codex keeps starting cleanly. Remove the
  `[mcp_servers.serena]` and `[agents.*]` tables, or restore a backup, then run
  the removal again.
- The generated MCP profiles (`full`, `multi-session`, `offline`).
- `CODEX_HOME/serena-pool`, the pool token both targets share and one port
  record per bridge version.
- Optional Git guards. Restore them with the receipt printed at install time.
- Every backup archive.

Restart Codex and Claude Code afterwards so open sessions stop loading
AgentChef.

## Rollback

1. Close Codex.
2. List backup archives with `npm run chef -- --backups`.
3. Preview restore from the selected archive:
   `npm run chef -- --backups --backup <id> --restore`.
4. Apply only after the preview is correct:
   `npm run chef -- --backups --backup <id> --restore --apply`.
5. Restart Codex.
6. Run `codex doctor --summary`.

Restore creates a rollback backup of the current managed targets first. The
installer and CLI do not delete backups unless you explicitly run the
preview-first backup delete flow with `--apply`.

The worker process MCP diet lives in `templates/codex/profiles/team-worker.config.toml`.
The engine reads it from the repository; installers and Chef's managed-file list
exclude it. Team-run applies it only to worker invocations; node_repl is never
added to general config.toml.

For the orchestration candidate, use `integrate -> lead-review -> verify -> merge`.
Record passing Claude evidence with `lead-review --review-file <json>` against
the exact integration commit before verification or merge. `verify` runs the
default verifier and every selected routing profile's required verifier.
Merge retains worker and integration worktrees by default. Use
`merge --cleanup-approved` only with explicit cleanup approval, or later run
`cleanup --run <runId> --approved`. Cleanup approval is separate from the existing
`baslat` / `birlestir` gates. See [the orchestration candidate](orchestration-candidate.md).
