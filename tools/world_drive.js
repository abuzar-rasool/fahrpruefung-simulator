import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { CITY_BY_ID } from '../js/data/cities.js';
import { openFacts } from './facts_files.js';
import { AP } from '../js/sim/autopilot.js';
import { EX } from '../js/sim/examiner.js';
import { useFitTable } from '../js/core/kerbs.js';
import { MAP, START, buildMap, setCityGraph } from '../js/core/map.js';
import { DT, SIM } from '../js/core/state.js';
import { mulberry32, setRng } from '../js/core/util.js';
import { cellFile, testFile, testNumber } from '../js/core/world-format.js';
import { startSimDrive, driveStep } from '../js/sim/drive.js';
import { P } from '../js/sim/player.js';
import { TR } from '../js/sim/traffic.js';
import { streamDrive } from '../js/sim/world-drive.js';

const [mode, dir, source, seed = '1'] = process.argv.slice(2);
if (!dir || !['legacy', 'legacy-drive', 'start', 'drive', 'exam'].includes(mode))
  throw new Error(
    'node --expose-gc tools/world_drive.js legacy|legacy-drive|start|drive|exam directory [source graph.json or centre id] [test seed]',
  );
const round = (n) => Math.round(n * 1000) / 1000;
const now = () => performance.now();
const stats = (times) => {
  const list = times.toSorted((a, b) => a - b);
  return {
    count: list.length,
    mean: round(list.reduce((a, b) => a + b, 0) / list.length),
    p95: round(list[Math.floor(list.length * 0.95)]),
    long: round(list.at(-1)),
    over8: list.filter((t) => t > 8).length,
  };
};
const json = async (name) => JSON.parse(await readFile(join(dir, name), 'utf8'));
const nearbyCar = (v) => !v.isGhost && !v.dead && Math.hypot(v.x - P.x, v.z - P.z) < 500;
const nearby = () => TR.veh.filter((v) => v.type === 'car' && nearbyCar(v)).length + TR.ab.filter(nearbyCar).length;
const memory = [];
const sample = (m) => {
  global.gc?.();
  const { heapUsed, rss } = process.memoryUsage();
  memory.push({
    m: Math.round(m),
    cells: MAP.world?.cells.size,
    streets: MAP.edgeList.length,
    cars: nearby(),
    heap: round(heapUsed / 1048576),
    rss: round(rss / 1048576),
  });
};
const startup = [];
const slices = [];
const frames = [];
let bytes = 0;
let stalls = 0;
let published = 0;
const speed = 130 / 3.6;
function motorwayRun(graph) {
  const onward = new Map();
  const ends = new Set();
  for (const [i, e] of graph.edges.entries()) {
    if (e?.[2] !== 'motorway') continue;
    if (!onward.has(e[0])) onward.set(e[0], i);
    ends.add(e[1]);
  }
  let best;
  for (const node of onward.keys()) {
    if (ends.has(node)) continue;
    let k = node;
    const ids = new Set();
    while (onward.has(k)) {
      const i = onward.get(k);
      if (ids.has('q' + i)) break;
      ids.add('q' + i);
      k = graph.edges[i][1];
    }
    const [x, z] = graph.nodes[node];
    const [endX, endZ] = graph.nodes[k];
    const distance = Math.hypot(endX - x, endZ - z);
    if (!best || Math.round(distance / 100) > Math.round(best.distance / 100))
      best = { x, z, h: Math.atan2(endZ - z, endX - x), ids: [...ids], distance };
  }
  if (!best) throw new Error('No through motorway in graph');
  return best;
}
const legacy = mode.startsWith('legacy');
async function driveGraph() {
  if (legacy) return json('graph.json');
  const id = (await json('world.json')).graph.id;
  const path = source || join('public', 'towns', id, 'v' + CITY_BY_ID[id]?.version, 'graph.json');
  return JSON.parse(await readFile(path, 'utf8'));
}
const origin = mode.endsWith('drive') ? motorwayRun(await driveGraph()) : null;
let drive;
function frame(p, initial) {
  if (!drive) return true;
  const started = now();
  let building = false;
  if (drive.pending) {
    drive.work(() => {
      building = true;
      return now() < started + 1.5;
    });
    if (!drive.pending) building = true;
  }
  const worked = now() - started;
  if (drive.error) throw drive.error;
  const ready = drive.ready(p);
  if (initial) {
    if (building) startup.push(worked);
  } else {
    frames.push(now() - started);
    if (building) slices.push(worked);
  }
  return ready;
}
async function load() {
  SIM.cond.dens = '0.6';
  if (legacy) {
    const [graph, fits] = await Promise.all(['graph.json', 'fits.json'].map(json));
    setCityGraph(graph, openFacts(dir, graph));
    useFitTable(fits);
    Object.assign(MAP, { town: graph.id, city: true, cityOnly: true, seed: 1, styleChoice: graph.style });
    setRng(mulberry32(1));
    if (origin) buildMap();
  } else {
    const data = await readFile(join(dir, 'world.json'));
    bytes += data.length;
    const world = JSON.parse(data.toString('utf8'));
    let test = null;
    if (mode === 'exam') {
      const id = source || Object.keys(world.tests)[0];
      const number = testNumber(world, id, +seed);
      const part = await readFile(join(dir, testFile(id, number)));
      bytes += part.length;
      test = JSON.parse(part.toString('utf8'));
      if (test.id !== id || test.number !== number) throw new Error('Wrong test file');
    }
    const driveSeed = test ? +seed : world.seed;
    setRng(mulberry32(driveSeed));
    drive = streamDrive(
      world,
      async (key) => {
        const buf = await readFile(join(dir, cellFile(key)));
        bytes += buf.length;
        return buf.toString('utf8');
      },
      (_, jump) => {
        published++;
        if (jump) return;
        for (const v of TR.veh)
          if (v.e && MAP.edges[v.e.id] !== v.e) throw new Error('Removed occupied street ' + v.e.id);
      },
    );
    const start = origin || test?.centre || drive.centre;
    drive.jump(start, test, driveSeed);
    while (!frame(start, true)) await setImmediate();
    if (test && !test.exam.every((key) => MAP.world.cells.has(key))) throw new Error('Missing test cells');
  }
  if (origin) {
    START.edge = MAP.role.start = origin.ids[0];
    START.s = 5;
  }
  startSimDrive(
    mode === 'exam' ? 'demo' : 'free',
    true,
    origin && { roam: true, edgeId: START.edge, s: 5, dir: 0, v: speed },
  );
}
async function driveTest() {
  const tasks = MAP.route.filter((step) => step.task).map((step) => step.task);
  if (!MAP.route.length || !tasks.length) throw new Error('Missing test route or tasks');
  while (EX.phase === 'drive' && !EX.crash && AP.on && EX.t < 35 * 60) {
    while (!frame(P, false)) {
      stalls++;
      await setImmediate();
    }
    driveStep(DT, {}, null);
    if (drive.pending) await setImmediate();
  }
  const result = {
    tasks,
    phase: EX.phase,
    seconds: round(EX.t),
    remaining: EX.plan.length,
    crash: EX.crash?.en,
    timeout: EX.faults.some((f) => f.code === 'timeout'),
    stalls,
    published,
    bytes,
  };
  if (EX.phase !== 'done' || EX.crash || result.timeout || result.remaining)
    throw new Error('Test did not finish ' + JSON.stringify(result));
  sample(EX.dist);
  return result;
}

async function traverse() {
  let edge = MAP.edges[origin.ids[0]];
  const cars = [];
  let trafficAt = 0;
  let s = 5;
  let m = 0;
  let sampleAt = 1000;
  const visited = [];
  async function follow(lane) {
    while (s < lane.len) {
      const p = lane.at(s);
      const h = Math.atan2(p.dz, p.dx);
      while (!frame({ x: p.x, z: p.z, h }, false)) {
        stalls++;
        await setImmediate();
      }
      if (MAP.edges[edge.id] !== edge || edge.nb.rim) throw new Error('Lost live road ' + edge.id);
      Object.assign(P, { x: p.x, z: p.z, h, v: speed });
      driveStep(DT, { gas: true }, null);
      if (drive?.pending) await setImmediate();
      if (m >= trafficAt) {
        cars.push(nearby());
        trafficAt += 100;
      }
      s += speed * DT;
      m += speed * DT;
      if (m >= sampleAt) {
        sample(m);
        sampleAt += 1000;
      }
    }
    s -= lane.len;
  }
  while (edge) {
    visited.push(edge.id);
    await follow(edge.lane[0]);
    const node = edge.nb;
    const id = origin.ids[visited.length];
    const onward = MAP.edges[id];
    if (id && (!onward || onward.na !== node)) throw new Error('Missing motorway ' + id);
    const turn = onward && node.connMap[edge.id]?.find((c) => c.out === onward && !c.bike && !c.far);
    if (turn) await follow(turn.poly);
    edge = onward;
    if (edge && visited.includes(edge.id)) throw new Error('Motorway loop');
  }
  if (m < origin.distance - 15 || visited.length !== origin.ids.length)
    throw new Error('Ended early at ' + visited.at(-1) + ' after ' + m);
  sample(m);
  return {
    metres: Math.round(m),
    visited,
    stalls,
    published,
    bytes,
    traffic: {
      cars,
      mean: round(cars.reduce((sum, n) => sum + n, 0) / cars.length),
      empty: cars.filter((n) => !n).length,
    },
    slices: slices.length ? stats(slices) : null,
    frames: frames.length ? stats(frames) : null,
  };
}

const start = now();
await load();
const startMs = round(now() - start);
const base = {
  mode,
  startMs,
  street: START.edge,
  x: round(P.x),
  z: round(P.z),
  bytes,
  startup: startup.length ? stats(startup) : null,
};
sample(0);
const route = origin ? await traverse() : mode === 'exam' ? await driveTest() : null;
console.log(JSON.stringify({ ...base, route, memory }));
