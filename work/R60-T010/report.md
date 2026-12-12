# R60-T010 Verification Report — CyberPulse-AI (`PhishGuard AI Terminal`)

## Target & Source Anchors
- **Entry point:** `public/CyberPulse-AI/index.html`
- **Linked assets:** `public/CyberPulse-AI/style.css`, `public/CyberPulse-AI/script.js`
- **Source anchors:**
  - `#matrix-canvas`: Fixed background `<canvas>` running `initMatrix()` draw ticks.
  - `#bootLog`: Terminal startup log populated by `bootSequence()` (`4` status lines).
  - `#scanPanel`: Main terminal workspace holding `#scanForm`, `#liveLog`, `#resultGrid`, and `#emptyState`.
  - `#scanForm`: Interactive URL analysis form wired to `form.addEventListener('submit', ...)` -> `runScan()` -> `analyzeUrl()` -> `renderResult()`.

## Baseline Behavior
Recorded in `work/R60-T010/baseline.json`:
- Unmodified `public/CyberPulse-AI/index.html`, `style.css`, and `script.js` work cleanly with `0` page errors and `0` console errors.
- `https://example.com` -> `SAFE SIGNAL` (`score: 0`, `confidence: 95%`, `1` reason, `#resultGrid.hidden: false`, `#emptyState.hidden: true`).
- `http://secure-bank-login.com` -> `THREAT DETECTED` (`score: 70`, `confidence: 71%`, `3` reasons, `#scoreFill.style.width: 70%`, color `rgb(255, 84, 112)`).
- Application source files (`index.html`, `style.css`, `script.js`) were left unmodified; `public/CyberPulse-AI/README.md` was updated to replace the mismatched upstream Expense Tracker text with accurate PhishGuard AI Terminal documentation and test instructions.

## Regression & Temporary Mutation Check (`tests/course/r60-t010.mjs`)
Recorded in `work/R60-T010/results.json`:
- **Command:** `node tests/course/r60-t010.mjs` -> **PASS** (exit code `0`)
- **Tool versions:** Node `v26.14.0`, Playwright `1.65.2`, Chromium `159.0.8154.6`, `serve` `^14.2.6`
- **Correct page pass:** All assertions on `#matrix-canvas`, `#bootLog`, `#scanPanel`, `#scanForm`, safe scan (`SAFE SIGNAL`, score `0`), threat scan (`THREAT DETECTED`, score `70`), `0` page errors, and `0` console errors passed.
- **Temporary in-memory fixture mutation (`context.route('**/script.js', ...)`):** Removed `form.addEventListener('submit', ...)` in memory only (zero disk edits). Running the exact same `assertExpectedBehavior()` function failed for the intended behavioral reason (`"mutated-fixture: safe scan must reveal #resultGrid\n\ntrue !== false\n"`), confirming the test catches broken `#scanForm` event wiring.
- **Screenshots:** `work/R60-T010/correct-threat-scan.png`, `work/R60-T010/mutated-broken-submit.png`.
