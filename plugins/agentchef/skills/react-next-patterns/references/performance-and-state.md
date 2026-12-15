# Performance and State

Source notes: Next.js docs (checked 2026-12-15 via Context7). Re-render and
bundle guidance is working practice; measure in the profiler and bundle
analyzer.

## Priority ladder

1. Waterfalls: start independent fetches together (`Promise.all`), move
   fetches to the server, avoid fetch-in-child-after-parent-renders chains.
2. Bundle: keep client components small and at the leaves, lazy-load heavy
   widgets, import from specific modules instead of barrel files.
3. Server work: cache stable reads; dedupe repeated reads in one request.
4. Re-renders: stable props, split components, then memoization with a
   measured win.

## State placement

| State kind | Home |
| --- | --- |
| Derived from props or other state | compute during render |
| Form input | uncontrolled or local state |
| URL-worthy (filters, tabs) | search params |
| Server data | server component or a data library |
| Cross-page UI | context or a small store |

Anti-pattern:

```tsx
useEffect(() => { fetch("/api/x").then(r => r.json()).then(setX); }, []);
```

Replace with a server component fetch or a query library (loading, error,
cache, cancellation handled).

## Effects

Effects synchronize with outside systems. If you set state inside an effect
only to transform other state, delete the effect and derive the value.
Clean up subscriptions and timers.

## Keys and lists

Stable ids as keys, never array indexes when items reorder.

## Proxy file (Next 16)

`proxy.ts` replaces `middleware.ts`; the codemod is
`npx @next/codemod@latest middleware-to-proxy .`. It runs on the Node.js
runtime and the `runtime` config is not allowed there. Use it for optimistic
checks (redirects, cookie presence), not as the only authorization layer; it
also runs on prefetches.
