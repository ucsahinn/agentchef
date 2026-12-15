# FastAPI Reference

Source notes: FastAPI docs (tutorial security `oauth2-jwt`, async tests,
how-to authentication error status code). Checked 2026-12-15 via Context7.

## Dependencies

```python
from typing import Annotated
from fastapi import Depends, FastAPI

async def get_session():
    async with SessionLocal() as session:
        yield session

SessionDep = Annotated[AsyncSession, Depends(get_session)]

app = FastAPI()

@app.get("/items/{item_id}")
async def read_item(item_id: int, session: SessionDep):
    ...
```

## Auth libraries

The current official tutorial uses PyJWT (`import jwt`, catching
`jwt.exceptions.InvalidTokenError`) and `pwdlib[argon2]`
(`PasswordHash.recommended()`) instead of python-jose and passlib. The docs
give no deprecation statement for the older pair here; their maintenance
status is "verify before use" against each project's repository and
advisories. Apply a dummy hash comparison when the user is not found, to
reduce timing differences.

```python
from fastapi import HTTPException, status

credentials_exception = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Could not validate credentials",
    headers={"WWW-Authenticate": "Bearer"},
)
```

HTTPBearer-style helpers can return 403 for a missing header in some
versions; override the not-authenticated error if you need 401, and cover it
with a test.

## Async tests

```python
import pytest
from httpx import ASGITransport, AsyncClient
from asgi_lifespan import LifespanManager

@pytest.mark.anyio
async def test_health():
    async with LifespanManager(app) as manager:
        transport = ASGITransport(app=manager.app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            r = await client.get("/health")
    assert r.status_code == 200
```

Skip `LifespanManager` when the app has no startup or shutdown work.
Override dependencies with `app.dependency_overrides` and clear them after.

## Pitfalls

- Returning ORM objects without a response model leaks columns; declare
  `response_model` or return typed models.
- Mutable defaults in models or dependencies.
- Background tasks that need the request's DB session after it is closed.
- Catch-all `except Exception` hiding validation errors.
- Wildcard CORS with cookies.
- Secrets in `Settings` defaults; read from the environment, never commit.

## Upgrading

Pydantic v1 compatibility was added then removed across FastAPI releases
(removed in 0.128.0 per release notes checked here); read the release notes
for your target version before bumping.
