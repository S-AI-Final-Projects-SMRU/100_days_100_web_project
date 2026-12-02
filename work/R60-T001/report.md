# R60-T001 Verification Report

## Scope & Inputs
- **Target Page:** `public/ecommerce-website/index.html`
- **Source Anchors:** `#app`, `#main-nav`, `#global-search`, `#theme-toggle`
- **Automated Regression Command:** `node tests/course/r60-t001.mjs`
- **Local Server:** `node_modules/.bin/serve public/ecommerce-website` on an ephemeral `127.0.0.1` port (`--no-clipboard --no-port-switching -L`)

## Tool Versions
- **Node.js:** `v26.14.0`
- **npm:** `11.21.3`
- **Playwright:** `1.65.2` (pinned in `package.json`)
- **Chromium:** `159.0.8154.6` (Playwright `chromium_headless_shell-1255`)

## Expected vs Actual Results

| Check | Expected | Baseline (Before Edits) | After Edits |
| --- | --- | --- | --- |
| `#main-nav` Tab traversal | Reaches logo, 4 nav links, `#global-search`, `#theme-toggle`, Wishlist, Cart without positive `tabindex` | **FAIL** — `.logo` (`<div>`) skipped by `Tab`; `r60-t001.mjs` exited with code `1` | **PASS** — all 9 `#main-nav` controls reached in DOM order; zero positive `tabindex` |
| Visible focus indicator | Every focused control displays a visible outline or shadow on `:focus-visible` | **FAIL** — `style.css` set `outline: none;` on all `input, button, select, textarea`; `#theme-toggle`, Wishlist, Cart, and hero buttons had `outlineStyle: "none"`, `boxShadow: "none"` | **PASS** — `:focus-visible` rule renders `solid` outline on all links, inputs, and buttons (see `focus-theme-toggle.png`) |
| `#theme-toggle` keyboard activation | `Enter` / `Space` toggles `theme-dark` / `theme-light`, icon, `localStorage`, and body background | **PASS** functionally (`rgb(248, 250, 252)` -> `rgb(2, 6, 23)`), but focus was invisible | **PASS** with visible focus and `aria-pressed` synchronization |
| `#global-search` keyboard input | Typing filters `#main-shop-grid` and activates `#view-shop` (`display: block`) | **PASS** (`Watch` filtered to 2 products, `#view-shop` active), but lacked `aria-label` and `outline` | **PASS** with `aria-label`, visible focus, and backspace/clear restoring all 30 products |
| Hero & category keyboard controls | `View Trending` and `.category-card` controls reachable and functional without page errors | **FAIL** — `View Trending` threw `ReferenceError: scrollToFeatured is not defined`; `.category-card` was `<div>` (`tabIndex: -1`) calling undefined `filterByCategory` | **PASS** — `.category-card` converted to `<button type="button">`, `scrollToFeatured()` and `filterByCategory()` implemented, zero `pageerror`s |

## Files Recorded
- `work/R60-T001/baseline.json` — Raw baseline failure & DOM/computed-style probe output before edits.
- `work/R60-T001/after.json` — Post-fix Tab stop & computed-style verification output (`chromiumVersion: 159.0.8154.6`, `pageErrors: []`).
- `work/R60-T001/focus-theme-toggle.png` — Review screenshot showing visible focus on `#theme-toggle`.
