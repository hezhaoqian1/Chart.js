import fs from 'node:fs';
import {chromium} from 'playwright';

export const SYSTEM_CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const BASE_CHROME_ARGS = [
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--disable-ipc-flooding-protection',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-dev-shm-usage',
];

export function resolveChromeExecutable() {
  if (fs.existsSync(SYSTEM_CHROME_PATH)) {
    return SYSTEM_CHROME_PATH;
  }
  return undefined;
}

export async function launchChrome(options = {}) {
  const exposeGC = options.exposeGC !== false;
  const executablePath = options.executablePath !== undefined
    ? options.executablePath
    : resolveChromeExecutable();
  const args = BASE_CHROME_ARGS.slice();
  if (exposeGC) {
    args.push('--js-flags=--expose-gc');
  }
  if (Array.isArray(options.extraArgs)) {
    for (const arg of options.extraArgs) {
      args.push(arg);
    }
  }

  const launchOpts = {
    headless: true,
    args,
  };
  if (executablePath) {
    launchOpts.executablePath = executablePath;
  }

  const browser = await chromium.launch(launchOpts);
  return {
    browser,
    executablePath: executablePath || 'playwright-chromium-default',
    version: browser.version(),
  };
}

const EXPECTED_CLOSE_RE = /Target closed|Browser has been closed|already closed|Session closed|already detached/i;

export async function createCdpTools(context, page) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('HeapProfiler.enable');

  async function collectGarbage() {
    await cdp.send('HeapProfiler.collectGarbage');
    await page.evaluate(() => {
      if (typeof window.gc === 'function') {
        window.gc();
      }
    });
    await cdp.send('HeapProfiler.collectGarbage');
  }

  async function getMetrics() {
    const response = await cdp.send('Performance.getMetrics');
    const result = {};
    for (const item of response.metrics) {
      result[item.name] = item.value;
    }
    return result;
  }

  async function detach() {
    try {
      await cdp.detach();
      return true;
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      if (!EXPECTED_CLOSE_RE.test(msg)) {
        process.stderr.write(`[browser] CDP detach warning: ${msg}\n`);
      }
      return false;
    }
  }

  return {
    cdp,
    collectGarbage,
    getMetrics,
    detach,
  };
}

async function safeClose(resource, methodName) {
  if (!resource || typeof resource[methodName] !== 'function') {
    return false;
  }
  try {
    await resource[methodName]();
    return true;
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    if (!EXPECTED_CLOSE_RE.test(msg)) {
      process.stderr.write(`[browser] teardown ${methodName} warning: ${msg}\n`);
    }
    return false;
  }
}

function attachPageErrorTracking(page) {
  const pageErrors = [];
  page.on('pageerror', (err) => {
    pageErrors.push(err.stack || err.message || String(err));
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      pageErrors.push(`console.error: ${msg.text()}`);
    }
  });
  return pageErrors;
}

export async function withBrowser(fn, options = {}) {
  const launched = await launchChrome(options);
  const {browser} = launched;
  let context = null;
  let page = null;
  let cdpTools = null;
  let closePromise = null;

  function cleanup() {
    if (!closePromise) {
      closePromise = (async() => {
        await safeClose(cdpTools, 'detach');
        await safeClose(page, 'close');
        await safeClose(context, 'close');
        await safeClose(browser, 'close');
      })();
    }
    return closePromise;
  }

  function onSignal(signal) {
    process.exitCode = signal === 'SIGINT' ? 130 : 143;
    cleanup().catch((err) => {
      const msg = err && err.message ? err.message : String(err);
      process.stderr.write(`[browser] signal cleanup warning: ${msg}\n`);
    });
  }

  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    context = await browser.newContext({
      viewport: options.viewport || {width: 1280, height: 800},
      deviceScaleFactor: options.deviceScaleFactor || 1,
    });
    page = await context.newPage();
    const pageErrors = attachPageErrorTracking(page);

    if (options.enableCdp !== false) {
      cdpTools = await createCdpTools(context, page);
    }

    return await fn({
      browser,
      context,
      page,
      cdpTools,
      pageErrors,
      browserInfo: {
        executablePath: launched.executablePath,
        version: launched.version,
      },
    });
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await cleanup();
  }
}
