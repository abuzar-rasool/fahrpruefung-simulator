import fs from 'node:fs';
import path from 'node:path';
import { browser as launchBrowser } from '../test/helpers/browser.js';

const DIR = path.join(import.meta.dirname, '..', 'public', 'brand');

const ICON_SIZES = [16, 32, 180, 192, 512];
const LOGOS = [
  { file: 'fahrsim-logo-dark', height: 144 },
  { file: 'fahrsim-logo-light', height: 144 },
];

async function render(page, svgFile, width, height, outFile) {
  const svg = fs.readFileSync(path.join(DIR, svgFile), 'utf8');
  await page.setViewportSize({ width, height });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${width}px;height:${height}px}</style>${svg}`,
  );
  await page
    .locator('svg')
    .first()
    .screenshot({ path: path.join(DIR, outFile), omitBackground: true });
  console.log(outFile, width + 'x' + height);
}

const browser = await launchBrowser();
const page = await browser.newPage();
for (const size of ICON_SIZES) await render(page, 'fahrsim-icon.svg', size, size, `fahrsim-icon-${size}.png`);
for (const logo of LOGOS) {
  const width = Math.round((logo.height * 272) / 72);
  await render(page, logo.file + '.svg', width, logo.height, logo.file + '.png');
}
await browser.close();
