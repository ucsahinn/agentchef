# Size Classes

Classify non-trivial work before choosing agents or a team run.

- Score each signal on its own tier (files touched, cross-module reach, risk,
  unknowns, verification cost). The class is the highest tier any single
  signal reaches; do not average.
- Work that touches security or a public API is at least "standard", whatever
  its size.
- CRITICAL and HIGH findings from review must be resolved before the commit
  gate.
- The class sets how many agents and gates apply; it never grants approvals.
