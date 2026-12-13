# 🛡️ CyberPulse-AI (PhishGuard AI Terminal)

A client-side educational URL phishing-risk analyzer presented in a Matrix-inspired terminal interface, built with HTML5, CSS3, Canvas, and Vanilla JavaScript.

---

## ✨ Features

- **Matrix Background (`#matrix-canvas`)**: Full-viewport `<canvas>` animation (`initMatrix()`), throttled automatically when `prefers-reduced-motion: reduce` is enabled.
- **Terminal Boot Sequence (`#bootLog`)**: Populates startup diagnostics (`bootSequence()`) on page load.
- **Rule-Based URL Heuristic Scanner (`#scanPanel` & `#scanForm`)**: Evaluates suspicious keywords, `@` authority tricks, unencrypted `http://` usage, excessive subdomains, hyphenated brand patterns, and raw IP hosts (`analyzeUrl()`).
- **Live Terminal Log & Result Cards**: Streams scan progress into `#liveLog` and renders verdict (`SAFE SIGNAL` / `SUSPICIOUS ACTIVITY` / `THREAT DETECTED`), threat score (`0–100`), confidence percentage, and explanation bullets.

---

## 📁 Project Structure

```text
CyberPulse-AI/
├── index.html
├── style.css
├── script.js
└── README.md
```

---

## 🚀 Local Setup & Verification (`R60-T010`)

- **Entry point:** [index.html](index.html) (`public/CyberPulse-AI/index.html`)
- **Source anchors:** `#matrix-canvas`, `#bootLog`, `#scanPanel`, `#scanForm`

Serve the project locally from the repository root:

```bash
./node_modules/.bin/serve public/CyberPulse-AI -l tcp://127.0.0.1:4173 --no-clipboard --no-port-switching -L
```

Run the Playwright behavioral & temporary-mutation regression check from the repository root:

```bash
node tests/course/r60-t010.mjs
```

The test verifies initial state (`#matrix-canvas`, `#bootLog`, `#scanPanel`, `#scanForm`), safe (`https://example.com` -> `SAFE SIGNAL`, score `0`) and threat (`http://secure-bank-login.com` -> `THREAT DETECTED`, score `70`) scans on the real page, and confirms that an in-memory temporary fixture with `#scanForm`'s `submit` listener removed fails the exact same behavioral assertions while leaving the application source untouched.

---

## 📄 Disclaimer

Educational heuristic tool only — not a production malware or phishing detector. Part of the **100 Days 100 Web Projects** collection.
