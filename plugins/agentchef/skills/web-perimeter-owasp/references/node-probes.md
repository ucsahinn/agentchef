# Node Probes

Requires Node 18+ (global `fetch`). Save as `.mjs`; no dependencies. Replace
the origin with the authorized target. Run with a short timeout.

## Shared helper

```js
const target = new URL(process.argv[2]);
const get = (path, headers = {}) =>
  fetch(new URL(path, target), {
    method: "GET",
    redirect: "manual",
    headers,
    signal: AbortSignal.timeout(8000),
  });
```

## Exposed repository metadata

```js
const r = await get("/.git/HEAD");
const body = (await r.text()).slice(0, 200);
console.log(r.status, /^ref: refs\//.test(body) ? "git-signature" : "no-signature");
```

## CORS reflection with credentials

```js
const origin = "https://probe.invalid";
const r = await get("/", { Origin: origin });
const acao = r.headers.get("access-control-allow-origin");
const acac = r.headers.get("access-control-allow-credentials");
console.log({ acao, acac, reflected: acao === origin, risky: acao === origin && acac === "true" });
```

## Controlled cache check (3 requests max)

```js
const key = `cb=${Date.now()}`;
const probe = await get(`/?${key}`, { "X-Forwarded-Host": "probe.invalid" });
const text = await probe.text();
const clean = await (await get(`/?${key}`)).text();
console.log({ reflected: text.includes("probe.invalid"), persisted: clean.includes("probe.invalid") });
```

Persisted reflection is a finding; reflection alone is not. Do not repeat.

## Headers

```js
const r = await get("/");
for (const h of ["strict-transport-security", "content-security-policy",
  "x-content-type-options", "referrer-policy", "permissions-policy"]) {
  console.log(h, r.headers.get(h) ?? "MISSING");
}
console.log("set-cookie", r.headers.getSetCookie?.() ?? []);
```

Check cookies for `Secure`, `HttpOnly`, and `SameSite`.

## Finding template

```
ID / title
Severity: critical|high|medium|low|info (state the impact reasoning)
Evidence: request line, status, relevant header or first 200 chars
Why it matters: ...
Fix: ...
Confidence: confirmed | likely | needs manual check
```

Rate by demonstrated impact, not by tool output. A missing header alone is
`low` or `info` unless it enables an exploit you showed.
