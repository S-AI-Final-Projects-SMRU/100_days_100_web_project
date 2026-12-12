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
const PROJECT_DIR = path.join(ROOT_DIR, 'public', 'Stydy-Sync');
const WORK_DIR = path.join(ROOT_DIR, 'work', 'R60-T009');

const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
const MOBILE_VIEWPORT = { width: 390, height: 844 };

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

async function readToolVersions() {
  const pkgRaw = await fs.readFile(path.join(ROOT_DIR, 'package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw);
  return {
    node: process.version,
    playwright: pkg.devDependencies?.playwright ?? 'unknown',
    serve: pkg.devDependencies?.serve ?? 'unknown',
  };
}

async function setupOfflineRoutes(context, baseUrl, externalStubs) {
  await context.route('**/*', (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith(baseUrl) || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
      return route.continue();
    }
    externalStubs.push(reqUrl);
    return route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: '' });
  });
}

async function verifyViewport({ browser, baseUrl, viewport, reducedMotion, screenshotPath }) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    reducedMotion,
    locale: 'en-US',
    timezoneId: 'UTC',
  });

  const externalStubs = [];
  const pageErrors = [];
  const consoleErrors = [];
  const failedLocalRequests = [];

  try {
    await setupOfflineRoutes(context, baseUrl, externalStubs);
    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('requestfailed', (req) => {
      if (req.url().startsWith(baseUrl)) failedLocalRequests.push(req.url());
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#p4');

    const motionAndLayout = await page.evaluate(() => {
      const p1 = document.getElementById('p1');
      const p2 = document.getElementById('p2');
      const p3 = document.getElementById('p3');
      const p4 = document.getElementById('p4');
      return {
        prefersReducedMotionMatch: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        htmlScrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
        s1TransitionDuration: getComputedStyle(document.querySelector('.s1')).transitionDuration,
        i1TransitionDuration: getComputedStyle(document.querySelector('.i1')).transitionDuration,
        cardTransitionDuration: getComputedStyle(document.querySelector('.card')).transitionDuration,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        anchors: {
          p1Text: p1.textContent?.trim(),
          p2Text: p2.textContent?.trim(),
          p3Text: p3.textContent?.trim(),
          p4Text: p4.textContent?.trim(),
          p1Box: p1.getBoundingClientRect().toJSON(),
          p2Box: p2.getBoundingClientRect().toJSON(),
          p3Box: p3.getBoundingClientRect().toJSON(),
          p4Box: p4.getBoundingClientRect().toJSON(),
        },
        cardsCount: document.querySelectorAll('.cards .card').length,
        cardsColumns: getComputedStyle(document.querySelector('.cards')).gridTemplateColumns.split(' ').length,
      };
    });

    // Assert static layout & anchors
    assert.equal(motionAndLayout.anchors.p1Text, 'Very proud to introduce');
    assert.equal(motionAndLayout.anchors.p2Text, 'Seamless Learning for Brighter Futures');
    assert.ok(motionAndLayout.anchors.p3Text.includes('platform offers'));
    assert.equal(motionAndLayout.anchors.p4Text, 'Start Now');
    for (const key of ['p1Box', 'p2Box', 'p3Box', 'p4Box']) {
      assert.ok(motionAndLayout.anchors[key].width > 0 && motionAndLayout.anchors[key].height > 0);
    }
    assert.equal(motionAndLayout.cardsCount, 6);
    assert.ok(
      motionAndLayout.scrollWidth <= motionAndLayout.clientWidth,
      `Horizontal overflow at ${viewport.width}x${viewport.height}: ${motionAndLayout.scrollWidth} > ${motionAndLayout.clientWidth}`,
    );

    if (reducedMotion === 'reduce') {
      assert.equal(motionAndLayout.prefersReducedMotionMatch, true);
      assert.equal(motionAndLayout.htmlScrollBehavior, 'auto');
      assert.equal(motionAndLayout.s1TransitionDuration, '0s');
      assert.equal(motionAndLayout.i1TransitionDuration, '0s');
      assert.equal(motionAndLayout.cardTransitionDuration, '0s');

      await page.hover('.s1');
      const s1TransformOnHover = await page.locator('.s1').evaluate((el) => getComputedStyle(el).transform);
      assert.equal(s1TransformOnHover, 'none', 'Hover transform must stay disabled under reduced motion');
    } else {
      assert.equal(motionAndLayout.prefersReducedMotionMatch, false);
      assert.equal(motionAndLayout.htmlScrollBehavior, 'smooth');
      assert.equal(motionAndLayout.s1TransitionDuration, '0.25s');
      assert.equal(motionAndLayout.i1TransitionDuration, '0.5s');
    }

    // Keyboard focus traversal: verify visible :focus-visible rings on #p4, #p5, and #name
    const focusStates = {};
    for (let step = 0; step < 25; step += 1) {
      await page.keyboard.press('Tab');
      const active = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return null;
        const st = getComputedStyle(el);
        const rect = el.getBoundingClientRect().toJSON();
        return {
          id: el.id || null,
          tag: el.tagName,
          outlineStyle: st.outlineStyle,
          outlineWidth: st.outlineWidth,
          outlineColor: st.outlineColor,
          outlineOffset: st.outlineOffset,
          rect,
        };
      });
      if (active?.id === 'p4' || active?.id === 'p5' || active?.id === 'name') {
        focusStates[active.id] = active;
      }
      if (focusStates.p4 && focusStates.p5 && focusStates.name) break;
    }

    for (const targetId of ['p4', 'p5', 'name']) {
      assert.ok(focusStates[targetId], `Keyboard Tab failed to reach #${targetId} at ${viewport.width}px`);
      assert.equal(focusStates[targetId].outlineStyle, 'solid', `#${targetId} must show solid focus outline`);
      assert.ok(
        Number.parseFloat(focusStates[targetId].outlineWidth) >= 3,
        `#${targetId} focus outlineWidth >= 3px expected, got ${focusStates[targetId].outlineWidth}`,
      );
      assert.ok(focusStates[targetId].rect.width > 0 && focusStates[targetId].rect.height > 0);
    }
    assert.equal(focusStates.p4.outlineColor, 'rgb(255, 255, 255)');

    // Focus #p4 specifically from top of page before screenshot so all hero anchors and focus ring are visible
    if (screenshotPath) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.locator('#p4').focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await page.screenshot({ path: screenshotPath });
    }

    // Verify form control usability under reduced motion
    await page.fill('#name', 'invalid-email');
    const invalidOk = await page.locator('#name').evaluate((el) => el.checkValidity());
    assert.equal(invalidOk, false);
    await page.fill('#name', 'student@example.com');
    const validOk = await page.locator('#name').evaluate((el) => el.checkValidity());
    assert.equal(validOk, true);

    assert.deepEqual(failedLocalRequests, [], 'Local static asset failed to load');
    assert.deepEqual(pageErrors, [], 'Unexpected page errors detected');
    assert.deepEqual(consoleErrors, [], 'Unexpected console errors detected');

    return {
      viewport,
      reducedMotion,
      motionAndLayout,
      focusStates,
      externalStubsCount: externalStubs.length,
      pageErrorsCount: pageErrors.length,
      consoleErrorsCount: consoleErrors.length,
    };
  } finally {
    await context.close();
  }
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

    const defaultMotionDesktop = await verifyViewport({
      browser,
      baseUrl,
      viewport: DESKTOP_VIEWPORT,
      reducedMotion: 'no-preference',
    });

    const reducedMotionDesktop = await verifyViewport({
      browser,
      baseUrl,
      viewport: DESKTOP_VIEWPORT,
      reducedMotion: 'reduce',
      screenshotPath: path.join(WORK_DIR, 'desktop-reduced-focus.png'),
    });

    const reducedMotionMobile = await verifyViewport({
      browser,
      baseUrl,
      viewport: MOBILE_VIEWPORT,
      reducedMotion: 'reduce',
      screenshotPath: path.join(WORK_DIR, 'mobile-reduced-focus.png'),
    });

    const toolVersions = {
      ...(await readToolVersions()),
      chromium: browser.version(),
    };

    const results = {
      check: 'R60-T009',
      targetPage: 'public/Stydy-Sync/index.html',
      anchors: ['#p1', '#p2', '#p3', '#p4'],
      status: 'PASS',
      ranAt: new Date().toISOString(),
      toolVersions,
      expected: {
        reducedMotionScrollBehavior: 'auto',
        reducedMotionTransitionDuration: '0s',
        focusVisibleOutlineStyle: 'solid',
        minFocusOutlineWidthPx: 3,
        desktopCardsColumns: 3,
        mobileCardsColumns: 1,
        pageErrors: 0,
        consoleErrors: 0,
      },
      actual: {
        defaultMotionDesktop,
        reducedMotionDesktop,
        reducedMotionMobile,
      },
    };

    await fs.writeFile(path.join(WORK_DIR, 'results.json'), JSON.stringify(results, null, 2));

    console.log(
      JSON.stringify(
        {
          check: results.check,
          status: results.status,
          defaultScrollBehavior: defaultMotionDesktop.motionAndLayout.htmlScrollBehavior,
          defaultS1Transition: defaultMotionDesktop.motionAndLayout.s1TransitionDuration,
          reducedScrollBehavior: reducedMotionDesktop.motionAndLayout.htmlScrollBehavior,
          reducedS1Transition: reducedMotionDesktop.motionAndLayout.s1TransitionDuration,
          desktopP4Outline: `${reducedMotionDesktop.focusStates.p4.outlineWidth} ${reducedMotionDesktop.focusStates.p4.outlineStyle} ${reducedMotionDesktop.focusStates.p4.outlineColor}`,
          desktopNameOutline: `${reducedMotionDesktop.focusStates.name.outlineWidth} ${reducedMotionDesktop.focusStates.name.outlineStyle}`,
          mobileP4Outline: `${reducedMotionMobile.focusStates.p4.outlineWidth} ${reducedMotionMobile.focusStates.p4.outlineStyle} ${reducedMotionMobile.focusStates.p4.outlineColor}`,
          mobileNameOutline: `${reducedMotionMobile.focusStates.name.outlineWidth} ${reducedMotionMobile.focusStates.name.outlineStyle}`,
          desktopCardsColumns: reducedMotionDesktop.motionAndLayout.cardsColumns,
          mobileCardsColumns: reducedMotionMobile.motionAndLayout.cardsColumns,
          pageErrors: 0,
          toolVersions,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error('R60-T009 check failed:', err);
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
