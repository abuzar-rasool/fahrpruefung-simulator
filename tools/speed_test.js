import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { addAll } from '../js/core/util.js';
import { browser } from '../test/helpers/browser.js';
import { openAndStart, serve, streetComplete } from './cityload.js';

const ROOT = path.join(import.meta.dirname, '..');
const KEPT = path.join(os.homedir(), '.cache', 'glowlane', 'speed');
const USAGE = `npm run test:speed -- [start|drive|even|mirrors …] [visible] [against=<tag, commit or dist folder>]
  Builds the game and compares it with the last release on this computer. Both take turns.
  start    time until the menu is ready, until a drive can start, and until its first picture
  drive    time for one picture, with the car driving by itself: by day and in rain at night
  even     how evenly the game moves in its own loop: pictures with a simulation step too few or too many, and the lines
           of the tyres. Without "visible" the fault is much smaller
  mirrors  a slow computer (low graphics, WebGL, processor four times slower): how often and how large mirrors are drawn
  Something that looks slower is measured again. Only what is slower twice counts, and the command then ends with 1.
  visible  opens a window that you can see. Do not cover it while it measures.`;

const CITY = 'drive.html?town=offenbach&city=1&route=exam&seed=7&nointro&mute&debug';
const DAY = CITY + '&time=tag&weather=klar';
const NIGHT = CITY + '&time=nacht&weather=regen';
const UNDER_WAY = 45 / 3.6;
const LONGEST_WAY = 300;
const SETTLING = 3;
const SAME_PLACE = 5;
const PARTS = {
  start: { title: 'Start', address: DAY, rounds: 5 },
  drive: { title: 'Drive', addresses: { 'by day': DAY, 'rain at night': NIGHT }, rounds: 28, pictures: 14 },
  even: { title: 'Even movement', address: DAY, rounds: 4, seconds: 4 },
  mirrors: { title: 'Mirrors on a slow computer', address: DAY + '&webgpu=0', rounds: 4, seconds: 3, slower: 4 },
};
export const LIMITS = {
  ready: { ratio: 1.1, least: 200, unit: 'ms' },
  firstPicture: { ratio: 1.25, least: 60, unit: 'ms' },
  picture: { ratio: 1.07, least: 0.8, unit: 'ms' },
  evenSteps: { ratio: 1.25, least: 5, unit: '%' },
  evenLines: { ratio: 1.25, least: 5, unit: '%' },
  mirrorRate: { ratio: 1.15, least: 3, unit: 'per second', more: true },
  mirrorSize: { ratio: 1.01, least: 1, unit: 'thousand pixels', more: true },
};

const sorted = (values) => values.toSorted((a, b) => a - b);
export const middle = (values) => {
  const list = sorted(values);
  const half = list.length >> 1;
  return list.length % 2 ? list[half] : (list[half - 1] + list[half]) / 2;
};

const STEP = 1000 / 60;
export function evenness(pictures) {
  const moves = pictures.slice(1).map((now, k) => {
    const time = now.at - pictures[k].at;
    const way = Math.hypot(now.x - pictures[k].x, now.z - pictures[k].z);
    return { wrong: Math.abs(now.steps * STEP - time) > 0.9 * STEP, pace: way / ((now.v * time) / 1000) };
  });
  const mean = moves.reduce((sum, { pace }) => sum + pace, 0) / moves.length;
  if (!(mean > 0)) throw new Error('The lines of the tyres do not move');
  const spread = moves.reduce((sum, { pace }) => sum + (pace - mean) ** 2, 0) / moves.length;
  return {
    steps: (100 * moves.filter(({ wrong }) => wrong).length) / moves.length,
    lines: (100 * Math.sqrt(spread)) / mean,
  };
}

export function compare(kind, before, after) {
  const { ratio, least, more = false } = LIMITS[kind];
  const [old, now] = [middle(before), middle(after)];
  const worse = more ? old - now : now - old;
  const slowest = (values) => sorted(values).at(more ? 0 : -1);
  return {
    before: old,
    after: now,
    slowestBefore: slowest(before),
    slowestAfter: slowest(after),
    slower: worse >= least && (more ? old > now * ratio : now > old * ratio),
  };
}

function git(...args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

const packages = (text) => JSON.stringify({ ...JSON.parse(text).packages, '': null });

function buildOf(wanted) {
  const folder = path.resolve(wanted);
  if (fs.existsSync(path.join(folder, 'drive.html'))) return { name: path.basename(folder), dist: folder };
  const commit = git('rev-parse', '--verify', wanted + '^{commit}');
  const kept = path.join(KEPT, commit);
  const dist = path.join(kept, 'dist');
  if (fs.existsSync(path.join(dist, 'README.md'))) return { name: wanted, dist };
  console.log(`Building ${wanted} once. It stays in ${kept}`);
  fs.mkdirSync(kept, { recursive: true });
  const packed = path.join(kept, 'source.tar');
  git('archive', '--output', packed, commit);
  execFileSync('tar', ['-xf', packed, '-C', kept]);
  fs.rmSync(packed);
  const modules = path.join(kept, 'node_modules');
  const same = packages(git('show', commit + ':package-lock.json')) === packages(readLock());
  if (!same) execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: kept, stdio: 'inherit' });
  else if (!fs.existsSync(modules)) fs.symlinkSync(path.join(ROOT, 'node_modules'), modules, 'junction');
  execFileSync('npm', ['run', 'build'], { cwd: kept, stdio: 'inherit' });
  return { name: wanted, dist };
}
const readLock = () => fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8');

function prepare() {
  const { mulberry32, held } = {
    held: [],
    mulberry32(a) {
      return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
  };
  localStorage.setItem('fahrsimConsent', 'no');
  const next = window.requestAnimationFrame.bind(window);
  const speed = (globalThis.SPEED = {
    paused: false,
    after: null,
    chance: (seed) => (Math.random = mulberry32(seed)),
    go() {
      speed.paused = false;
      for (const picture of held.splice(0)) next(timed(picture));
    },
  });
  window.requestAnimationFrame = (picture) => (speed.paused ? held.push(picture) : next(timed(picture)));
  const timed = (picture) => (at) => {
    picture(at);
    speed.after?.(at);
  };
}

async function openPage(chrome, url, address, options = {}) {
  const context = await chrome.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.addInitScript(prepare);
  if (options.settings)
    await page.addInitScript((opt) => localStorage.setItem('fahrsim', JSON.stringify(opt)), options.settings);
  return { page, errors, address: url + address };
}

async function close({ page, errors }) {
  await page.context().close();
  if (errors.length) throw new Error('The game has an error: ' + errors[0]);
}

async function inTurns(rounds, builds, measure) {
  for (let round = 0; round < rounds; round++)
    for (const build of round % 2 ? builds.toReversed() : builds) await measure(build, round);
}

async function start(chrome, builds, { address, rounds }) {
  const times = builds.map(() => ({ ready: [], canStart: [], first: [] }));
  await inTurns(rounds + 1, builds, async (build, round) => {
    const game = await openPage(chrome, build.url, address);
    const marks = await openAndStart(game.page, game.address);
    if (round) {
      times[build.index].ready.push(marks.ready);
      times[build.index].canStart.push(marks.canStart);
      times[build.index].first.push(marks.firstFrame - marks.startPressed);
    }
    await close(game);
  });
  return [
    { name: 'until the menu is ready', kind: 'ready', values: times.map((t) => t.ready) },
    { name: 'until a drive can start', kind: 'ready', values: times.map((t) => t.canStart) },
    { name: 'from Start to the first picture', kind: 'firstPicture', values: times.map((t) => t.first) },
  ];
}

async function driveBlock([pictures, settling]) {
  const { renderer, render, step, DT, SIM, P, AP } = globalThis;
  const queue = renderer.backend?.device?.queue;
  const gl = queue ? null : renderer.getContext();
  const pixel = new Uint8Array(4);
  const times = [];
  for (let i = -settling; i < pictures; i++) {
    const from = performance.now();
    step(DT);
    renderer._nodes?.nodeFrame?.update();
    render();
    if (queue) await queue.onSubmittedWorkDone();
    else gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    if (i >= 0) times.push(performance.now() - from);
  }
  if (SIM.state !== 'drive' || !AP.on) throw new Error('The car stopped driving: ' + SIM.state);
  return { times, at: [P.x, P.z] };
}

async function ready(game) {
  await game.page.goto(game.address);
  await game.page.waitForFunction(() => document.documentElement.dataset.boot === 'ready', null, {
    timeout: 300000,
    polling: 100,
  });
  await game.page.waitForFunction(streetComplete, null, { timeout: 300000, polling: 100 });
  await game.page.evaluate(
    async ([underWay, longest]) => {
      const { SIM, SPEED, P, DT, step, render, startDrive, apStart, streamIdle } = globalThis;
      SPEED.paused = true;
      SIM.opt.voice = SIM.opt.sound = false;
      SPEED.chance(1);
      startDrive('exam', true);
      SPEED.chance(2);
      apStart();
      P.hand = false;
      for (let t = 0; P.v < underWay; t += DT) {
        if (t > longest) throw new Error('The car never drives fast enough');
        step(DT);
      }
      for (let quiet = 0; quiet < 10; quiet = streamIdle() ? quiet + 1 : 0) {
        render();
        await new Promise((ok) => setTimeout(ok, 50));
      }
    },
    [UNDER_WAY, LONGEST_WAY],
  );
}

async function drive(chrome, builds, { addresses, rounds, pictures }) {
  const rows = [];
  for (const [name, address] of Object.entries(addresses)) {
    const games = await Promise.all(builds.map((build) => openPage(chrome, build.url, address)));
    await Promise.all(games.map((game) => ready(game)));
    const values = builds.map(() => []);
    const places = builds.map(() => []);
    await inTurns(rounds + 1, builds, async ({ index }, round) => {
      const block = await games[index].page.evaluate(driveBlock, [pictures, SETTLING]);
      if (round) addAll(values[index], block.times);
      places[index] = block.at;
    });
    for (const game of games) await close(game);
    const same = Math.hypot(places[0][0] - places[1][0], places[0][1] - places[1][1]) < SAME_PLACE;
    rows.push({ name: 'one picture, ' + name + (same ? '' : ' (not the same drive)'), kind: 'picture', values });
  }
  return rows;
}

async function evenBlock(seconds) {
  const { SPEED, SIM, TR, P, DT, scene } = globalThis;
  const line = scene.getObjectByName('practiceTyres');
  const spot = line.geometry.attributes.position.array;
  const pictures = [];
  let clock = TR.time;
  let before = clock;
  SPEED.after = (at) => {
    if (SIM.state !== 'drive' || !line.visible) return;
    if (pictures.at(-1)?.at === at) pictures.pop();
    else before = clock;
    clock = TR.time;
    pictures.push({ at, steps: Math.round((clock - before) / DT), x: spot[0], z: spot[2], v: P.v });
  };
  SPEED.go();
  await new Promise((ok) => setTimeout(ok, seconds * 1000));
  SPEED.paused = true;
  SPEED.after = null;
  if (pictures.length < 10 * seconds) throw new Error('The game shows too few pictures: ' + pictures.length);
  return pictures.slice(10);
}

async function even(chrome, builds, { address, rounds, seconds }) {
  const values = builds.map(() => ({ steps: [], lines: [] }));
  const games = [];
  for (const build of builds) {
    games.push(await openPage(chrome, build.url, address));
    await ready(games.at(-1));
  }
  await inTurns(rounds + 1, builds, async ({ index }, round) => {
    const { page } = games[index];
    await page.bringToFront();
    const { steps, lines } = evenness(await page.evaluate(evenBlock, seconds));
    if (!round) return;
    values[index].steps.push(steps);
    values[index].lines.push(lines);
  });
  for (const game of games) await close(game);
  return [
    { name: 'pictures with a wrong number of steps', kind: 'evenSteps', values: values.map((v) => v.steps) },
    { name: 'how unevenly the tyre lines move', kind: 'evenLines', values: values.map((v) => v.lines) },
  ];
}

async function mirrorBlock(seconds) {
  const { renderer, cockpit, SPEED } = globalThis;
  const glasses = new Set(cockpit.mirrors.map((mirror) => mirror.rt));
  const draw = renderer.render;
  let mirrors = 0;
  renderer.render = function (...args) {
    if (glasses.has(renderer.getRenderTarget())) mirrors++;
    return draw.apply(this, args);
  };
  const from = performance.now();
  SPEED.go();
  await new Promise((ok) => setTimeout(ok, seconds * 1000));
  SPEED.paused = true;
  const lasted = (performance.now() - from) / 1000;
  renderer.render = draw;
  const pixels = [...glasses].reduce((sum, { width, height }) => sum + width * height, 0);
  return { rate: mirrors / lasted, size: pixels / 1000 };
}

async function mirrors(chrome, builds, { address, rounds, seconds, slower }) {
  const games = await Promise.all(
    builds.map((build) => openPage(chrome, build.url, address, { settings: { gfx: 'low' } })),
  );
  await Promise.all(games.map((game) => ready(game)));
  for (const { page } of games) {
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', { rate: slower });
  }
  const values = builds.map(() => ({ rate: [], size: [] }));
  await inTurns(rounds + 1, builds, async ({ index }, round) => {
    const { rate, size } = await games[index].page.evaluate(mirrorBlock, seconds);
    if (!round) return;
    values[index].rate.push(rate);
    values[index].size.push(size);
  });
  for (const game of games) await close(game);
  return [
    { name: 'mirror pictures', kind: 'mirrorRate', values: values.map((v) => v.rate) },
    { name: 'size of all mirrors', kind: 'mirrorSize', values: values.map((v) => v.size) },
  ];
}

const MEASURE = { start, drive, even, mirrors };
const shown = (value) => (value >= 100 ? value.toFixed(0) : value.toFixed(1));

function print(rows, name) {
  const table = [['', name, 'this build', '', `slowest: ${name}`, 'this build', '']];
  for (const { name: what, kind, result } of rows)
    table.push([
      what,
      shown(result.before),
      shown(result.after),
      LIMITS[kind].unit,
      shown(result.slowestBefore),
      shown(result.slowestAfter),
      result.slower ? 'SLOWER' : 'ok',
    ]);
  const widths = table[0].map((_, k) => Math.max(...table.map((row) => row[k].length)));
  for (const row of table)
    console.log(
      row
        .map((cell, k) => cell.padEnd(widths[k]))
        .join('  ')
        .trimEnd(),
    );
}

async function main(args) {
  if (args.includes('help')) return console.log(USAGE);
  const against = args.find((arg) => arg.startsWith('against='))?.slice(8);
  const visible = args.includes('visible');
  const parts = args.filter((arg) => arg !== 'visible' && arg !== `against=${against}`);
  const unknown = parts.find((part) => !(part in PARTS));
  if (unknown) throw new Error(`Unknown part "${unknown}"\n${USAGE}`);
  const release = buildOf(against ?? git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*'));
  const servers = await Promise.all([serve(true, release.dist), serve(true)]);
  const builds = servers.map(({ url }, index) => ({ url, index }));
  const chrome = await browser({ visible });
  const all = [];
  try {
    for (const part of parts.length ? parts : Object.keys(PARTS)) {
      const measure = async () =>
        (await MEASURE[part](chrome, builds, PARTS[part])).map((row) => ({
          ...row,
          result: compare(row.kind, ...row.values),
        }));
      console.log(`\n${PARTS[part].title}`);
      let rows = await measure();
      if (rows.some((row) => row.result.slower)) {
        print(rows, release.name);
        console.log('This looks slower. Measuring again:');
        const again = await measure();
        rows = again.map((row, k) => ({
          ...row,
          result: { ...row.result, slower: row.result.slower && rows[k].result.slower },
        }));
      }
      print(rows, release.name);
      addAll(all, rows);
    }
  } finally {
    await chrome.close();
    for (const server of servers) server.close();
  }
  const slower = all.filter((row) => row.result.slower);
  console.log(
    slower.length ? `\nSlower than ${release.name}: ${slower.map((row) => row.name).join(', ')}` : '\nNot slower.',
  );
  if (slower.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
