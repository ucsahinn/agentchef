---
name: frontend-slides-ui-demo
description: "HTML slide decks that fit every screen and rehearsed Playwright product demos. Use when asked for a presentation page or recorded walkthrough. (TR: sunum, slayt, ürün tanıtım kaydı)"
---

# Frontend Slides and UI Demo

Invoke as `/agentchef:frontend-slides-ui-demo` (Claude Code) or
`$agentchef:frontend-slides-ui-demo` (Codex). Local files and local servers only;
publishing is the user's step.

## Slides

- Viewport fit gate: each slide fits one viewport without scroll (`100dvh`,
  `clamp()` type sizes). If content does not fit, split the slide; never
  shrink text below readable size.
- One idea per slide, real content from the user, no invented data.
- Keyboard navigation, visible focus, and reduced-motion respect.
- Check at several viewport sizes with a headless browser screenshot.

## UI demo recording

1. Discover: open the app, list the routes and states the demo needs.
2. Rehearse: run the script without recording; fix selectors and waits using
   role and text locators, never fixed sleeps.
3. Record: add a cursor overlay, captions, and pacing from the table in the
   reference; record only after a clean rehearsal.
4. Use test accounts and seeded data; never record real user data or secrets.

Details: [slides-and-demo.md](references/slides-and-demo.md).
