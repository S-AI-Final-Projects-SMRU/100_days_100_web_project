# Glassmorphism UI Generator

A lightweight, real-time visual editor for generating CSS Glassmorphism (frosted glass) UI components. Built with HTML5, CSS3, and Vanilla JavaScript.

## 🚀 Features

- **Live Preview:** See changes to your frosted glass card in real-time over a vibrant, dynamic background.
- **Interactive Controls:** - Adjust background blur (`backdrop-filter`)
  - Tweak opacity and transparency
  - Select background colors (HEX to RGBA conversion)
  - Control shadow depths
- **Instant Code Export:** Automatically generates the exact CSS required. Includes cross-browser support (`-webkit-backdrop-filter`) and a 1-click "Copy to Clipboard" button.
- **Responsive Design:** Optimized layout for both desktop and mobile screens utilizing modern CSS Custom Properties.

## 🛠️ Tech Stack

- **HTML5:** Semantic structure.
- **CSS3:** Heavy utilization of CSS Variables (`:root`), Flexbox, and minimal card-based layout principles.
- **Vanilla JavaScript:** Zero dependencies. Handles DOM manipulation, HEX to RGB conversion, and Clipboard API interactions.

## 📥 Entry Point & Local Setup

- **Page entry point:** [index.html](index.html) (`public/Glassmorphism-Generator/index.html`, loading `style.css` and `script.js`).
- **Source anchors:**
  - `#preview-card`: Live frosted-glass card inside `.preview-section` styled via CSS custom properties (`--glass-r`, `--glass-g`, `--glass-b`, `--glass-a`, `--glass-blur`, `--glass-shadow`).
  - `#theme-toggle`: Circular header button (`🌙` / `☀️`) that toggles `body.dark` theme tokens (`--surface`, `--surface-variant`, `--on-surface`, `--border`).
  - `#blur` & `#blur-val`: Range slider (`0`–`40`, initial `10`) and readout (`10px`) controlling `--glass-blur` and the `backdrop-filter` output in `#css-output`.

Serve the project locally from the repository root:

```bash
./node_modules/.bin/serve public/Glassmorphism-Generator -l tcp://127.0.0.1:4173 --no-clipboard --no-port-switching -L
```

Then open `http://127.0.0.1:4173/` in a browser, or run the automated Playwright walkthrough:

```bash
node tests/course/r60-t007.mjs
```

## 🧪 Walkthrough Interaction & Layout Observation

1. **Initial state (`1280×720` desktop):** `.container` renders side-by-side (`flex-direction: row`), `#blur` starts at `10`, `#blur-val` displays `10px`, `#preview-card` renders `rgba(255, 255, 255, 0.2)` with `backdrop-filter: blur(10px)`, `#theme-toggle` displays `🌙`, and `#css-output` matches the initial defaults.
2. **Interaction walkthrough:** Set `#blur` to `24`, `#opacity` to `0.45`, `#color` to `#38bdf8`, `#shadow` to `0.5`, click `#theme-toggle`, and click `#copy-btn`.
   - **Expected results:** `#blur-val` updates to `24px`, `#preview-card` updates to `rgba(56, 189, 248, 0.45)` with `blur(24px)` and `0 8px 32px 0 rgba(0, 0, 0, 0.5)`, `#theme-toggle` switches to `☀️` with `body.dark` (`rgb(31, 41, 55)`), `#css-output` updates with those exact CSS lines, and `#copy-btn` changes to `Copied!` while writing `#css-output` to the clipboard.
3. **Responsive layout check (`390×844` mobile):** `.container` stacks vertically (`flex-direction: column`) with `.preview-section` above `.controls-section` and zero horizontal overflow.