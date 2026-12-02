import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SITE_DIR = path.join(REPO_ROOT, 'public', 'ecommerce-website');
const TARGET_PATH = '/';

/** Find an unused ephemeral TCP port on localhost. */
function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      const port = typeof address === 'object' && address ? address.port : null;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

/** Start the repository's documented `serve` static server and wait for HTTP 200 readiness. */
async function startLocalServer(port) {
  const serveBin = path.join(REPO_ROOT, 'node_modules', '.bin', 'serve');
  const child = spawn(
    serveBin,
    [SITE_DIR, '-l', `tcp://127.0.0.1:${port}`, '--no-clipboard', '--no-port-switching', '-L'],
    {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const url = `http://127.0.0.1:${port}${TARGET_PATH}`;
  const deadline = Date.now() + 15000;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Local server exited early (${child.exitCode}): ${stderr}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) {
        return { child, url };
      }
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  await stopLocalServer(child);
  throw new Error(`Timed out waiting for local server at ${url}. stderr: ${stderr}`);
}

/** Terminate the child server process cleanly on success or failure. */
async function stopLocalServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  const exited = await Promise.race([
    new Promise((resolve) => child.once('exit', () => resolve(true))),
    new Promise((resolve) => setTimeout(() => resolve(false), 2000)),
  ]);
  if (!exited && child.exitCode === null) {
    child.kill('SIGKILL');
  }
}

/** Inspect computed focus styles and assert the active element displays a visible focus indicator. */
async function assertActiveElementHasVisibleFocus(page, label) {
  const info = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) {
      return { tag: el ? el.tagName : null, hasFocus: false };
    }
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const outlineWidth = parseFloat(style.outlineWidth) || 0;
    const hasOutline =
      style.outlineStyle !== 'none' &&
      outlineWidth > 0 &&
      style.outlineColor !== 'rgba(0, 0, 0, 0)' &&
      style.outlineColor !== 'transparent';
    const hasBoxShadow = style.boxShadow !== 'none' && style.boxShadow.trim() !== '';
    return {
      tag: el.tagName,
      id: el.id || null,
      className: typeof el.className === 'string' ? el.className : '',
      ariaLabel: el.getAttribute('aria-label'),
      href: el.getAttribute('href'),
      matchesFocusVisible: el.matches(':focus-visible'),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
      boxShadow: style.boxShadow,
      hasVisibleIndicator: hasOutline || hasBoxShadow,
      width: rect.width,
      height: rect.height,
      hasFocus: true,
    };
  });

  assert.equal(info.hasFocus, true, `${label}: expected an interactive element to be focused`);
  assert.ok(info.width > 0 && info.height > 0, `${label}: focused element must have non-zero size`);
  assert.equal(
    info.matchesFocusVisible,
    true,
    `${label}: expected :focus-visible to match after keyboard Tab`
  );
  assert.equal(
    info.hasVisibleIndicator,
    true,
    `${label}: expected visible focus indicator (outline=${info.outlineStyle} ${info.outlineWidth} ${info.outlineColor}, boxShadow=${info.boxShadow})`
  );
  return info;
}

/** Press Tab until the active element matches `selector` (bounded to avoid infinite loops). */
async function tabUntilSelector(page, selector, maxTabs = 40) {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab');
    const matched = await page.evaluate((sel) => {
      const el = document.activeElement;
      return Boolean(el && el.matches(sel));
    }, selector);
    if (matched) return i + 1;
  }
  const current = await page.evaluate(() => {
    const el = document.activeElement;
    return el ? `${el.tagName}#${el.id}.${el.className}` : 'none';
  });
  throw new Error(`Did not reach "${selector}" within ${maxTabs} Tab presses (last focused: ${current})`);
}

async function run() {
  const port = await getFreePort();
  const { child: serverProcess, url } = await startLocalServer(port);
  let browser;
  let context;

  try {
    browser = await chromium.launch({ headless: true });
    context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    const pageErrors = [];
    const sameOriginConsoleErrors = [];
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore third-party CDN/image network errors when running offline
        const locUrl = msg.location()?.url || '';
        if (!locUrl || locUrl.startsWith(`http://127.0.0.1:${port}`)) {
          sameOriginConsoleErrors.push(text);
        }
      }
    });

    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('#app').waitFor({ state: 'visible' });
    await page.locator('#main-nav').waitFor({ state: 'visible' });

    // Wait for loading screen to hide so it never intercepts layout/focus checks
    await page.waitForFunction(() => {
      const loader = document.getElementById('loading-screen');
      return !loader || loader.classList.contains('hidden');
    }, null, { timeout: 5000 });

    // 1. Verify source anchors exist and contain expected hierarchy
    const anchors = await page.evaluate(() => {
      const app = document.getElementById('app');
      const mainNav = document.getElementById('main-nav');
      const search = document.getElementById('global-search');
      const themeToggle = document.getElementById('theme-toggle');
      const positiveTabindex = Array.from(document.querySelectorAll('[tabindex]'))
        .map((el) => ({ tag: el.tagName, id: el.id, tabindex: el.getAttribute('tabindex') }))
        .filter((item) => Number.parseInt(item.tabindex, 10) > 0);
      return {
        hasApp: Boolean(app),
        hasMainNavInApp: Boolean(app && mainNav && app.contains(mainNav)),
        hasSearchInNav: Boolean(mainNav && search && mainNav.contains(search)),
        hasThemeToggleInNav: Boolean(mainNav && themeToggle && mainNav.contains(themeToggle)),
        positiveTabindex,
      };
    });

    assert.equal(anchors.hasApp, true, '#app anchor must exist');
    assert.equal(anchors.hasMainNavInApp, true, '#main-nav must exist inside #app');
    assert.equal(anchors.hasSearchInNav, true, '#global-search must exist inside #main-nav');
    assert.equal(anchors.hasThemeToggleInNav, true, '#theme-toggle must exist inside #main-nav');
    assert.deepEqual(anchors.positiveTabindex, [], 'No positive tabindex values may exist');

    // 2. Verify Tab traversal through every interactive #main-nav control with visible focus
    const expectedNavStops = [
      { selector: '#main-nav .logo', label: 'Navbar Logo' },
      { selector: '#main-nav a.nav-link[href="#home"]', label: 'Nav Home link' },
      { selector: '#main-nav a.nav-link[href="#shop"]', label: 'Nav Shop link' },
      { selector: '#main-nav a.nav-link[href="#orders"]', label: 'Nav Orders link' },
      { selector: '#main-nav a.nav-link[href="#contact"]', label: 'Nav Contact link' },
      { selector: '#global-search', label: 'Global Search input' },
      { selector: '#theme-toggle', label: 'Theme Toggle button' },
      { selector: '#main-nav button[aria-label="Wishlist"]', label: 'Wishlist button' },
      { selector: '#main-nav button[aria-label="Cart"]', label: 'Cart button' },
    ];

    for (const stop of expectedNavStops) {
      await page.keyboard.press('Tab');
      const isMatch = await page.evaluate((sel) => {
        return Boolean(document.activeElement && document.activeElement.matches(sel));
      }, stop.selector);
      assert.equal(isMatch, true, `Expected next Tab stop to be ${stop.label} (${stop.selector})`);
      await assertActiveElementHasVisibleFocus(page, stop.label);
    }

    // 3. Test #theme-toggle keyboard activation (Enter -> dark, Space -> light) & computed layout
    await page.locator('#main-nav .logo').focus();
    await tabUntilSelector(page, '#theme-toggle');
    await assertActiveElementHasVisibleFocus(page, '#theme-toggle before toggle');

    const initialLightState = await page.evaluate(() => ({
      hasLight: document.body.classList.contains('theme-light'),
      hasDark: document.body.classList.contains('theme-dark'),
      bg: getComputedStyle(document.body).backgroundColor,
    }));
    assert.equal(initialLightState.hasLight, true, 'Initial body must have theme-light');
    assert.equal(initialLightState.hasDark, false, 'Initial body must not have theme-dark');

    await page.keyboard.press('Enter');
    await page.waitForFunction(
      (prevBg) =>
        document.body.classList.contains('theme-dark') &&
        getComputedStyle(document.body).backgroundColor !== prevBg,
      initialLightState.bg
    );

    const darkState = await page.evaluate(() => ({
      hasLight: document.body.classList.contains('theme-light'),
      hasDark: document.body.classList.contains('theme-dark'),
      iconHasSun: document.querySelector('#theme-toggle i')?.classList.contains('ph-sun') || false,
      storedTheme: localStorage.getItem('luxe_theme'),
      bg: getComputedStyle(document.body).backgroundColor,
    }));
    assert.equal(darkState.hasDark, true, 'Enter on #theme-toggle must enable theme-dark');
    assert.equal(darkState.hasLight, false, 'Enter on #theme-toggle must remove theme-light');
    assert.equal(darkState.iconHasSun, true, 'Theme icon must switch to ph-sun in dark mode');
    assert.equal(darkState.storedTheme, 'theme-dark', 'localStorage must persist theme-dark');
    assert.notEqual(darkState.bg, initialLightState.bg, 'Computed body backgroundColor must change');

    await page.keyboard.press('Space');
    await page.waitForFunction(
      (darkBg) =>
        document.body.classList.contains('theme-light') &&
        getComputedStyle(document.body).backgroundColor !== darkBg,
      darkState.bg
    );
    const restoredLight = await page.evaluate(() => ({
      hasLight: document.body.classList.contains('theme-light'),
      iconHasMoon: document.querySelector('#theme-toggle i')?.classList.contains('ph-moon') || false,
      storedTheme: localStorage.getItem('luxe_theme'),
    }));
    assert.equal(restoredLight.hasLight, true, 'Space on #theme-toggle must restore theme-light');
    assert.equal(restoredLight.iconHasMoon, true, 'Theme icon must restore ph-moon');
    assert.equal(restoredLight.storedTheme, 'theme-light', 'localStorage must persist theme-light');

    // 4. Test #main-nav link & logo keyboard activation
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('#main-nav a.nav-link[href="#home"]').focus();
    await tabUntilSelector(page, '#main-nav a.nav-link[href="#shop"]');
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () =>
        window.location.hash === '#shop' &&
        document.getElementById('view-shop')?.classList.contains('active')
    );

    const shopViewState = await page.evaluate(() => {
      const home = document.getElementById('view-home');
      const shop = document.getElementById('view-shop');
      return {
        homeDisplay: getComputedStyle(home).display,
        shopDisplay: getComputedStyle(shop).display,
        shopActive: shop.classList.contains('active'),
      };
    });
    assert.equal(shopViewState.shopActive, true, '#view-shop must become active on Enter');
    assert.equal(shopViewState.shopDisplay, 'block', '#view-shop computed display must be block');
    assert.equal(shopViewState.homeDisplay, 'none', '#view-home computed display must be none');

    // Return home via keyboard-accessible .logo control
    await page.locator('#main-nav .logo').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () =>
        window.location.hash === '#home' &&
        document.getElementById('view-home')?.classList.contains('active')
    );

    // 5. Test #global-search keyboard typing & filtering
    await page.locator('#main-nav a.nav-link[href="#contact"]').focus();
    await tabUntilSelector(page, '#global-search');
    await assertActiveElementHasVisibleFocus(page, '#global-search before typing');
    await page.keyboard.type('Watch');

    await page.waitForFunction(
      () =>
        window.location.hash === '#shop' &&
        document.getElementById('view-shop')?.classList.contains('active')
    );
    const searchResult = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#main-shop-grid .product-card'));
      return {
        inputValue: document.getElementById('global-search').value,
        cardCount: cards.length,
        titles: cards.map((c) => c.querySelector('.product-title')?.textContent?.trim() || ''),
      };
    });
    assert.equal(searchResult.inputValue, 'Watch');
    assert.ok(
      searchResult.cardCount > 0 && searchResult.cardCount < 30,
      `Expected filtered Watch results (<30), got ${searchResult.cardCount}`
    );
    assert.ok(
      searchResult.titles.every((t) => t.toLowerCase().includes('watch')),
      `All filtered products must match "Watch", got: ${searchResult.titles.join(', ')}`
    );

    // Clear search and return to home
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
    await page.keyboard.press('Backspace');
    const resetCount = await page.locator('#main-shop-grid .product-card').count();
    assert.equal(resetCount, 30, 'Clearing #global-search must restore all 30 products');

    await page.locator('#main-nav a.nav-link[href="#home"]').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () =>
        window.location.hash === '#home' &&
        document.getElementById('view-home')?.classList.contains('active')
    );

    // 6. Test Hero "View Trending" button and Category cards (keyboard reachable + no ReferenceError)
    await tabUntilSelector(page, '#view-home button[onclick="scrollToFeatured()"]');
    await assertActiveElementHasVisibleFocus(page, 'Hero View Trending button');
    await page.keyboard.press('Enter');

    await tabUntilSelector(page, '#view-home .category-card');
    await assertActiveElementHasVisibleFocus(page, 'First Category Card');
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () =>
        window.location.hash === '#shop' &&
        document.getElementById('view-shop')?.classList.contains('active')
    );
    const categoryResult = await page.evaluate(() => ({
      selectedCategory: document.getElementById('category-filter').value,
      cardCount: document.querySelectorAll('#main-shop-grid .product-card').length,
    }));
    assert.equal(categoryResult.selectedCategory, 'electronics');
    assert.ok(categoryResult.cardCount > 0 && categoryResult.cardCount < 30);

    // 7. Test Cart keyboard activation and Escape dismissal
    await page.locator('#main-nav button[aria-label="Wishlist"]').focus();
    await tabUntilSelector(page, '#main-nav button[aria-label="Cart"]');
    await page.keyboard.press('Enter');
    const cartOpen = await page.locator('#cart-sidebar').evaluate((el) => el.classList.contains('active'));
    assert.equal(cartOpen, true, 'Enter on Cart button must open #cart-sidebar');

    await page.keyboard.press('Escape');
    const cartClosed = await page.locator('#cart-sidebar').evaluate((el) => !el.classList.contains('active'));
    assert.equal(cartClosed, true, 'Escape key must close #cart-sidebar');

    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(
      sameOriginConsoleErrors,
      [],
      `Unexpected same-origin console errors: ${sameOriginConsoleErrors.join('; ')}`
    );

    console.log('PASS R60-T001: keyboard traversal, visible focus, and activation checks passed.');
  } finally {
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await stopLocalServer(serverProcess);
  }
}

run().catch((err) => {
  console.error('FAIL R60-T001:', err);
  process.exitCode = 1;
});
