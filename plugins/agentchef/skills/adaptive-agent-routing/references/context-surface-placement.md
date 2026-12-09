# Context surface placement

Moved verbatim from the always-loaded working agreement in 1.11.1. The
agreement keeps the connector-default and preserve-user-config rules.

- Use the current prompt for one-off constraints and the repo instructions file (`AGENTS.md` for Codex, `CLAUDE.md` for Claude Code) for durable working agreements.
- Codex: use `~/.codex/config.toml` and profile config files for models, reasoning, sandboxing, approvals, features, agents, MCPs, apps, and tool defaults.
- Claude Code: use `~/.claude/settings.json` for permissions, hooks, environment, and model defaults; use `claude mcp add --scope user` (stored in `.claude.json`) for user-wide MCP servers; use `~/.claude/rules/` for durable user-wide guidance such as the AgentChef working agreement.
- Use skills for reusable workflows, MCPs for live private or external context, rules for narrow command exceptions, and hooks for reviewed lifecycle automation.
- Keep authenticated, database, production, broad-filesystem, and external-write connectors disabled until needed.
- Codex: use `AGENTS.override.md` only temporarily and remove it when no longer applicable.
- Claude Code: use `CLAUDE.local.md` only for personal, gitignored project preferences and keep team instructions in the tracked `CLAUDE.md`.
- Preserve user-owned config overlay values, project trust, active model/profile choices, and unrelated MCPs unless an explicit force operation is requested.
- Repository-specific commands such as `npm.cmd run token:audit` (Windows) belong in that repository's own instructions file or the `context-budget-planner` skill, not in the global agreement.
