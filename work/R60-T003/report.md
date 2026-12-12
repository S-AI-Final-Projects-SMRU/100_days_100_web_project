# R60-T003 Verification Report

## Scope & Inputs
- **Target Page:** `public/Escape_Room/index.html`
- **Source Anchors:** `button` (`.b1` `START`, `.b2` `TERMINAL`, `.b3` `EXIT`, and 4 `.hotspot` buttons: `.tv`, `.document`, `.pc`, `.door`)
- **Failed-Asset Fixtures:**
  - `**/images/image.png` fulfilled with HTTP `404` (`Missing image fixture`)
  - `**/*fonts.googleapis.com/**` and `**/*fonts.gstatic.com/**` aborted (`failed`)
- **Automated Regression Command:** `node tests/course/r60-t003.mjs`
- **Local Server:** `node_modules/.bin/serve public/Escape_Room` on an ephemeral `127.0.0.1` port (`--no-clipboard --no-port-switching -L`)

## Tool Versions
- **Node.js:** `v26.14.0`
- **npm:** `11.21.3`
- **Playwright:** `1.65.2` (pinned in `package.json`)
- **Chromium:** `159.0.8154.6` (Playwright `chromium_headless_shell-1255`)

## Expected vs Actual Results

| Check | Expected | Baseline (Before Edits) | After Edits |
| --- | --- | --- | --- |
| Normal button flow & empty terminal input | `START` (`.b1`) starts timer & reveals `.document` + `TERMINAL` (`.b2`); `EXIT` (`.b3`) closes `.terminal`; empty terminal input returns `ACCESS DENIED`; `98770` unlocks `.pc` | **PASS** — normal flow passed when assets loaded | **PASS** — normal flow passes with `#asset-fallback-notice` hidden |
| Missing `images/image.png` background fallback | `body` retains a dark fallback `background-color` (not transparent/white); `#asset-fallback-notice` becomes visible with readable text | **FAIL** — `bodyBg: "rgba(0, 0, 0, 0)"` over white default canvas; `noticeExists: false`; `mainHasFallbackClass: false`; `r60-t003.mjs` exited `1` (`TimeoutError` waiting for `.main.asset-fallback`) | **PASS** — `bodyBg: "rgb(7, 16, 11)"`; `mainHasFallbackClass: true`; `noticeDisplay: "block"` (`"LAB VISUAL FEED OFFLINE — INTERACTIVE HOTSPOTS & TERMINAL REMAIN ACTIVE"`) |
| Missing Google Fonts & hotspot visibility | Buttons (`START`, `TERMINAL`, `EXIT`) and unlocked `.hotspot` buttons remain readable and visibly outlined without `pageerror`s | **PARTIAL** — buttons rendered with generic font fallbacks, but `.hotspot` lacked fallback visibility cue without room image | **PASS** — `.document` hotspot displays `1px dashed rgba(71, 231, 63, 0.65)`; `START`/`TERMINAL`/`EXIT` work with `pageErrors: []` |

## Files Recorded
- `work/R60-T003/baseline.json` — Raw baseline failed-asset probe output before edits.
- `work/R60-T003/after.json` — Post-fix failed-asset probe output (`chromiumVersion: 159.0.8154.6`, `pageErrors: []`).
- `work/R60-T003/baseline-failed-assets.png` — Baseline screenshot with missing `image.png` + blocked fonts.
- `work/R60-T003/after-failed-assets.png` — Post-fix screenshot showing dark fallback backdrop, visible fallback notice, and outlined hotspot.
