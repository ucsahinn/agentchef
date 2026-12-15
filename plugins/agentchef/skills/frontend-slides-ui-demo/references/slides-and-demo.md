# Slides and Demo Details

## Fit CSS

```css
.slide { min-height: 100dvh; display: grid; place-content: center; padding: clamp(1rem, 4vw, 3rem); }
.slide h1 { font-size: clamp(1.75rem, 5vw, 3.5rem); }
.slide p, .slide li { font-size: clamp(1rem, 2.2vw, 1.5rem); }
```

Overflow test: for each slide, `scrollHeight <= clientHeight` at 1280x720,
1920x1080, and a phone size.

## Demo pacing

| Step | Pause after |
| --- | --- |
| Page load | 1.0 s |
| Click | 0.6 s |
| Typing | 40 ms per key |
| Result appears | 1.5 s |
| Caption change | 2.0 s |

## Script skeleton

```ts
import { test } from "@playwright/test";
test("demo", async ({ page }) => {
  await page.goto("http://localhost:3000");
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByText("Done").waitFor();
});
```

Enable video in the Playwright config for the recording pass only, and check
the output format of your Playwright version.

## Checks

Rehearsal passes twice in a row, captions match actions, no secrets or private
paths visible in frames.
