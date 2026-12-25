import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { parseArgs } from 'node:util';
import { CITY_BY_ID } from '../js/data/cities.js';
import { GAME, browser, openGame, serve } from '../test/helpers/browser.js';
import { layOut, openPack } from './city_check.js';
import { describeResult } from './city_result.js';
import { spotsOf } from './city_spots.js';
import { packDir } from './city_sources.js';
import { worldFiles } from './world_server.js';

const MODEL = 'offenbach';
const ROUNDS = 3;
const SETTLE = 5000;
const LOOKS = [
  ['day', 'time=tag&weather=klar'],
  ['night', 'time=nacht&weather=klar'],
  ['rain', 'time=tag&weather=regen'],
];
export const LIMITS = {
  menu: { name: 'time until the menu is ready', unit: 's', ratio: 1.5 },
  download: { name: 'first download', unit: 'MB', ratio: 1.5 },
  picture: { name: 'time for one picture', unit: 'ms', ratio: 1.5 },
  memory: { name: 'memory of the game', unit: 'MB', ratio: 1.5 },
};

const middle = (list) => list.toSorted((a, b) => a - b)[list.length >> 1];

export function compareWithModel(city, model) {
  return Object.entries(LIMITS).map(([key, { name, unit, ratio }]) => ({
    name,
    unit,
    value: city[key],
    model: model[key],
    most: model[key] * ratio,
    ok: city[key] <= model[key] * ratio,
  }));
}

export const describeLimit = ({ name, unit, value, model, most, ok }) =>
  `${ok ? 'ok      ' : 'TOO MUCH'} ${name}: ${value.toFixed(1)} ${unit}, at most ${most.toFixed(1)} ` +
  `(${MODEL} ${model.toFixed(1)})`;

const text = (value) =>
  String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function pageOf({ id, spots, limits, errors, lines = [] }) {
  const rows = spots.map(
    (spot) =>
      `<h2>${text(spot.name)}${spot.street ? ', ' + text(spot.street) : ''}</h2>\n<p><code>${text(spot.address)}</code></p>\n` +
      `<div>${spot.pictures.map(({ look, file }) => `<figure><img src="${text(file)}" alt="${text(spot.name + ', ' + look)}"><figcaption>${text(look)}</figcaption></figure>`).join('')}</div>`,
  );
  const list = (items) => `<ul>${items.map((item) => `<li>${text(item)}</li>`).join('')}</ul>`;
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>${text(id)}</title>
<style>
body { font: 16px/1.4 system-ui, sans-serif; margin: 24px; color: #1b1b1b; background: #fff; }
div { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
figure { margin: 0; }
img { width: 100%; display: block; }
</style>
<h1>${text(id)}</h1>
${list([...lines, ...limits.map(describeLimit), ...errors.map((error) => 'Error in the game: ' + error)])}
${rows.join('\n')}
</html>
`;
}

function beforeTheGame() {
  const { document, localStorage, MutationObserver } = globalThis;
  localStorage.setItem('fahrsimConsent', 'no');
  new MutationObserver((_, watcher) => {
    if (document.documentElement?.dataset.boot !== 'ready') return;
    globalThis.menuAt = performance.now();
    watcher.disconnect();
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-boot'] });
}

async function bytesOf(url, tries = 5) {
  try {
    return Buffer.from(await (await fetch(url)).arrayBuffer());
  } catch (error) {
    if (!tries) throw error;
    await new Promise((done) => setTimeout(done, 1000));
    return bytesOf(url, tries - 1);
  }
}

async function packedSize(page) {
  const urls = await page.evaluate(() => performance.getEntriesByType('resource').map(({ name }) => name));
  let size = 0;
  for (const url of new Set(urls.filter((name) => name.startsWith('http')))) {
    const bytes = await bytesOf(url);
    size += Math.min(bytes.length, zlib.gzipSync(bytes).length);
  }
  return size / 1e6;
}

async function memoryOf(page) {
  const session = await page.context().newCDPSession(page);
  await session.send('HeapProfiler.collectGarbage');
  const { usedSize, embedderHeapUsedSize = 0, backingStorageSize = 0 } = await session.send('Runtime.getHeapUsage');
  return (usedSize + embedderHeapUsedSize + backingStorageSize) / 1e6;
}

async function pictureTime() {
  const { renderer, render } = globalThis;
  const queue = renderer.backend?.device?.queue;
  const gl = queue ? null : renderer.getContext();
  const times = [];
  for (let k = 0; k < 20; k++) {
    const from = performance.now();
    renderer._nodes?.nodeFrame?.update();
    render();
    if (queue) await queue.onSubmittedWorkDone();
    else gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    if (k > 4) times.push(performance.now() - from);
  }
  return times.toSorted((a, b) => a - b)[times.length >> 1];
}

async function visit(chrome, url, address, { shot, measured = true }) {
  const { page, errors } = await openGame(chrome, url, address + '&nointro&mute&seed=7', beforeTheGame);
  const menu = (await page.evaluate(() => globalThis.menuAt)) / 1000;
  if (address.includes('go=')) await page.waitForFunction(() => globalThis.SIM.state === 'drive');
  await page.evaluate(() => {
    const { P, SIM } = globalThis;
    if (SIM.env.dark || SIM.env.rain) P.lights = true;
    if (SIM.env.rain) P.wiper = true;
  });
  await page.waitForFunction(() => !globalThis.streamIdle || globalThis.streamIdle());
  await page.waitForTimeout(SETTLE);
  const result = { menu, errors };
  if (measured)
    Object.assign(result, {
      download: await packedSize(page),
      picture: await page.evaluate(pictureTime),
      memory: await memoryOf(page),
    });
  if (shot) await page.screenshot({ path: shot, type: 'jpeg', quality: 75 });
  await page.context().close();
  return result;
}

const best = (visits) => ({
  menu: Math.min(...visits.map(({ menu }) => menu)),
  download: Math.max(...visits.map(({ download }) => download)),
  picture: middle(visits.map(({ picture }) => picture)),
  memory: Math.max(...visits.map(({ memory }) => memory)),
});

export async function takePictures(id, { dir = packDir(id), cells, out, looks = LOOKS }) {
  const pack = openPack(dir);
  const spots = spotsOf(layOut(pack), pack);
  const model = openPack(packDir(MODEL));
  const modelSpots = spotsOf(layOut(model), model);
  fs.mkdirSync(out, { recursive: true });
  const made = cells
    ? worldFiles([{ cells, pack: dir }])
    : { has: (rel) => mine(rel) != null, get: (rel) => fs.readFileSync(mine(rel)) };
  const at = `/towns/${id}/v1/`;
  const mine = (rel) => {
    const file = rel.startsWith(at) ? path.join(dir, path.normalize('/' + rel.slice(at.length))) : '';
    return file && fs.existsSync(file) ? file : null;
  };
  const server = await serve(undefined, 'no-store', made);
  const chrome = await browser();
  const start = (town, spot) => `?town=${town}&city=1&go=roam&at=${spot.x}_${spot.z}_${spot.h}`;
  const errors = new Set();
  try {
    const visits = { city: [], model: [] };
    for (const [k, spot] of spots.entries()) {
      spot.address = cells ? `?world=${id}&go=roam&at=${spot.x}_${spot.z}_${spot.h}` : start(id, spot);
      spot.pictures = [];
      for (const [look, query] of looks) {
        const file = `${k + 1}-${look}.jpg`;
        const seen = await visit(chrome, server.url, `${spot.address}&${query}`, {
          shot: path.join(out, file),
          measured: look === LOOKS[0][0],
        });
        spot.pictures.push({ look, file });
        for (const error of seen.errors) errors.add(error);
        if (look === LOOKS[0][0]) visits.city.push(seen);
      }
      if (k < Math.max(ROUNDS, modelSpots.length))
        visits.model.push(
          await visit(chrome, server.url, `${start(MODEL, modelSpots[k % modelSpots.length])}&${LOOKS[0][1]}`, {}),
        );
      console.log(`${spot.name}${spot.street ? ', ' + spot.street : ''}`);
    }
    return { id, spots, errors: [...errors], limits: compareWithModel(best(visits.city), best(visits.model)) };
  } finally {
    await chrome.close();
    server.close();
  }
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: 'string' },
      cells: { type: 'string' },
      out: { type: 'string' },
      result: { type: 'string' },
    },
  });
  const [id] = positionals;
  if (positionals.length !== 1 || (!CITY_BY_ID[id] && !values.cells))
    throw new Error(
      'Usage: npm run city:pictures -- <id> [--dir=folder] [--cells=folder] [--out=folder] [--result=file]. ' +
        'The city must be registered',
    );
  if (!fs.existsSync(path.join(import.meta.dirname, '..', 'dist', GAME))) throw new Error('Run npm run build first');
  const out = path.resolve(values.out || path.join('screenshots', 'cities', id));
  const taken = await takePictures(id, {
    dir: values.dir && path.resolve(values.dir),
    cells: values.cells && path.resolve(values.cells),
    out,
  });
  const lines = values.result ? describeResult(JSON.parse(fs.readFileSync(values.result, 'utf8'))) : [];
  fs.writeFileSync(path.join(out, 'index.html'), pageOf({ ...taken, lines }));
  for (const limit of taken.limits) console.log(describeLimit(limit));
  for (const error of taken.errors) console.log(`Error in the game: ${error}`);
  console.log(`Pictures: ${path.join(out, 'index.html')}`);
  if (taken.errors.length || taken.limits.some(({ ok }) => !ok)) process.exitCode = 1;
}
