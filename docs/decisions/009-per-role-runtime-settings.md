# ADR-009: Per-role runtime settings (reasoning effort, turn caps, compaction)

## Status

Accepted (1.11.1)

## Date

2026-12-09

## Context

Before 1.11.1 every role left reasoning effort unpinned (`modelReasoningEffort:
"auto"`, enforced by `scripts/validate-token-surfaces.mjs`), and only qa_lead,
root_cause_debugger, and performance_auditor had Claude `maxTurns` and
`autoCompactWindow`, from a hard-coded map in
`scripts/lib/emitters/claude-agents.mjs`. Seven days of subagent telemetry
showed long-running roles (code_mapper, frontend_verifier, docs_author,
spec_author) reaching 250K-430K peak context with no compaction window, and
high-stakes reviewers running at the same effort as mechanical mappers.
Specialist roles are about 17% of subagent cost, so raising effort or model on
the few high-stakes roles is cheap, while turn caps and compaction windows are
the main cost lever.

## Decision

- `catalog/agents.json` is the single source of truth. Each specialist and
  coordinator declares:
  - `modelReasoningEffort` (Codex `model_reasoning_effort`): `low` for
    read-only roles and coordinators, `medium` for writers, `high` for
    code_reviewer, security_auditor, release_verifier, root_cause_debugger, and
    engineering_planner.
  - `claudeRuntime` (Claude agent frontmatter): optional `model` override
    (`opus` for security_auditor and engineering_planner), `effort`,
    `maxTurns`, `autoCompactWindow` (>= 100000), and `omitClaudeMd` (only
    docs_researcher and product_strategist, which need no repository rules).
  - `claudeOmitTools` narrows a role below its sandbox tier; test_verifier
    drops `Edit` (it keeps `Write` for evidence files only).
- The Claude emitter renders `claudeRuntime`; the hard-coded map is removed.
- Codex role templates pin `model_reasoning_effort`; the token-surface,
  agent-config, and adaptive-runtime validators require the template value to
  match the catalog (`agentRuntimePolicy.reasoningSelection` is now
  `role-pinned-by-risk`).
- Role instructions carry a report cap: six handoff fields in at most 300
  words; reviewers (code_reviewer, security_auditor, qa_lead,
  release_verifier) at most 600 words and 15 findings by severity.

## Consequences

- `neverOverrideUserProfile` still holds for the session the user opens: its
  model and profile are untouched. A spawned Codex role now uses its own
  effort instead of the profile's; a user who wants a different effort for one
  role edits the installed role file (installs show the diff before
  overwriting).
- Effort's quality and cost effect was not measured; rerun the subagent
  telemetry seven days after adoption and compare turns, tool errors, and cost.
- Turn caps return a partial, resumable result rather than failing.
