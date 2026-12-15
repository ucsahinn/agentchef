# Security and Testing

## Server Actions

```ts
"use server";
export async function deletePost(id: string) {
  const user = await requireUser();          // authenticate
  await assertCanDelete(user, id);           // authorize
  await db.post.delete({ where: { id } });
}
```

Treat inputs as hostile and validate them (a schema library). Never trust
hidden form fields for ids or roles.

## Environment variables

| Prefix | Where it ends up |
| --- | --- |
| none (Next) | server only |
| `NEXT_PUBLIC_` | inlined into the client bundle at build time |
| `VITE_` | exposed to client code in Vite |

Anything with a public prefix is visible to every visitor. Secrets never get
one. Rotate a secret that was ever prefixed.

## HTML injection

Prefer rendering text. If `dangerouslySetInnerHTML` is unavoidable, sanitize
with a maintained sanitizer on the server or at write time and keep a test
with hostile input.

## Server component state

Module-level `let` variables in server code persist across requests and users.
Keep per-request data in function scope or request-scoped APIs.

## Testing

- Queries in priority order: `getByRole`, `getByLabelText`, `getByText`,
  then test ids as a last resort.
- Use `userEvent` setup per test; await async UI with `findBy*`.
- One `QueryClient` per test with retries disabled so failures surface.
- Mock the network with MSW and fail on unexpected requests:
  - MSW 2.x: `server.listen({ onUnhandledRequest: "error" })`
  - MSW 3.x renamed the option to `onUnhandledFrame`; check the installed
    major before copying.
- Reset handlers and clear the query cache after each test.
- Do not test implementation details (state values, internal hooks).
