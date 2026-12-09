import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PROJECT_DIR = path.join(ROOT_DIR, 'public', 'dropdown_navbar');
const WORK_DIR = path.join(ROOT_DIR, 'work', 'R60-T006');

const DESKTOP_VIEWPORT = { width: 1280, height: 720 };
const MOBILE_VIEWPORT = { width: 390, height: 844 };

// 1x1 dark slate PNG for offline local image fixture in feature-present mode
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Minimal local Tailwind-equivalent shim so feature-present path does not rely on live CDN
const LOCAL_TAILWIND_CSS = `
  *, ::before, ::after { box-sizing: border-box; }
  body { margin: 0; background: #020617; color: #e2e8f0; min-height: 100vh; }
  button { background: transparent; border: 0; color: inherit; font: inherit; cursor: pointer; }
  a { color: inherit; text-decoration: none; }
  .hidden { display: none; }
  .invisible { visibility: hidden; }
  .opacity-0 { opacity: 0; }
  .pointer-events-none { pointer-events: none; }
  .fixed { position: fixed; }
  .relative { position: relative; }
  .absolute { position: absolute; }
  .top-0 { top: 0; }
  .top-full { top: 100%; }
  .left-0 { left: 0; }
  .right-0 { right: 0; }
  .left-6 { left: 1.5rem; }
  .top-6 { top: 1.5rem; }
  .z-50 { z-index: 50; }
  .w-full { width: 100%; }
  .w-56 { width: 14rem; }
  .w-52 { width: 13rem; }
  .h-20 { height: 5rem; }
  .h-10 { height: 2.5rem; }
  .w-10 { width: 2.5rem; }
  .h-8 { height: 2rem; }
  .w-8 { width: 2rem; }
  .h-6 { height: 1.5rem; }
  .w-6 { width: 1.5rem; }
  .h-4 { height: 1rem; }
  .w-4 { width: 1rem; }
  .max-w-7xl { max-width: 80rem; }
  .max-w-4xl { max-width: 56rem; }
  .mx-auto { margin-left: auto; margin-right: auto; }
  .flex { display: flex; }
  .grid { display: grid; }
  .block { display: block; }
  .items-center { align-items: center; }
  .justify-between { justify-content: space-between; }
  .justify-center { justify-content: center; }
  .flex-col { flex-direction: column; }
  .gap-1 { gap: 0.25rem; }
  .gap-2 { gap: 0.5rem; }
  .gap-4 { gap: 1rem; }
  .gap-5 { gap: 1.25rem; }
  .gap-6 { gap: 1.5rem; }
  .px-2 { padding-left: 0.5rem; padding-right: 0.5rem; }
  .px-3 { padding-left: 0.75rem; padding-right: 0.75rem; }
  .px-4 { padding-left: 1rem; padding-right: 1rem; }
  .px-5 { padding-left: 1.25rem; padding-right: 1.25rem; }
  .py-2 { padding-top: 0.5rem; padding-bottom: 0.5rem; }
  .py-2\\.5 { padding-top: 0.625rem; padding-bottom: 0.625rem; }
  .py-3 { padding-top: 0.75rem; padding-bottom: 0.75rem; }
  .p-2 { padding: 0.5rem; }
  .p-6 { padding: 1.5rem; }
  .p-8 { padding: 2rem; }
  .pt-2 { padding-top: 0.5rem; }
  .pt-20 { padding-top: 5rem; }
  .mb-6 { margin-bottom: 1.5rem; }
  .rounded-lg { border-radius: 0.5rem; }
  .rounded-xl { border-radius: 0.75rem; }
  .rounded-2xl { border-radius: 1rem; }
  .rounded-3xl { border-radius: 1.5rem; }
  .rounded-full { border-radius: 9999px; }
  .text-white { color: #ffffff; }
  .text-slate-300 { color: #cbd5e1; }
  .text-amber-200 { color: #fde68a; }
  .border { border-width: 1px; border-style: solid; }
  .aspect-\\[4\\/3\\] { aspect-ratio: 4 / 3; }
  .object-cover { object-fit: cover; }
  @media (min-width: 768px) {
    .md\\:block { display: block; }
    .md\\:hidden { display: none; }
  }
  @media (min-width: 1024px) {
    .lg\\:grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
`;

const LOCAL_TAILWIND_SHIM_JS = `
  window.tailwind = { config: {} };
  (function injectLocalTailwindUtilities() {
    const style = document.createElement('style');
    style.id = 'local-tailwind-shim';
    style.textContent = ${JSON.stringify(LOCAL_TAILWIND_CSS)};
    document.head.appendChild(style);
  })();
`;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, serverProc, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    if (serverProc.exitCode !== null) {
      throw new Error(`Local server exited early with code ${serverProc.exitCode}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) {
        await res.text();
        return;
      }
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError?.message || lastError}`);
}

async function stopServer(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  proc.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (proc.exitCode === null && proc.signalCode === null) {
        proc.kill('SIGKILL');
      }
      resolve();
    }, 3000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function runPath({ browser, baseUrl, mode, screenshotPath }) {
  const isFeaturePresent = mode === 'feature-present';
  const context = await browser.newContext({
    viewport: DESKTOP_VIEWPORT,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
  });

  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];

  try {
    if (!isFeaturePresent) {
      // Feature-absent path: stub CSS.supports to report backdrop-filter unsupported
      await context.addInitScript(() => {
        const originalSupports = window.CSS && typeof window.CSS.supports === 'function'
          ? window.CSS.supports.bind(window.CSS)
          : () => false;

        window.CSS = window.CSS || {};
        window.CSS.supports = (prop, value) => {
          const text = `${String(prop)} ${value !== undefined ? String(value) : ''}`.toLowerCase();
          if (text.includes('backdrop-filter')) {
            return false;
          }
          return originalSupports(prop, value);
        };
      });
    }

    await context.route('**/*', (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith(baseUrl) || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
        return route.continue();
      }

      if (isFeaturePresent) {
        if (reqUrl.startsWith('https://cdn.tailwindcss.com')) {
          return route.fulfill({
            status: 200,
            contentType: 'application/javascript; charset=utf-8',
            body: LOCAL_TAILWIND_SHIM_JS,
          });
        }
        if (reqUrl.startsWith('https://fonts.googleapis.com')) {
          return route.fulfill({
            status: 200,
            contentType: 'text/css; charset=utf-8',
            body: '',
          });
        }
        if (reqUrl.startsWith('https://images.unsplash.com')) {
          return route.fulfill({
            status: 200,
            contentType: 'image/png',
            body: Buffer.from(TINY_PNG_BASE64, 'base64'),
          });
        }
      }

      return route.abort();
    });

    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('requestfailed', (req) => {
      failedRequests.push(req.url());
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#navbar');
    await page.waitForTimeout(150);

    const initial = await page.evaluate(() => {
      const htmlClasses = [...document.documentElement.classList];
      const navbar = document.getElementById('navbar');
      const groceryBtn = document.getElementById('grocery');
      const groceryDd = document.getElementById('grocery-dd');
      const mobileBtn = document.getElementById('mobile');
      const mobileDd = document.getElementById('mobile-dd');
      const notice = document.getElementById('feature-fallback-notice');
      const images = [...document.querySelectorAll('#grocery-product-grid img')].map((img) => ({
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        fallbackApplied: img.dataset.fallbackApplied === 'true',
      }));

      const navStyle = getComputedStyle(navbar);
      return {
        htmlClasses,
        duplicateIdCounts: {
          navbar: document.querySelectorAll('#navbar').length,
          grocery: document.querySelectorAll('#grocery').length,
          groceryDd: document.querySelectorAll('#grocery-dd').length,
          mobile: document.querySelectorAll('#mobile').length,
          appliances: document.querySelectorAll('#appliances').length,
        },
        navbar: {
          position: navStyle.position,
          height: navbar.getBoundingClientRect().height,
          backgroundColor: navStyle.backgroundColor,
          backdropFilter: navStyle.backdropFilter,
        },
        notice: {
          hiddenAttr: notice.hasAttribute('hidden'),
          display: getComputedStyle(notice).display,
          text: notice.textContent?.trim() ?? '',
        },
        groceryExpanded: groceryBtn.getAttribute('aria-expanded'),
        groceryDdDisplay: getComputedStyle(groceryDd).display,
        mobileExpanded: mobileBtn.getAttribute('aria-expanded'),
        mobileDdDisplay: getComputedStyle(mobileDd).display,
        images,
      };
    });

    // Click #grocery -> opens #grocery-dd
    await page.click('#grocery');
    const afterGrocery = await page.evaluate(() => {
      const groceryBtn = document.getElementById('grocery');
      const groceryDd = document.getElementById('grocery-dd');
      const mobileBtn = document.getElementById('mobile');
      const mobileDd = document.getElementById('mobile-dd');
      const rect = groceryDd.getBoundingClientRect();
      return {
        groceryExpanded: groceryBtn.getAttribute('aria-expanded'),
        groceryDdDisplay: getComputedStyle(groceryDd).display,
        groceryDdVisibility: getComputedStyle(groceryDd).visibility,
        groceryDdBox: { width: rect.width, height: rect.height },
        mobileExpanded: mobileBtn.getAttribute('aria-expanded'),
        mobileDdDisplay: getComputedStyle(mobileDd).display,
      };
    });

    // Click #mobile -> closes #grocery-dd and opens #mobile-dd
    await page.click('#mobile');
    const afterMobile = await page.evaluate(() => {
      const groceryBtn = document.getElementById('grocery');
      const groceryDd = document.getElementById('grocery-dd');
      const mobileBtn = document.getElementById('mobile');
      const mobileDd = document.getElementById('mobile-dd');
      const rect = mobileDd.getBoundingClientRect();
      return {
        groceryExpanded: groceryBtn.getAttribute('aria-expanded'),
        groceryDdDisplay: getComputedStyle(groceryDd).display,
        mobileExpanded: mobileBtn.getAttribute('aria-expanded'),
        mobileDdDisplay: getComputedStyle(mobileDd).display,
        mobileDdVisibility: getComputedStyle(mobileDd).visibility,
        mobileDdBox: { width: rect.width, height: rect.height },
      };
    });

    if (screenshotPath) {
      await page.screenshot({ path: screenshotPath });
    }

    // Outside click on main closes all dropdowns
    await page.click('main');
    const afterOutsideClick = await page.evaluate(() => ({
      groceryExpanded: document.getElementById('grocery').getAttribute('aria-expanded'),
      groceryDdDisplay: getComputedStyle(document.getElementById('grocery-dd')).display,
      mobileExpanded: document.getElementById('mobile').getAttribute('aria-expanded'),
      mobileDdDisplay: getComputedStyle(document.getElementById('mobile-dd')).display,
    }));

    // Verify mobile hamburger menu works on narrow viewport
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.click('#mobile-menu-toggle');
    await page.click('#mobile-grocery-btn');
    const mobileMenuState = await page.evaluate(() => ({
      menuToggleExpanded: document.getElementById('mobile-menu-toggle').getAttribute('aria-expanded'),
      menuDisplay: getComputedStyle(document.getElementById('mobile-menu-content')).display,
      mobileGroceryExpanded: document.getElementById('mobile-grocery-btn').getAttribute('aria-expanded'),
      mobileGroceryDdDisplay: getComputedStyle(document.getElementById('mobile-grocery-dd')).display,
    }));

    // Strict assertions shared by both modes
    assert.deepEqual(pageErrors, [], `${mode}: unexpected page errors`);
    for (const url of failedRequests) {
      assert.ok(!url.startsWith(baseUrl), `${mode}: local asset failed to load: ${url}`);
    }
    if (isFeaturePresent) {
      assert.deepEqual(consoleErrors, [], `${mode}: unexpected console errors`);
    } else {
      const unexpectedConsoleErrors = consoleErrors.filter(
        (text) => text !== 'Failed to load resource: net::ERR_FAILED',
      );
      assert.deepEqual(unexpectedConsoleErrors, [], `${mode}: unexpected JS console errors`);
    }

    assert.deepEqual(initial.duplicateIdCounts, {
      navbar: 1,
      grocery: 1,
      groceryDd: 1,
      mobile: 1,
      appliances: 1,
    });
    assert.equal(initial.navbar.position, 'fixed');
    assert.ok(initial.navbar.height > 0 && initial.navbar.height <= 100, `${mode}: navbar height=${initial.navbar.height}`);
    assert.equal(initial.groceryExpanded, 'false');
    assert.equal(initial.groceryDdDisplay, 'none');
    assert.equal(initial.mobileExpanded, 'false');
    assert.equal(initial.mobileDdDisplay, 'none');

    // Mode-specific feature-present vs feature-absent assertions
    if (isFeaturePresent) {
      assert.ok(!initial.htmlClasses.includes('no-tailwind-cdn'));
      assert.ok(!initial.htmlClasses.includes('no-backdrop-filter'));
      assert.equal(initial.notice.hiddenAttr, true);
      assert.equal(initial.notice.display, 'none');
      assert.equal(initial.notice.text, '');
      assert.equal(initial.navbar.backgroundColor, 'rgba(15, 23, 42, 0.8)');
      assert.ok(initial.navbar.backdropFilter.includes('blur(12px)'));
      assert.equal(initial.images.length, 3);
      for (const img of initial.images) {
        assert.equal(img.complete, true);
        assert.ok(img.naturalWidth > 0);
        assert.equal(img.fallbackApplied, false);
      }
    } else {
      assert.ok(initial.htmlClasses.includes('no-tailwind-cdn'));
      assert.ok(initial.htmlClasses.includes('no-backdrop-filter'));
      assert.equal(initial.notice.hiddenAttr, false);
      assert.notEqual(initial.notice.display, 'none');
      assert.match(initial.notice.text, /Fallback mode active:/);
      assert.match(initial.notice.text, /Tailwind CDN unavailable/);
      assert.match(initial.notice.text, /backdrop-filter unsupported/);
      assert.equal(initial.navbar.backgroundColor, 'rgb(15, 23, 42)');
      assert.equal(initial.navbar.backdropFilter, 'none');
      assert.equal(initial.images.length, 3);
      for (const img of initial.images) {
        assert.equal(img.complete, true);
        assert.ok(img.naturalWidth > 0);
        assert.equal(img.fallbackApplied, true);
      }
    }

    // Supported dropdown interactions must succeed in BOTH paths
    assert.equal(afterGrocery.groceryExpanded, 'true');
    assert.equal(afterGrocery.groceryDdDisplay, 'block');
    assert.equal(afterGrocery.groceryDdVisibility, 'visible');
    assert.ok(afterGrocery.groceryDdBox.width > 0 && afterGrocery.groceryDdBox.height > 0);
    assert.equal(afterGrocery.mobileExpanded, 'false');
    assert.equal(afterGrocery.mobileDdDisplay, 'none');

    assert.equal(afterMobile.groceryExpanded, 'false');
    assert.equal(afterMobile.groceryDdDisplay, 'none');
    assert.equal(afterMobile.mobileExpanded, 'true');
    assert.equal(afterMobile.mobileDdDisplay, 'block');
    assert.equal(afterMobile.mobileDdVisibility, 'visible');
    assert.ok(afterMobile.mobileDdBox.width > 0 && afterMobile.mobileDdBox.height > 0);

    assert.equal(afterOutsideClick.groceryExpanded, 'false');
    assert.equal(afterOutsideClick.groceryDdDisplay, 'none');
    assert.equal(afterOutsideClick.mobileExpanded, 'false');
    assert.equal(afterOutsideClick.mobileDdDisplay, 'none');

    assert.equal(mobileMenuState.menuToggleExpanded, 'true');
    assert.notEqual(mobileMenuState.menuDisplay, 'none');
    assert.equal(mobileMenuState.mobileGroceryExpanded, 'true');
    assert.notEqual(mobileMenuState.mobileGroceryDdDisplay, 'none');

    return {
      mode,
      pageErrors,
      unexpectedFailedLocalRequests: failedRequests.filter((u) => u.startsWith(baseUrl)),
      abortedExternalRequestsCount: failedRequests.filter((u) => !u.startsWith(baseUrl)).length,
      initial,
      afterGrocery,
      afterMobile,
      afterOutsideClick,
      mobileMenuState,
    };
  } finally {
    await context.close();
  }
}

async function readToolVersions() {
  const pkgRaw = await fs.readFile(path.join(ROOT_DIR, 'package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw);
  return {
    node: process.version,
    playwright: pkg.devDependencies?.playwright ?? 'unknown',
    serve: pkg.devDependencies?.serve ?? 'unknown',
  };
}

async function main() {
  await fs.mkdir(WORK_DIR, { recursive: true });
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}/`;
  const serveBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'serve');

  const serverProc = spawn(
    serveBin,
    [PROJECT_DIR, '-l', `tcp://127.0.0.1:${port}`, '--no-clipboard', '--no-port-switching', '-L'],
    { cwd: ROOT_DIR, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let serverLogs = '';
  serverProc.stdout.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });
  serverProc.stderr.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });

  let browser;
  try {
    await waitForServer(baseUrl, serverProc);
    browser = await chromium.launch({ headless: true });

    const presentResult = await runPath({
      browser,
      baseUrl,
      mode: 'feature-present',
      screenshotPath: path.join(WORK_DIR, 'feature-present.png'),
    });

    const absentResult = await runPath({
      browser,
      baseUrl,
      mode: 'feature-absent',
      screenshotPath: path.join(WORK_DIR, 'feature-absent.png'),
    });

    const toolVersions = {
      ...(await readToolVersions()),
      chromium: browser.version(),
    };

    const summary = {
      check: 'R60-T006',
      targetPage: 'public/dropdown_navbar/index.html',
      anchors: ['#navbar', '#grocery', '#grocery-dd', '#mobile'],
      status: 'PASS',
      ranAt: new Date().toISOString(),
      toolVersions,
      expected: {
        featurePresent: {
          noticeHidden: true,
          navbarGlassBg: 'rgba(15, 23, 42, 0.8)',
          dropdownToggleWorks: true,
          pageErrors: 0,
        },
        featureAbsent: {
          noticeVisible: true,
          navbarSolidFallbackBg: 'rgb(15, 23, 42)',
          backdropFilter: 'none',
          dropdownToggleWorks: true,
          imageFallbackApplied: true,
          pageErrors: 0,
        },
      },
      actual: {
        featurePresent: presentResult,
        featureAbsent: absentResult,
      },
    };

    await fs.writeFile(path.join(WORK_DIR, 'results.json'), JSON.stringify(summary, null, 2));

    console.log(
      JSON.stringify(
        {
          check: summary.check,
          status: summary.status,
          featurePresent: {
            navbarHeight: presentResult.initial.navbar.height,
            navbarBg: presentResult.initial.navbar.backgroundColor,
            backdropFilter: presentResult.initial.navbar.backdropFilter,
            noticeDisplay: presentResult.initial.notice.display,
            pageErrors: presentResult.pageErrors.length,
          },
          featureAbsent: {
            navbarHeight: absentResult.initial.navbar.height,
            navbarBg: absentResult.initial.navbar.backgroundColor,
            backdropFilter: absentResult.initial.navbar.backdropFilter,
            noticeText: absentResult.initial.notice.text,
            abortedExternalRequestsCount: absentResult.abortedExternalRequestsCount,
            pageErrors: absentResult.pageErrors.length,
          },
          toolVersions,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error('R60-T006 check failed:', err);
    if (serverLogs.trim()) {
      console.error('Local server output:\n', serverLogs.trim());
    }
    process.exitCode = 1;
  } finally {
    if (browser) {
      await browser.close();
    }
    await stopServer(serverProc);
  }
}

main();
