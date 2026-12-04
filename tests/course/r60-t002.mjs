import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SITE_DIR = path.join(REPO_ROOT, 'public', 'hft-liquidity-sandbox');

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

/** Collect layout metrics, bounding boxes, and overflow state for a viewport. */
async function inspectViewportLayout(page) {
  return page.evaluate(() => {
    const getRect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return {
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        left: r.left,
        width: r.width,
        height: r.height,
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        overflowX: st.overflowX,
        overflowY: st.overflowY,
      };
    };

    const counts = {
      terminalContainer: document.querySelectorAll('.terminal-container').length,
      lastPriceMetric: document.querySelectorAll('#lastPriceMetric').length,
      spreadMetric: document.querySelectorAll('#spreadMetric').length,
      depthMetric: document.querySelectorAll('#depthMetric').length,
      latencyMetric: document.querySelectorAll('#latencyMetric').length,
      tradingCanvas: document.querySelectorAll('#tradingCanvas').length,
    };

    const bodyStyle = getComputedStyle(document.body);
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      docScrollWidth: document.documentElement.scrollWidth,
      docClientWidth: document.documentElement.clientWidth,
      docScrollHeight: document.documentElement.scrollHeight,
      bodyOverflowX: bodyStyle.overflowX,
      bodyOverflowY: bodyStyle.overflowY,
      counts,
      panel: getRect(document.querySelector('.telemetry-panel')),
      viewportArea: getRect(document.querySelector('.viewport-area')),
      viewportHeader: getRect(document.querySelector('.viewport-header')),
      titleText: getRect(document.querySelector('.title-text')),
      instructionPad: getRect(document.querySelector('.instruction-pad')),
      canvas: getRect(document.getElementById('tradingCanvas')),
      metrics: {
        lastPrice: getRect(document.getElementById('lastPriceMetric')),
        spread: getRect(document.getElementById('spreadMetric')),
        depth: getRect(document.getElementById('depthMetric')),
        latency: getRect(document.getElementById('latencyMetric')),
      },
      values: {
        lastPrice: document.getElementById('lastPriceMetric')?.innerText.trim() || '',
        spread: document.getElementById('spreadMetric')?.innerText.trim() || '',
        depth: document.getElementById('depthMetric')?.innerText.trim() || '',
        latency: document.getElementById('latencyMetric')?.innerText.trim() || '',
      },
    };
  });
}

/** Verify common DOM uniqueness, no horizontal overflow, no clipping, and metric order. */
function assertCommonLayout(layout, label) {
  const { counts } = layout;
  assert.equal(counts.terminalContainer, 1, `${label}: expected 1 .terminal-container`);
  assert.equal(counts.lastPriceMetric, 1, `${label}: expected 1 #lastPriceMetric`);
  assert.equal(counts.spreadMetric, 1, `${label}: expected 1 #spreadMetric`);
  assert.equal(counts.depthMetric, 1, `${label}: expected 1 #depthMetric`);
  assert.equal(counts.latencyMetric, 1, `${label}: expected 1 #latencyMetric`);
  assert.equal(counts.tradingCanvas, 1, `${label}: expected 1 #tradingCanvas`);

  assert.ok(
    layout.docScrollWidth <= layout.innerWidth,
    `${label}: unintended horizontal overflow (scrollWidth=${layout.docScrollWidth} > innerWidth=${layout.innerWidth})`
  );

  const elementsToCheck = [
    ['telemetry-panel', layout.panel],
    ['viewport-area', layout.viewportArea],
    ['viewport-header', layout.viewportHeader],
    ['title-text', layout.titleText],
    ['instruction-pad', layout.instructionPad],
    ['tradingCanvas', layout.canvas],
    ['#lastPriceMetric', layout.metrics.lastPrice],
    ['#spreadMetric', layout.metrics.spread],
    ['#depthMetric', layout.metrics.depth],
    ['#latencyMetric', layout.metrics.latency],
  ];

  for (const [name, rect] of elementsToCheck) {
    assert.ok(rect, `${label}: ${name} must exist`);
    assert.ok(rect.width > 0 && rect.height > 0, `${label}: ${name} must have non-zero dimensions`);
    assert.ok(
      rect.left >= -0.5 && rect.right <= layout.innerWidth + 1,
      `${label}: ${name} is horizontally clipped or overflows viewport (left=${rect.left}, right=${rect.right}, innerWidth=${layout.innerWidth})`
    );
  }

  assert.ok(
    layout.instructionPad.scrollHeight <= layout.instructionPad.clientHeight + 2,
    `${label}: .instruction-pad text must not be clipped vertically`
  );
  assert.ok(
    layout.viewportHeader.scrollWidth <= layout.viewportHeader.clientWidth + 1,
    `${label}: .viewport-header must not overflow horizontally`
  );

  // Metric order top-to-bottom inside .telemetry-panel
  const { lastPrice, spread, depth, latency } = layout.metrics;
  assert.ok(
    lastPrice.bottom <= spread.top &&
      spread.bottom <= depth.top &&
      depth.bottom <= latency.top &&
      latency.bottom <= layout.instructionPad.top,
    `${label}: expected vertical order #lastPriceMetric -> #spreadMetric -> #depthMetric -> #latencyMetric -> .instruction-pad`
  );
}

/** Run checks inside a fresh browser context at the given viewport dimensions. */
async function checkViewport(browser, url, port, { width, height, mode }) {
  const context = await browser.newContext({ viewport: { width, height } });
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
    await page.waitForFunction(
      () => {
        const depth = document.getElementById('depthMetric')?.innerText || '';
        return /\d+\s+Lots/.test(depth) && !depth.startsWith('0 Lots');
      },
      null,
      { timeout: 5000 }
    );
    await page.waitForTimeout(250);

    const layout = await inspectViewportLayout(page);
    const label = `${width}x${height} (${mode})`;
    assertCommonLayout(layout, label);

    // Live simulation telemetry assertions
    assert.match(layout.values.lastPrice, /^\$\d+\.\d{2}$/, `${label}: valid lastPrice format`);
    assert.match(layout.values.spread, /^\$\d+\.\d{2}$/, `${label}: valid spread format`);
    assert.match(layout.values.depth, /^\d+\s+Lots$/, `${label}: live depth lots`);
    assert.match(layout.values.latency, /^\d+\.\d{2}\s+μs$/, `${label}: live latency readout`);

    if (mode === 'desktop') {
      // Side-by-side layout and full viewport fit without clipping
      assert.ok(
        layout.panel.right <= layout.viewportArea.left + 1,
        `${label}: .telemetry-panel must sit to the left of .viewport-area`
      );
      assert.ok(
        layout.instructionPad.bottom <= height + 1,
        `${label}: .instruction-pad must not be clipped below desktop viewport`
      );
      assert.ok(
        layout.canvas.bottom <= height + 1 && layout.canvas.height >= 400,
        `${label}: canvas must fit inside desktop viewport without clipping`
      );
    } else {
      // Mobile stacked layout: telemetry panel above viewport area, scrollable if taller than 800px
      assert.ok(
        layout.panel.bottom <= layout.viewportArea.top + 1,
        `${label}: .telemetry-panel must stack above .viewport-area on narrow screens`
      );
      assert.ok(
        layout.canvas.width >= 260 && layout.canvas.height >= 240,
        `${label}: canvas must maintain usable mobile dimensions (got ${layout.canvas.width}x${layout.canvas.height})`
      );
      if (layout.docScrollHeight > height) {
        assert.notEqual(
          layout.bodyOverflowY,
          'hidden',
          `${label}: vertical scroll must not be disabled when stacked content exceeds viewport height`
        );
      }
    }

    // Verify interactive canvas click & Spacebar market order execution work cleanly
    const beforeDepth = Number.parseInt(layout.values.depth, 10);
    const canvasBox = layout.canvas;
    await page.mouse.click(canvasBox.left + canvasBox.width / 2, canvasBox.top + canvasBox.height * 0.25);
    await page.waitForTimeout(150);
    const afterClickDepth = await page.evaluate(() =>
      Number.parseInt(document.getElementById('depthMetric').innerText, 10)
    );
    assert.ok(
      afterClickDepth > beforeDepth,
      `${label}: clicking canvas should inject liquidity depth (${beforeDepth} -> ${afterClickDepth})`
    );

    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    const afterSpace = await page.evaluate(() => ({
      lastPrice: document.getElementById('lastPriceMetric').innerText.trim(),
      depth: Number.parseInt(document.getElementById('depthMetric').innerText, 10),
    }));
    assert.match(afterSpace.lastPrice, /^\$\d+\.\d{2}$/, `${label}: Spacebar trade updates #lastPriceMetric`);
    assert.ok(afterSpace.depth < afterClickDepth, `${label}: Spacebar market sweep consumes liquidity`);

    // On desktop, also verify live resize down to 360x800 causes no horizontal overflow
    if (mode === 'desktop') {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.waitForTimeout(200);
      const resizedLayout = await inspectViewportLayout(page);
      assertCommonLayout(resizedLayout, '1280x800->360x800 resize');
    }

    assert.deepEqual(pageErrors, [], `${label}: unexpected page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(
      consoleErrors,
      [],
      `${label}: unexpected console errors: ${consoleErrors.join('; ')}`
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
    await checkViewport(browser, url, port, { width: 360, height: 800, mode: 'mobile' });
    await checkViewport(browser, url, port, { width: 1280, height: 800, mode: 'desktop' });
    console.log('PASS R60-T002: 360x800 and 1280x800 layout, overflow, clipping, and telemetry checks passed.');
  } finally {
    if (browser) await browser.close().catch(() => {});
    await stopLocalServer(serverProcess);
  }
}

run().catch((err) => {
  console.error('FAIL R60-T002:', err);
  process.exitCode = 1;
});
