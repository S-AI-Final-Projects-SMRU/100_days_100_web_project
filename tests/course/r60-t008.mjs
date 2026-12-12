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
const PROJECT_DIR = path.join(ROOT_DIR, 'public', 'ImageCompressor');
const WORK_DIR = path.join(ROOT_DIR, 'work', 'R60-T008');

const VIEWPORT = { width: 1280, height: 720 };

// Valid 1x1 PNG buffer (68 bytes) for deterministic in-memory file upload
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const TOAST_XSS_FILENAME = 'bad-<img src=x onerror="window.__xssTriggered.push(\'toast\')">.txt';
const QUEUE_XSS_FILENAME = 'pic-<img src=x onerror="window.__xssTriggered.push(\'queue\')">.png';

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
      viewport: VIEWPORT,
      deviceScaleFactor: 1,
      colorScheme: 'dark',
      reducedMotion: 'reduce',
      locale: 'en-US',
      timezoneId: 'UTC',
    });

    await context.addInitScript(() => {
      window.__xssTriggered = [];
      // Hardware concurrency stub for deterministic worker concurrency
      Object.defineProperty(navigator, 'hardwareConcurrency', {
        value: 2,
        configurable: true,
      });
    });

    const stubbedExternalRequests = [];
    await context.route('**/*', (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith(baseUrl) || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
        return route.continue();
      }
      stubbedExternalRequests.push(reqUrl);
      if (reqUrl.endsWith('.css') || reqUrl.includes('fonts.googleapis.com')) {
        return route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: '' });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/javascript; charset=utf-8',
        body: '',
      });
    });

    const pageErrors = [];
    const consoleErrors = [];
    const failedRequests = [];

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
    await page.waitForSelector('#themeToggleBtn');
    await page.waitForSelector('#globalStats', { state: 'attached' });

    // Step 1: Verify initial anchor DOM and layout state
    const initial = await page.evaluate(() => {
      const globalStats = document.getElementById('globalStats');
      const totalSavedStat = document.getElementById('totalSavedStat');
      const themeBtn = document.getElementById('themeToggleBtn');
      const themeIcon = document.getElementById('themeIcon');

      return {
        dataTheme: document.documentElement.getAttribute('data-theme'),
        bodyBg: getComputedStyle(document.body).backgroundColor,
        themeIconClass: themeIcon.className,
        themeBtnRect: themeBtn.getBoundingClientRect().toJSON(),
        globalStatsHasHidden: globalStats.classList.contains('hidden'),
        globalStatsDisplay: getComputedStyle(globalStats).display,
        totalSavedText: totalSavedStat.textContent?.trim(),
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    });

    assert.equal(initial.dataTheme, 'dark');
    assert.equal(initial.bodyBg, 'rgb(15, 23, 42)');
    assert.equal(initial.themeIconClass, 'ph ph-sun');
    assert.ok(initial.themeBtnRect.width > 0 && initial.themeBtnRect.height > 0);
    assert.equal(initial.globalStatsHasHidden, true);
    assert.equal(initial.globalStatsDisplay, 'none');
    assert.equal(initial.totalSavedText, '0 MB');
    assert.ok(initial.scrollWidth <= initial.clientWidth);

    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('.upload-section')).opacity === '1',
    );
    await page.screenshot({ path: path.join(WORK_DIR, 'initial-dark.png') });

    // Step 2: Toggle theme (#themeToggleBtn / #themeIcon) -> light, then verify persistence
    await page.click('#themeToggleBtn');
    await page.waitForFunction(
      () => getComputedStyle(document.body).backgroundColor === 'rgb(241, 245, 249)',
    );
    const afterThemeLight = await page.evaluate(() => ({
      dataTheme: document.documentElement.getAttribute('data-theme'),
      themeIconClass: document.getElementById('themeIcon').className,
      storedTheme: localStorage.getItem('image-compressor-theme'),
      bodyBg: getComputedStyle(document.body).backgroundColor,
    }));

    assert.equal(afterThemeLight.dataTheme, 'light');
    assert.equal(afterThemeLight.themeIconClass, 'ph ph-moon');
    assert.equal(afterThemeLight.storedTheme, 'light');
    assert.equal(afterThemeLight.bodyBg, 'rgb(241, 245, 249)');

    // Step 3: Insert HTML-bearing invalid filename -> triggers showToast() safely as plain text
    await page.setInputFiles('#fileInput', {
      name: TOAST_XSS_FILENAME,
      mimeType: 'text/plain',
      buffer: Buffer.from('plain text payload'),
    });
    await page.waitForSelector('#toastContainer .toast span');

    const toastCheck = await page.evaluate(() => {
      const span = document.querySelector('#toastContainer .toast span');
      const container = document.getElementById('toastContainer');
      return {
        text: span ? span.textContent : '',
        spanChildElementCount: span ? span.childElementCount : -1,
        injectedImgsInToast: container.querySelectorAll('img').length,
        xssTriggered: [...window.__xssTriggered],
      };
    });

    assert.equal(toastCheck.text, `Skipped ${TOAST_XSS_FILENAME} - Invalid format`);
    assert.equal(toastCheck.spanChildElementCount, 0);
    assert.equal(toastCheck.injectedImgsInToast, 0);
    assert.deepEqual(toastCheck.xssTriggered, []);

    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('#toastContainer .toast')).opacity === '1',
    );
    await page.screenshot({ path: path.join(WORK_DIR, 'light-theme-toast-safe.png') });

    // Step 4: Upload valid 1x1 PNG with HTML-bearing filename -> renders queue item & opens modal safely
    await page.setInputFiles('#fileInput', {
      name: QUEUE_XSS_FILENAME,
      mimeType: 'image/png',
      buffer: TINY_PNG_BUFFER,
    });

    await page.waitForFunction(() => {
      const item = document.querySelector('#queueList .queue-item');
      return item && !item.classList.contains('compressing');
    });

    const queueCheck = await page.evaluate(() => {
      const globalStats = document.getElementById('globalStats');
      const totalSavedStat = document.getElementById('totalSavedStat');
      const themeBtn = document.getElementById('themeToggleBtn');
      const nameEl = document.querySelector('#queueList .item-name');
      const globalRect = globalStats.getBoundingClientRect().toJSON();
      const themeRect = themeBtn.getBoundingClientRect().toJSON();

      return {
        globalStatsHasHidden: globalStats.classList.contains('hidden'),
        globalStatsDisplay: getComputedStyle(globalStats).display,
        totalSavedText: totalSavedStat.textContent?.trim(),
        globalRect,
        themeRect,
        itemNameText: nameEl ? nameEl.textContent : '',
        itemNameChildElementCount: nameEl ? nameEl.childElementCount : -1,
        injectedElementsInName: nameEl ? nameEl.querySelectorAll('*').length : -1,
        xssTriggered: [...window.__xssTriggered],
      };
    });

    assert.equal(queueCheck.globalStatsHasHidden, false);
    assert.notEqual(queueCheck.globalStatsDisplay, 'none');
    assert.ok(queueCheck.globalRect.width > 0 && queueCheck.globalRect.height > 0);
    assert.ok(
      queueCheck.globalRect.right <= queueCheck.themeRect.left + 1,
      '#globalStats should sit cleanly to the left of #themeToggleBtn without overlapping',
    );
    assert.equal(queueCheck.totalSavedText, '0 Bytes');
    assert.equal(queueCheck.itemNameText, QUEUE_XSS_FILENAME);
    assert.equal(queueCheck.itemNameChildElementCount, 0);
    assert.equal(queueCheck.injectedElementsInName, 0);
    assert.deepEqual(queueCheck.xssTriggered, []);

    // Click queue item to open comparison modal and verify modal filename renders as literal text
    await page.click('#queueList .queue-item');
    await page.waitForSelector('#comparisonModal:not(.hidden)');

    const modalCheck = await page.evaluate(() => {
      const modalName = document.getElementById('modalFilename');
      return {
        modalVisible: !document.getElementById('comparisonModal').classList.contains('hidden'),
        modalFilenameText: modalName.textContent,
        modalFilenameChildElementCount: modalName.childElementCount,
        xssTriggered: [...window.__xssTriggered],
      };
    });

    assert.equal(modalCheck.modalVisible, true);
    assert.equal(modalCheck.modalFilenameText, QUEUE_XSS_FILENAME);
    assert.equal(modalCheck.modalFilenameChildElementCount, 0);
    assert.deepEqual(modalCheck.xssTriggered, []);

    await page.waitForFunction(
      () => getComputedStyle(document.getElementById('comparisonModal')).opacity === '1',
    );
    await page.screenshot({ path: path.join(WORK_DIR, 'queue-modal-safe.png') });

    await page.click('#closeModalBtn');
    assert.equal(
      await page.locator('#comparisonModal').evaluate((el) => el.classList.contains('hidden')),
      true,
    );

    assert.deepEqual(failedRequests, [], 'Unexpected failed local/asset requests');
    assert.deepEqual(pageErrors, [], 'Unexpected page errors detected');
    assert.deepEqual(consoleErrors, [], 'Unexpected console errors detected');

    const toolVersions = {
      ...(await readToolVersions()),
      chromium: browser.version(),
    };

    const results = {
      check: 'R60-T008',
      targetPage: 'public/ImageCompressor/index.html',
      anchors: ['#globalStats', '#totalSavedStat', '#themeToggleBtn', '#themeIcon'],
      status: 'PASS',
      ranAt: new Date().toISOString(),
      toolVersions,
      inputs: {
        toastPayloadFilename: TOAST_XSS_FILENAME,
        queuePayloadFilename: QUEUE_XSS_FILENAME,
        themeToggleClicks: 1,
        viewport: VIEWPORT,
      },
      expected: {
        xssTriggeredCount: 0,
        injectedElementCountInToast: 0,
        injectedElementCountInQueueName: 0,
        injectedElementCountInModalName: 0,
        toastLiteralText: `Skipped ${TOAST_XSS_FILENAME} - Invalid format`,
        queueLiteralText: QUEUE_XSS_FILENAME,
        pageErrors: 0,
        consoleErrors: 0,
      },
      actual: {
        initial,
        afterThemeLight,
        toastCheck,
        queueCheck,
        modalCheck,
        stubbedExternalRequestsCount: stubbedExternalRequests.length,
        pageErrorsCount: pageErrors.length,
        consoleErrorsCount: consoleErrors.length,
      },
    };

    await fs.writeFile(path.join(WORK_DIR, 'results.json'), JSON.stringify(results, null, 2));

    console.log(
      JSON.stringify(
        {
          check: results.check,
          status: results.status,
          themeAfterToggle: afterThemeLight.dataTheme,
          themeIconAfterToggle: afterThemeLight.themeIconClass,
          globalStatsVisibleAfterUpload: !queueCheck.globalStatsHasHidden,
          totalSavedStat: queueCheck.totalSavedText,
          toastLiteralText: toastCheck.text,
          queueLiteralText: queueCheck.itemNameText,
          xssTriggeredCount: queueCheck.xssTriggered.length,
          pageErrors: pageErrors.length,
          consoleErrors: consoleErrors.length,
          toolVersions,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error('R60-T008 check failed:', err);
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
