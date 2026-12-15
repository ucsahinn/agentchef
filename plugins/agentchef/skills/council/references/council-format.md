# Council Format

## Output template

```
## Council: <decision title>

Question: <one sentence>
Options: A) ... B) ... C) ...

My position first: <3 lines>

Voice 1 (skeptic): <position, 3-5 lines>
Voice 2 (pragmatist): <position>
Voice 3 (user/operator): <position>

Strongest objection to the leading option: <best form>

Verdict: <option> because <reason>.
Main risk: <risk>. Reverse if: <evidence>.
independence: <label>
```

## Anti-patterns

- Three voices that agree because they share the same prompt framing.
- A verdict that restates the first position without engaging the objection.
- Padding with generic pros and cons that do not touch the constraints.
- Presenting a single-model run as multi-provider.
- Saving or acting on the verdict without the user asking.

## Multi-round follow-up

If the user pushes back, re-run only the affected voice with the new fact, say
what changed, and keep the earlier objection on record.

## Optional external critique

Sending the decision packet to another provider is a data transfer. Get
explicit consent first, send the minimum (question, options, constraints, no
secrets or private paths), show the raw reply next to your synthesis, and
label it `cross-provider`. A failed call is "unavailable", never agreement.
