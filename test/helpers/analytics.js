import test from 'node:test';
import { serve, browser, openGame as open, POLL } from './browser.js';

export const ONE_TEST = { timeout: 180000 };
export const FAKE = `window.posthog = {
  calls: [], options: null, props: {}, out: null, errors: [], configs: [], flagsReloaded: 0,
  init(k, o) { this.key = k; this.options = o; },
  register(p) { Object.assign(this.props, p); },
  opt_in_capturing(o) { this.out = false; this.optIn = o; },
  opt_out_capturing() { this.out = true; },
  set_config(c) { this.configs.push(c); },
  reloadFeatureFlags() { this.flagsReloaded++; },
  startSessionRecording() { this.recording = true; this.recStarts = (this.recStarts || 0) + 1; },
  stopSessionRecording() { this.recording = false; },
  onFeatureFlags(cb) { cb(); },
  isFeatureEnabled(f) { return f === 'practice-lane-hints' ? false : undefined; },
  capture(e, p, o) { this.calls.push({ e, p: p || {}, o, out: this.out }); },
  captureException(e, p) { this.errors.push({ m: e.message, p }); },
};`;

export function analyticsSuite() {
  const ctx = { srv: null, br: null, pages: [] };
  test.before(async () => {
    ctx.srv = await serve();
    ctx.br = await browser();
  });
  test.afterEach(async () => {
    for (const g of ctx.pages.splice(0))
      await g.page
        .context()
        .close()
        .catch(() => {});
  });
  test.after(async () => {
    await ctx.br.close();
    ctx.srv.close();
  });
  async function openGame() {
    const g = await open(ctx.br, ctx.srv.url);
    ctx.pages.push(g);
    return g;
  }
  async function game(choice) {
    const g = await openGame();
    await g.page.route('https://eu-assets.i.posthog.com/**', (r) =>
      r.fulfill({ contentType: 'text/javascript', body: FAKE }),
    );
    await g.page.evaluate(() => {
      localStorage.removeItem('fahrsimConsent');
      ANALYTICS.key = 'phc_test';
      analyticsInit();
    });
    if (choice) {
      await g.page.locator(choice === 'yes' ? '#consentYes' : '#consentNo').dispatchEvent('click');
      await g.page.waitForFunction(() => window.posthog && window.posthog.options, null, POLL);
    }
    return g;
  }
  return { game, openGame };
}

export const calls = (g) => g.page.evaluate(() => window.posthog.calls);
export const named = async (g, e) => (await calls(g)).filter((c) => c.e === e);
export const keys = (o) => Object.keys(o).sort();
