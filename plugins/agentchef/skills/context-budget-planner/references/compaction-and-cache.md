# Compaction and Cache Order

## Compaction at phase changes

Compact at a phase boundary (research done, plan agreed, implementation
done), not mid-edit.

| Phase change | Keep | Drop |
|---|---|---|
| Research to plan | decisions, source paths, open questions | raw search output, rejected options detail |
| Plan to implement | plan, file list, Done-when, exact commands | exploration dead ends |
| Implement to verify | changed files, commands run, failures | diffs already committed, full logs |

What survives compaction: CLAUDE.md and AGENTS.md re-read from disk, task
list, files on disk. What does not: instructions given only in chat, command
output, unwritten reasoning. Write needed state to a NOTES file first.

## Prompt cache order

Put the stable prefix first (system rules, tool lists, reference material)
and the changing part last (task, diffs, user turn). Reordering or editing
the prefix invalidates the cache. A cache key is not authority: a cache hit
never proves a permission or an approval.
