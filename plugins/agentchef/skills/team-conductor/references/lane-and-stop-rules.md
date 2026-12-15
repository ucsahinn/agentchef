# Lane and Stop Rules

Loaded from the `team-conductor` skill. Policy for the lead; none of it
changes a gate or command in [run-protocol.md](run-protocol.md).

## Size classes

Classify a run by the highest tier any signal reaches (file count, risk,
dependencies, unknowns); one high signal is enough. Work that touches
security, authentication, or a public API is at least "standard". Open
CRITICAL or HIGH findings must be resolved before the commit gate.

## Repeat limits and stop triggers

- Cap retries per task (default 3 attempts); after the cap, report instead of
  trying a fourth variant.
- Stop and ask the user when any of these holds: no progress across two
  checkpoints, the same stack trace twice, or cost drifting past the plan.
- Record what a worker must not do (forbidden shortcuts) in its brief.

## Merge-queue removal

When a task leaves the merge queue, pass its conflict context (files, hunks,
the other task) to the lead, and keep per-task `rollback_plan` and
`risk_level` in the plan so removal does not need new analysis.

## Lane gates

- Before a lane starts: a failing test first, boundary tests named, a rollback
  note written.
- Before a dependent lane starts: fresh evidence on every target OS the work
  claims, not carried over from an earlier run.
- Candidate skills are promoted only with a recorded eval, human approval,
  append-only events, and a reversible promotion.

## Optional scored mode

For iterative loops the planner may write an `eval-rubric.md` (criteria,
weights, pass bar). Score with a script or a separate evaluator, never the
generating worker. Stop at a plateau: when two rounds improve the score by
less than the rubric's noise margin.

## Named failure modes

- Agent soup: many workers, no owner of integration or acceptance.
- Board theater: cards and statuses updated without evidence behind them.
