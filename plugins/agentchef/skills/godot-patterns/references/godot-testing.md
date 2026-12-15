# Godot Testing Ladder

Source notes: gdUnit4 docs (headless CLI, `GdUnitCmdTool.gd`), GUT docs
(`gut_cmdln.gd`, exit codes), Godot command line tutorial. Checked 2026-12-15
through Context7. Flags change between engine and addon majors: run
`godot --help` and the addon's own help before copying a command into CI, and
treat the commands below as "verify before use" for versions you did not test.

## Rung 1: parse and boot checks

```bash
# Parse one script and quit (needs --script; autoloads are not registered, so
# scripts that use an autoload name can report errors the game would not).
godot --headless --path . --script res://path/to/file.gd --check-only

# Boot the project for a few frames and quit; catches load-time errors.
godot --headless --path . --quit-after 5

# Rebuild the import cache on a fresh checkout (starts the editor, then quits).
godot --headless --path . --import
```

All three flags appear in the official command line reference (4.x stable).
`--import` writes into `.godot/`; do it in a scratch clone in CI.

## Rung 2: a zero-dependency check scene

Create `tests/check.tscn` with a root Node and a script that runs assertions,
prints failures, and calls `get_tree().quit(1)` on any failure (else `quit(0)`).
Run it headless with `godot --headless --path . res://tests/check.tscn`.
Good for pure rules (inventory, damage math) that need no addon.

## Rung 3: gdUnit4 or GUT

| Need | Pick |
| --- | --- |
| Scene runner, input simulation, mocks, C# support | gdUnit4 |
| Plain GDScript unit tests, small footprint | GUT |

gdUnit4 headless (from its CI docs):

```bash
godot --headless --path . -s -d --remote-debug tcp://127.0.0.1:0 \
  res://addons/gdUnit4/bin/GdUnitCmdTool.gd -a res://test
```

GUT headless (from its command line docs):

```bash
godot --headless -d -s --path "$PWD" addons/gut/gut_cmdln.gd -gdir=res://test/unit -gexit
```

GUT returns 0 when all tests pass and 1 when any fail; pending tests do not
change the result. Check gdUnit4's exit-code table for your version before
gating CI on it.

## Headless limits

Headless mode renders nothing: viewport textures are empty, `frame_post_draw`
never fires, shader output and on-screen notifiers cannot be asserted. Keep
render-dependent tests in a separate job with a display, or skip them when
`DisplayServer.get_name() == "headless"`.

## Pitfalls

- Tests that depend on frame timing: use the scene runner's frame helpers, not
  `OS.delay_msec`.
- Orphan nodes: free what the test creates; enable the orphan report.
- Shared `.tres` resources mutated by one test leak into the next; duplicate.
- A green run that executed zero tests is not a pass: assert a minimum count.
