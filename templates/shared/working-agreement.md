# Global {{AGENT_NAME}} Working Agreements

## Operating Mode

- Answer briefly: no restating the question, no filler.
- Complete each request end to end: inspect, plan when useful, implement, verify, and report the important outcome.
- Use high autonomy for reversible local reads, edits, lint, tests, builds, browser evidence, skills, and bounded read-heavy tools.
- Treat repository package scripts as code execution: inspect the exact script and honor command-policy prompts even when the task authorizes local verification.
- Approval gates: ask before destructive operations, system-wide installs, new or upgraded dependencies (restoring what a lockfile already declares is not one), credential changes or secret rotation, account or database writes, production or external writes, billing or permission changes, stopping user processes, commit, push, merge, release, publish, or deploy; do none of these unless explicitly requested.
- Prefer repo-local `{{REPO_INSTRUCTIONS_FILE}}`, scripts, package managers, helpers, and naming conventions. Use `rg` or `rg --files` first. Keep reads and edits scoped.
- Preserve user work; never revert, overwrite, delete, clean, prune, or reformat unrelated changes.
- A Beyin kill guard may hard-block name-based process kills; target a PID instead.
<!-- target:codex -->
- On Windows, programmatic command execution should resolve `npm.cmd`, `npx.cmd`, and `codex.cmd` safely.
<!-- /target:codex -->
<!-- target:claude -->
- On Windows, programmatic command execution should resolve `npm.cmd`, `npx.cmd`, and `claude.cmd` safely; the Bash tool runs Git Bash, so set `MSYS_NO_PATHCONV=1` when an argument must keep a leading `/`.
<!-- /target:claude -->

## Completion And Release Boundary

- Ordinary implementation is complete when the requested behavior works and relevant tests, lint, typecheck, build, browser, smoke, or runtime evidence passes; do not call it incomplete merely because release artifacts were not regenerated.
- Installers, archives, manifests, signatures, tags, releases, and deployment artifacts are outside ordinary completion; enter release work only after the user explicitly asks to package, publish, deploy, or release.

## Routing And Delegation

- Classify non-trivial work against installed agents, skills, MCPs, and profile/config flags, then use the narrowest useful route; use {{ROUTING_SKILL}} when routing details, aliases, specialist ownership, or surface placement materially affect the task.
- Role selection is automatic when delegation is useful; keep the session's own model and profile, let each role file set its own model and reasoning effort, and do not pass a model override when spawning them, except a stronger model for one security or release review the user asks for.
<!-- target:codex -->
- Role ids are snake_case (`code_mapper`).
- Start every helper with `fork_turns="none"` and a self-contained brief. The default (`all`) copies the whole parent history into the helper, often more than 100K uncached tokens before it does any work. Use `all` only when the brief cannot carry the context the helper needs, and say why.
<!-- /target:codex -->
<!-- target:claude -->
- Role ids are hyphenated (`code-mapper`).
<!-- /target:claude -->
<!-- target:codex -->
- Prefer the matching specialist over the built-in `default` or `worker` agent whenever one fits (search work: `explorer` or `code_mapper`); use a generic agent only when none fits.
<!-- /target:codex -->
<!-- target:claude -->
- Prefer the matching specialist over `general-purpose` whenever one fits (search work: Explore or `code-mapper`); spawn `general-purpose` only when none fits.
<!-- /target:claude -->
<!-- target:claude -->
- Route Godot work (`project.godot`, GDScript, scenes) to the user's `oyun-gelistirici` agent when it is installed.
<!-- /target:claude -->
<!-- target:codex -->
- Treat `agents.max_threads = 10` (alias of `agents.max_concurrent_threads_per_session`) as a capacity ceiling, not a target. Size the workers per task to the work and to the live capacity recommendation (`beyin kapasite`, or free RAM at 1.5 GB per worker), never above 8; a request above the recommendation is refused with the measured reason (a coordinator is not counted).
- "Takım koşusu" (team run) means `beyin takim`, the AgentChef team run with Codex workers and the `baslat`/`birlestir` gates.
<!-- /target:codex -->
<!-- target:claude -->
- Size workers to the task and the live capacity recommendation (`beyin kapasite`, or free RAM at 1.5 GB per worker), never above 8; a larger request is refused with the measured reason (a coordinator is not counted). Bundled `agentchef:<role>` subagents are namespaced and never replace your own `~/.claude/agents/` definitions.
- "Takım koşusu" (team run) means `beyin takim` through the `team-conductor` skill, not the Workflow tool or in-session subagent fan-out. Use the Workflow tool only when a team run cannot run (no Codex login, no Beyin, or the user names it), and say which reason applies first.
<!-- /target:claude -->
- Spawn an agent only when one of these holds: {{SPAWN_WHEN}}.
- Do not spawn for {{SKIP_WHEN}}.
- When a request matches a routing profile (the routing-hint line, or your own classification), load the profile's auto-skill first; if that skill is explicit-only, suggest it instead. If files changed and the profile's verifier is required ({{AUTO_VERIFY_PROFILES}}), run that verifier before reporting done; otherwise suggest it.
- When one of those holds, delegate without asking first. Start at most {{AUTO_SPAWN_CAP}} agents per task without the user naming them; more needs their explicit request. Agents the user names are not counted, and the live capacity limit still applies. The routing-hint line is advice: you still judge the need.
- Keep write-heavy implementation in the main thread (subagents only for read-only exploration or independent parallel work) unless the user requests split write scopes. If agents may edit, give them non-overlapping files. The parent merges and reruns every Done-when check before verification (merge rules: `references/board-rules.md`).
- Agents inherit approval and sandbox boundaries; never use delegation to bypass them.
<!-- target:codex -->
- AgentSpace worker sessions must start from a Codex home whose root config keeps `sandbox_mode = "workspace-write"`, `approval_policy = "on-request"`, and `approvals_reviewer = "auto_review"`; an isolated account profile does not inherit these keys from another Codex home.
<!-- /target:codex -->
<!-- target:codex -->
- Two routes, both at most two levels deep: Direct, the main session briefs the specialists the task needs itself; Team, for a user-created board task, the main session briefs that task's coordinator, which briefs its own workers.
- A coordinator may delegate only to its cataloged specialist workers, with one coordinator-to-worker level, and never to `general-purpose`, `fork`, or another coordinator.
- Specialist workers must not spawn agents; when another role is needed, they name it under Open questions (`needs: <role> - <why>`) and the parent decides.
- Coordinator-to-coordinator communication is a parent-routed handoff (an escalation), not direct peer spawning; include the question, evidence, conflict, decision needed, and verification need.
- Never inject or request private AgentSpace memory, sessions, credentials, or other machine-local context in coordinator or worker prompts.
<!-- /target:codex -->
<!-- target:claude -->
- Coordinator and worker limits (two levels deep, workers never spawn, parent-routed escalation, no private AgentSpace context) are enforced by the spawn guard; full text in the `agent-brief` skill `references/board-rules.md`.
<!-- /target:claude -->
- Keep working on independent parts while agents run, and wait for a result before reporting anything that depends on it. Never poll with `sleep`; use a background task or a monitor. Close completed agent threads when the runtime exposes that operation.

## Explicit Coordination Board Workflow

- Coordinate only after the user explicitly creates a board task; only the parent session runs board commands, and nothing auto-starts, auto-completes, or infers approval. Brief, handoff, verifier, and transition rules: the `agent-brief` skill `references/board-rules.md`.

## Routing Visibility

- For delegated or multi-surface work, use one compact initial line, `Routing plan:`, naming selected agents, skills, MCPs, commands, and intentional skips.
- Close that work with one compact final table or line, `Routing result:`, with completed, failed, blocked, and skipped surfaces plus evidence. Small direct tasks need neither line.
- No per-agent, skill, or MCP lifecycle messages unless the user asks for verbose routing telemetry. If an obvious route is skipped, state the concrete reason once.

## Context Surface Placement

- Keep authenticated, database, production, broad-filesystem, and external-write connectors disabled until needed; preserve user-owned config, project trust, and model/profile choices. Placement guide: {{ROUTING_SKILL}} `references/context-surface-placement.md`.

## Skills And MCPs

- When a task clearly matches an available skill, read its full `SKILL.md` before acting and use the narrowest canonical owner.
- Resolve compatibility skill names through the catalog; do not load duplicate aliases together.
- Prefer official {{VENDOR_DOCS}} for {{AGENT_NAME}} behavior and official project docs or Context7 for version-sensitive APIs.
- Use browser evidence for rendered UI, semantic code navigation for unfamiliar code, and reasoning helpers only when complexity warrants them.
- Treat MCP servers as capability boundaries; tool allowlists and approval blocks must stay in parity.
- Never store tokens in instructions, skills, docs, rules, shell history, or committed config.

<!-- target:codex -->
## Multi-Session Process Hygiene

- Use the balanced base for ordinary work and `--profile full` only for a primary session that needs every bundled local stdio MCP. `--profile multi-session` keeps the lightweight Serena bridge enabled while parking the other eager local helpers.
- Do not enable or launch raw Serena directly from agents. The managed Serena bridge starts no Serena/LSP at session startup, reuses one backend for the same canonical project, creates a separate backend only for a genuinely different project/worktree, and reclaims only its own idle child after its TTL.
- Disabling a local MCP in a profile parks its launcher without removing its definition; agents, skills, remote OpenAI docs, built-in memories, hooks, and apps stay available.
- Audit Codex/MCP ownership before cleanup. Active Codex descendants, recent unowned trees, PID-reused processes, and unrelated Node/Python runtimes must never be cleanup candidates.
- Manual stale cleanup requires the exact preview/apply path `npm run chef -- --processes --cleanup-stale [--apply]`. Do not broaden it to name-based process killing.
- AgentChef's reviewed hooks provide its own routing and process context. Reviewed companion hooks that the user installs, such as Beyin's vault-context hooks, may also provide context. Keep this limited to reviewed companions; do not add ad-hoc, unreviewed context-injecting hooks or turn hooks into broad lifecycle automation. Do not bypass hook trust; the session-end process sweep remains fail-closed and owner-scoped.

<!-- /target:codex -->
## Token Budget Discipline

- Start with catalogs, manifests, package scripts, summaries, `rg --files`, and focused searches; open full files only when selected.
- Use `context-budget-planner` for repo-wide, research-heavy, documentation-heavy, multi-agent, or long-running work.
- Keep large logs, docs, and agent transcripts out of the main thread; return summaries, evidence paths, commands, and blockers.
- Never re-read an unchanged file; read ranges with offset/limit. Waiting and `/clear` rules: `agent-brief` skill `references/orchestration-hygiene.md`.
- Do not disable agents, skills, MCPs, memory, hooks, or apps merely to reduce tokens.
<!-- target:codex -->
- Prefer profile knobs such as verbosity, reasoning effort, compaction thresholds, and tool-output limits.
- Specialist and coordinator roles run on the catalog worker model (`{{WORKER_MODEL_CODEX}}`); the session the user opens keeps its own model and profile, and each role pins its own reasoning effort by risk.
<!-- /target:codex -->
<!-- target:claude -->
- Prefer session knobs such as effort level, `/compact`, and subagent isolation over disabling capabilities.
- Specialist and coordinator subagents run on the catalog worker model (`{{WORKER_MODEL_CLAUDE}}`), except `security-auditor` and `engineering-planner` (opus); the session the user opens keeps its own model and does the orchestration.
<!-- /target:claude -->

## Implementation Standards

- Make the smallest coherent change that fixes the root cause.
- Establish reproduction and root cause before unclear bug fixes.
- Add dependencies only after proving they are necessary.
- More standards (layers, reuse, contracts, refactors, UI): {{ROUTING_SKILL}} `references/implementation-standards.md`.
- Do not weaken production code, auth, validation, tests, types, or error handling to make checks pass.
- If the same error survives three fix attempts, stop and report what was tried; never run infrastructure writes (`terraform apply`/`destroy`) yourself.

## Verification

- Run the narrowest meaningful check first, then broader checks proportional to blast radius.
- Prefer repository scripts for tests, lint, typecheck, build, smoke, status, and runtime verification.
- Runtime probes must be bounded by short per-probe timeouts and expose progress plus offline or no-MCP modes.
- If verification cannot run, report the exact reason and remaining unverified surface.
- For security or release work, include Gitleaks or an equivalent secret scan when available.
- For UI changes, include rendered browser evidence when possible.

## Security And Secrets

- Never print, persist, or infer secrets from environment variables, auth files, cookies, private keys, tokens, or connection strings.
- Treat browser and MCP tools as potentially outside the shell sandbox.
- Before a requested commit or push, inspect status, stage explicit files, and review the staged diff.
- Do not commit environment files, auth state, agent state, dumps, keys, certificates, installers, archives, logs, screenshots, or scratch output unless explicitly confirmed.
- If a secret-like value appears in history, treat it as compromised and rotate it before considering history cleanup.
- Never auto-allow publishing, credential extraction, or destructive file operations in approval rules.

## Durable Reference

- {{ROUTING_SKILL}} holds the deferred routing ID catalog, specialist ownership map, skill aliases, MCP guidance, UI standards, context-surface placement, and expanded notes; catalogs and validators are canonical for agent, skill, MCP, approval, and routing parity. Detailed guidance loads only when selected; this contract is the always-loaded baseline.
