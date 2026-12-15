# Ledger and Noise

## Ledger

| # | Hypothesis | Change | Median | Spread | Constraints | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | baseline | none | 118 ms | 4 ms | pass | keep |
| 1 | Avoid re-parsing config per call | cache parsed value | 109 ms | 4 ms | pass | keep |
| 2 | Larger batch size | 64 to 256 | 111 ms | 5 ms | fail (memory) | revert |

Store it next to the work, in version control if the result matters.

## Noise

- Use at least 5 runs per variant, discard a warm-up run when caches matter.
- Report median and a spread (min-max or interquartile range).
- A gain smaller than the baseline spread is not a gain.
- Beware benchmark artifacts: caching between runs, dead-code elimination,
  CPU frequency changes, background load. Note the environment.

## Overfitting

If one input set drives all variants, hold out a second set that is evaluated
only for the final winner.

## Hypothesis hygiene

Write the expected effect before running. Variants that win without a
mechanism you can explain deserve a rerun.
