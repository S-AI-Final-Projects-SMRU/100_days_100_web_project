# R60-T008 Verification Report — Image Compressor (Shrink.io)

## Target & Source Anchors
- **Entry point:** `public/ImageCompressor/index.html`
- **Linked modules:** `public/ImageCompressor/style.css`, `js/main.js`, `js/ui.js`, `js/theme.js`, `js/compressor.js`, `js/worker.js`
- **Source anchors:**
  - `#globalStats`: Header statistics badge (`class="global-stats hidden"` initially, revealed once queue items are added).
  - `#totalSavedStat`: Text node displaying formatted total saved bytes via `totalSavedStat.textContent = formatBytes(totalSavedBytes)`.
  - `#themeToggleBtn`: Button toggling `data-theme` (`dark` / `light`) on `document.documentElement` and persisting to `localStorage` (`image-compressor-theme`).
  - `#themeIcon`: Icon inside `#themeToggleBtn` toggling between `ph ph-sun` (`dark`) and `ph ph-moon` (`light`).

## Baseline Findings (Before Fix)
Recorded in `work/R60-T008/baseline.json`:
1. **`showToast` (`public/ImageCompressor/js/ui.js` line 15):** Interpolated `${message}` directly into `toast.innerHTML`. Uploading `bad-<img src=x onerror="window.__xssCalls.push('toast')">.txt` injected a live `<img>` element into `#toastContainer`, executed `onerror`, and stripped the filename text.
2. **`renderQueue` (`public/ImageCompressor/js/main.js` line 283):** Interpolated `${item.file.name}` directly into `el.innerHTML`. Uploading `img-<img src=x onerror="window.__xssCalls.push('queue')">.png` injected `<img>` elements into `#queueList .item-name`, executed `onerror` twice (at queued and done states), and caused 404 console errors.
3. **`compressor.js` (`public/ImageCompressor/js/compressor.js` line 6):** Hardcoded `/public/ImageCompressor/js/worker.js`, which failed with 404 when serving `public/ImageCompressor` directly as web root.

## Fixes Applied
- **`public/ImageCompressor/js/ui.js`:** Rewrote `showToast` to construct `<i>` and `<span>` via `document.createElement` and assign `textSpan.textContent = String(message)`.
- **`public/ImageCompressor/js/main.js`:** Rewrote `renderQueue` DOM assembly to build nodes safely and assign `nameSpan.textContent = item.file.name` (alongside `textContent` for size and savings badges, and `thumbEl.alt = item.file.name`).
- **`public/ImageCompressor/js/compressor.js`:** Updated worker initialization to `new Worker(new URL('./worker.js', import.meta.url))` so both folder-root and repo-root serving work.
- **`public/ImageCompressor/README.md`:** Added concise documentation of source anchors, `textContent` contract, local serve command, and `node tests/course/r60-t008.mjs`.

## Regression Test Results (`tests/course/r60-t008.mjs`)
Recorded in `work/R60-T008/results.json`:
- **Command:** `node tests/course/r60-t008.mjs` -> **PASS** (exit code `0`)
- **Tool versions:** Node `v26.14.0`, Playwright `1.65.2`, Chromium `159.0.8154.6`, `serve` `^14.2.6`
- **Assertions verified:**
  - `#themeToggleBtn` / `#themeIcon` toggle (`dark` `ph ph-sun` -> `light` `ph ph-moon`, `localStorage` persisted, `body` background `rgb(15, 23, 42)` -> `rgb(241, 245, 249)`).
  - `#globalStats` starts `hidden` (`display: none`, `#totalSavedStat` = `"0 MB"`) and becomes visible alongside `#themeToggleBtn` after upload (`"0 Bytes"` for a 68-byte 1x1 PNG).
  - Toast XSS test string `bad-<img src=x onerror="window.__xssTriggered.push('toast')">.txt` renders literally as plain text (`span.childElementCount === 0`, `injectedImgsInToast === 0`, `window.__xssTriggered` = `[]`).
  - Queue & Modal XSS test string `pic-<img src=x onerror="window.__xssTriggered.push('queue')">.png` renders literally as plain text in both `#queueList .item-name` and `#modalFilename` (`childElementCount === 0`, `window.__xssTriggered` = `[]`).
  - `0` page errors, `0` console errors, `0` failed local requests.
- **Screenshots:** `work/R60-T008/initial-dark.png`, `work/R60-T008/light-theme-toast-safe.png`, `work/R60-T008/queue-modal-safe.png`.
