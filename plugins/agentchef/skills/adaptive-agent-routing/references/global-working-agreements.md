# Deferred Global Routing Reference

This reference preserves the detailed routing knowledge removed from the always-loaded global `AGENTS.md`. The machine-readable catalogs remain canonical.

## Delegation Decision

Spawn only when at least one condition holds: an autoVerify profile matched and files changed; independent parallel work exists; noisy logs or research should be isolated; or the user explicitly requests delegation. A matching agent is a recommendation, not an unconditional spawn hook. Prefer one specialist, size the workers per task to the work and to the live capacity recommendation (`beyin kapasite`, hard ceiling 8; a coordinator is not counted; a request above the recommendation is refused with the measured reason), and retain `max_threads = 10` (legacy alias of `max_concurrent_threads_per_session`) as a capacity ceiling, not a target.

Model tiers: the session the user opens keeps its own model and profile and does the orchestration. Every specialist and coordinator role runs on the catalog `workerModels` (Codex gpt-6-luna, Claude Code sonnet), written as the `model` line of each role file, except the security auditor and the engineering planner, which use Opus in Claude Code. Each role file also sets its reasoning effort by risk; pass no override when spawning.

Communication is hierarchical and one-shot: main session, then coordinator, then specialist, at most two levels. Two routes: Direct, the main session briefs the specialists the task needs itself; Team, for a user-created board task, the main session briefs that task's coordinator, which briefs its own workers. Roles: the user approves; the main session plans, briefs, merges, runs every coordination-board command, and reports; a coordinator (read-only) spawns only its cataloged workers, never general-purpose, fork, or another coordinator, merges their handoffs, and escalates to the parent when approval is needed, a worker is blocked or failed, a write scope changes, another domain is needed, or evidence is still missing after one retry; a worker does one bounded job, never spawns, and names a needed role under Open questions as `needs: <role> - <why>`. Each agent gets one seven-field brief (the `agent-brief` skill) and returns exactly six handoff fields in order: Outcome, Evidence, Changed scope, Risks, Open questions, Next verification. Agents do not message peers. Merge: check each Changed scope against its brief's Write scope, keep conflicting evidence side by side with its sources, resolve or ask the user, and rerun every Done-when check on the merged result; a handoff is a report, not proof. Verify with an agent that did not do the work (never the owner, its session, or its coordinator): `test_verifier` for checks, `code_reviewer` for diffs, `frontend_verifier` for UI, `security_auditor` for security, or the user. In Claude Code, a coordinator's `Agent(...)` worker list is enforced by Claude Code only under `claude --agent`; from 1.3.3 the plugin's Agent spawn-guard hook denies any AgentChef worker spawn and any coordinator spawn outside its list. Claude's default nesting is three layers; AgentChef stays at two. AgentChef roles get no SendMessage, and Claude agent teams are assumed off. In Codex, `max_depth = 2` is enforced by the default multi-agent backend, not by the opt-in `multi_agent_v2` backend. For a vague or multi-step request, plan with `prompt-architect` in plan-only mode before writing the brief; this is an orchestrator rule, not an automatic step. There is no direct Codex-to-Claude tool: Claude Code can hand read-only work to Codex with `codex exec --sandbox read-only` and the brief on stdin; Codex hands work to Claude through a coordination-board task or the separate Beyin engine's `beyin aktar`.

Orchestration hygiene (waiting without polling, `/clear` or Beyin handoff at about 200-400K context, phased sessions, single-file changes checked cheaply in the main session): `agent-brief` skill `references/orchestration-hygiene.md`.

## Routing Profiles

<!-- agentchef:routing-profiles:start -->
Rendered from `catalog/routing-profiles.json` by `scripts/render-target-artifacts.mjs`; do not edit by hand. A matched profile loads its auto-skill first (explicit-only skills are suggested instead), runs its verifier before a file-changing task is reported done when the verifier is required, and starts at most 4 agents per task without the user naming them.

- `repo-map-before-change`: agents `code_mapper`, `engineering_planner`; skills `context-budget-planner`, `improve-codebase-architecture`; auto-skill `context-budget-planner`; verifier `test_verifier` (suggested).
- `current-docs-research`: agents `docs_researcher`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `evidence-backed-research`: agents `docs_researcher`, `product_strategist`; skills `evidence-research`, `context-budget-planner`; auto-skill `evidence-research`; verifier `test_verifier` (suggested).
- `context-surface-decision`: agents `context_architect`, `prompt_architect`; skills `ai-project-starter`, `ai-skill-create`, `prompt-architect`; auto-skill `prompt-architect`; verifier `test_verifier` (suggested).
- `skill-agent-authoring`: agents `context_architect`, `prompt_architect`; skills `ai-skill-create`, `prompt-architect`; auto-skill `ai-skill-create`; verifier `code_reviewer` (suggested).
- `bug-root-cause`: agents `root_cause_debugger`, `qa_lead`, `test_verifier`; skills `systematic-debugging`, `test-driven-development`, `gh-fix-ci`; auto-skill `systematic-debugging`; verifier `test_verifier` (suggested).
- `bounded-feature`: agents `spec_author`, `engineering_planner`, `test_verifier`, `code_reviewer`; skills `test-driven-development`, `documentation-and-adrs`, `dependency-upgrade`, `inherit-legacy-style`; auto-skill `test-driven-development`; verifier `code_reviewer` (suggested).
- `dependency-upgrade`: agents `docs_researcher`, `test_verifier`; skills `dependency-upgrade`; auto-skill `dependency-upgrade`; verifier `test_verifier` (suggested).
- `data-systems`: agents `docs_researcher`; skills `evidence-research`; auto-skill none; verifier `test_verifier` (required after file changes). Cross-domain: `devops_coordinator` via parent-routed-handoff when The task needs database performance measurement, runtime health, or operational diagnostics.
- `frontend-ui`: agents `design_reviewer`, `frontend_verifier`, `performance_auditor`; skills `frontend-design`, `webapp-testing`, `accessibility`, `web-quality-audit`, `react-next-patterns`, `vite-patterns`; auto-skill `frontend-design`; verifier `frontend_verifier` (required after file changes).
- `security-sensitive`: agents `security_auditor`, `code_reviewer`; skills `security-best-practices`, `security-threat-model`; auto-skill `security-best-practices`; verifier `security_auditor` (required after file changes).
- `mcp-connector-change`: agents `mcp_integrator`, `security_auditor`; skills `mcp-builder`; auto-skill `mcp-builder`; verifier `security_auditor` (required after file changes).
- `code-review`: agents `code_reviewer`, `test_verifier`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `code-cleanup`: agents `code_mapper`, `code_reviewer`, `test_verifier`; skills `inherit-legacy-style`; auto-skill `inherit-legacy-style`; verifier `code_reviewer` (suggested).
- `commit-and-push`: agents `code_reviewer`, `test_verifier`; skills `git-workflow-and-versioning`; auto-skill `git-workflow-and-versioning`; verifier `test_verifier` (suggested).
- `release-or-publish`: agents `release_verifier`, `test_verifier`, `security_auditor`; skills `shipping-and-launch`, `git-workflow-and-versioning`; auto-skill `shipping-and-launch`; verifier `release_verifier` (required after file changes).
- `seo-web-quality`: agents `google_seo_auditor`, `performance_auditor`, `frontend_verifier`; skills `seo`, `web-quality-audit`, `accessibility`; auto-skill `seo`; verifier `test_verifier` (suggested).
- `onboarding-support`: agents `devex_auditor`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `docs-and-adrs`: agents `docs_author`, `devex_auditor`; skills `documentation-and-adrs`, `ai-project-starter`, `offline-diagram-triplet`; auto-skill `documentation-and-adrs`; verifier `test_verifier` (suggested).
- `external-deep-review`: agents `code_reviewer`, `security_auditor`, `test_verifier`; skills `external-review-workflow`; auto-skill `external-review-workflow`; verifier `test_verifier` (suggested).
- `gptpro-project-context`: agents `code_reviewer`, `test_verifier`; skills `gptpro`; auto-skill `gptpro` (explicit-only: suggest, do not load); verifier `test_verifier` (suggested).
- `gptpro-report-verification`: agents `code_reviewer`, `test_verifier`; skills `gptpro-handoff`; auto-skill `gptpro-handoff` (explicit-only: suggest, do not load); verifier `test_verifier` (suggested).
- `starter-health`: agents `codex_doctor`, `test_verifier`; skills `agentchef-operator`, `context-budget-planner`; auto-skill `agentchef-operator`; verifier `test_verifier` (suggested).
- `game-dev-godot`: agents `code_mapper`, `root_cause_debugger`; skills `godot-patterns`; auto-skill `godot-patterns`; verifier `test_verifier` (suggested).
- `video-edit-render`: agents `qa_lead`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `video-watch-summary`: agents `docs_researcher`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `youtube-channel`: agents `product_strategist`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `youtube-shorts`: agents `test_verifier`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `visual-asset-design`: agents `design_reviewer`; skills none; auto-skill none; verifier `design_reviewer` (suggested).
- `reverse-engineering`: agents `code_mapper`, `security_auditor`; skills `reverse-engineering-safe`; auto-skill none; verifier `code_reviewer` (suggested).
- `beyin-memory`: agents `codex_doctor`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `backend-api`: agents `code_mapper`, `root_cause_debugger`; skills `contract-first`, `fastapi-patterns`; auto-skill `contract-first`; verifier `test_verifier` (suggested).
- `database-engineering`: agents `code_mapper`, `root_cause_debugger`; skills `database-migrations`; auto-skill `database-migrations`; verifier `test_verifier` (suggested).
- `server-operations`: agents `root_cause_debugger`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `windows-automation`: agents `code_mapper`, `root_cause_debugger`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `performance-tuning`: agents `performance_auditor`, `code_mapper`; skills `web-quality-audit`, `benchmark-optimization-loop`; auto-skill none; verifier `test_verifier` (suggested).
- `animation-motion`: agents `design_reviewer`, `frontend_verifier`; skills `motion-foundations`; auto-skill `motion-foundations`; verifier `frontend_verifier` (suggested).
- `work-planning`: agents `engineering_planner`, `code_mapper`; skills `prp-prd`; auto-skill none; verifier `code_reviewer` (suggested).
- `native-game-client`: agents `code_mapper`, `root_cause_debugger`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `localization`: agents `docs_author`, `qa_lead`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `verification-run`: agents `test_verifier`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `product-requirements`: agents `spec_author`, `product_strategist`; skills `prp-prd`; auto-skill `prp-prd`; verifier `engineering_planner` (suggested).
- `content-writing`: agents `docs_author`; skills `content-engine`; auto-skill `content-engine`; verifier `product_strategist` (suggested).
- `competitor-analysis`: agents `product_strategist`, `docs_researcher`; skills `competitive-analysis`; auto-skill `competitive-analysis`; verifier `code_reviewer` (suggested).
- `diagram-drawing`: agents `docs_author`, `context_architect`; skills `offline-diagram-triplet`; auto-skill `offline-diagram-triplet`; verifier `code_reviewer` (suggested).
- `slide-deck`: agents `frontend_verifier`; skills `frontend-slides-ui-demo`; auto-skill `frontend-slides-ui-demo`; verifier `design_reviewer` (suggested).
- `agent-loop-design`: agents `context_architect`; skills `loop-design-check`; auto-skill `loop-design-check`; verifier `code_reviewer` (suggested).
- `site-perimeter-audit`: agents `security_auditor`; skills `web-perimeter-owasp`; auto-skill `web-perimeter-owasp`; verifier `security_auditor` (suggested).
- `game-design-balance`: agents `code_mapper`; skills none; auto-skill none; verifier `test_verifier` (suggested).
- `3d-asset-pipeline`: agents `code_mapper`; skills none; auto-skill none; verifier `test_verifier` (suggested).
<!-- agentchef:routing-profiles:end -->

## Canonical Skill Ownership

Choose the narrowest canonical owner and do not load its compatibility alias in the same task:

- `context-engineering-project-starter -> ai-project-starter`
- `codex-skill-forge -> ai-skill-create`
- `codex-enterprise-prompt-architect -> prompt-architect`

Aliases remain discoverable for compatibility and user-authored references. They are not deleted or disabled. The catalog's `compatibilityAliases` also map overlapping optional names to installed skills (for example `request-refactor-plan -> improve-codebase-architecture`, `frontend-skill -> frontend-design`, `git-hygiene -> git-workflow-and-versioning`); entries marked `retired` name their replacement skill or agent role.

Two pinned skills behave differently from their descriptions:

- `improve-codebase-architecture` is user-invoked upstream (disable-model-invocation: true). It never auto-selects; when a task needs it, tell the user to call `$agentchef:improve-codebase-architecture` in Codex or `/agentchef:improve-codebase-architecture` in Claude Code, or invoke it explicitly.
- `git-workflow-and-versioning` says upstream "Use when making any code change". Loading it authorizes nothing: never commit, push, tag, or open a pull request unless the user asked; the working agreement governs the skill.

Use debugging skills before uncertain fixes, feature/TDD skills for bounded implementation, release and git hygiene only for release-shaped work, MCP connector skills for connector changes, and browser/design/accessibility skills only for UI-shaped work.

## MCP Boundaries

Use OpenAI Docs for current Codex behavior, Context7 for current library APIs, semantic navigation for unfamiliar code, sequential reasoning for genuinely complex decomposition, and browser MCPs for rendered evidence. Enabled-tool allowlists and per-tool approval entries must match exactly. Authenticated, database, production, deploy, publish, broad filesystem, and potentially destructive graph tools stay disabled or prompt-gated until explicitly needed.

## Visibility

Start with one compact `Routing plan:` line containing chosen agents, skills, MCPs, commands, and skips. Finish with one `Routing result:` table or line containing completion states and evidence. Avoid separate per-agent, per-skill, and per-MCP lifecycle messages unless verbose telemetry is requested.

## Enterprise UI Standards

For internal tools, optimize task completion, certainty, keyboard access, progressive disclosure, stable hierarchy, role-aware actions, WCAG AA contrast, intentional responsive tables, loading/empty/error/success/disabled/permission states, and restrained motion. Typography and spacing should communicate information architecture rather than decoration.

## Safety And Completion

Keep destructive, install, credential, account, database, production, publish, deploy, and external-write actions approval-gated. Ordinary completion ends at verified working behavior; release artifacts are created only in an explicit release workflow. Preserve user work, user-owned config overlay values, project trust, active profile/model choices, and unrelated connectors.
