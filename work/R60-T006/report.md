# R60-T006 Verification Report — Dropdown Navbar

## Target & Source Anchors
- **Page:** `public/dropdown_navbar/index.html`
- **Source anchors:**
  - `#navbar`: fixed top navigation bar (`glass` surface).
  - `#grocery`: Grocery dropdown toggle button (`aria-controls="grocery-dd"`).
  - `#grocery-dd`: Grocery dropdown panel.
  - `#mobile`: Mobiles dropdown toggle button (`aria-controls="mobile-dd"`).

## Baseline Behavior (Before Fix)
Recorded in `work/R60-T006/baseline.json` with external network blocked (`offline-abort`):
1. Uncaught page error: `ReferenceError: tailwind is not defined` because `tailwind.config = { ... }` ran even when `https://cdn.tailwindcss.com` failed to load.
2. Dropdown menus (`#grocery-dd`, `#mobile-dd`, etc.) stayed visible (`display: block`, `visibility: visible`) on initial load because `.hidden` came only from the external Tailwind CDN, expanding `#navbar` to `2339.47px` height.
3. `.glass` and `.glass-light` applied translucent backgrounds (`rgba(15, 23, 42, 0.8)`) unconditionally without `@supports` or a solid high-contrast fallback.
4. Duplicate HTML IDs existed on `#grocery`, `#mobile`, and `#appliances` (shared between navbar `<button>` elements and `<section>` blocks), plus an unclosed `<svg>` tag in the Back to Home link.

## Fixes Applied (`public/dropdown_navbar/index.html`)
1. Guarded `if (window.tailwind)` around `window.tailwind.config` so blocking/missing CDN never throws `ReferenceError`.
2. Added `@supports ((backdrop-filter: blur(12px)) or (-webkit-backdrop-filter: blur(12px)))` and `.no-backdrop-filter` fallback styles so `.glass` and `.glass-light` render opaque `#0f172a` / `#1e293b` surfaces (`backdrop-filter: none`) when `backdrop-filter` is unsupported.
3. Added `:where(.hidden), [hidden] { display: none; }` and `.no-tailwind-cdn` layout/dropdown rules so `#navbar` stays `fixed` (`82px` tall) and dropdown panels remain hidden until clicked offline.
4. Added `applyFeatureSupportFallbacks()` and `#feature-fallback-notice` (`role="status"`, `aria-live="polite"`) to announce explicit fallback mode text when Tailwind CDN or `backdrop-filter` is absent while keeping dropdown toggles functional.
5. Added `onerror` inline SVG fallback on product card `<img>` elements (`FALLBACK_CARD_IMAGE`), `aria-expanded`/`aria-controls` on dropdown triggers, unique `<section>` IDs (`#grocery-section`, `#mobile-section`, `#appliances-section`), and fixed the missing `<svg>` opening tag.

## Regression Test Results (`tests/course/r60-t006.mjs`)
Recorded in `work/R60-T006/results.json`:
- **Command:** `node tests/course/r60-t006.mjs` -> **PASS** (exit code `0`)
- **Tool versions:** Node `v26.14.0`, Playwright `1.65.2`, Chromium `159.0.8154.6`, `serve` `^14.2.6`
- **Feature-present path:**
  - `#navbar`: `height = 82px`, `backgroundColor = rgba(15, 23, 42, 0.8)`, `backdropFilter = blur(12px)`
  - `#feature-fallback-notice`: hidden (`display = none`)
  - `#grocery` / `#grocery-dd` / `#mobile` / `#mobile-dd` & mobile menu toggle all verified; `0` page errors, `0` console errors.
- **Feature-absent path (aborted CDN/fonts/images + `CSS.supports('backdrop-filter', ...)` stubbed to `false`):**
  - `#navbar`: `height = 82px`, `backgroundColor = rgb(15, 23, 42)`, `backdropFilter = none`
  - `#feature-fallback-notice`: visible with `"Fallback mode active: External Tailwind CDN unavailable (using built-in CSS fallback); CSS backdrop-filter unsupported (using solid high-contrast surfaces). Core dropdown navigation remains enabled."`
  - All dropdown toggles (`#grocery` -> `#grocery-dd`, `#mobile` -> `#mobile-dd`, outside click close, and mobile menu) continue working; product images fall back cleanly (`fallbackApplied: true`, `naturalWidth > 0`); `0` page errors.
- **Screenshots:** `work/R60-T006/feature-present.png`, `work/R60-T006/feature-absent.png`
