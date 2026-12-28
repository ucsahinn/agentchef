---
name: inherit-legacy-style
description: "Read a codebase's real style and write it down before editing. Use when changing an unfamiliar or messy repo where new code must match. (TR: eski kod, mevcut stile uy)"
---

# Inherit Legacy Style

Invoke as `/agentchef:inherit-legacy-style` (Claude Code) or
`$agentchef:inherit-legacy-style` (Codex).
Read-only until the user approves writing the rules file.

## Scan four dimensions

1. Naming: files, functions, variables, constants, tests.
2. Structure: layering, module boundaries, where tests live, import order.
3. Idioms: error handling, logging, async style, dependency access.
4. Formatting: indentation, quotes, line length, comment style, tooling
   config (formatter and linter files win over observation).

Sample at least 10 files from different areas and recent history. A pattern
used by under 5 percent of files is noise, not style.

## Conflicts

When two patterns each exceed the noise level, ask the user one conflict at a
time with a recommended default. Do not resolve silently.

## Output

Draft `.ai-style-rules.md` (short, imperative, with one example per rule).
Preview it first; write only after approval. Then follow the rules for all new
code and keep unrelated reformatting out of diffs. Method details:
[style-scan.md](references/style-scan.md).
