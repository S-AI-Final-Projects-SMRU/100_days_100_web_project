import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const APP_DIR = path.join(REPO_ROOT, 'public', 'TodoList-React-TS-Tailwind');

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

/** Start the example's documented Vite dev server and wait for HTTP 200 readiness. */
async function startViteServer(port) {
  const viteBin = path.join(APP_DIR, 'node_modules', '.bin', 'vite');
  const child = spawn(
    viteBin,
    ['--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: APP_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const url = `http://127.0.0.1:${port}/`;
  const deadline = Date.now() + 20000;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Vite server exited early (${child.exitCode}): ${stderr}`);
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

  await stopServer(child);
  throw new Error(`Timed out waiting for Vite server at ${url}. stderr: ${stderr}`);
}

/** Terminate the child server process cleanly on success or failure. */
async function stopServer(child) {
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

/** Read single-instance DOM structure counts inside #root. */
async function getRootCounts(page) {
  return page.evaluate(() => ({
    rootChildren: document.getElementById('root')?.children.length || 0,
    headers: document.querySelectorAll('#root header').length,
    todolists: document.querySelectorAll('#root .Todolist').length,
    addInputs: document.querySelectorAll('#root input[placeholder="Add Item..."]').length,
    filterSelects: document.querySelectorAll('#root select').length,
    todoCards: document.querySelectorAll('#root .TodoIcons').length,
    tagRadios: document.querySelectorAll('#root input[name="todotag"]').length,
  }));
}

async function run() {
  const port = await getFreePort();
  const { child: serverProcess, url } = await startViteServer(port);
  let browser;
  let context;

  try {
    browser = await chromium.launch({ headless: true });
    context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const locUrl = msg.location()?.url || '';
        const text = msg.text();
        // Ignore third-party favicon/font failures when offline; reject all app/React errors
        const isExternal =
          locUrl.includes('fonts.googleapis.com') ||
          locUrl.includes('fonts.gstatic.com') ||
          locUrl.includes('res.cdn.office.net');
        if (!isExternal) {
          consoleErrors.push(text);
        }
      }
    });

    // Stub native window.print() and instrument timers/listeners + recurring reset fixture
    await page.addInitScript(() => {
      window.__printCalls = 0;
      window.print = () => {
        window.__printCalls += 1;
      };

      const activeIntervals = new Set();
      const origSetInterval = window.setInterval.bind(window);
      const origClearInterval = window.clearInterval.bind(window);
      window.setInterval = (...args) => {
        const id = origSetInterval(...args);
        activeIntervals.add(id);
        return id;
      };
      window.clearInterval = (id) => {
        activeIntervals.delete(id);
        return origClearInterval(id);
      };
      window.__getActiveIntervalCount = () => activeIntervals.size;

      const activeTimeouts = new Set();
      const origSetTimeout = window.setTimeout.bind(window);
      const origClearTimeout = window.clearTimeout.bind(window);
      window.setTimeout = (handler, delay, ...args) => {
        if (typeof handler !== 'function') {
          const id = origSetTimeout(handler, delay, ...args);
          activeTimeouts.add(id);
          return id;
        }
        let id;
        const wrapped = (...cbArgs) => {
          activeTimeouts.delete(id);
          return handler(...cbArgs);
        };
        id = origSetTimeout(wrapped, delay, ...args);
        activeTimeouts.add(id);
        return id;
      };
      window.clearTimeout = (id) => {
        activeTimeouts.delete(id);
        return origClearTimeout(id);
      };
      window.__getActiveTimeoutCount = () => activeTimeouts.size;

      const activeWinListeners = new Set();
      const activeDocListeners = new Set();
      const activeElemListeners = new Set();
      const makeKey = (type, fn, opts, target = null) => {
        const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
        return { target, type, fn, capture };
      };
      const addTracked = (set, type, fn, opts, target = null) => {
        const entry = makeKey(type, fn, opts, target);
        for (const item of set) {
          if (
            item.target === entry.target &&
            item.type === entry.type &&
            item.fn === entry.fn &&
            item.capture === entry.capture
          ) {
            return;
          }
        }
        set.add(entry);
      };
      const removeTracked = (set, type, fn, opts, target = null) => {
        const entry = makeKey(type, fn, opts, target);
        for (const item of set) {
          if (
            item.target === entry.target &&
            item.type === entry.type &&
            item.fn === entry.fn &&
            item.capture === entry.capture
          ) {
            set.delete(item);
            return;
          }
        }
      };

      const origWinAdd = window.addEventListener.bind(window);
      const origWinRemove = window.removeEventListener.bind(window);
      const origDocAdd = document.addEventListener.bind(document);
      const origDocRemove = document.removeEventListener.bind(document);
      const origElemAdd = Element.prototype.addEventListener;
      const origElemRemove = Element.prototype.removeEventListener;
      window.addEventListener = (type, fn, opts) => {
        if (typeof fn === 'function') addTracked(activeWinListeners, type, fn, opts);
        return origWinAdd(type, fn, opts);
      };
      window.removeEventListener = (type, fn, opts) => {
        if (typeof fn === 'function') removeTracked(activeWinListeners, type, fn, opts);
        return origWinRemove(type, fn, opts);
      };
      document.addEventListener = (type, fn, opts) => {
        if (typeof fn === 'function') addTracked(activeDocListeners, type, fn, opts);
        return origDocAdd(type, fn, opts);
      };
      document.removeEventListener = (type, fn, opts) => {
        if (typeof fn === 'function') removeTracked(activeDocListeners, type, fn, opts);
        return origDocRemove(type, fn, opts);
      };
      Element.prototype.addEventListener = function addElementListener(type, fn, opts) {
        if (typeof fn === 'function') addTracked(activeElemListeners, type, fn, opts, this);
        return origElemAdd.call(this, type, fn, opts);
      };
      Element.prototype.removeEventListener = function removeElementListener(type, fn, opts) {
        if (typeof fn === 'function') removeTracked(activeElemListeners, type, fn, opts, this);
        return origElemRemove.call(this, type, fn, opts);
      };
      window.__getListenerCounts = () => ({
        activeWinListeners: activeWinListeners.size,
        activeDocListeners: activeDocListeners.size,
        activeElemListeners: Array.from(activeElemListeners).filter(
          (x) => x.target && x.target.isConnected
        ).length,
        winTypes: Array.from(activeWinListeners).map((x) => x.type),
      });

      // Seed recurring checked todo from yesterday once per session to test StrictMode mount reset
      if (!sessionStorage.getItem('__seeded_r60_t004')) {
        sessionStorage.setItem('__seeded_r60_t004', '1');
        localStorage.setItem('todoLastUpdateDate', '1/1/2000');
        localStorage.setItem(
          'TodoListItems',
          JSON.stringify([
            {
              id: 'seed-recurring-1',
              title: 'Daily Standup',
              pinned: false,
              checked: true,
              recurring: true,
              tag: 'work',
            },
          ])
        );
      }
    });

    // 1. Initial mount under React StrictMode
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('#root header').waitFor({ state: 'visible' });

    const mountCounts = await getRootCounts(page);
    assert.equal(mountCounts.rootChildren, 1, '#root must have exactly 1 root app wrapper');
    assert.equal(mountCounts.headers, 1, '#root must render exactly 1 <header>');
    assert.equal(mountCounts.todolists, 1, '#root must render exactly 1 .Todolist');
    assert.equal(mountCounts.addInputs, 1, '#root must render exactly 1 Add Item input');
    assert.equal(mountCounts.filterSelects, 1, '#root must render exactly 1 filter <select>');
    assert.equal(mountCounts.todoCards, 1, 'Expected 1 seeded todo card on initial mount');
    assert.equal(mountCounts.tagRadios, 2, 'Expected 2 default tag radios');

    const dailyResetState = await page.evaluate(() => {
      const items = JSON.parse(localStorage.getItem('TodoListItems') || '[]');
      return {
        count: items.length,
        checked: items[0]?.checked,
        lastUpdate: localStorage.getItem('todoLastUpdateDate'),
        intervalsAtMount: window.__getActiveIntervalCount(),
        timeoutsAtMount: window.__getActiveTimeoutCount(),
        listenersBeforeInteractions: window.__getListenerCounts(),
      };
    });
    assert.equal(dailyResetState.count, 1, 'StrictMode double-effect must not duplicate seeded item');
    assert.equal(dailyResetState.checked, false, 'Recurring todo must reset to unchecked on mount');
    assert.equal(
      dailyResetState.lastUpdate,
      new Date().toLocaleDateString(),
      'todoLastUpdateDate must update to today'
    );

    // 2. Rapidly add two items in a single tick (tests stale closure & Date.now() ID collision)
    await page.evaluate(() => {
      const input = document.querySelector('input[placeholder="Add Item..."]');
      const addBtn = input.parentElement.querySelector('button');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'Rapid Task A');
      addBtn.click();
      setter.call(input, 'Rapid Task B');
      addBtn.click();
    });
    await page.waitForFunction(() => document.querySelectorAll('#root .TodoIcons').length >= 2, null, {
      timeout: 3000,
    });

    const afterRapid = await page.evaluate(() => {
      const items = JSON.parse(localStorage.getItem('TodoListItems') || '[]');
      return {
        storedCount: items.length,
        uniqueIds: new Set(items.map((t) => t.id)).size,
        titles: items.map((t) => t.title),
        domCards: document.querySelectorAll('#root .TodoIcons').length,
      };
    });
    assert.equal(afterRapid.storedCount, 3, 'Rapid double add must store both items (total 3 with seed)');
    assert.equal(afterRapid.uniqueIds, 3, 'All stored todo IDs must be strictly unique');
    assert.equal(afterRapid.domCards, 3, 'DOM must render all 3 todo cards');
    assert.deepEqual(afterRapid.titles, ['Daily Standup', 'Rapid Task A', 'Rapid Task B']);

    // 3. Double-clicking Add button after typing once must add exactly 1 item (second click ignored)
    const addInput = page.locator('#root input[placeholder="Add Item..."]');
    const addButton = addInput.locator('xpath=following-sibling::button');
    await addInput.fill('Single Click Item');
    await addButton.click();
    await addButton.click();
    assert.equal(await page.locator('#root .TodoIcons').count(), 4, 'Second click on cleared input must not duplicate');

    // 4. Toggling one item updates only that item (verifies no shared IDs / duplicate handlers)
    await page.getByText('Rapid Task A').click();
    const checkedTitles = await page.evaluate(() => {
      const items = JSON.parse(localStorage.getItem('TodoListItems') || '[]');
      return items.filter((t) => t.checked).map((t) => t.title);
    });
    assert.deepEqual(checkedTitles, ['Rapid Task A'], 'Clicking Rapid Task A must check only Rapid Task A');

    // 5. Toggle Dark Mode twice and assert computed backgroundColor & persistence
    const themeBtn = page.locator('#root header button').nth(1);
    const appShell = page.locator('#root > div');
    const bgBefore = await appShell.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(await appShell.evaluate((el) => el.classList.contains('dark')), true);

    await themeBtn.click();
    const bgLight = await appShell.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(await appShell.evaluate((el) => el.classList.contains('dark')), false);
    assert.notEqual(bgLight, bgBefore, 'Toggling to light mode must update computed backgroundColor');

    // Capture listener/timer counts after first round of Playwright clicks (Playwright injects
    // its internal global pointer/mouse listeners once on the first click)
    const runtimeAfterRound1 = await page.evaluate(() => ({
      activeIntervals: window.__getActiveIntervalCount(),
      activeTimeouts: window.__getActiveTimeoutCount(),
      listeners: window.__getListenerCounts(),
    }));

    await themeBtn.click();
    const bgDarkAgain = await appShell.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(await appShell.evaluate((el) => el.classList.contains('dark')), true);
    assert.equal(bgDarkAgain, bgBefore, 'Second toggle must cleanly restore dark backgroundColor');

    // 6. Click Export button twice (stubbed window.print)
    const exportBtn = page.locator('#root header button').nth(0);
    await exportBtn.click();
    await exportBtn.click();
    const printCalls = await page.evaluate(() => window.__printCalls);
    assert.equal(printCalls, 2, 'Clicking Export twice must invoke stubbed window.print exactly twice');

    // 7. Add custom tag twice (duplicate prevented) then reset tags
    const tagInput = page.locator('#root input[placeholder="Add Tag..."]');
    const addTagBtn = tagInput.locator('xpath=following-sibling::button');
    await tagInput.fill('study');
    await addTagBtn.click();
    await tagInput.fill('study');
    await addTagBtn.click();
    const tagsWithStudy = await page.evaluate(() => JSON.parse(localStorage.getItem('userTodoTags') || '[]'));
    assert.deepEqual(tagsWithStudy, ['personal', 'work', 'study'], 'Adding same tag twice must not duplicate');

    await page.locator('#root button[title="Reset tags"]').click();
    const resetTags = await page.evaluate(() => JSON.parse(localStorage.getItem('userTodoTags') || '[]'));
    assert.deepEqual(resetTags, ['personal', 'work'], 'Reset tags must restore defaults');

    // 8. Switch filter twice ('checked' -> 'all') and verify DOM card counts
    const filterSelect = page.locator('#root select');
    await filterSelect.selectOption('checked');
    assert.equal(await page.locator('#root .TodoIcons').count(), 1, 'Completed filter must show 1 card');
    await filterSelect.selectOption('all');
    assert.equal(await page.locator('#root .TodoIcons').count(), 4, 'All filter must show all 4 cards');

    // Verify no listeners, intervals, or timeouts leaked during repeated interactions
    const runtimeAfterRound2 = await page.evaluate(() => ({
      activeIntervals: window.__getActiveIntervalCount(),
      activeTimeouts: window.__getActiveTimeoutCount(),
      listeners: window.__getListenerCounts(),
    }));
    assert.equal(
      runtimeAfterRound2.activeIntervals,
      dailyResetState.intervalsAtMount,
      'Repeated interactions must not leak new intervals'
    );
    assert.equal(
      runtimeAfterRound2.activeTimeouts,
      runtimeAfterRound1.activeTimeouts,
      'Repeated interactions must not leak pending setTimeout timers'
    );
    assert.deepEqual(
      runtimeAfterRound2.listeners,
      runtimeAfterRound1.listeners,
      'Repeated interactions must not attach extra window/document/element listeners'
    );

    // 9. Second initialization (reload) must not duplicate #root DOM nodes or items
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#root header').waitFor({ state: 'visible' });
    const reloadCounts = await getRootCounts(page);
    assert.deepEqual(
      reloadCounts,
      {
        rootChildren: 1,
        headers: 1,
        todolists: 1,
        addInputs: 1,
        filterSelects: 1,
        todoCards: 4,
        tagRadios: 2,
      },
      'Reloading must rehydrate #root with exact single-instance UI and 4 todo cards'
    );

    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join('; ')}`);

    console.log('PASS R60-T004: #root initialization, double-interaction, timer/listener, and stubbed export checks passed.');
  } finally {
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await stopServer(serverProcess);
  }
}

run().catch((err) => {
  console.error('FAIL R60-T004:', err);
  process.exitCode = 1;
});
