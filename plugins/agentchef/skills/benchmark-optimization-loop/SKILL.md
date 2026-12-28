---
name: benchmark-optimization-loop
description: "Optimize speed, cost, or quality against a frozen benchmark, one hypothesis per variant. Use when tuning a number you can measure. (TR: ölçerek iyileştir, benchmark, hızlandır)"
---

# Benchmark Optimization Loop

Invoke as `/agentchef:benchmark-optimization-loop` (Claude Code) or
`$agentchef:benchmark-optimization-loop` (Codex). Pair with `loop-design-check` if the
loop will run unattended.

## Before the first variant

1. Freeze the metric: name, unit, direction, how it is computed.
2. Freeze the evaluator: the exact command, inputs, data, seed, and hardware
   note. Do not edit it during the run; if it must change, restart the ledger.
3. Define acceptable: hard constraints (tests pass, memory ceiling, API
   unchanged) that any variant must satisfy regardless of score.
4. Measure the baseline repeatedly to learn noise. Record median and spread.

## Loop

- One hypothesis per variant, written before the change.
- Run the evaluator the same number of repeats each time; compare against
  noise, not against a single lucky run.
- Reject a variant that fails a constraint even if the metric improves.
- Keep or revert explicitly, and write the ledger row every time.
- Stop when two consecutive kept-or-rejected variants fall within noise, when
  the cap is hit, or when the target is met.

## Result

Report "best measured acceptable variant", not "optimal". Include baseline,
winner, delta with spread, and the variants not tried. Ledger format and
noise handling: [ledger-and-noise.md](references/ledger-and-noise.md).
