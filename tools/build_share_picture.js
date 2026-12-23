import fs from 'node:fs';
import { browser } from '../test/helpers/browser.js';

const FOLDER = new URL('../public/landing/', import.meta.url);
const inline = (file, type) => `data:${type};base64,${fs.readFileSync(new URL(file, FOLDER)).toString('base64')}`;

const page = await (await browser()).newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<style>
@font-face { font-family: sign; src: url(${inline('D-DINCondensed-Bold.woff2', 'font/woff2')}); }
@font-face { font-family: read; src: url(${inline('D-DIN-Bold.woff2', 'font/woff2')}); }
body { margin: 0; width: 1200px; height: 630px; color: #eef2f7; font: 700 34px/1.35 read;
  background: linear-gradient(90deg, rgba(11, 16, 23, .92) 20%, rgba(11, 16, 23, .1) 75%), url(${inline('drive.webp', 'image/webp')}) 70% 50% / cover; }
h1 { margin: 0; padding: 150px 0 24px 72px; font: 700 148px/.92 sign; }
p { margin: 0 72px; }
</style><h1>Make your<br>mistakes here.</h1><p>The free German driving test simulator.<br>Play it on a laptop or computer.</p>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({
  path: new URL('share-en.jpg', FOLDER).pathname,
  type: 'jpeg',
  quality: 82,
});
await page.context().browser().close();
