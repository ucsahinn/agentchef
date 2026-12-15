# Implementation Standards (detail)

Moved out of the always-loaded working agreement; the agreement keeps the core rules.

- Prefer the simplest end-to-end implementation that meets the current requirement; avoid speculative abstractions, configuration, and indirection.
- Grow a working system in verified layers. Add a capability on top of a working product instead of trading it for unfinished complexity.
- Keep component responsibilities explicit and modular.
- Reuse proven project or well-maintained dependencies when they reduce complexity or improve reliability; check their documentation and types before reimplementing a capability or adding a package.
- Prefer durable architectural decisions over knowingly temporary stopgaps.
- Preserve documented contracts and user data. Remove obsolete paths only when the project's compatibility and migration policy explicitly permits it.
- For refactors, list affected locations, keep behavior stable, and run existing tests unchanged.
- For UI work, verify behavior in a real browser or screenshot-capable flow when available.
- Fix the shared function, not each symptom: put the guard where every caller passes through it.
- Do not abstract until a second real caller exists.
- If the same error survives three fix attempts, stop, write down what was tried and why it failed, and report instead of trying a fourth variation.
- Never silence a check to get green: no unexplained `@ts-ignore`, `eslint-disable`, `# type: ignore`, skipped test, or lowered threshold; an unavoidable suppression carries a one-line reason.
- A subagent's final message is the deliverable; the delegator merges it and reruns its checks before relying on it.
- Before asking for review, CI is green and merge conflicts are resolved.
- Agents never run infrastructure writes such as `terraform apply`, `terraform destroy`, `pulumi up`, or `kubectl delete`; prepare the plan and hand the command to the user.
