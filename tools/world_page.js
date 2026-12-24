import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { browser, openGame, serve } from '../test/helpers/browser.js';
import { startFrom } from '../js/core/starts.js';
import { layOut, openPack } from './city_check.js';
import { routeTo } from './trip.js';
import { worldFiles } from './world_server.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    pack: { type: 'string' },
    cells: { type: 'string' },
    runs: { type: 'string', default: '3' },
    seconds: { type: 'string', default: '60' },
    shots: { type: 'string' },
    profile: { type: 'boolean', default: false },
    to: { type: 'string' },
    speed: { type: 'string', default: '3' },
  },
});
if (!positionals.length)
  throw new Error(
    'node tools/world_page.js [--pack=PACK --cells=WORLD] [--runs=3] [--seconds=60] [--shots=DIR] [--profile] [--to=CENTRE] [--speed=3] QUERY…',
  );
const made = values.cells ? worldFiles([{ cells: values.cells, pack: values.pack }]) : new Map();

function watchBoot() {
  const { MutationObserver, document } = globalThis;
  globalThis.bootAt = 0;
  new MutationObserver((_, watcher) => {
    if (document.documentElement?.dataset.boot !== 'ready') return;
    globalThis.bootAt = performance.now();
    watcher.disconnect();
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-boot'] });
}

async function measureDrive(seconds) {
  const { SIM, P, MAP, TR, document, requestAnimationFrame } = globalThis;
  const clicked = performance.now();
  globalThis.startDrive('demo');
  while (SIM.state !== 'drive') await new Promise((ok) => setTimeout(ok, 5));
  const wait = Math.round(performance.now() - clicked);
  await new Promise((ok) => setTimeout(ok, 3000));
  const times = [];
  const cells = new Set();
  let metres = 0;
  let paused = 0;
  let cars = 0;
  let { x, z } = P;
  let last = performance.now();
  const until = last + seconds * 1000;
  while (last < until) {
    await new Promise((ok) => requestAnimationFrame(ok));
    const t = performance.now();
    times.push(t - last);
    last = t;
    metres += Math.hypot(P.x - x, P.z - z);
    ({ x, z } = P);
    if (document.querySelector('body > output')) paused++;
    cars = Math.max(cars, TR.veh.length);
    for (const key of MAP.world?.cells.keys() || []) cells.add(key);
  }
  const over = (ms) => times.filter((t) => t > ms).length;
  times.sort((a, b) => a - b);
  const at = (q) => +times[Math.floor((times.length - 1) * q)].toFixed(1);
  return {
    wait,
    metres: Math.round(metres),
    pictures: times.length,
    median: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    slowest: at(1),
    over33: over(33),
    over50: over(50),
    paused,
    cars,
    cells: cells.size,
  };
}

function guideTo(query) {
  const pack = openPack(values.pack);
  const from = new URLSearchParams(query).get('place');
  const target = pack.graph.starts.find(({ id }) => id === values.to).at;
  const M = layOut({ ...pack, graph: startFrom(pack.graph, from) }, 1);
  const missed = new Set();
  let planned = new Map();
  const stepsFrom = (at) => {
    if (at?.turnAt) missed.add(at.turnAt + '>' + planned.get(at.turnAt));
    const way = routeTo(M, target, at && { from: at.edge, dir: at.dir, missed });
    if (way) planned = new Map(way.steps.map(({ node, out }) => [node, out]));
    return way && way.steps.map(({ node, out }) => ({ node, out }));
  };
  const steps = stepsFrom();
  if (!steps) throw new Error('No way from ' + from + ' to ' + values.to);
  return { steps, target, stepsFrom };
}

async function driveAcross({ steps, target, speed }) {
  const { SIM, P, MAP, EX, AP, TR, document, requestAnimationFrame, performance } = globalThis;
  const { startSimDrive } = globalThis.fahrsim.sim_drive;
  const { apStart } = globalThis.fahrsim.sim_autopilot;
  let left = steps.slice();
  const detours = [];
  let asked = false;
  const loaded = ({ node, out }) => MAP.nodes[node] && !MAP.nodes[node].rim && MAP.edges[out];
  const feed = (plan) => {
    while (left.length && plan.length < 12 && loaded(left[0])) plan.push(left.shift());
  };
  const wayBack = async () => {
    asked = true;
    EX.astray = false;
    const turn = EX.plan[0]?.laneFixed ? EX.plan[0] : null;
    const edge = turn ? turn.out : P.e.id;
    const way = await globalThis.stepsFrom({
      edge,
      dir: turn ? Number(MAP.edges[edge].na.id !== turn.node) : P.dir,
      turnAt: turn?.node,
    });
    if (way && (turn || (P.e?.id === edge && !P.jx))) {
      detours.push(P.e?.street || edge);
      left = way;
      EX.plan = turn ? [turn] : [];
      feed(EX.plan);
    } else EX.astray = true;
    asked = false;
  };
  globalThis.startDrive('free');
  while (SIM.state !== 'drive') await new Promise((ok) => setTimeout(ok, 5));
  startSimDrive('demo', true);
  const onlyOurWay = () => {
    MAP.info.openExam = false;
    if (!MAP.route.length) MAP.route = steps.slice(0, 1);
  };
  onlyOurWay();
  EX.plan = [];
  feed(EX.plan);
  apStart();
  EX.maxT = Infinity;
  SIM.speed = speed;
  const times = [];
  const minutes = [];
  const seen = new Map();
  globalThis.seenCells = seen;
  let paused = 0;
  let metres = 0;
  let stood = 0;
  let cars = 0;
  let { x, z } = P;
  const began = performance.now();
  let last = began;
  let cells = MAP.world.cells;
  let changes = 0;
  const atChange = [];
  const away = () => Math.hypot(P.x - target[0], P.z - target[1]);
  while (away() > 150 && !EX.crash && EX.phase === 'drive' && stood < 60000 && last - began < 25 * 60000) {
    await new Promise((ok) => requestAnimationFrame(ok));
    const t = performance.now();
    times.push(t - last);
    if (MAP.world.cells !== cells) {
      cells = MAP.world.cells;
      changes++;
      atChange.push(t - last);
    }
    stood = P.v < 0.3 ? stood + t - last : 0;
    last = t;
    metres += Math.hypot(P.x - x, P.z - z);
    ({ x, z } = P);
    onlyOurWay();
    if (!asked && P.e && !P.jx && (EX.astray || (!EX.plan.length && left.length && !loaded(left[0])))) wayBack();
    else if (!asked && EX.plan.length < 10) feed(EX.plan);
    if (document.querySelector('body > output')) paused++;
    cars = Math.max(cars, TR.veh.length);
    for (const [key, cell] of cells) if (!seen.has(key)) seen.set(key, new WeakRef(cell));
    if (last - began > minutes.length * 30000)
      minutes.push([
        Math.round(metres),
        cells.size,
        MAP.edgeList.length,
        Math.round(performance.memory.usedJSHeapSize / 1048576),
      ]);
  }
  times.sort((a, b) => a - b);
  const at = (q) => +times[Math.floor((times.length - 1) * q)].toFixed(1);
  return {
    arrived: away() <= 150,
    metres: Math.round(metres),
    seconds: Math.round((last - began) / 1000),
    street: P.e?.street,
    crash: EX.crash?.en || null,
    phase: EX.phase,
    autopilot: AP.on,
    left: left.length,
    away: Math.round(away()),
    detours,
    pictures: times.length,
    median: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    slowest: at(1),
    over33: times.filter((t) => t > 33).length,
    over50: times.filter((t) => t > 50).length,
    paused,
    cars,
    cells: seen.size,
    changes,
    slowestChange: +Math.max(0, ...atChange).toFixed(1),
    minutes,
  };
}

function hottest({ nodes, samples, timeDeltas }) {
  const byId = new Map(nodes.map((n) => [n.id, n.callFrame]));
  const spent = new Map();
  samples.forEach((id, k) => {
    const { functionName, url, lineNumber } = byId.get(id);
    const name = (functionName || '(anonymous)') + ' ' + url.split('/').pop() + ':' + lineNumber;
    spent.set(name, (spent.get(name) || 0) + timeDeltas[k] / 1000);
  });
  return [...spent]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([name, ms]) => Math.round(ms) + ' ms ' + name);
}

const mib = (bytes) => +(bytes / 1048576).toFixed(1);
const server = await serve(undefined, 'no-store', made);
const br = await browser();
try {
  for (const query of positionals)
    for (let run = 1; run <= +values.runs; run++) {
      const { page, errors, failed } = await openGame(br, server.url, query + '&nointro&mute', watchBoot);
      const start = await page.evaluate(() => {
        if (globalThis.MAP.city !== true) throw new Error('This is not a real city');
        const files = performance.getEntriesByType('resource');
        const map = files.filter((f) => /\/(worlds|towns)\//.test(f.name));
        return {
          ready: Math.round(globalThis.bootAt),
          files: files.length,
          map: map.length,
          mapBytes: map.reduce((sum, f) => sum + f.decodedBodySize, 0),
          heap: performance.memory.usedJSHeapSize,
          test: !!globalThis.MAP.info.testAvailable,
          streets: globalThis.MAP.edgeList.length,
        };
      });
      const row = { query, run, load: +os.loadavg()[0].toFixed(1), ...start };
      row.mapBytes = mib(start.mapBytes);
      row.heap = mib(start.heap);
      if (run === 1) {
        await page.click('#consentNo');
        if (values.to) {
          const { steps, target, stepsFrom } = guideTo(query);
          await page.exposeFunction('stepsFrom', stepsFrom);
          row.trip = await page.evaluate(driveAcross, { steps, target, speed: +values.speed });
        } else if (start.test && +values.seconds) row.drive = await page.evaluate(measureDrive, +values.seconds);
        const memory = await page.context().newCDPSession(page);
        await memory.send('HeapProfiler.collectGarbage');
        row.heapAfter = mib(await page.evaluate(() => performance.memory.usedJSHeapSize));
        if (row.trip)
          row.trip.cellsKept = await page.evaluate(
            () =>
              [...globalThis.seenCells].filter(([key, ref]) => ref.deref() && !globalThis.MAP.world.cells.has(key))
                .length,
          );
        if (values.shots) {
          fs.mkdirSync(values.shots, { recursive: true });
          const name = (values.to ? 'to-' + values.to : '') + query.replace(/[^a-z0-9]+/gi, '-');
          await page.screenshot({ path: path.join(values.shots, name.replace(/^-/, '') + '.png') });
        }
      }
      console.log(JSON.stringify({ ...row, errors: errors.slice(0, 5), failed: failed.slice(0, 5) }));
      if (values.profile && run === +values.runs) {
        const session = await page.context().newCDPSession(page);
        await session.send('Profiler.enable');
        await session.send('Profiler.start');
        await page.reload();
        await page.waitForFunction(() => globalThis.document.documentElement.dataset.boot === 'ready', null, {
          polling: 100,
        });
        console.log(hottest((await session.send('Profiler.stop')).profile).join('\n'));
      }
      await page.context().close();
    }
} finally {
  await br.close();
  server.close();
}
