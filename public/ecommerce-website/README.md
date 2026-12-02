# Luxe E-Commerce Website

A responsive, single-page e-commerce storefront built with HTML5, CSS3, and vanilla JavaScript featuring light/dark themes, product filtering, live search, wishlist/cart drawers, quick-view modals, and a simulated checkout flow.

## Run Locally

From the repository root, install dependencies once and start the local static server:

```bash
npm install
npx serve public/ecommerce-website -p 3000
```

Then open `http://localhost:3000` in your browser.

## Keyboard Accessibility & Regression Test (`R60-T001`)

All primary controls inside `#app` and `#main-nav` (brand logo link, navigation links, `#global-search`, `#theme-toggle`, wishlist/cart buttons, hero actions, and category cards) support sequential `Tab` traversal, `:focus-visible` outlines, and keyboard activation (`Enter` / `Space` / `Escape`).

To run the automated Playwright regression check (requires Node.js and Chromium installed via `npx playwright install chromium`):

```bash
node tests/course/r60-t001.mjs
```

The script starts a local `serve` instance on an ephemeral port, launches headless Chromium in a fresh browser context, asserts Tab order, visible focus styles, keyboard activation (`#theme-toggle`, `#main-nav` links, `#global-search`, hero/category controls, and cart `Escape` dismissal), rejects unexpected page errors, and cleans up the browser and server on exit.
