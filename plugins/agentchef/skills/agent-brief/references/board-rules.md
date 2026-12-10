# Coordination board rules

Moved verbatim from the always-loaded working agreement in 1.11.1. They apply
only to a board task the user explicitly created; the agreement keeps the
trigger, the parent-only command rule, and the no-auto-start rule.

- Coordinate only after the user explicitly creates or asks to create a task in the active coordination board. Creating that task records the work state; opening a pane, selecting a role, or matching a routing profile never starts work by itself.
- The parent session runs every coordination-board command; coordinators and workers never do, and no agent creates a board task the user did not ask for. No coordinator, worker, profile, or pane may auto-start, auto-complete, or infer approval.
- Role ids: snake_case for Codex roles (`code_mapper`, `test_verifier`), hyphen for Claude agent names (`code-mapper`, `test-verifier`). State and read each in its own harness's form.
- Merge: the parent checks each Changed scope against its brief's Write scope, resolves conflicts or asks the user, and reruns every Done-when check on the merged result before verification.
- Brief fields, one brief per worker: Goal, Evidence, Write scope, Boundaries, Done when (the stop condition), Return format, and the user's words verbatim (the `agent-brief` skill; `coordination-board brief-check` checks one).
- Handoff fields: workers return exactly six labeled fields, in order: Outcome, Evidence (commands, paths, observations), Changed scope (`none` if nothing changed), Risks, Open questions, Next verification (`coordination-board handoff-check` checks one). Workers do not message peer coordinators or delegate further.
- Board handoffs carry a Verdict and a Mutation check (`none - <reason>` for documentation-only work).
- If a Beyin vault is present (`~/.beyin/vault.txt`), drive the board only through `beyin pano`; it uses the shared state file and the human-approval gate.
- A board task needs an owner to start and evidence to reach review. It closes only with evidence, a linked report, resolved decisions, and `--verified-by` naming an agent that did not do the work: never the owner, its session, or its coordinator. Pick the verifier by work type: `test_verifier` for checks, `code_reviewer` for diffs, `frontend_verifier` for UI, `security_auditor` for security, or the user.
- Failed verification sends the task back (`review` to `in_progress` with `--reason`); a stuck task is `blocked` with a reason, and unwanted work is `cancelled`. No coordinator, worker, profile, or pane may auto-start, auto-complete, or infer approval.

## Coordinator and worker limits (Claude Code agreement, moved in 1.11.1)

- Two routes, both at most two levels deep: Direct, the main session briefs the specialists the task needs itself; Team, for a user-created board task, the main session briefs that task's coordinator, which briefs its own workers.
- A coordinator may delegate only to its cataloged specialist workers, with one coordinator-to-worker level, and never to `general-purpose`, `fork`, or another coordinator.
- Specialist workers must not spawn agents; when another role is needed, they name it under Open questions (`needs: <role> - <why>`) and the parent decides.
- Coordinator-to-coordinator communication is a parent-routed handoff (an escalation), not direct peer spawning; include the question, evidence, conflict, decision needed, and verification need.
- Never inject or request private AgentSpace memory, sessions, credentials, or other machine-local context in coordinator or worker prompts.
