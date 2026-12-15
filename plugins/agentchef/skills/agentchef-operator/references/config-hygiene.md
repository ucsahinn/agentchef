# Config Hygiene and Audit

Loaded from the `agentchef-operator` skill when editing or auditing live or
derived agent configuration. Never run it against live homes while
developing; use a scratch root.

## Before editing

- Take a snapshot copy of each file first and restore it automatically if a
  validator fails afterwards.
- Security regressions need pass^3: the check passes three consecutive runs,
  not once.
- A score comes from a script, not from the model that did the work.

## Config cleanup

- Confirm each removal one by one; no bulk delete.
- Soft-delete first (move aside or disable) and delete only after a quiet
  period the user approves.
- Flag permission entries already covered by a wildcard rule.

## Permission and MCP audit

Flag, do not auto-fix:
- `Bash(*)` or other broad shell allows.
- `npx -y` launches of unpinned packages (bare name, `@latest`, dist-tag).
- stderr suppression (`2>/dev/null`) in hooks or MCP launch commands, which
  hides failures.
- Authenticated connectors enabled by default.
