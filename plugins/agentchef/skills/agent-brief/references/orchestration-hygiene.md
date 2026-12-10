# Orchestration Hygiene

Rules for the main session while it delegates. Loaded from the `agent-brief` skill.

## Waiting for background results

While background results are pending, the main session waits for the notification, does no polling (no sleep loops, no repeated status reads), and does only unrelated independent work meanwhile.

## Long sessions

Around 200-400K tokens of context, run `/clear` or hand off to Beyin with the state written down. Split long orchestration sessions into phases: one goal and one Done-when per phase, each phase resumable from a NOTES/progress file.

## Where subagents belong

Use subagents only for read-only exploration or independent parallel work. Write loops (edit, run, fix, rerun) stay in the main thread, because a subagent cannot see the main thread's context and each handoff costs a full re-read.

## Reading and command output

- Do not re-read a file already read unchanged; read ranges with offset/limit.
- Tail test output to the last 40 lines, filter with grep, never dump full logs into the thread.

## Cheap check before a verifier

A single-file change gets a cheap check in the main session (the narrowest test or a lint run). Spawn the verifier agent only for multi-file or risky changes.

- A worker that runs longer than about 15 minutes, or a role with a high turn
  limit, writes state to a NOTES/progress file: done, next, open questions.
