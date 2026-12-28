---
name: motion-foundations
description: "Motion tokens, springs, stagger, reduced motion, and hydration guards for web UI. Use when adding or reviewing interface animation. (TR: arayüz animasyonu, geçiş, hareket)"
---

# Motion Foundations

Invoke as `/agentchef:motion-foundations` (Claude Code) or
`$agentchef:motion-foundations` (Codex).

## Rules

1. Define tokens once: durations, easings, spring presets. No magic numbers
   in components.
2. Motion explains change (enter, exit, reorder); do not animate for
   decoration on every element.
3. Honor `prefers-reduced-motion`: replace movement with fades or nothing.
4. Animate transform and opacity; avoid animating layout properties.
5. Stagger list items by 0.05 to 0.10 s and cap total time.
6. Server rendering: do not read `window` during render; start animation
   after mount to avoid hydration mismatch.
7. Test with CPU throttling; keep interaction feedback under about 100 ms.

Tokens and snippets: [motion-tokens.md](references/motion-tokens.md).
Library APIs differ by version: verify before use.
