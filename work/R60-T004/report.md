# R60-T004 Verification Report

## Scope & Inputs
- **Target Page:** `public/TodoList-React-TS-Tailwind/index.html`
- **Source Anchor:** `#root` (`src/main.tsx` mounting `<App />` in `<StrictMode>`)
- **Automated Regression Command:** `node tests/course/r60-t004.mjs`
- **Server Invocation Used by Test:** `public/TodoList-React-TS-Tailwind/node_modules/.bin/vite --host 127.0.0.1 --port <freePort> --strictPort` with `cwd: public/TodoList-React-TS-Tailwind` (invokes the project's local `vite` binary from `npm run dev` bound to a free localhost port)
- **Native Feature Stubbed:** `window.print` (triggered by the `Export` button in `Header.tsx`)

## Tool Versions
- **Node.js:** `v26.14.0`
- **npm:** `11.21.3`
- **Playwright:** `1.65.2` (pinned in root `package.json` and locked in `package-lock.json`)
- **Chromium:** `159.0.8154.6`
- **Vite:** `6.0.5` (`public/TodoList-React-TS-Tailwind/package.json`)

## Expected vs Actual Results

| Check | Expected | Baseline (Before `Todolist.tsx` Fix) | After Fix (`Todolist.tsx` + Enhanced `r60-t004.mjs`) |
| --- | --- | --- | --- |
| `#root` StrictMode initialization & reload | Single `<header>`, `.Todolist`, input, and filter; recurring task resets once on mount; reload does not duplicate DOM nodes | **PASS** — `rootChildren: 1`, `headers: 1`, `todolists: 1`, `pageErrors: []` (`baseline.json`) | **PASS** — `rootChildren: 1`, `headers: 1`, `todolists: 1`, `todoCards: 4` after reload (`r60-t004.mjs`) |
| Repeated / rapid task addition | Adding two items rapidly in one tick stores both items with unique IDs and renders both cards | **FAIL** — `baseline.json`: `storedCount: 1`, `titles: ["Rapid Task B"]`, `ids: ["tl1797091210539"]`, `domCards: 1`; `baseline-check.txt`: `AssertionError ... 2 !== 3`, `EXIT_CODE=1` | **PASS** — `after.json`: `storedCount: 2`, `titles: ["Rapid Task A", "Rapid Task B"]`, `ids: ["tl-67984429-9fa9-4221-b006-115a5c6bcc54", "tl-f6ea30bd-d2aa-418e-b16e-9800a923cfd6"]`, `uniqueIds: 2`; `after-check.txt`: `EXIT_CODE=0` |
| Double interactions & timer/listener stability | Dark mode toggles cleanly twice; stubbed `window.print` called twice; duplicate tag ignored; no new `setInterval`, pending `setTimeout`, or `window`/`document`/connected-element listeners leaked | **PASS** for theme/export/tags (`printCalls: 2`, `tagsAfterDup: ["personal", "work", "study"]` in `baseline.json`) | **PASS** — `activeIntervals`, `activeTimeouts`, and `activeWinListeners` / `activeDocListeners` / connected `activeElemListeners` unchanged between interaction rounds (`after-check.txt`) |
| TypeScript & ESLint checks | `npm --prefix public/TodoList-React-TS-Tailwind run lint` and `./public/TodoList-React-TS-Tailwind/node_modules/.bin/tsc -b public/TodoList-React-TS-Tailwind` exit `0` | **PASS** | **PASS** (after final edits) |

## Files Recorded in `work/R60-T004/`
- `work/R60-T004/baseline.json` — Pre-fix baseline probe against `Main`'s unmodified `Todolist.tsx` (`storedCount: 1`, `ids: ["tl1797091210539"]`, `domCards: 1`).
- `work/R60-T004/baseline-check.log` — Real failing output of `node tests/course/r60-t004.mjs` against `Main`'s unmodified `Todolist.tsx` (`2 !== 3`, `EXIT_CODE=1`).
- `work/R60-T004/after.json` — Post-fix probe output (`storedCount: 2`, UUID IDs, `uniqueIds: 2`, `pageErrors: []`).
- `work/R60-T004/after-check.log` — Passing output of `node tests/course/r60-t004.mjs` after the final edits (`EXIT_CODE=0`).
- `work/R60-T004/after-root.png` — Post-fix screenshot of `#root` showing both rapidly added items rendered.
