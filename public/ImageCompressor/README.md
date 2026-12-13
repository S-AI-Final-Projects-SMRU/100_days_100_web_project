# Shrink.io — Image Compressor

Client-side batch image compressor powered by HTML5, CSS Custom Properties, Web Workers, and `OffscreenCanvas`.

## Source Anchors & Entry Point
- **Page entry point:** [index.html](index.html) (`public/ImageCompressor/index.html`, loading `style.css` and `js/main.js`)
- **Anchors:**
  - `#globalStats` & `#totalSavedStat`: Header savings badge (`Saved: 0 MB`) hidden until uploaded images enter the queue, then updated dynamically via `textContent`.
  - `#themeToggleBtn` & `#themeIcon`: Theme toggle button in `.header-right` switching `data-theme` (`dark` / `light`), persisting to `localStorage`, and toggling `#themeIcon` between `ph ph-sun` and `ph ph-moon`.

## Text Rendering & Regression Verification (R60-T008)
All dynamic filenames and status messages inserted into toasts (`js/ui.js` -> `showToast`), queue items (`js/main.js` -> `renderQueue`), and the comparison modal (`#modalFilename`) are assigned with `textContent` so strings containing `<...>` render literally without creating injected DOM nodes or executing inline event handlers. The compression worker in `js/compressor.js` resolves relative to `import.meta.url` so it works from either the repository root or `public/ImageCompressor/`.

Run the local server from the repository root:

```bash
./node_modules/.bin/serve public/ImageCompressor -l tcp://127.0.0.1:4173 --no-clipboard --no-port-switching -L
```

Run the Playwright XSS-safety and theme/stats regression check:

```bash
node tests/course/r60-t008.mjs
```
