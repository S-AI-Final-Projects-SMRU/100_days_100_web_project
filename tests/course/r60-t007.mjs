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
const PROJECT_DIR = path.join(ROOT_DIR, 'public', 'Glassmorphism-Generator');
const WORK_DIR = path.join(ROOT_DIR, 'work', 'R60-T007');

const DESKTOP_VIEWPORT = { width: 1280, height: 720 };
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
  let context;

  try {
    await waitForServer(baseUrl, serverProc);
    browser = await chromium.launch({ headless: true });

    context = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
      locale: 'en-US',
      timezoneId: 'UTC',
    });

    // Stub permission/hardware-backed Clipboard API locally and block any external network requests
    await context.addInitScript(() => {
      window.__copiedTexts = [];
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(text) {
            window.__copiedTexts.push(String(text));
          },
          async readText() {
            return window.__copiedTexts.at(-1) ?? '';
          },
        },
        configurable: true,
      });
    });

    const externalBlocked = [];
    await context.route('**/*', (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith(baseUrl) || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
        return route.continue();
      }
      externalBlocked.push(reqUrl);
      return route.abort();
    });

    const pageErrors = [];
    const consoleErrors = [];
    const localRequests = [];

    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith(baseUrl)) {
        localRequests.push(`/${url.slice(baseUrl.length)}`);
      }
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#preview-card');
    await page.waitForSelector('#theme-toggle');
    await page.waitForSelector('#blur');
    await page.waitForSelector('#blur-val');

    // Step 1: Verify initial rendered DOM, anchor values, and desktop layout
    const initial = await page.evaluate(() => {
      const rootStyle = getComputedStyle(document.documentElement);
      const bodyStyle = getComputedStyle(document.body);
      const container = document.querySelector('.container');
      const preview = document.querySelector('.preview-section');
      const controls = document.querySelector('.controls-section');
      const card = document.getElementById('preview-card');
      const themeToggle = document.getElementById('theme-toggle');
      const cardStyle = getComputedStyle(card);

      return {
        blurInput: document.getElementById('blur').value,
        blurVal: document.getElementById('blur-val').textContent?.trim(),
        opacityInput: document.getElementById('opacity').value,
        opacityVal: document.getElementById('opacity-val').textContent?.trim(),
        colorInput: document.getElementById('color').value,
        shadowInput: document.getElementById('shadow').value,
        shadowVal: document.getElementById('shadow-val').textContent?.trim(),
        cssOutput: document.getElementById('css-output').value,
        themeToggleText: themeToggle.textContent?.trim(),
        bodyDark: document.body.classList.contains('dark'),
        bodyBg: bodyStyle.backgroundColor,
        cssVars: {
          glassBlur: rootStyle.getPropertyValue('--glass-blur').trim(),
          glassAlpha: rootStyle.getPropertyValue('--glass-a').trim(),
          glassShadow: rootStyle.getPropertyValue('--glass-shadow').trim(),
        },
        cardStyle: {
          backgroundColor: cardStyle.backgroundColor,
          backdropFilter: cardStyle.backdropFilter,
          boxShadow: cardStyle.boxShadow,
        },
        layout: {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          containerFlexDirection: getComputedStyle(container).flexDirection,
          previewRect: preview.getBoundingClientRect().toJSON(),
          controlsRect: controls.getBoundingClientRect().toJSON(),
          cardRect: card.getBoundingClientRect().toJSON(),
          themeToggleRect: themeToggle.getBoundingClientRect().toJSON(),
        },
      };
    });

    const expectedInitialCss =
      'background: rgba(255, 255, 255, 0.2);\n' +
      'backdrop-filter: blur(10px);\n' +
      '-webkit-backdrop-filter: blur(10px);\n' +
      'border: 1px solid rgba(255, 255, 255, 0.3);\n' +
      'box-shadow: 0 8px 32px 0 rgba(0, 0, 0, 0.3);';

    assert.equal(initial.blurInput, '10');
    assert.equal(initial.blurVal, '10px');
    assert.equal(initial.opacityVal, '0.2');
    assert.equal(initial.shadowVal, '0.3');
    assert.equal(initial.colorInput, '#ffffff');
    assert.equal(initial.cssOutput, expectedInitialCss);
    assert.equal(initial.themeToggleText, '🌙');
    assert.equal(initial.bodyDark, false);
    assert.equal(initial.bodyBg, 'rgb(243, 244, 246)');
    assert.equal(initial.cardStyle.backgroundColor, 'rgba(255, 255, 255, 0.2)');
    assert.equal(initial.cardStyle.backdropFilter, 'blur(10px)');
    assert.equal(initial.layout.containerFlexDirection, 'row');
    assert.ok(initial.layout.previewRect.right <= initial.layout.controlsRect.left + 1);
    assert.ok(initial.layout.cardRect.width === 320);
    assert.ok(initial.layout.themeToggleRect.width === 42 && initial.layout.themeToggleRect.height === 42);
    assert.ok(initial.layout.scrollWidth <= initial.layout.clientWidth);

    await page.screenshot({ path: path.join(WORK_DIR, 'initial-desktop.png') });

    // Step 2: Execute documented walkthrough interactions
    // Adjust #blur=24, #opacity=0.45, #color=#38bdf8, #shadow=0.5, toggle #theme-toggle, click #copy-btn
    await page.locator('#blur').evaluate((el) => {
      el.value = '24';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.locator('#opacity').evaluate((el) => {
      el.value = '0.45';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.locator('#color').evaluate((el) => {
      el.value = '#38bdf8';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.locator('#shadow').evaluate((el) => {
      el.value = '0.5';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.click('#theme-toggle');
    await page.click('#copy-btn');

    // Allow CSS transitions (0.3s on #theme-toggle) and clipboard promise microtask to settle
    await page.waitForFunction(
      () =>
        document.getElementById('copy-btn').textContent === 'Copied!' &&
        getComputedStyle(document.getElementById('theme-toggle')).backgroundColor === 'rgb(255, 255, 255)',
    );

    const afterWalkthrough = await page.evaluate(() => {
      const card = document.getElementById('preview-card');
      const cardStyle = getComputedStyle(card);
      const bodyStyle = getComputedStyle(document.body);
      const themeToggle = document.getElementById('theme-toggle');
      const copyBtn = document.getElementById('copy-btn');
      return {
        blurVal: document.getElementById('blur-val').textContent?.trim(),
        opacityVal: document.getElementById('opacity-val').textContent?.trim(),
        shadowVal: document.getElementById('shadow-val').textContent?.trim(),
        cssOutput: document.getElementById('css-output').value,
        themeToggleText: themeToggle.textContent?.trim(),
        themeToggleBg: getComputedStyle(themeToggle).backgroundColor,
        bodyDark: document.body.classList.contains('dark'),
        bodyBg: bodyStyle.backgroundColor,
        cardStyle: {
          backgroundColor: cardStyle.backgroundColor,
          backdropFilter: cardStyle.backdropFilter,
          boxShadow: cardStyle.boxShadow,
        },
        copyBtnText: copyBtn.textContent?.trim(),
        copyBtnHasCopiedClass: copyBtn.classList.contains('copied'),
        copiedTexts: [...window.__copiedTexts],
      };
    });

    const expectedUpdatedCss =
      'background: rgba(56, 189, 248, 0.45);\n' +
      'backdrop-filter: blur(24px);\n' +
      '-webkit-backdrop-filter: blur(24px);\n' +
      'border: 1px solid rgba(255, 255, 255, 0.3);\n' +
      'box-shadow: 0 8px 32px 0 rgba(0, 0, 0, 0.5);';

    assert.equal(afterWalkthrough.blurVal, '24px');
    assert.equal(afterWalkthrough.opacityVal, '0.45');
    assert.equal(afterWalkthrough.shadowVal, '0.5');
    assert.equal(afterWalkthrough.cssOutput, expectedUpdatedCss);
    assert.equal(afterWalkthrough.themeToggleText, '☀️');
    assert.equal(afterWalkthrough.bodyDark, true);
    assert.equal(afterWalkthrough.bodyBg, 'rgb(31, 41, 55)');
    assert.equal(afterWalkthrough.themeToggleBg, 'rgb(255, 255, 255)');
    assert.equal(afterWalkthrough.cardStyle.backgroundColor, 'rgba(56, 189, 248, 0.45)');
    assert.equal(afterWalkthrough.cardStyle.backdropFilter, 'blur(24px)');
    assert.equal(afterWalkthrough.cardStyle.boxShadow, 'rgba(0, 0, 0, 0.5) 0px 8px 32px 0px');
    assert.equal(afterWalkthrough.copyBtnText, 'Copied!');
    assert.equal(afterWalkthrough.copyBtnHasCopiedClass, true);
    assert.deepEqual(afterWalkthrough.copiedTexts, [expectedUpdatedCss]);

    await page.screenshot({ path: path.join(WORK_DIR, 'after-walkthrough-dark.png') });

    // Step 3: Toggle #theme-toggle back to light mode and verify mobile stacked layout (390x844)
    await page.click('#theme-toggle');
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.waitForTimeout(100);

    const mobileState = await page.evaluate(() => {
      const container = document.querySelector('.container');
      const preview = document.querySelector('.preview-section');
      const controls = document.querySelector('.controls-section');
      return {
        bodyDark: document.body.classList.contains('dark'),
        themeToggleText: document.getElementById('theme-toggle').textContent?.trim(),
        containerFlexDirection: getComputedStyle(container).flexDirection,
        previewRect: preview.getBoundingClientRect().toJSON(),
        controlsRect: controls.getBoundingClientRect().toJSON(),
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    });

    assert.equal(mobileState.bodyDark, false);
    assert.equal(mobileState.themeToggleText, '🌙');
    assert.equal(mobileState.containerFlexDirection, 'column');
    assert.ok(mobileState.previewRect.bottom <= mobileState.controlsRect.top + 1);
    assert.ok(mobileState.scrollWidth <= mobileState.clientWidth);

    await page.screenshot({ path: path.join(WORK_DIR, 'mobile-layout.png') });

    assert.deepEqual(externalBlocked, [], 'Unexpected external network request attempted');
    assert.deepEqual(pageErrors, [], 'Unexpected page errors detected');
    assert.deepEqual(consoleErrors, [], 'Unexpected console errors detected');

    const toolVersions = {
      ...(await readToolVersions()),
      chromium: browser.version(),
    };

    const results = {
      check: 'R60-T007',
      targetPage: 'public/Glassmorphism-Generator/index.html',
      anchors: ['#preview-card', '#theme-toggle', '#blur-val', '#blur'],
      status: 'PASS',
      ranAt: new Date().toISOString(),
      toolVersions,
      inputs: {
        initial: { blur: '10', opacity: '0.2', color: '#ffffff', shadow: '0.3', theme: 'light' },
        walkthrough: { blur: '24', opacity: '0.45', color: '#38bdf8', shadow: '0.5', themeToggleClicks: 2, copyClick: true },
        viewports: { desktop: DESKTOP_VIEWPORT, mobile: MOBILE_VIEWPORT },
      },
      expected: {
        initialBlurVal: '10px',
        updatedBlurVal: '24px',
        updatedCardBg: 'rgba(56, 189, 248, 0.45)',
        updatedCardBackdrop: 'blur(24px)',
        darkThemeBodyBg: 'rgb(31, 41, 55)',
        desktopContainerDirection: 'row',
        mobileContainerDirection: 'column',
        clipboardCopiedMatchesCssOutput: true,
        pageErrors: 0,
        consoleErrors: 0,
      },
      actual: {
        localRequests,
        externalBlockedCount: externalBlocked.length,
        pageErrorsCount: pageErrors.length,
        consoleErrorsCount: consoleErrors.length,
        initial,
        afterWalkthrough,
        mobileState,
      },
    };

    await fs.writeFile(path.join(WORK_DIR, 'results.json'), JSON.stringify(results, null, 2));

    console.log(
      JSON.stringify(
        {
          check: results.check,
          status: results.status,
          initialBlurVal: initial.blurVal,
          updatedBlurVal: afterWalkthrough.blurVal,
          updatedCardBg: afterWalkthrough.cardStyle.backgroundColor,
          updatedCardBackdrop: afterWalkthrough.cardStyle.backdropFilter,
          darkThemeToggleText: afterWalkthrough.themeToggleText,
          copyBtnText: afterWalkthrough.copyBtnText,
          desktopDirection: initial.layout.containerFlexDirection,
          mobileDirection: mobileState.containerFlexDirection,
          pageErrors: pageErrors.length,
          consoleErrors: consoleErrors.length,
          toolVersions,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error('R60-T007 check failed:', err);
    if (serverLogs.trim()) {
      console.error('Local server output:\n', serverLogs.trim());
    }
    process.exitCode = 1;
  } finally {
    if (context) {
      await context.close();
    }
    if (browser) {
      await browser.close();
    }
    await stopServer(serverProc);
  }
}

main();
