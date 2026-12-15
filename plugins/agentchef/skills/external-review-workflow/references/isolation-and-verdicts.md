# Isolation and Verdict Rules

Loaded from `external-review-workflow` when a review involves a model or
provider outside the active session.

## Provider honesty

Label every review with its real provider and model. If no external review
ran, write "No external review: <reason>". Never switch silently to another
model and present its output as the requested one.

## Verdict handling

- The decision must match a schema; a malformed answer, or one that skipped a
  criterion, is never PASS (record it as INVALID or INCONCLUSIVE).
- Code leaves the machine only after an explicit approval flag from the user.

## Reviewer isolation

- Disable every MCP server by name; if the list cannot be read, do not run.
- Reduce the environment to a minimal set (PATH, HOME class); no tokens.
- Serialize without following symlinks.
- Create diffs with `--no-ext-diff --no-textconv`.
