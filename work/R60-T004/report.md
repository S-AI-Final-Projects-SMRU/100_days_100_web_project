# R60-T004 Verification Report

## Scope & Inputs
- **Target Page:** `public/TodoList-React-TS-Tailwind/index.html`
- **Source Anchor:** `#root` (`src/main.tsx` mounting `<App />` in `<StrictMode>`)
- **Automated Regression Command:** `node tests/course/r60-t004.mjs`
- **Documented Dev Server:** `public/TodoList-React-TS-Tailwind/node_modules/.bin/vite --host 127.0.0.1 --port <port> --strictPort`
- **Native Feature Stubbed:** `window.print` (triggered by the `Export` button in `Header.tsx`)

## Tool Versions
- **Node.js:** `v26.14.0`
- **npm:** `11.21.3`
- **Playwright:** `1.65.2` (pinned in root `package.json` and locked in `package-lock.json`)
- **Chromium:** `159.0.8154.6` (Playwright `chromium_headless_shell-1255`)
- **Vite:** `6.0.5` (`public/TodoList-React-TS-Tailwind/package.json`)

## Expected vs Actual Results

| Check | Expected | Baseline (Before Edits) | After Edits |
| --- | --- | --- | --- |
| `#root` StrictMode initialization & reload | Single `<header>`, `.Todolist`, input, and filter; recurring task resets once on mount; reload does not duplicate DOM nodes | **PASS** — `rootChildren: 1`, `headers: 1`, `todolists: 1`, `pageErrors: []` | **PASS** — `rootChildren: 1`, `headers: 1`, `todolists: 1`, `todoCards: 4` after reload |
| Repeated / rapid task addition | Adding two items rapidly in one tick stores both items with unique IDs and renders both cards | **FAIL** — `addItem()` used stale `items` closure and `tl + Date.now()` IDs; rapid double-add dropped the first item (`storedCount: 1` in probe, `2 !== 3` in `r60-t004.mjs`, exit `1`) | **PASS** — functional `setItems((prev) => ...)` + `createTodoId()` (`crypto.randomUUID()` with counter fallback) stores both items (`storedCount: 2` in probe, `3` with seed in test, unique IDs) |
| Double interactions (Dark mode, Export stub, tags, filter) | Dark mode toggles cleanly twice; stubbed `window.print` called twice; duplicate tag ignored; no new intervals or window/doc listeners leaked | **PASS** for theme/export/tags when paced across frames | **PASS** — `printCalls: 2`, `tags: ['personal', 'work', 'study']`, `activeIntervals` & listener counts unchanged between interaction rounds |
| TypeScript & ESLint checks | `npm --prefix public/TodoList-React-TS-Tailwind run lint` and `tsc -b` exit `0` | **PASS** | **PASS** (after final edits) |

## Files Recorded
- `work/R60-T004/baseline.json` — Raw baseline probe output before edits (`afterRapidAdd.storedCount: 1`).
- `work/R60-T004/after.json` — Post-fix probe output (`afterRapidAdd.storedCount: 2`, `uniqueIds: 2`, `pageErrors: []`).
- `work/R60-T004/after-root.png` — Post-fix screenshot of `#root` showing both rapidly added items rendered.
