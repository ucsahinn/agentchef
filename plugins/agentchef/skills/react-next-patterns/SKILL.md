---
name: react-next-patterns
description: React and Next.js review pack covering performance priorities, state placement, testing setup, client-versus-server security, and Next 16 proxy naming. Use when writing or reviewing React or Next.js components, data fetching, or tests.
disable-model-invocation: true
---

# React and Next.js Patterns

Invoke as `$react-next-patterns` or `$agentchef:react-next-patterns`. Read
`package.json` for the React, Next, and test library versions before applying
version-specific advice.

## Review ladder

1. Performance, in this order: remove request waterfalls, shrink the client
   bundle (server components, dynamic import, avoid barrel imports), then
   server-side caching, then re-render fixes. Measure before memoizing.
2. State placement: derive instead of storing; keep state at the lowest
   shared owner; server state belongs to a data library or the server, not a
   `useEffect` plus `fetch` plus `setState` chain.
3. Security: a Server Action is a public endpoint, so authorize inside it.
   No mutable module-level state in server components (shared across
   requests). `dangerouslySetInnerHTML` only with sanitized input. Only
   deliberately public values use `NEXT_PUBLIC_` or `VITE_` prefixes.
4. Testing: query by role and label first, one QueryClient per test, mock the
   network at the boundary and fail on unhandled requests.
5. Next 16: the file formerly called `middleware.ts` is `proxy.ts`. Do not
   flag `proxy.ts` as misnamed; flag `middleware.ts` as deprecated.

Details and examples:

- [performance-and-state.md](references/performance-and-state.md)
- [security-and-testing.md](references/security-and-testing.md)
