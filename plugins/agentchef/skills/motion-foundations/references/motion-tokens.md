# Motion Tokens

```ts
export const motion = {
  duration: { fast: 0.15, base: 0.25, slow: 0.4 },
  ease: { out: [0.16, 1, 0.3, 1], inOut: [0.65, 0, 0.35, 1] },
  spring: {
    snappy: { type: "spring", stiffness: 500, damping: 35 },
    gentle: { type: "spring", stiffness: 200, damping: 25 },
  },
  stagger: 0.06,
} as const;
```

Values are starting points; tune by feel and keep them in one file.

## Reduced motion

```css
@media (prefers-reduced-motion: reduce) {
  * { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
}
```

In JavaScript use `matchMedia("(prefers-reduced-motion: reduce)")` and pass
the result into your animation config.

## SSR guard

```tsx
const [mounted, setMounted] = useState(false);
useEffect(() => setMounted(true), []);
```

Render the static state first; enable animated variants when `mounted`.

## Review checklist

Tokens used, reduced motion tested, no layout thrash, stagger capped, exit
animations do not block navigation.
