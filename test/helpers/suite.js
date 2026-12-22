import test from 'node:test';
import { serve, browser, openGame } from './browser.js';

export function gameSuite() {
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
  return async function game(query, init = null) {
    const g = await openGame(ctx.br, ctx.srv.url, query, init);
    ctx.pages.push(g);
    return g;
  };
}
