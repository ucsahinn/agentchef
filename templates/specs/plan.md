# Plan: <feature name>

Spec: <link to spec.md>
Constitution check: <which principles and constraints this plan touches, and how it complies>

## Approach

<the chosen design in a few sentences; name the alternatives rejected and why>

## Affected surfaces

| Surface | Change | Owner | Write scope |
| --- | --- | --- | --- |
| <file, module, or service> | <what changes> | <role or person> | <non-overlapping paths> |

## Sequence

1. <step, with the requirement ids it satisfies (R1, R2)>
2. <step>

## Verification

| Requirement | Command or check | Expected result |
| --- | --- | --- |
| R1 | `<command>` | <exit 0 or observed output> |

## Risks and rollback

- Risk: <what could go wrong>; mitigation: <how it is contained>
- Rollback: <how to revert only this change>

## Stories

- <story file or id> - <one-line summary>
