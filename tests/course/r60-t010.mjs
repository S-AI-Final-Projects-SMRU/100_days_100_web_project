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
const PROJECT_DIR = path.join(ROOT_DIR, 'public', 'CyberPulse-AI');
const WORK_DIR = path.join(ROOT_DIR, 'work', 'R60-T010');

const VIEWPORT = { width: 1280, height: 720 };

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

/**
 * Shared behavioral assertions that must PASS on the real application
 * and FAIL when the temporary fixture breaks #scanForm's submit binding.
 */
function assertExpectedBehavior(runData, label) {
  const { initial, safeScan, threatScan } = runData;

  assert.equal(initial.canvasWidth, VIEWPORT.width, `${label}: #matrix-canvas width mismatch`);
  assert.equal(initial.canvasHeight, VIEWPORT.height, `${label}: #matrix-canvas height mismatch`);
  assert.equal(initial.canvasPosition, 'fixed', `${label}: #matrix-canvas must be fixed`);
  assert.ok(initial.canvasNonZeroPixels > 0, `${label}: #matrix-canvas should render matrix characters`);
  assert.deepEqual(initial.bootLines, [
    '[ OK ] loading threat-signature database...',
    '[ OK ] initializing heuristic engine...',
    '[ OK ] calibrating AI explanation module...',
    '> PhishGuard AI Terminal ready.',
  ]);
  assert.equal(initial.scanPanelVisible, true, `${label}: #scanPanel must be visible`);
  assert.equal(initial.resultGridHidden, true, `${label}: #resultGrid must start hidden`);
  assert.equal(initial.emptyStateHidden, false, `${label}: #emptyState must start visible`);

  assert.equal(safeScan.resultGridHidden, false, `${label}: safe scan must reveal #resultGrid`);
  assert.equal(safeScan.emptyStateHidden, true, `${label}: safe scan must hide #emptyState`);
  assert.equal(safeScan.verdict, 'SAFE SIGNAL');
  assert.equal(safeScan.verdictColor, 'rgb(57, 255, 143)');
  assert.equal(safeScan.score, '0');
  assert.equal(safeScan.scoreFillWidth, '0%');
  assert.equal(safeScan.confidence, '95%');
  assert.equal(safeScan.liveLogCount, 5);
  assert.equal(safeScan.reasonsCount, 1);

  assert.equal(threatScan.resultGridHidden, false, `${label}: #scanForm submit must reveal #resultGrid`);
  assert.equal(threatScan.emptyStateHidden, true, `${label}: #scanForm submit must hide #emptyState`);
  assert.equal(threatScan.verdict, 'THREAT DETECTED');
  assert.equal(threatScan.verdictColor, 'rgb(255, 84, 112)');
  assert.equal(threatScan.score, '70');
  assert.equal(threatScan.scoreFillWidth, '70%');
  assert.equal(threatScan.confidence, '71%');
  assert.equal(threatScan.liveLogCount, 5);
  assert.equal(threatScan.reasonsCount, 3);
}

async function exerciseApp({ browser, baseUrl, mutatedScriptBody = null, screenshotPath = null }) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
  });

  const pageErrors = [];
  const consoleErrors = [];
  const failedLocalRequests = [];

  try {
    await context.route('**/*', (route) => {
      const reqUrl = route.request().url();
      if (mutatedScriptBody !== null && reqUrl.startsWith(`${baseUrl}script.js`)) {
        return route.fulfill({
          status: 200,
          contentType: 'application/javascript; charset=utf-8',
          body: mutatedScriptBody,
        });
      }
      if (reqUrl.startsWith(baseUrl) || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
        return route.continue();
      }
      return route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: '' });
    });

    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('requestfailed', (req) => {
      if (req.url().startsWith(baseUrl)) failedLocalRequests.push(req.url());
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#scanForm');
    // Allow matrix canvas draw interval & boot sequence DOM insertion
    await page.waitForTimeout(250);

    const initial = await page.evaluate(() => {
      const canvas = document.getElementById('matrix-canvas');
      const ctx = canvas.getContext('2d');
      const pixelData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let nonZeroPixels = 0;
      for (let i = 3; i < pixelData.length; i += 64) {
        if (pixelData[i] > 0) nonZeroPixels += 1;
      }
      return {
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        canvasPosition: getComputedStyle(canvas).position,
        canvasNonZeroPixels: nonZeroPixels,
        bootLines: [...document.querySelectorAll('#bootLog > div')].map((d) => d.textContent),
        scanPanelVisible: getComputedStyle(document.getElementById('scanPanel')).display !== 'none',
        resultGridHidden: document.getElementById('resultGrid').hidden,
        emptyStateHidden: document.getElementById('emptyState').hidden,
      };
    });

    const waitAndReadScan = async (targetUrl) => {
      await page.fill('#urlInput', targetUrl);
      await page.click('#scanBtn');
      if (mutatedScriptBody === null) {
        await page.waitForFunction(
          () =>
            document.getElementById('resultGrid').hidden === false &&
            document.getElementById('scanBtn').disabled === false,
        );
      } else {
        // Broken fixture may trigger native form reload or no-op; wait briefly for settle
        await page.waitForLoadState('domcontentloaded');
        await page.waitForTimeout(250);
      }

      return page.evaluate(() => ({
        resultGridHidden: document.getElementById('resultGrid').hidden,
        emptyStateHidden: document.getElementById('emptyState').hidden,
        verdict: document.getElementById('verdictText').textContent?.trim(),
        verdictColor: getComputedStyle(document.getElementById('verdictText')).color,
        score: document.getElementById('scoreValue').textContent?.trim(),
        scoreFillWidth: document.getElementById('scoreFill').style.width,
        confidence: document.getElementById('confidenceValue').textContent?.trim(),
        liveLogCount: document.querySelectorAll('#liveLog div').length,
        reasonsCount: document.querySelectorAll('#explainList li').length,
      }));
    };

    const safeScan = await waitAndReadScan('https://example.com');
    const threatScan = await waitAndReadScan('http://secure-bank-login.com');

    if (screenshotPath) {
      await page.screenshot({ path: screenshotPath });
    }

    assert.deepEqual(failedLocalRequests, [], 'Unexpected failed local asset request');
    assert.deepEqual(pageErrors, [], 'Unexpected page errors detected');
    assert.deepEqual(consoleErrors, [], 'Unexpected console errors detected');

    return {
      initial,
      safeScan,
      threatScan,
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

    // 1. Correct unmodified application must pass all behavioral assertions
    const correctResult = await exerciseApp({
      browser,
      baseUrl,
      mutatedScriptBody: null,
      screenshotPath: path.join(WORK_DIR, 'correct-threat-scan.png'),
    });
    assertExpectedBehavior(correctResult, 'correct-app');

    // 2. Temporary in-memory fixture mutation: deliberately drop #scanForm submit event binding
    const realScript = await fs.readFile(path.join(PROJECT_DIR, 'script.js'), 'utf8');
    const submitNeedle = "form.addEventListener('submit', (e) => {";
    assert.ok(realScript.includes(submitNeedle), 'Expected #scanForm submit listener in script.js');
    const mutatedScript = realScript.replace(
      /form\.addEventListener\('submit',[\s\S]*\}\);/,
      "// Deliberate test fixture mutation: detached #scanForm 'submit' event binding",
    );
    assert.notEqual(mutatedScript, realScript, 'Fixture mutation must modify in-memory script');

    const mutatedResult = await exerciseApp({
      browser,
      baseUrl,
      mutatedScriptBody: mutatedScript,
      screenshotPath: path.join(WORK_DIR, 'mutated-broken-submit.png'),
    });

    let mutationFailureMessage = null;
    try {
      assertExpectedBehavior(mutatedResult, 'mutated-fixture');
    } catch (err) {
      if (err instanceof assert.AssertionError) {
        mutationFailureMessage = err.message;
      } else {
        throw err;
      }
    }

    assert.ok(
      mutationFailureMessage,
      'Assertion check MUST fail on the deliberate #scanForm submit mutation, but it passed!',
    );

    const toolVersions = {
      ...(await readToolVersions()),
      chromium: browser.version(),
    };

    const results = {
      check: 'R60-T010',
      targetPage: 'public/CyberPulse-AI/index.html',
      anchors: ['#matrix-canvas', '#bootLog', '#scanPanel', '#scanForm'],
      status: 'PASS',
      ranAt: new Date().toISOString(),
      toolVersions,
      mutationUsedInTemporaryFixture:
        "Removed form.addEventListener('submit', ...) in memory via Playwright context.route without modifying disk source",
      expected: {
        correctPagePasses: true,
        mutatedFixtureCaughtByAssertions: true,
        safeVerdict: 'SAFE SIGNAL',
        threatVerdict: 'THREAT DETECTED',
        threatScore: '70',
      },
      actual: {
        correctPagePassed: true,
        mutatedFixtureCaught: true,
        mutationAssertionFailure: mutationFailureMessage,
        correctResult,
        mutatedResult,
      },
    };

    await fs.writeFile(path.join(WORK_DIR, 'results.json'), JSON.stringify(results, null, 2));

    console.log(
      JSON.stringify(
        {
          check: results.check,
          status: results.status,
          correctSafeVerdict: correctResult.safeScan.verdict,
          correctThreatVerdict: correctResult.threatScan.verdict,
          correctThreatScore: correctResult.threatScan.score,
          mutatedFixtureCaught: true,
          mutationAssertionFailure: mutationFailureMessage,
          pageErrors: correctResult.pageErrorsCount,
          consoleErrors: correctResult.consoleErrorsCount,
          toolVersions,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error('R60-T010 check failed:', err);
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
