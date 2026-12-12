# R60-T005 Verification Report — Password Generator Pro

## Target & Source Anchors
- **Page:** `public/password_generator_pro/index.html`
- **Linked assets:** `public/password_generator_pro/style.css`, `public/password_generator_pro/script.js`
- **Source anchors:**
  - `#themeToggle` (`button#themeToggle` in `.topbar`): header button (`☀️`) at top-right; no JS theme-switching handler is wired in `script.js` (Dark mode is listed in `README.md` under Future Enhancements), and clicking it produces zero errors or layout shifts.
  - `#uppercase`, `#lowercase`, `#numbers` (with `#symbols`): character-set checkboxes inside `.checks` (`#lowercase` checked by default) read by `generatePassword()` in `script.js`.

## Baseline Observation (Before Test Isolation)
Recorded in `work/R60-T005/baseline.json`:
1. Running unmodified `public/password_generator_pro/index.html` across two fresh browser contexts without stubs (`unstubbedContextA` vs `unstubbedContextB`) produced **two different random passwords** (`e7ZKTdx3HD1WbJ` vs `b2hBM1m0wOcs9y`) because `secureRandom(max)` uses `crypto.getRandomValues`.
2. Application behavior itself had **zero defects** for its teaching scope:
   - Unchecking all character boxes produces `"Select options!"`, `"Weak"`, and `0%` width without crashing.
   - Selecting `#uppercase`, `#lowercase`, `#numbers` at length `14` enforces at least one character from each selected set and displays `"Medium"` (`75%`, `orange`).
   - Adding `#symbols` produces `"Strong"` (`100%`, `limegreen`).
   - Clicking `[data-copy]` calls `navigator.clipboard.writeText(passwordBox.value)`.
   - Zero `pageerror` or `console.error` events occurred.
3. Because the target example behavior already worked cleanly, no defects were manufactured in `index.html`, `style.css`, or `script.js`.

## Regression Test & Deterministic Fixtures (`tests/course/r60-t005.mjs`)
- **Local server:** `./node_modules/.bin/serve public/password_generator_pro -l tcp://127.0.0.1:<port> --no-clipboard --no-port-switching -L`
- **External request isolation:** `context.route('**/*', ...)` permits only local server / `data:` / `blob:` requests and aborts any external/public network requests.
- **Randomness & clock fixtures:** `context.addInitScript(...)` replaces `crypto.getRandomValues` and `Math.random` with a seeded Mulberry32 PRNG (`0x12345678`), and fixes `Date.now()` to `1700000000000`.
- **Native permission/hardware stub:** `navigator.clipboard.writeText` and `navigator.clipboard.readText` are stubbed in memory so `[data-copy]` works deterministically without OS clipboard access or browser permission prompts.
- **Static rendering fixtures:** Viewport locked to `1280x720`, `deviceScaleFactor: 1`, `reducedMotion: 'reduce'`, `locale: 'en-US'`, `timezoneId: 'UTC'`, plus an injected CSS fixture locking `Arial, Helvetica, sans-serif` and disabling transitions.

## Results & Tool Versions
Recorded in `work/R60-T005/results.json`:
- **Command:** `node tests/course/r60-t005.mjs` -> **PASS** (exit code `0`)
- **Tool versions:** Node `v26.14.0`, Playwright `1.65.2`, Chromium `159.0.8154.6`, `serve` `^14.2.6`
- **Context A vs Context B:** Deep-equality check passed identically:
  - Medium password (`#uppercase`, `#lowercase`, `#numbers`, length `14`): `ub6P9lrqP35fqZ` (`Medium`, `75%`, `orange`)
  - Strong password (`+ #symbols`, length `14`): `l)Yf$Mfb7s40cd` (`Strong`, `100%`, `limegreen`)
  - Stubbed clipboard history: `["ub6P9lrqP35fqZ", "l)Yf$Mfb7s40cd"]`
  - External requests attempted: `0`; Page errors: `0`; Console errors: `0`
- **Screenshots:** `work/R60-T005/context-a.png`, `work/R60-T005/context-b.png`
