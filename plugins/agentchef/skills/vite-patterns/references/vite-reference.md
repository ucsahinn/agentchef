# Vite Reference

Source notes: Vite docs (env and modes, build, features); checked 2026-12-15
via Context7. Verify against your Vite major.

## Safe env use in config

```ts
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");   // all vars, config time only
  return {
    server: { proxy: { "/api": env.API_TARGET ?? "http://localhost:3000" } },
    define: {
      // expose exactly one named, non-secret value
      __APP_REGION__: JSON.stringify(env.APP_REGION ?? "local"),
    },
  };
});
```

Never write `define: { "process.env": env }`. Client-visible variables are
`VITE_`-prefixed (default `envPrefix`) and are public.

## Preload error recovery

```ts
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  window.location.reload();
});
```

Guard against reload loops (for example a session flag).

## CI steps

```bash
npx tsc --noEmit
npx vite build
```

## Barrel-file smell

```ts
// avoid
import { Button } from "@/components";
// prefer
import { Button } from "@/components/button";
```

## Debug checklist

- Works in dev, breaks in build: check dynamic imports, `process.env` use,
  and CommonJS-only dependencies.
- Env undefined in client: missing prefix or not restarted after `.env`
  change.
- 404 on assets in subpath deploys: set `base`.
