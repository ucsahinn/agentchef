# Handoff Extras

Optional fields and checks for briefs and handoffs. They extend
[brief-template.md](brief-template.md); the six handoff fields stay mandatory.

## Extra handoff fields

- **Deviations**: each departure from the brief as WHAT changed and WHY.
- **Mode reached**: playwright, screenshot, or code-only. A run reached in a
  lower mode is never scored as if it were live; say what was not exercised.
- **Tried and failed**: approaches that did not work, each with the reason, so
  the next worker does not repeat them.

## Extra brief fields

- **Patterns to mirror**: `path:line` of an existing example per pattern.
- **VALIDATE command**: one exact command per task that proves that task.
- **Will not do**: explicit list of out-of-scope items.
- Cold-start test: could a worker with no prior context act on the brief
  alone? If it needs the chat history, rewrite it.

## Parallel lane matrix (M25)

Before fanning out, fill one row per lane: parallel or serial, write surface,
risk, verification. Overlapping write surfaces force serial order.

- Shared preparation is not shared authority: a prerequisite step that one
  lane finished does not approve work in another lane.
- A write attempt is not verified success: read the result back (diff, test,
  status) before reporting it done.
- Each step brief starts cold: restate goal, scope, and Done-when instead of
  pointing at earlier messages.
- A worker's final message is the receipt, under 300 words; the parent does
  not rely on transcripts.
