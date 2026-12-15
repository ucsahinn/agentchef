---
name: prp-prd
description: Problem-first product requirements through gated question phases, hypothesis, MoSCoW scope, and a phased plan. Use when the user wants a PRD or implementation plan for a feature that is still vague.
disable-model-invocation: true
---

# PRD Workflow

Invoke as `$prp-prd` or `$agentchef:prp-prd`. Output is a document draft for
the user to approve; writing it to the repo needs approval.

## Phases (stop at each gate for answers)

1. Problem: who hurts, how often, current workaround, evidence.
2. Users and goals: primary user, success measure, non-goals.
3. Hypothesis: "We believe X for Y will cause Z, measured by M."
4. Scope: MoSCoW (must, should, could, won't) with reasons.
5. Technical grounding: read the repo; list touched areas and risks.
6. Phases: table with dependencies and what can run in parallel.

Unknowns stay visible as "open item, to be researched". Never invent
metrics, users, or market claims. Template:
[prd-template.md](references/prd-template.md).
