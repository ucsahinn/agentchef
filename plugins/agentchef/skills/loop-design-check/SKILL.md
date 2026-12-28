---
name: loop-design-check
description: "Check an automated agent loop for a testable goal, independent judge, hard limits, and escalation. Use before building a loop or when one stalls or runs away. (TR: ajan döngüsü, sonsuz döngü)"
---

# Loop Design Check

Use before automating any repeat-until-done agent behavior, and when reviewing
one that already exists. Invoke as `/agentchef:loop-design-check` (Claude Code) or
`$agentchef:loop-design-check` (Codex). Output is a design or a verdict, not a running
loop.

## Gate: should this loop exist?

Veto the loop if any answer is no:

1. Is success decidable by a command or check, not by the loop's own opinion?
2. Is a wrong iteration cheap and reversible?
3. Does repeating beat one careful pass (the failure is flaky or incremental)?
4. Will a human read the result before it matters?

## Required parts

| Part | Test |
| --- | --- |
| Goal | A command with pass/fail output, written down |
| Non-goals | A "must not" list (files, APIs, tests it may not touch) |
| Judge | A checker the worker cannot edit or talk to |
| Limit | Max iterations and max wall time/cost, fixed up front |
| Final switch | A human flips merge, publish, or deploy |

## Damping rules

- Clean-up is a separate pass. Do not let the worker "improve" and "tidy" in
  the same iteration (de-sloppify afterwards, with its own check).
- Stop after 3 consecutive "done" claims the judge rejects; escalate.
- Stop at a score plateau: no gain beyond noise for 2 iterations.
- Stop when an iteration touches anything on the non-goals list.
- Each iteration starts from the previous verified state, not from the
  worker's claim.

## Review checklist (five failure modes)

Runaway (no hard cap), self-grading (judge is the worker), goal drift (goal
rewritten mid-loop), silent partial progress (no ledger), and unattended
irreversible action (final switch automated). Report each as pass/fail with
the evidence. Stages for rollout and a worked example:
[loop-patterns.md](references/loop-patterns.md).
