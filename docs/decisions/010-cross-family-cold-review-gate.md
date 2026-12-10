# ADR-010: Cross-family cold review gate

## Status

Proposed (design only; nothing in this ADR ships or is enforced).

## Date

2026-12-10

## Context

The verifier gate (`plugins/agentchef/scripts/verifier-gate.mjs`) makes a
file-changing session run the matched profile's verifier before it stops. That
verifier runs in the same model family as the author, so it shares the author's
blind spots. Large or risky changes would benefit from a review by a different
model family that sees only the diff and the brief ("cold": no author reasoning,
no transcript). `scripts/external-review-cli.mjs` already prepares secret-safe
review snapshots, so the transport exists.

## Decision (proposed)

Add an optional review gate with these rules.

**Triggers (any one).** The gate applies when a session changed at least 8 files
or 300 changed lines, or touched a risk path: auth, secrets, installers,
approval rules, hooks, CI workflows, schemas or migrations, release scripts.

**Severity classes.** The reviewer reports findings as `blocker` (security
boundary, data loss, broken contract), `major` (wrong behavior, missing test for
changed behavior), `minor`, or `nit`. Only `blocker` and `major` hold the gate.

**Round cap.** At most 2 review rounds per task. After round 2 the open findings
are reported to the user instead of looping; the gate never runs a third round.

**Cold input.** The reviewer gets the diff, the brief's Done-when line, and test
output. It does not get the author's transcript or conclusions.

**Enforcement options.**
1. Advisory (default): the parent session is told to run the review and report
   findings; nothing blocks.
2. Fail-closed Stop hook (opt-in, `AGENTCHEF_REVIEW_GATE=on`): reuse the
   verifier-gate transcript signal. A trigger is met and no review artifact for
   the current diff hash exists, so exit 2 once with one reason (blocks once,
   then yields via `stop_hook_active`). It stays fail-open on unreadable input
   or a missing reviewer, so an outage never traps a session.

## Pilot plan

1. Two weeks, advisory mode only, on this repository's own branches.
2. Record per task: trigger met, findings by severity, accepted versus dismissed,
   minutes added. Store counts only, never diff text.
3. Success: at least one accepted blocker or major that same-family verification
   missed, and a median delay under 10 minutes.
4. If met, trial the opt-in Stop hook for one more week; otherwise drop the ADR.

## Consequences

- Positive: an independent-family check on risky changes; reuses existing
  snapshot and gate code.
- Negative: extra latency and cost, a second provider dependency, and the diff
  leaves the primary provider, so the secret-safe snapshot step is mandatory.
- Open: which reviewer family and how it is invoked (CLI versus MCP) is left to
  the pilot.
