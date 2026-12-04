import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SITE_DIR = path.join(REPO_ROOT, 'public', 'Escape_Room');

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

  const url = `http://127.0.0.1:${port}/`;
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

/** Verify normal button interactions (START, hotspots, TERMINAL, EXIT, empty terminal input). */
async function testNormalFlow(browser, url, port) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pageErrors = [];
  const consoleErrors = [];

  try {
    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const locUrl = msg.location()?.url || '';
        if (!locUrl || locUrl.startsWith(`http://127.0.0.1:${port}`)) {
          consoleErrors.push(msg.text());
        }
      }
    });

    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('button.b1').waitFor({ state: 'visible' });

    const buttonCounts = await page.evaluate(() => ({
      totalButtons: document.querySelectorAll('button').length,
      start: document.querySelectorAll('button.b1').length,
      terminal: document.querySelectorAll('button.b2').length,
      exit: document.querySelectorAll('button.b3').length,
      hotspots: document.querySelectorAll('button.hotspot').length,
      fallbackVisibleInitially: Boolean(
        document.getElementById('asset-fallback-notice') &&
          getComputedStyle(document.getElementById('asset-fallback-notice')).display !== 'none'
      ),
    }));

    assert.equal(buttonCounts.start, 1, 'Expected 1 START button (.b1)');
    assert.equal(buttonCounts.terminal, 1, 'Expected 1 TERMINAL button (.b2)');
    assert.equal(buttonCounts.exit, 1, 'Expected 1 EXIT button (.b3)');
    assert.equal(buttonCounts.hotspots, 4, 'Expected 4 .hotspot clue buttons');
    assert.equal(
      buttonCounts.fallbackVisibleInitially,
      false,
      'Fallback notice must stay hidden when assets load normally'
    );

    // Click START (.b1) -> hides intro container, shows TERMINAL (.b2) & .document hotspot, starts timer
    await page.locator('button.b1').click();
    const afterStart = await page.evaluate(() => ({
      containerDisplay: getComputedStyle(document.querySelector('.container')).display,
      terminalBtnDisplay: getComputedStyle(document.querySelector('button.b2')).display,
      docDisplay: getComputedStyle(document.querySelector('button.hotspot.document')).display,
      timerText: document.querySelector('.timer').textContent.trim(),
    }));
    assert.equal(afterStart.containerDisplay, 'none', 'START must hide intro .container');
    assert.equal(afterStart.terminalBtnDisplay, 'block', 'START must reveal TERMINAL button (.b2)');
    assert.equal(afterStart.docDisplay, 'block', 'START must reveal first clue hotspot (.document)');
    assert.match(afterStart.timerText, /^\d+:\d{2}$/, 'Timer must display MM:SS after START');

    // Open TERMINAL (.b2), close via EXIT (.b3), reopen, and verify empty input gives readable feedback
    await page.locator('button.b2').click();
    assert.equal(
      await page.locator('.terminal').evaluate((el) => getComputedStyle(el).display),
      'flex',
      'TERMINAL button (.b2) must open .terminal'
    );

    await page.locator('button.b3').click();
    assert.equal(
      await page.locator('.terminal').evaluate((el) => getComputedStyle(el).display),
      'none',
      'EXIT button (.b3) must close .terminal'
    );

    await page.locator('button.b2').click();
    await page.locator('.terminal input.answer').waitFor({ state: 'visible', timeout: 30000 });
    await page.locator('.terminal input.answer').press('Enter');
    const emptyMsg = await page.locator('.terminal .content').innerText();
    assert.match(
      emptyMsg,
      /ACCESS DENIED/i,
      'Empty terminal submission must show readable ACCESS DENIED feedback'
    );

    // Submit clue code 98770 -> unlocks PC hotspot
    await page.locator('.terminal input.answer').fill('98770');
    await page.locator('.terminal input.answer').press('Enter');
    const pcDisplay = await page
      .locator('button.hotspot.pc')
      .evaluate((el) => getComputedStyle(el).display);
    assert.equal(pcDisplay, 'block', 'Code 98770 must unlock .pc hotspot button');

    assert.deepEqual(pageErrors, [], `Unexpected page errors in normal flow: ${pageErrors.join('; ')}`);
    assert.deepEqual(
      consoleErrors,
      [],
      `Unexpected same-origin console errors in normal flow: ${consoleErrors.join('; ')}`
    );
  } finally {
    await context.close().catch(() => {});
  }
}

/** Exercise missing lab image (404) + blocked Google Fonts and assert readable fallback & working buttons. */
async function testFailedAssetFallback(browser, url, port) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pageErrors = [];
  const unexpectedConsoleErrors = [];

  try {
    const page = await context.newPage();

    // Fixture: fail static background image (404) and external Google Fonts
    await page.route('**/images/image.png', (route) =>
      route.fulfill({ status: 404, contentType: 'text/plain', body: 'Missing image fixture' })
    );
    await page.route('**/*fonts.googleapis.com/**', (route) => route.abort('failed'));
    await page.route('**/*fonts.gstatic.com/**', (route) => route.abort('failed'));

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        const locUrl = msg.location()?.url || '';
        // Ignore the expected 404/aborted resource log for our mocked missing assets
        const isMockedAsset =
          locUrl.includes('images/image.png') ||
          locUrl.includes('fonts.googleapis.com') ||
          locUrl.includes('fonts.gstatic.com') ||
          text.includes('404 (Not Found)');
        if (!isMockedAsset && (!locUrl || locUrl.startsWith(`http://127.0.0.1:${port}`))) {
          unexpectedConsoleErrors.push(text);
        }
      }
    });

    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('button.b1').waitFor({ state: 'visible' });

    // Wait for asset fallback state to activate after images/image.png fails
    await page.waitForFunction(
      () => document.querySelector('.main')?.classList.contains('asset-fallback'),
      null,
      { timeout: 5000 }
    );

    const fallbackState = await page.evaluate(() => {
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const notice = document.getElementById('asset-fallback-notice');
      const startBtn = document.querySelector('button.b1');
      const timerEl = document.querySelector('.timer');
      const noticeRect = notice ? notice.getBoundingClientRect() : null;
      const startRect = startBtn ? startBtn.getBoundingClientRect() : null;
      return {
        bodyBg,
        mainHasFallbackClass: document.querySelector('.main')?.classList.contains('asset-fallback') || false,
        noticeExists: Boolean(notice),
        noticeDisplay: notice ? getComputedStyle(notice).display : null,
        noticeText: notice ? notice.textContent.trim() : '',
        noticeColor: notice ? getComputedStyle(notice).color : null,
        noticeRect: noticeRect ? { width: noticeRect.width, height: noticeRect.height } : null,
        startBtnRect: startRect ? { width: startRect.width, height: startRect.height } : null,
        timerColor: timerEl ? getComputedStyle(timerEl).color : null,
      };
    });

    assert.equal(fallbackState.mainHasFallbackClass, true, '.main must receive .asset-fallback class');
    assert.notEqual(
      fallbackState.bodyBg,
      'rgba(0, 0, 0, 0)',
      'body must have a non-transparent fallback backgroundColor when image.png fails'
    );
    assert.notEqual(
      fallbackState.bodyBg,
      'rgb(255, 255, 255)',
      'body backgroundColor must not fall back to bright white'
    );
    assert.equal(fallbackState.noticeExists, true, '#asset-fallback-notice must exist');
    assert.notEqual(
      fallbackState.noticeDisplay,
      'none',
      '#asset-fallback-notice must be visible when image.png fails'
    );
    assert.ok(
      fallbackState.noticeText.length > 10,
      'Fallback notice must contain readable guidance text'
    );
    assert.ok(
      fallbackState.noticeRect.width > 0 && fallbackState.noticeRect.height > 0,
      'Fallback notice must have non-zero rendered layout box'
    );
    assert.ok(
      fallbackState.startBtnRect.width > 0 && fallbackState.startBtnRect.height > 0,
      'START button (.b1) must remain properly laid out when fonts fail'
    );

    // Verify game controls (START, hotspot, TERMINAL, EXIT) still work in fallback mode
    await page.locator('button.b1').click();
    const fallbackGameplay = await page.evaluate(() => {
      const docHotspot = document.querySelector('button.hotspot.document');
      const docStyle = getComputedStyle(docHotspot);
      const terminalBtn = document.querySelector('button.b2');
      const clueEl = docHotspot.querySelector('.clue-content');
      return {
        docDisplay: docStyle.display,
        docBorderStyle: docStyle.borderTopStyle,
        docBorderWidth: parseFloat(docStyle.borderTopWidth) || 0,
        clueOpacity: parseFloat(getComputedStyle(clueEl).opacity),
        terminalBtnDisplay: getComputedStyle(terminalBtn).display,
      };
    });

    assert.equal(fallbackGameplay.docDisplay, 'block', '.document hotspot must appear on START');
    assert.ok(
      fallbackGameplay.docBorderStyle !== 'none' && fallbackGameplay.docBorderWidth > 0,
      'Unlocked hotspot must render a visible fallback outline/border when lab image is missing'
    );
    assert.equal(
      fallbackGameplay.terminalBtnDisplay,
      'block',
      'TERMINAL button (.b2) must remain visible and usable'
    );

    await page.locator('button.b2').click();
    assert.equal(
      await page.locator('.terminal').evaluate((el) => getComputedStyle(el).display),
      'flex',
      'TERMINAL must open in failed-asset mode'
    );
    await page.locator('button.b3').click();
    assert.equal(
      await page.locator('.terminal').evaluate((el) => getComputedStyle(el).display),
      'none',
      'EXIT button (.b3) must close terminal in failed-asset mode'
    );

    assert.deepEqual(pageErrors, [], `Unexpected page errors in fallback mode: ${pageErrors.join('; ')}`);
    assert.deepEqual(
      unexpectedConsoleErrors,
      [],
      `Unexpected console errors in fallback mode: ${unexpectedConsoleErrors.join('; ')}`
    );
  } finally {
    await context.close().catch(() => {});
  }
}

async function run() {
  const port = await getFreePort();
  const { child: serverProcess, url } = await startLocalServer(port);
  let browser;

  try {
    browser = await chromium.launch({ headless: true });
    await testNormalFlow(browser, url, port);
    await testFailedAssetFallback(browser, url, port);
    console.log('PASS R60-T003: Escape_Room button flow and missing image/font fallback checks passed.');
  } finally {
    if (browser) await browser.close().catch(() => {});
    await stopLocalServer(serverProcess);
  }
}

run().catch((err) => {
  console.error('FAIL R60-T003:', err);
  process.exitCode = 1;
});
