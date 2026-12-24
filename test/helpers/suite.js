import test from 'node:test';
import { serve, browser, openGame } from './browser.js';

export function gameSuite(made = undefined, { picture = true } = {}) {
  const ctx = { srv: null, br: null, pages: [] };
  test.before(async () => {
    ctx.srv = await serve(undefined, undefined, made);
    ctx.br = await browser({ picture });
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
  async function game(query, init = null) {
    const g = await openGame(ctx.br, ctx.srv.url, query, init);
    ctx.pages.push(g);
    return g;
  }
  game.hasWebGPU = async () => {
    const page = await ctx.br.newPage();
    await page.goto(ctx.srv.url + 'privacy.html');
    const adapter = await page.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
    await page.close();
    return adapter;
  };
  return game;
}
