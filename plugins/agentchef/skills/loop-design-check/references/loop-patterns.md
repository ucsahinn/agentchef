# Loop Patterns

## Rollout stages

1. Dry run: the loop proposes, a human applies.
2. Supervised: the loop applies on a branch; a human reviews every iteration.
3. Gated unattended: the loop runs on a schedule with caps; a human approves
   only the final merge or release.

Never skip a stage because the previous one "looked fine" once.

## Loop types

| Type | Judge | Typical stop |
| --- | --- | --- |
| Fix-until-green | Test or lint command | Green, or cap, or plateau |
| Generate-and-grade | Separate rubric reviewer | Score at threshold or plateau |
| Sweep | Count of remaining items | Zero remaining, or cap |
| Watch | Health check on a schedule | Alert; never auto-remediate irreversibly |

## Worked review: nightly "green keeper"

Claim: a loop reruns the failing tests nightly and patches them.

- Goal: test command exit 0. Pass.
- Judge: the loop may edit the tests. Fail; the judge must be read-only.
- Non-goals: none written. Fail; add "no test deletion, no skip markers".
- Limit: none. Fail; add 5 iterations and 20 minutes.
- Final switch: auto-merges. Fail; open a PR instead.

Verdict: redesign. Fix the four failing parts, then run stage 1.

## Ledger

Keep a one-line-per-iteration record: iteration, hypothesis, change, judge
result, decision. The ledger is how a human audits the loop and how a
plateau is detected.
