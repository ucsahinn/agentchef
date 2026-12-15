---
name: vite-patterns
description: Vite configuration and build pitfalls covering loadEnv exposure, env prefixes, type-checking, stale chunks after deploy, and barrel files. Use when writing or reviewing vite.config files, env handling, or Vite build and deploy problems.
disable-model-invocation: true
---

# Vite Patterns

Invoke as `$vite-patterns` or `$agentchef:vite-patterns`. Check the Vite major
in `package.json`; docs checked were for Vite 8.x (2026-12-15).

## Checks

1. Env exposure: `loadEnv(mode, root, '')` with an empty prefix loads ALL
   variables, including secrets, into the config-time object. Use it only
   inside `vite.config`, never forward the whole object into `define`.
   `envPrefix` must not be empty (Vite refuses). Expose one specific value
   with an explicit `define` entry, deliberately.
2. Type safety: Vite transpiles TypeScript without checking it. Run
   `tsc --noEmit` (or `vue-tsc`) in CI next to `vite build`.
3. Stale chunks after deploy: browsers holding old HTML request deleted
   hashed files. Handle the `vite:preloadError` event (prevent default and
   reload), serve HTML with `Cache-Control: no-cache`, and keep old assets
   for a grace period.
4. Barrel files: re-export index files defeat tree shaking and slow dev
   startup; import from the concrete module.
5. Server proxy and base: confirm `base`, `server.proxy`, and the deploy path
   agree; dev proxy settings do not exist in production.
6. Manifest: `build.manifest` is off by default; enable it only when a
   backend needs asset mapping.

Snippets: [vite-reference.md](references/vite-reference.md).
