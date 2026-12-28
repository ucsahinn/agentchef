---
name: council
description: Run a decision through three independent voices plus the strongest objection and a provider-honesty label. Use only when the user asks for a council on an ambiguous, high-cost, or contested decision, not for routine questions.
disable-model-invocation: true
---

# Council

A structured second opinion for one decision at a time. Invoke as `/agentchef:council` (Claude Code) or
`$agentchef:council` (Codex). It never runs on its own and never writes a decision
record unless asked.

## When it fits

Choose between real options with trade-offs: architecture, tooling, scope,
sequencing, build-versus-buy. Skip it for facts you can look up, obvious
calls, and anything where the user already decided.

## Procedure

1. State the question as one decision with two to four options, the
   constraints, and what would change the answer. Ask one clarifying
   question only if the options are unclear.
2. Collect only the context the decision needs; cite files or sources.
3. Write your own position first, in three lines, so it can be compared.
4. Produce three voices that argue independently, each from a different
   lens (for example: skeptic of the leading option, pragmatist on cost and
   time, user or operator impact). Do not let one voice read another's text
   before finishing. If subagents are available and the user allowed them,
   use separate contexts; otherwise label the voices as one model role-playing
   three.
5. State the strongest objection to the leading option in its best form.
6. Synthesize: the verdict, the main reason, the main risk, and what evidence
   would reverse it. Disagreements stay visible; do not average them away.

## Provider honesty label

End with one line: `independence: <label>`.

- `cross-provider`: voices came from different providers.
- `same-provider, separate contexts`: one provider, isolated runs.
- `single-model role-play`: one run simulated all voices.

If the host session already runs on the reviewing provider, do not claim
diversity. Details and the output template:
[council-format.md](references/council-format.md).

## Persistence

Do not save by default. If the user asks, preview the decision note (title,
date, options, verdict, reversal conditions, label) and write it to the
project's decisions folder (for example a vault `60-decisions/` or
`docs/decisions/`) only after approval.
