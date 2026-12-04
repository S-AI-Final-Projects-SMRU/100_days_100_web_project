# R60-T002 Verification Report

## Scope & Inputs
- **Target Page:** `public/hft-liquidity-sandbox/index.html`
- **Source Anchors:** `#lastPriceMetric`, `#spreadMetric`, `#depthMetric`, `#latencyMetric`
- **Viewports Tested:** `360×800` (mobile) and `1280×800` (desktop), plus live resize `1280×800 -> 360×800`
- **Automated Regression Command:** `node tests/course/r60-t002.mjs`
- **Local Server:** `node_modules/.bin/serve public/hft-liquidity-sandbox` on an ephemeral `127.0.0.1` port (`--no-clipboard --no-port-switching -L`)

## Tool Versions
- **Node.js:** `v26.14.0`
- **npm:** `11.21.3`
- **Playwright:** `1.65.2` (pinned in `package.json`)
- **Chromium:** `159.0.8154.6` (Playwright `chromium_headless_shell-1255`)

## Expected vs Actual Results

| Check | Expected | Baseline (Before Edits) | After Edits |
| --- | --- | --- | --- |
| Source integrity & anchors | Single `#lastPriceMetric`, `#spreadMetric`, `#depthMetric`, `#latencyMetric`, `#tradingCanvas`; zero `pageerror`s | **FAIL** — `index.html`, `styles.css`, and `app.js` each contained corrupted duplicate halves; `app.js` threw `SyntaxError: Unexpected token '}'` (`pageerror` x2); duplicate IDs (`count: 2`); `r60-t002.mjs` timed out waiting for live `#depthMetric` and exited `1` | **PASS** — single valid copy of HTML/CSS/JS; all anchor counts `1`; zero `pageerror`s; live simulation updates metrics, canvas click injects liquidity, `Space` executes sweep |
| `360×800` horizontal overflow | `documentElement.scrollWidth <= 360`; all controls within `0..360` | **FAIL** — `docScrollWidth: 812` (`> 360`); `.telemetry-panel` shifted off-screen (`left: -180`); `.viewport-area` overflowed right (`right: 452`) | **PASS** — `docScrollWidth: 360`; `.telemetry-panel` and `.viewport-area` fit `0..360`; `#tradingCanvas` is `328×298.17` |
| `360×800` clipping & content order | Metrics stacked above `.viewport-area` in order; vertical scroll allowed if `scrollHeight > 800` | **FAIL** — `body` had `overflow: hidden` with `scrollHeight: 853`, clipping vertical overflow and shifting `.instruction-pad` (`left: -155`, `bottom: 828.45`) | **PASS** — `body` uses `overflow-y: auto` (`scrollHeight: 935`); metrics appear top-to-bottom above `.viewport-area` without clipping |
| `1280×800` layout & clipping | Side-by-side layout (`290px` panel + canvas) fitting inside `1280×800` without clipping | **FAIL** — `docScrollHeight: 853` with `overflow: hidden`; `.instruction-pad` clipped at `bottom: 828.45` (`> 800`); duplicated `.terminal-container` squeezed `.viewport-area` to `350px` wide | **PASS** — `docScrollWidth: 1280`, `docScrollHeight: 800`; `.telemetry-panel` (`0..290`) left of `.viewport-area` (`290..1280`); `.instruction-pad` `bottom: 775`; `#tradingCanvas` `950×730` |

## Files Recorded
- `work/R60-T002/baseline.json` — Raw baseline probe measurements at `360×800` and `1280×800` before edits.
- `work/R60-T002/after.json` — Post-fix layout & telemetry measurements (`chromiumVersion: 159.0.8154.6`, `pageErrors: []`).
- `work/R60-T002/baseline-360x800.png`, `work/R60-T002/baseline-1280x800.png` — Baseline screenshots.
- `work/R60-T002/after-360x800.png`, `work/R60-T002/after-1280x800.png` — Post-fix screenshots.
