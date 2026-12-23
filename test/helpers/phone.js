import test from 'node:test';
import { GAME, serve, browser, POLL } from './browser.js';

export function phoneSuite() {
  let srv;
  let br;
  const contexts = [];
  test.before(async () => {
    srv = await serve();
    br = await browser();
  });
  test.afterEach(async () => {
    for (const c of contexts.splice(0)) await c.close().catch(() => {});
  });
  test.after(async () => {
    await br.close();
    srv.close();
  });
  const address = (rest) => srv.url + rest;
  async function desktop() {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
    contexts.push(ctx);
    return ctx;
  }
  async function phone(width, height) {
    const ctx = await br.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, locale: 'de-DE' });
    contexts.push(ctx);
    const page = await ctx.newPage();
    page.setDefaultTimeout(POLL.timeout);
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript(() => localStorage.setItem('fahrsimConsent', 'no'));
    await page.goto(srv.url + GAME + '?nointro&seed=7&phone');
    await page.waitForFunction(() => !!window.renderer, null, { ...POLL, timeout: 120000 });
    return { page, errors };
  }
  return { phone, desktop, address };
}
