# Isolation and Fallback

## Packet isolation checklist

Do each item before any reviewer call. If one cannot be done, do not run the
call.

- **Consent.** Require an explicit flag or sentence from the user naming the
  reviewer. Without it, stop.
- **MCPs off, by name.** Start the reviewer with every MCP server disabled
  explicitly by name. If the list of configured servers cannot be read, do not
  run the reviewer (an unknown list means unknown tools).
- **Environment.** Pass a minimal environment: `PATH` and the home variable
  the CLI needs to find its own login state, nothing else. No tokens, no API
  keys, no cloud variables, no proxy credentials.
- **No symlink following.** Serialize symbolic links as links (path plus
  target text). Never read through a link into a path outside the repo.
- **Diff form.** Produce diffs with `git diff --no-ext-diff --no-textconv` so
  external diff drivers and textconv filters cannot execute or rewrite
  content.
- **Secrets scan.** Run the repo's secret scan on the packet; a hit blocks the
  call until the file is excluded.
- **Read-only role.** Use the reviewer CLI's read-only/sandboxed mode and a
  prompt that forbids writes. Confirm the mode flag from the CLI's help.
- **Time and size caps.** Bound runtime and packet size; truncate by file
  list, never mid-hunk.

## Fallback order

| Order | Reviewer | Label when used |
| --- | --- | --- |
| 1 | Codex | `cross-provider` when the author is Claude |
| 2 | Gemini | `cross-provider` |
| 3 | Claude, fresh session | `same-model-family` if the author is Claude |

Rules:

- Move down only on `unavailable` (missing CLI, not logged in, timeout, empty
  or malformed output). Record the reason.
- If the host session is already on the reviewer's provider, say so; do not
  claim diversity you do not have.
- Never count an `unavailable` result toward the "no findings" stop rule.

## Finding verification

For each finding, write one line: reproduced / line cited / rejected /
unverifiable, plus the evidence. Fix only reproduced or line-cited findings.
Reject findings that ask for out-of-scope refactors, new dependencies, or
weaker tests.

## Revert for scope

If a fix touched files outside the frozen list, restore them from
`before.patch` (or `git checkout -- <file>` on a clean branch you own) and
list them as out-of-scope suggestions. Do not delete user changes you did not
make.
