# AgentChef Skills

[English](skills.md) | [Türkçe](skills.tr.md)

A skill is the **how** in a Codex workflow. It packages focused instructions,
references, and optional scripts so Codex can repeat a job without rebuilding
the process from scratch.

Codex uses progressive disclosure: it starts with a skill's name and
description, then reads the full `SKILL.md` only when the task matches or you
invoke the skill directly. That is why this catalog distinguishes what is
bundled, what the full install profile can add, and what remains an optional
reference.

Official Codex reference: [Build skills](https://developers.openai.com/codex/skills)

## 🍱 Thirty-One Bundled Workflows

These live in the `agentchef` plugin and travel with the repository. The
installer places them in the plugin source
`AGENTS_HOME/plugins/sources/agentchef/skills/<name>`; since 1.3.0 it no longer
copies them into `AGENTS_HOME/skills`, so each skill is listed once per CLI.
The `$fetch`, `$seo`, and `$evidence-research` workflows, for example, are
called as `$agentchef:fetch <url>`, `$agentchef:seo <target>`, and
`$agentchef:evidence-research <question>` in Codex, and as
`/agentchef:<skill>` in Claude Code. Fetch remains explicit-only; SEO and
Evidence Research can also activate when the request unambiguously matches
their descriptions.

The personal marketplace entry makes the plugin discoverable; it does not
install or enable it. To use namespaced calls such as
`$agentchef:fetch`, install `agentchef@agentchef` from
`/plugins` or with `codex plugin add`, then start a new Codex session.

| Skill | Use it for |
| --- | --- |
| [`agentchef-operator`](../plugins/agentchef/skills/agentchef-operator/SKILL.md) | Keep this starter aligned without weakening installer or security boundaries. |
| [`context-budget-planner`](../plugins/agentchef/skills/context-budget-planner/SKILL.md) | Plan sources, token use, compaction handoff, and verification for broad work. |
| [`adaptive-agent-routing`](../plugins/agentchef/skills/adaptive-agent-routing/SKILL.md) | Select the narrowest useful agent, skill, MCP, and wait policy. From 1.3.4, it spawns an agent only under one of four catalog conditions, loads the matched profile's auto-skill first, and requires the verifier for `autoVerify` profiles. |
| [`agent-brief`](../plugins/agentchef/skills/agent-brief/SKILL.md) | Write the seven-field brief an orchestrator hands to another agent (checked with `coordination-board brief-check`) and the six-field handoff that comes back (checked with `coordination-board handoff-check` from 1.3.3); also holds the team protocol: Direct and Team routes, workers per task sized to the live capacity recommendation (a coordinator is not counted), merge, and verifier rules. |
| [`external-review-workflow`](../plugins/agentchef/skills/external-review-workflow/SKILL.md) | Prepare a secret-safe, hash-pinned manual review handoff without uploading anything automatically. |
| [`gptpro`](../plugins/agentchef/skills/gptpro/SKILL.md) | Export a fresh external-review snapshot as architecture-aware GPT Pro Project text context without uploading it. |
| [`gptpro-handoff`](../plugins/agentchef/skills/gptpro-handoff/SKILL.md) | Write a review-ID-bound GPT Pro prompt and verify its returned report before implementation. |
| [`fetch`](../plugins/agentchef/skills/fetch/SKILL.md) | Reconstruct an authorized reference site from browser evidence, verify responsive interactions, and report every fidelity gap without copying credentials or server internals. |
| [`seo`](../plugins/agentchef/skills/seo/SKILL.md) | Audit, implement, and verify technical, rendering, structured-data, content-intent, international, local, performance, and measurement work without inventing rankings or indexing evidence. |
| [`evidence-research`](../plugins/agentchef/skills/evidence-research/SKILL.md) | Frame decision questions, search and appraise current sources, trace claims, explain disagreement and uncertainty, and package reproducible research. |
| [`offline-diagram-triplet`](../plugins/agentchef/skills/offline-diagram-triplet/SKILL.md) | Turn Mermaid source into editable Excalidraw, SVG, PNG, and Markdown assets without network access. |
| [`godot-patterns`](../plugins/agentchef/skills/godot-patterns/SKILL.md) | Explicit invocation only: Godot 4 GDScript patterns and test setup. Use when writing, reviewing, or testing GDScript, scenes, signals, or .tres resources, or when a game bug smells like a freed node, shared resource, or untyped code. |
| [`cross-model-review-loop`](../plugins/agentchef/skills/cross-model-review-loop/SKILL.md) | Explicit invocation only: Procedure for a bounded cross-model code review loop where a second model reviews one model's diff read-only and each finding is verified before any fix. Use when a diff needs an independent reviewer and the user approved sending code to it. |
| [`loop-design-check`](../plugins/agentchef/skills/loop-design-check/SKILL.md) | Explicit invocation only: Design or review an automated agent loop (retry, improve, nightly, or self-repair loop) for a machine-checkable goal, an independent judge, hard limits, and a human final switch. Use before building a loop or when an existing one runs away or stalls. |
| [`council`](../plugins/agentchef/skills/council/SKILL.md) | Explicit invocation only: Run a decision through three independent voices plus the strongest objection and a provider-honesty label. Use only when the user asks for a council on an ambiguous, high-cost, or contested decision, not for routine questions. |
| [`reverse-engineering-safe`](../plugins/agentchef/skills/reverse-engineering-safe/SKILL.md) | Explicit invocation only: Lightweight, evidence-labeled reverse engineering of binaries, Electron apps, and file formats on an isolated copy. Use when the user owns or is authorized to analyze an artifact and needs to know what it does without running it. |
| [`web-perimeter-owasp`](../plugins/agentchef/skills/web-perimeter-owasp/SKILL.md) | Explicit invocation only: Procedure for a read-mostly perimeter audit of a web target the user owns, covering exposed files, CORS, cache, headers, and login surface with Node examples. Use when the user names a target and confirms authorization. |
| [`content-engine`](../plugins/agentchef/skills/content-engine/SKILL.md) | Explicit invocation only: Turn one source into atomic claims and channel-specific posts with banned-pattern checks, voice samples, and Turkish style rules. Use when drafting social, newsletter, or blog content from a source, or when scraped text needs safe handling. |
| [`benchmark-optimization-loop`](../plugins/agentchef/skills/benchmark-optimization-loop/SKILL.md) | Explicit invocation only: Optimize a measurable quantity with a frozen metric, frozen evaluator, one hypothesis per variant, and a ledger that stops at the noise level. Use when tuning performance, cost, or quality against a benchmark rather than guessing. |
| [`database-migrations`](../plugins/agentchef/skills/database-migrations/SKILL.md) | Explicit invocation only: Safe schema and data migration patterns with expand-contract, concurrent indexes, Prisma create-only, and Postgres performance checks. Use when writing, reviewing, or sequencing database migrations or fixing slow Postgres queries. |
| [`fastapi-patterns`](../plugins/agentchef/skills/fastapi-patterns/SKILL.md) | Explicit invocation only: FastAPI patterns for Pydantic v2 models, Annotated dependencies, auth status codes, async tests, and common pitfalls. Use when writing or reviewing FastAPI endpoints, auth, or tests, or upgrading older FastAPI code. |
| [`react-next-patterns`](../plugins/agentchef/skills/react-next-patterns/SKILL.md) | Explicit invocation only: React and Next.js review pack covering performance priorities, state placement, testing setup, client-versus-server security, and Next 16 proxy naming. Use when writing or reviewing React or Next.js components, data fetching, or tests. |
| [`vite-patterns`](../plugins/agentchef/skills/vite-patterns/SKILL.md) | Explicit invocation only: Vite configuration and build pitfalls covering loadEnv exposure, env prefixes, type-checking, stale chunks after deploy, and barrel files. Use when writing or reviewing vite.config files, env handling, or Vite build and deploy problems. |
| [`contract-first`](../plugins/agentchef/skills/contract-first/SKILL.md) | Explicit invocation only: Contract-first API and schema workflow where an OpenAPI or JSON Schema file is the single source and code follows it. Use when adding or changing an API, event, or shared data shape that more than one consumer depends on. |
| [`inherit-legacy-style`](../plugins/agentchef/skills/inherit-legacy-style/SKILL.md) | Explicit invocation only: Scan a legacy codebase for its real style on four dimensions and write down rules before editing. Use when about to change an unfamiliar or messy repo and new code should match the existing conventions. |
| [`frontend-slides-ui-demo`](../plugins/agentchef/skills/frontend-slides-ui-demo/SKILL.md) | Explicit invocation only: Build HTML slide decks that fit every viewport and scripted Playwright UI demos that rehearse before recording. Use when the user asks for a presentation page or a recorded product walkthrough. |
| [`santa-method`](../plugins/agentchef/skills/santa-method/SKILL.md) | Explicit invocation only: Two-reviewer gate where two independent reviewers apply the same rubric and both must pass before content or code ships. Use before publishing high-stakes output when one pass of review is not enough. |
| [`motion-foundations`](../plugins/agentchef/skills/motion-foundations/SKILL.md) | Explicit invocation only: Motion design tokens, spring presets, stagger timing, reduced-motion handling, and SSR hydration guards for UI animation. Use when adding or reviewing animation in a web interface. |
| [`prp-prd`](../plugins/agentchef/skills/prp-prd/SKILL.md) | Explicit invocation only: Problem-first product requirements through gated question phases, hypothesis, MoSCoW scope, and a phased plan. Use when the user wants a PRD or implementation plan for a feature that is still vague. |
| [`competitive-analysis`](../plugins/agentchef/skills/competitive-analysis/SKILL.md) | Explicit invocation only: Competitor research with a taxonomy, weighted dimensions, and decision-first reporting. Use when the user asks how a product compares with alternatives or which market gap to pursue. |

| [`team-conductor`](../plugins/agentchef/skills/team-conductor/SKILL.md) | Explicitly supervise an experimental Claude-to-Codex team run through user-gated plan, integration, verification, and merge steps. |

## ✅ Eighteen Reviewed Full-Install Skills

These entries have `install: true` in the catalog. They are eligible for the
full install profile; the catalog pins the package/skill pair and the online
verification checks that the pair still resolves. The installer writes each
one into the same plugin source as the bundled skills, with its
`.agentchef-source.json` provenance record, so they appear under the plugin
too.

| Skill | What it adds | Source | License |
| --- | --- | --- | --- |
| `dependency-upgrade` | Staged dependency upgrades with compatibility checks. | [wshobson/agents](https://github.com/wshobson/agents) | MIT |
| `gh-fix-ci` | Official OpenAI workflow for investigating failed GitHub Actions checks. | [openai/skills](https://github.com/openai/skills) | Apache-2.0 |
| `git-workflow-and-versioning` | Atomic commits, clean branches and pull requests, semantic versions, tags, and changelogs. | [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | MIT |
| `shipping-and-launch` | Pre-launch checklist, monitoring, staged rollout, and rollback planning. | [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | MIT |
| `systematic-debugging` | Root-cause investigation before changing code. | [obra/superpowers](https://github.com/obra/superpowers) | MIT |
| `improve-codebase-architecture` | Find architecture-deepening opportunities and plan the chosen refactor; invoked explicitly upstream. | [mattpocock/skills](https://github.com/mattpocock/skills) | MIT |
| `security-best-practices` | Official OpenAI secure-default guidance for supported stacks. | [openai/skills](https://github.com/openai/skills) | Apache-2.0 |
| `security-threat-model` | Official OpenAI repository-grounded threat model, only when explicitly requested. | [openai/skills](https://github.com/openai/skills) | Apache-2.0 |
| `frontend-design` | Distinctive, intentional visual direction and typography for new or reshaped UI. | [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0 |
| `webapp-testing` | Browser evidence, screenshots, and logs for local web apps. | [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0 |
| `web-quality-audit` | Performance, accessibility, SEO, and best-practice checks. | [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) | MIT |
| `accessibility` | Keyboard, focus, forms, ARIA, semantics, and WCAG-oriented review. | [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) | MIT |
| `test-driven-development` | Focused behavior tests before implementation. | [obra/superpowers](https://github.com/obra/superpowers) | MIT |
| `documentation-and-adrs` | README, ADR, and durable project documentation work. | [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | MIT |
| `mcp-builder` | MCP tool, schema, transport, and evaluation design. | [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0 |
| `ai-project-starter` | AI-coding-ready project context, starter docs, and guardrails. | [ucsahinn/ai-project-starter](https://github.com/ucsahinn/ai-project-starter) | MIT |
| `prompt-architect` | Plan-first, approval-aware Codex prompts and prompt audits. | [ucsahinn/prompt-architect](https://github.com/ucsahinn/prompt-architect) | MIT |
| `ai-skill-create` | Create, validate, forward-test, and package Codex skills and plugins. | [ucsahinn/ai-skill-create](https://github.com/ucsahinn/ai-skill-create) | MIT |

The license column records the license measured in the upstream repository at
the pinned commit; the lock repeats it so a pin change cannot silently change
the license.

### Known Limits Of Two Pinned Skills

- `improve-codebase-architecture` sets `disable-model-invocation: true` in its
  upstream `SKILL.md`. Agents never pick it on their own, even when a task
  matches. Call it explicitly: `$agentchef:improve-codebase-architecture` in
  Codex, `/agentchef:improve-codebase-architecture` in Claude Code.
- `git-workflow-and-versioning` describes itself upstream as "Use when making
  any code change", so an agent may load it for ordinary edits. Loading it
  grants nothing: the AgentChef working agreement still says never to commit
  or push unless you ask, and that rule wins over the skill's checklist.

### Explicit-Only Skills

Four skills carry `implicitInvocation: false` in `catalog/skills.json`:
`fetch`, `security-best-practices`, `security-threat-model`, and
`improve-codebase-architecture`. They are used only when you ask for them by
name. From 1.3.4, a routing profile whose auto-skill is one
of these (for example `security-sensitive` with `security-best-practices`) does
not load it by itself: the session suggests it to you instead. The two
pinned-skill caveats above still apply.

## 🧰 Other Cataloged Workflows

AgentChef does not install the following names automatically.

<details>
<summary><strong>Compatibility aliases</strong></summary>

An alias resolves an older or overlapping name to the installed skill that now
owns the job. Do not load an alias and its target in the same task.

| Alias | Use instead |
| --- | --- |
| `codex-chef-operator` | `agentchef-operator` |
| `context-engineering-project-starter` | `ai-project-starter` |
| `codex-skill-forge` | `ai-skill-create` |
| `codex-enterprise-prompt-architect` | `prompt-architect` |
| `investigate` | `systematic-debugging` |
| `incident-triage` | `systematic-debugging` |
| `new-feature` | `test-driven-development` |
| `test-backfill` | `test-driven-development` |
| `security-check` | `security-best-practices` |
| `context-map` | `context-budget-planner` |
| `what-context-needed` | `context-budget-planner` |
| `prompt-engineering-patterns` | `prompt-architect` |
| `playwright` | `webapp-testing` |
| `babysit-pr` | `gh-fix-ci` |
| `impeccable` | `frontend-design` |
| `design-taste-frontend` | `frontend-design` |
| `high-end-visual-design` | `frontend-design` |
| `image-to-code` | `frontend-design` |
| `frontend-skill` | `frontend-design` |
| `refactor-plan` | `improve-codebase-architecture` |
| `request-refactor-plan` | `improve-codebase-architecture` |
| `open-pr` | `git-workflow-and-versioning` |
| `codex-pr-body` | `git-workflow-and-versioning` |
| `git-hygiene` | `git-workflow-and-versioning` |
| `release-verify` | `shipping-and-launch` |

</details>

<details>
<summary><strong>Retired references</strong></summary>

These entries stay in the catalog with `retired: true` so older references keep
a pointer; the replacement is a harness skill, an agent role, or both.

| Retired name | Replaced by |
| --- | --- |
| `mcp-connectors` | `mcp_integrator` + `mcp-builder` |
| `performance-audit` | `performance_auditor` + `web-quality-audit` |
| `code-review` | `code_reviewer` |
| `sentry-code-review` | `code_reviewer` |
| `web-design-guidelines` | `web-quality-audit` + `accessibility` |
| `ai-prompt-engineering-safety-review` | `prompt-architect` + `security_auditor` |

</details>

<details>
<summary><strong>Optional manual references</strong></summary>

- `db-migration-review`, `vercel-react-best-practices`, `vercel-optimize`, `memory-safety-patterns`, and `vercel-cli-with-tokens` stay opt-in: they are framework- or
  vendor-specific, need credentials, or have no harness replacement yet.

</details>

## What “Cataloged” Does And Does Not Mean

- A catalog entry is reviewed metadata, not proof that the skill is installed.
- A bundled skill lives in this repository's plugin. It reaches Codex and
  Claude Code only through that plugin; there is no second direct copy.
- An `install: true` entry is eligible for the full install profile.
- A manual reference may overlap with a default skill or require credentials,
  vendor setup, or a more specialized task.
- Skills do not execute by themselves. Codex selects one when the task matches
  or when you explicitly invoke it.
- Claude Code loads the same plugin source through `claude plugin install`;
  nothing is linked into `~/.claude/skills`, so each skill is listed once.
  Invoke a skill there with `/agentchef:<name>`, or bare `/<name>` when no
  other command has that name. Links left by a 1.0–1.2 install are covered in
  [Claude skill links](../kb/claude-skill-links.md).

The machine-readable source is
[`catalog/skills.json`](../catalog/skills.json). Reviewed install targets are
mirrored in [`catalog/skills-lock.json`](../catalog/skills-lock.json), including
full upstream commit SHAs plus dated Skills CLI compatibility/discovery
metadata. Installation itself uses a verified native-copy path.

Return to [the README](../README.md) or continue with
[agents](agents.md) and [MCPs](mcp-catalog.md).
