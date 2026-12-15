---
name: fastapi-patterns
description: FastAPI patterns for Pydantic v2 models, Annotated dependencies, auth status codes, async tests, and common pitfalls. Use when writing or reviewing FastAPI endpoints, auth, or tests, or upgrading older FastAPI code.
disable-model-invocation: true
---

# FastAPI Patterns

Invoke as `$fastapi-patterns` or `$agentchef:fastapi-patterns`. Confirm the
installed FastAPI and Pydantic versions first (`pip show fastapi pydantic`);
rules below target current FastAPI with Pydantic v2.

## Review order

1. Models: Pydantic v2 style (`model_config`, `field_validator`,
   `model_validate`). Pydantic v1 shims are removed in current FastAPI, so
   v1-style code needs migration.
2. Dependencies: `Annotated[T, Depends(fn)]` aliases, small and reusable;
   resources with cleanup use `yield` dependencies.
3. Auth: 401 means not authenticated (include `WWW-Authenticate`), 403 means
   authenticated but not allowed. Decide and test both.
4. Async: never call blocking clients (sync DB drivers, `requests`, file
   heavy work) inside `async def`; use async clients or plain `def`
   endpoints, which run in a threadpool.
5. CORS: `allow_origins=["*"]` cannot be combined with credentials; list
   exact origins.
6. Tests: `httpx.AsyncClient` with `ASGITransport`; wrap the app in a lifespan
   manager when startup or shutdown matters.
7. Errors: one exception handler shape; no stack traces or internals in
   responses.

Code patterns, version notes, and pitfalls:
[fastapi-reference.md](references/fastapi-reference.md).
