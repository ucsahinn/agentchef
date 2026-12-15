# GDScript Patterns (Godot 4)

Source notes: Godot docs for `Resource.duplicate`, `resource_local_to_scene`,
and the command line tutorial (docs.godotengine.org, stable). Checked
2026-12-15 through Context7. Everything else here is working practice.

## Static typing

```gdscript
class_name Inventory
extends RefCounted

var _counts: Dictionary[StringName, int] = {}   # typed dictionaries need 4.4+

func add(item: StringName, amount: int) -> int:
	var before: int = _counts.get(item, 0)
	_counts[item] = before + amount
	return amount
```

- Typed `Dictionary[K, V]` needs Godot 4.4 or newer: verify before use on older
  projects; fall back to a plain `Dictionary` and a comment.
- Prefer `@export var speed: float = 120.0` over untyped exports.
- Pure rules and data go in `RefCounted` or `Resource` classes with no Node
  dependency, so tests can run them headless.

## Call down, signal up

```gdscript
# player.gd - owns a Health child and listens to it
@onready var _health: Health = $Health

func _ready() -> void:
	_health.died.connect(_on_died)

# health.gd - never touches its parent
signal died
func take_damage(amount: int) -> void:
	hp -= amount
	if hp <= 0:
		died.emit()
```

- Siblings talk through the parent or an injected reference, not `../Other`.
- Hard-coded `get_node("../..")` chains are a refactor hazard; export a
  `NodePath` or a typed `@export var target: Node` instead.
- Connect in `_ready`; disconnect only when the emitter outlives the listener.

## Resources are shared

A `.tres` loaded in two scenes is one object. Mutating it changes both.

- Per-instance copy at runtime: `var mine := base.duplicate()`; note that a
  shallow copy still shares nested resources and arrays; use `duplicate(true)`
  when nested data must be independent.
- Per-instance copy by scene: set `resource_local_to_scene = true`.
- Keep designer data (stats, tables) in resources with no mutable runtime
  state; keep runtime state in the node.

## Await after free

```gdscript
func flash() -> void:
	await get_tree().create_timer(0.2).timeout
	if not is_instance_valid(self):   # node may be gone
		return
	modulate = Color.WHITE
```

Every `await` is a suspension point: the node, its children, or the target
object can be freed before the code resumes. Also guard captured references
(`target`, `weakref`) after the await, not before it.

## Timing and processing

- `_physics_process` for movement and physics; `_process` for visuals.
- Use timers or tweens instead of counting frames by hand.
- Avoid per-frame `get_tree().get_nodes_in_group()` on large groups.

## Autoloads

Allowed: an event bus for cross-scene events, an audio manager, a save
service. Not allowed: per-level gameplay state, references to scene nodes.

## Anti-pattern checklist

- Untyped function signatures and `var x = ...` on public members.
- `get_parent().something()` from a child.
- Modifying a loaded `.tres` and expecting it to reset on scene reload.
- `await` followed by node access with no validity check.
- Signals connected in `_process`.
- Giant `_input` with string action names repeated; define constants.
