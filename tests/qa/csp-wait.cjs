// Patches Playwright's Page.waitForFunction to poll via page.evaluate() so
// live Fastify CSP (which blocks 'unsafe-eval') stays strictly enforced.
'use strict';

let pw;
try {
  pw = require('playwright');
} catch (_) {
  pw = null;
}

if (pw && pw.chromium && !pw.chromium.__ekCspPatched) {
  pw.chromium.__ekCspPatched = true;
  const origLaunch = pw.chromium.launch.bind(pw.chromium);

  function patchPage(page) {
    if (!page || page.__ekWaitPatched) return page;
    page.__ekWaitPatched = true;
    page.waitForFunction = async function waitForFunctionCspSafe(fn, arg, opts = {}) {
      const timeout = opts && typeof opts.timeout === 'number' ? opts.timeout : 30000;
      const polling = opts && typeof opts.polling === 'number' ? opts.polling : 50;
      const deadline = Date.now() + timeout;
      while (true) {
        try {
          const val = await page.evaluate(fn, arg);
          if (val) return { jsonValue: async () => val };
        } catch (err) {
          if (!/Execution context was destroyed|Cannot find context|navigation/i.test(err.message || '')) {
            throw err;
          }
        }
        if (Date.now() >= deadline) {
          throw new Error(`page.waitForFunction: Timeout ${timeout}ms exceeded.`);
        }
        await new Promise(r => setTimeout(r, polling));
      }
    };
    return page;
  }

  function patchContext(ctx) {
    if (!ctx || ctx.__ekCtxPatched) return ctx;
    ctx.__ekCtxPatched = true;
    const origNewPage = ctx.newPage.bind(ctx);
    ctx.newPage = async (...args) => patchPage(await origNewPage(...args));
    ctx.on('page', patchPage);
    return ctx;
  }

  pw.chromium.launch = async (...args) => {
    const browser = await origLaunch(...args);
    const origNewContext = browser.newContext.bind(browser);
    const origNewPage = browser.newPage.bind(browser);
    browser.newContext = async (...ctxArgs) => patchContext(await origNewContext(...ctxArgs));
    browser.newPage = async (...pageArgs) => patchPage(await origNewPage(...pageArgs));
    return browser;
  };
}
