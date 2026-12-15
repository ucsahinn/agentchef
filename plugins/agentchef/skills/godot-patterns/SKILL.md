---
name: godot-patterns
description: Godot 4 GDScript patterns and test setup. Use when writing, reviewing, or testing GDScript, scenes, signals, or .tres resources, or when a game bug smells like a freed node, shared resource, or untyped code.
disable-model-invocation: true
---

# Godot Patterns

Opinionated Godot 4 guidance for writing and reviewing GDScript, plus a test
ladder that runs without a display. Invoke as `$godot-patterns` or
`$agentchef:godot-patterns`.

## Boundaries

- Read-only review unless the user asked for edits. Never run a game build,
  export, or `--import` against a project the user did not name.
- Confirm the engine version first (`project.godot`, `godot --version`). Flags
  and APIs below are Godot 4.x; anything older needs a separate check.
- Treat addon code under `addons/` as vendored: review usage, not internals.

## Review order

1. Typing: every var, parameter, and return has a type; `:=` only when the
   right side is obviously typed. Untyped `Variant` leaks are findings.
2. Ownership: "call down, signal up". A parent calls methods on children; a
   child emits a signal and never reaches into its parent or siblings by path.
3. Shared state: a `.tres` resource is shared by reference. Per-instance data
   needs `resource_local_to_scene` or `duplicate()`.
4. Lifetime: after every `await`, the node may be freed. Guard with
   `is_instance_valid()` before touching it.
5. Process callbacks: no allocation or `get_node` lookups in `_process`;
   cache with `@onready`.
6. Autoloads: only cross-scene events and services; no gameplay state.

Full rules, examples, and anti-patterns: [gdscript-patterns.md](references/gdscript-patterns.md).

## Testing ladder

Pick the lightest rung that proves the behavior:

1. Parse check, then boot check (cheap, catches load-time errors).
2. A zero-dependency check scene run headless for pure logic.
3. gdUnit4 or GUT when the project needs fixtures, mocks, or a scene runner.

Commands, rung selection, and headless limits (no rendering, no screenshots):
[godot-testing.md](references/godot-testing.md).

## Reviewer stance

When used as a review lens (for the game-development agent), report findings
as file:line, rule broken, and a one-line fix. Do not rewrite unrelated code.
Mark any API or flag you could not verify against the project's Godot version
as "verify before use".
