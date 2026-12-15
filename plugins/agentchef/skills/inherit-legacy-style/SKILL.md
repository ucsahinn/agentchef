---
name: inherit-legacy-style
description: Scan a legacy codebase for its real style on four dimensions and write down rules before editing. Use when about to change an unfamiliar or messy repo and new code should match the existing conventions.
disable-model-invocation: true
---

# Inherit Legacy Style

Invoke as `$inherit-legacy-style` or `$agentchef:inherit-legacy-style`.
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
