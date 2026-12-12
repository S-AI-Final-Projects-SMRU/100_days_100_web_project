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
const PROJECT_DIR = path.join(ROOT_DIR, 'public', 'password_generator_pro');
const WORK_DIR = path.join(ROOT_DIR, 'work', 'R60-T005');

const LOCKED_VIEWPORT = { width: 1280, height: 720 };
const PRNG_SEED = 0x12345678;
const FIXED_TIMESTAMP_MS = 1700000000000;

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

/**
 * In-page deterministic fixture installed before page scripts execute.
 * Replaces randomness (crypto.getRandomValues, Math.random), clock (Date.now),
 * and permission-gated Clipboard API (navigator.clipboard).
 */
function installDeterministicFixtures({ seed, fixedTimestampMs }) {
  let state = seed >>> 0;
  function nextUint32() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }

  Object.defineProperty(window, 'crypto', {
    value: {
      getRandomValues(typedArray) {
        if (!typedArray || typeof typedArray.length !== 'number') {
          throw new TypeError('Expected TypedArray');
        }
        for (let i = 0; i < typedArray.length; i += 1) {
          typedArray[i] = nextUint32();
        }
        return typedArray;
      },
      randomUUID() {
        return '00000000-0000-4000-8000-000000000000';
      },
    },
    configurable: true,
  });

  Math.random = () => nextUint32() / 4294967296;
  Date.now = () => fixedTimestampMs;

  window.__copiedClipboardHistory = [];
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      async writeText(text) {
        window.__copiedClipboardHistory.push(String(text));
      },
      async readText() {
        return window.__copiedClipboardHistory.at(-1) ?? '';
      },
    },
    configurable: true,
  });
}

async function runIsolatedContext({ browser, baseUrl, contextLabel, screenshotPath }) {
  const context = await browser.newContext({
    viewport: LOCKED_VIEWPORT,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
  });

  const pageErrors = [];
  const consoleErrors = [];
  const blockedExternalUrls = [];
  const localAssetUrls = [];

  try {
    await context.addInitScript(installDeterministicFixtures, {
      seed: PRNG_SEED,
      fixedTimestampMs: FIXED_TIMESTAMP_MS,
    });

    await context.route('**/*', (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith(baseUrl) || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
        localAssetUrls.push(reqUrl.slice(baseUrl.length) || '/');
        return route.continue();
      }
      blockedExternalUrls.push(reqUrl);
      return route.abort();
    });

    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#themeToggle');

    // Lock local font family and disable transition animations so layout and visuals stay deterministic
    await page.addStyleTag({
      content:
        '* { font-family: Arial, Helvetica, sans-serif !important; transition-duration: 0s !important; }',
    });

    const initialState = await page.evaluate(() => {
      const themeToggle = document.getElementById('themeToggle');
      const uppercase = document.getElementById('uppercase');
      const lowercase = document.getElementById('lowercase');
      const numbers = document.getElementById('numbers');
      const symbols = document.getElementById('symbols');
      const slider = document.querySelector('[data-lengthslider]');
      const lengthNumber = document.querySelector('[data-lengthnumber]');
      const passwordDisplay = document.querySelector('[data-passworddisplay]');
      const strengthText = document.querySelector('[data-strengthtext]');
      const card = document.querySelector('.card');
      const topbar = document.querySelector('.topbar');

      const themeRect = themeToggle.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const topbarRect = topbar.getBoundingClientRect();

      return {
        themeText: themeToggle.textContent?.trim(),
        controlsChecked: {
          uppercase: uppercase.checked,
          lowercase: lowercase.checked,
          numbers: numbers.checked,
          symbols: symbols.checked,
        },
        sliderValue: slider.value,
        lengthText: lengthNumber.textContent?.trim(),
        passwordValue: passwordDisplay.value,
        strengthText: strengthText.textContent?.trim(),
        layout: {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          themeRect: {
            x: themeRect.x,
            y: themeRect.y,
            width: themeRect.width,
            height: themeRect.height,
          },
          cardRect: {
            x: cardRect.x,
            y: cardRect.y,
            width: cardRect.width,
            height: cardRect.height,
          },
          topbarRect: {
            x: topbarRect.x,
            y: topbarRect.y,
            width: topbarRect.width,
            height: topbarRect.height,
          },
          fontFamily: getComputedStyle(document.querySelector('h1')).fontFamily,
          bodyBackground: getComputedStyle(document.body).backgroundColor,
        },
      };
    });

    // Initial assertions
    assert.equal(initialState.themeText, '☀️', `${contextLabel}: #themeToggle label mismatch`);
    assert.deepEqual(
      initialState.controlsChecked,
      { uppercase: false, lowercase: true, numbers: false, symbols: false },
      `${contextLabel}: default checkbox state mismatch`,
    );
    assert.equal(initialState.sliderValue, '10');
    assert.equal(initialState.lengthText, '10');
    assert.equal(initialState.passwordValue, '');
    assert.equal(initialState.strengthText, 'Weak');

    // Computed layout assertions
    assert.ok(initialState.layout.themeRect.width > 0 && initialState.layout.themeRect.height > 0);
    assert.ok(
      initialState.layout.themeRect.y + initialState.layout.themeRect.height <=
        initialState.layout.cardRect.y,
      `${contextLabel}: #themeToggle overlaps .card`,
    );
    assert.equal(initialState.layout.cardRect.width, 380);
    assert.ok(
      Math.abs(
        initialState.layout.cardRect.x +
          initialState.layout.cardRect.width / 2 -
          LOCKED_VIEWPORT.width / 2,
      ) <= 1,
      `${contextLabel}: .card should be centered in locked viewport`,
    );
    assert.ok(
      initialState.layout.scrollWidth <= initialState.layout.clientWidth,
      `${contextLabel}: unexpected horizontal overflow`,
    );

    // Verify clicking #themeToggle produces no error and keeps UI intact
    await page.click('#themeToggle');
    const themeClickRect = await page
      .locator('#themeToggle')
      .evaluate((el) => el.getBoundingClientRect().toJSON());
    assert.equal(themeClickRect.width, initialState.layout.themeRect.width);

    // Test empty-options guard: uncheck default #lowercase and generate
    await page.uncheck('#lowercase');
    await page.click('.generateButton');
    const emptyGuardState = await page.evaluate(() => ({
      passwordValue: document.querySelector('[data-passworddisplay]').value,
      strengthText: document.querySelector('[data-strengthtext]').textContent?.trim(),
      indicatorWidth: document.querySelector('[data-indicator]').style.width,
    }));
    assert.equal(emptyGuardState.passwordValue, 'Select options!');
    assert.equal(emptyGuardState.strengthText, 'Weak');
    assert.equal(emptyGuardState.indicatorWidth, '0%');

    // Update slider to 14 and check #uppercase, #lowercase, #numbers
    await page.locator('[data-lengthslider]').evaluate((el) => {
      el.value = '14';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.check('#uppercase');
    await page.check('#lowercase');
    await page.check('#numbers');
    await page.click('.generateButton');
    await page.click('[data-copy]');

    const mediumState = await page.evaluate(() => {
      const pw = document.querySelector('[data-passworddisplay]').value;
      const indicator = document.querySelector('[data-indicator]');
      return {
        lengthText: document.querySelector('[data-lengthnumber]').textContent?.trim(),
        passwordValue: pw,
        passwordLength: pw.length,
        hasUpper: /[A-Z]/.test(pw),
        hasLower: /[a-z]/.test(pw),
        hasNumber: /[0-9]/.test(pw),
        hasSymbol: /[^A-Za-z0-9]/.test(pw),
        strengthText: document.querySelector('[data-strengthtext]').textContent?.trim(),
        indicatorWidth: indicator.style.width,
        indicatorBackground: indicator.style.background,
        copiedHistory: [...window.__copiedClipboardHistory],
      };
    });

    assert.equal(mediumState.lengthText, '14');
    assert.equal(mediumState.passwordLength, 14);
    assert.equal(mediumState.hasUpper, true);
    assert.equal(mediumState.hasLower, true);
    assert.equal(mediumState.hasNumber, true);
    assert.equal(mediumState.hasSymbol, false);
    assert.equal(mediumState.strengthText, 'Medium');
    assert.equal(mediumState.indicatorWidth, '75%');
    assert.equal(mediumState.indicatorBackground, 'orange');
    assert.deepEqual(mediumState.copiedHistory, [mediumState.passwordValue]);

    // Also enable #symbols and generate a Strong password, then copy via stubbed clipboard
    await page.check('#symbols');
    await page.click('.generateButton');
    await page.click('[data-copy]');

    const strongState = await page.evaluate(() => {
      const pw = document.querySelector('[data-passworddisplay]').value;
      const indicator = document.querySelector('[data-indicator]');
      return {
        passwordValue: pw,
        passwordLength: pw.length,
        hasUpper: /[A-Z]/.test(pw),
        hasLower: /[a-z]/.test(pw),
        hasNumber: /[0-9]/.test(pw),
        hasSymbol: /[^A-Za-z0-9]/.test(pw),
        strengthText: document.querySelector('[data-strengthtext]').textContent?.trim(),
        indicatorWidth: indicator.style.width,
        indicatorBackground: indicator.style.background,
        copiedHistory: [...window.__copiedClipboardHistory],
      };
    });

    assert.equal(strongState.passwordLength, 14);
    assert.equal(strongState.hasUpper, true);
    assert.equal(strongState.hasLower, true);
    assert.equal(strongState.hasNumber, true);
    assert.equal(strongState.hasSymbol, true);
    assert.equal(strongState.strengthText, 'Strong');
    assert.equal(strongState.indicatorWidth, '100%');
    assert.equal(strongState.indicatorBackground, 'limegreen');
    assert.deepEqual(strongState.copiedHistory, [
      mediumState.passwordValue,
      strongState.passwordValue,
    ]);

    assert.deepEqual(pageErrors, [], `${contextLabel}: unexpected page errors`);
    assert.deepEqual(consoleErrors, [], `${contextLabel}: unexpected console errors`);
    assert.deepEqual(blockedExternalUrls, [], `${contextLabel}: external requests attempted`);

    if (screenshotPath) {
      await page.screenshot({ path: screenshotPath });
    }

    return {
      localAssetUrls,
      blockedExternalUrls,
      pageErrors,
      consoleErrors,
      initialState,
      emptyGuardState,
      mediumState,
      strongState,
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

    const contextAResult = await runIsolatedContext({
      browser,
      baseUrl,
      contextLabel: 'contextA',
      screenshotPath: path.join(WORK_DIR, 'context-a.png'),
    });

    const contextBResult = await runIsolatedContext({
      browser,
      baseUrl,
      contextLabel: 'contextB',
      screenshotPath: path.join(WORK_DIR, 'context-b.png'),
    });

    // Core R60-T005 requirement: two fresh browser contexts must produce identical DOM & output state
    assert.deepStrictEqual(
      contextAResult,
      contextBResult,
      'Context A and Context B produced different DOM states under deterministic fixtures',
    );

    const toolVersions = {
      ...(await readToolVersions()),
      chromium: browser.version(),
    };

    const summary = {
      check: 'R60-T005',
      targetPage: 'public/password_generator_pro/index.html',
      anchors: ['#themeToggle', '#uppercase', '#lowercase', '#numbers'],
      status: 'PASS',
      ranAt: new Date().toISOString(),
      toolVersions,
      fixtures: {
        viewport: LOCKED_VIEWPORT,
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        prngSeed: `0x${PRNG_SEED.toString(16)}`,
        fixedTimestampMs: FIXED_TIMESTAMP_MS,
        clipboardStubbed: true,
        externalNetworkBlocked: true,
      },
      expected: {
        contextsMatchExactly: true,
        emptySelectionOutput: 'Select options!',
        mediumLength: 14,
        mediumStrength: 'Medium',
        strongStrength: 'Strong',
        externalRequestsBlocked: 0,
        pageErrors: 0,
        consoleErrors: 0,
      },
      actual: {
        contextsMatchExactly: true,
        mediumPassword: contextAResult.mediumState.passwordValue,
        strongPassword: contextAResult.strongState.passwordValue,
        copiedHistory: contextAResult.strongState.copiedHistory,
        localAssetsLoaded: contextAResult.localAssetUrls,
        externalRequestsAttempted: contextAResult.blockedExternalUrls.length,
        pageErrors: contextAResult.pageErrors.length,
        consoleErrors: contextAResult.consoleErrors.length,
      },
      contextA: contextAResult,
      contextB: contextBResult,
    };

    await fs.writeFile(path.join(WORK_DIR, 'results.json'), JSON.stringify(summary, null, 2));

    console.log(
      JSON.stringify(
        {
          check: summary.check,
          status: summary.status,
          contextsMatchExactly: summary.actual.contextsMatchExactly,
          mediumPassword: summary.actual.mediumPassword,
          strongPassword: summary.actual.strongPassword,
          copiedHistory: summary.actual.copiedHistory,
          pageErrors: summary.actual.pageErrors,
          consoleErrors: summary.actual.consoleErrors,
          toolVersions: summary.toolVersions,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error('R60-T005 check failed:', err);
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
