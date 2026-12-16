---
name: agent-brief
description: Write the task brief an orchestrator hands to another agent (subagent, Codex worker, or peer session) and check the handoff that comes back. Use before any delegation that has a goal, a write scope, or acceptance criteria; skip it for a one-line read-only question.
---

# Agent Brief

One fixed shape for every delegated task, so the receiving agent never guesses
the goal, the limits, or what "done" means, and the reply can be checked
field by field.

## When

- Before delegating work that changes files, runs commands, or must meet a
  stated result. A read-only lookup needs no brief.
- A matched autoVerify routing profile (`security-sensitive`,
  `release-or-publish`, `mcp-connector-change`, `frontend-ui`, `data-systems`)
  makes its verifier mandatory once files changed: brief that verifier before
  reporting done.
- If the request is vague or has many steps, first make a plan with
  `prompt-architect` in its plan-only mode, then write the brief from that plan.
  The `prompt-architect` skill holds templates; the same-named agent designs.
- If the user asked for a board task, record its write scope there
  (`create --write-repo --write-paths`) before work starts. Without a board
  task, list the write scope in the brief only. Never create a board task the
  user did not ask for.

## Team protocol

- Roles: the user approves; the main session plans, briefs, merges, runs every
  board command, and reports; a coordinator picks its own cataloged workers and
  merges their handoffs (read-only); a worker does one bounded job.
- Routes: Direct, the main session briefs the specialists the task needs; Team,
  for a board task, the main session briefs its coordinator, which briefs its own
  workers. Size the workers per task to the live capacity recommendation (a
  coordinator is not counted); two levels.
- Workers never spawn. When another role is needed, the worker writes
  `needs: <role> - <why>` under Open questions and the parent decides.

## Brief fields

Write each label on its own line as `Label:` or `## Label`, optionally
bilingual (`Goal / Hedef:`, `**Goal** (Hedef):`). English or Turkish labels
both parse, and so do numbered or bulleted labels. Write `none` for an empty
field; never drop a label. A filled-in example is in
[references/brief-template.md](references/brief-template.md).

- **Goal** (Hedef): the outcome for the user in one or two sentences.
- **Evidence** (Kanıt): what is already known, with commands, paths, and
  measurements. No guesses presented as facts.
- **Write scope** (Yazma kapsamı): the repository and paths that may change.
  Write "read-only" when nothing may change. Two workers never share a path.
- **Boundaries** (Sınırlar): what must not change or run: other agents'
  areas, live systems, approvals still needed.
- **Done when** (Bitti kriteri): checkable acceptance, such as a test, a
  command's output, or a measured number. It is also the stop condition.
  Write it as a table of command -> expected result (`npm test` -> exit 0);
  `brief-check` refuses a Done when that names no command.
- **Return format** (Dönüş biçimi): the six handoff fields below, on one line.
- **User's words** (Kullanıcının özgün cümlesi): the user's request copied
  verbatim, never paraphrased.
- **Environment traps** (Ortam tuzakları) and **Isolation** (İzolasyon) are
  optional brief fields for shell, runtime, data, or workspace constraints.

Rules for a worker brief:

- Diagnosis and implementation are separate briefs. Never give an
  implementation to a diagnosis role (`root_cause_debugger`); diagnose first,
  then brief an implementer role with the finding as Evidence.
- Every file the brief points at must exist in the worker's worktree. A plan
  file, spec or fixture that is only in the working tree needs a commit or
  `--snapshot`; `brief-check --worktree <dir>` and `plan` check this.
- Split a task that would run past about 15 minutes into smaller briefs with
  disjoint write scopes.
- One goal and one Done-when per brief. Split large work into resumable phases,
  each its own brief, so a stopped worker can restart from the last finished phase.
- Tell a long-running worker to write state to a NOTES/progress file.
- Delegate only read-only exploration or independent parallel work; write loops
  stay in the main thread.
- Waiting and context limits: [references/orchestration-hygiene.md](references/orchestration-hygiene.md).
- State four stop conditions: the Done-when commands pass; the budget is spent;
  the next step is outside scope or sandbox; the same step failed 3 times in a
  row. The worker returns partial or blocked and says what is left, never asks
  the conductor to check in, and counts consecutive failures itself (about 3,
  then the human decides). Team runs add these rules and the budget line to
  every worker prompt.

Check it before sending:

```bash
npm run coordination:board -- brief-check --brief-file brief.md --json
```

On a board task, store it with `brief --task <id> --brief-file brief.md`. The
task cannot move to `in_progress` without an owner and a complete brief, and a
task with a write scope also needs a lease (`renew-lease --task <id> --minutes 90`)
that no other open task holds on the same paths.

## Handoff fields

The receiving agent returns exactly these six, in this order:

1. **Outcome** (Sonuç): what is now true.
2. **Evidence** (Kanıt): the commands run and their results, and paths.
3. **Changed scope** (Değişen kapsam): every file or setting changed, or `none`.
4. **Risks** (Riskler): what could still be wrong.
5. **Open questions** (Açık sorular): decisions left to the orchestrator or
   user, and any `needs: <role>` request.
6. **Next verification** (Sıradaki doğrulama): the next check worth running.

Handoffs may include **Verdict** (Sonuç sınıfı): `VERIFIED`, `REFUTED`,
`UNMEASURED`, or board statuses `PASS`, `WARN`, `PARTIAL`, `BLOCKED`, `FAIL`.
Turkish labels and values are accepted. **Mutation check** (Mutasyon kontrolü)
records changed paths; documentation-only or read-only work uses
`none - <reason>`. Both are optional in legacy and required in strict
checks. An unknown verdict is reported as a warning.

Two optional notes reach dependent workers: **Decisions** (Kararlar), choices
the brief left open, and **Assumptions** (Varsayımlar), things not checked.

Check it when it comes back:

```bash
npm run coordination:board -- handoff-check --handoff-file handoff.md --json
```

The board CLI checks only the six required fields. When Verdict and Mutation
check are also required, inspect them yourself; strict validation is library-only:
`parseHandoff(text, { strict: true })`.

## Merge and verify

- Merge: check each Changed scope against its brief's Write scope, resolve
  conflicts or ask the user, and rerun every Done-when check on the merged
  result. A handoff is not proof.
- Verify with an agent that did not do the work: never the owner, its session,
  or its coordinator. Pick by work type: `test_verifier` for checks,
  `code_reviewer` for diffs, `frontend_verifier` for UI, `security_auditor`
  for security, or the user. Give the verifier the brief and the handoff.
- Close a board task in order: `add-evidence`, `attach-report`, resolve any
  open decision (`resolve-handoff`), then
  `transition --status done --verified-by <agent>`. If verification fails,
  renew the lease first, then move it back with
  `transition --status in_progress --reason "<why>"`, and update the same brief. A stuck task is `blocked` with a
  reason; unwanted work `cancelled`. After three failed attempts, transition
  the task to blocked with `transition --status blocked --reason "attempt 3/3: ..."`
  and record the unresolved decision with `handoff --decision-needed`.
- Callers type verifier names: the board stops mistakes, not impersonation.

## Rules

- Never put secrets, tokens, or private memory content in a brief; the board
  refuses text that looks like a credential.
- Keep the user's words verbatim, even in a translated brief.
- One brief per worker. If the scope changes, update that brief; never send a
  second, contradicting message.
