import path from 'node:path';
import { PerformanceObserver, constants, performance } from 'node:perf_hooks';
import { setTimeout as later } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { reach, roadNet, stepsTo } from '../js/core/exam-route.js';
import { MAP, START } from '../js/core/map.js';
import { startFrom } from '../js/core/starts.js';
import { DT } from '../js/core/state.js';
import { AP } from '../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../js/sim/drive.js';
import { EX } from '../js/sim/examiner.js';
import { JAM } from '../js/sim/jam.js';
import { P } from '../js/sim/player.js';
import { TR } from '../js/sim/traffic.js';
import { layOut, openPack } from './city_check.js';
import { addAll } from '../js/core/util.js';

const ARRIVED = 150;
const GIVE_UP = 300;
const AVOID = 1e6;
const SLOWEST = 5;
const FULL_CLEANING = constants.NODE_PERFORMANCE_GC_MAJOR;

export function routeTo(M, [x, z], { from = START.edge, dir = 0, missed = new Set() } = {}) {
  const net = roadNet(M);
  const cost = ({ c, secs }) => secs + (missed.has(c.node.id + '>' + c.out.id) ? AVOID : 0);
  const tree = reach(net, net.state(from, dir), { cost });
  const ends = net.edges
    .flatMap((e, k) => {
      const { dist } = e.poly.project(x, z);
      return dist < ARRIVED ? [0, 1].map((i) => ({ state: k * 2 + i, dist })) : [];
    })
    .filter(({ state }) => tree.secs[state] < Infinity)
    .sort((a, b) => a.dist - b.dist);
  if (!ends.length) return null;
  const { state } = ends[0];
  return { steps: stepsTo(tree, state), seconds: tree.secs[state] };
}

function navigator(M, target, steps) {
  const missed = new Set();
  let planned = new Map(steps.map(({ node, out }) => [node, out]));
  return {
    detours: [],
    watch() {
      if (!EX.astray || !P.e || P.jx || !EX.plan.length) return;
      EX.astray = false;
      const forced = EX.plan[0].laneFixed ? EX.plan.slice(0, 1) : [];
      for (const { node } of forced) missed.add(node + '>' + planned.get(node));
      const [turn] = forced;
      const from = turn ? turn.out : P.e.id;
      const dir = turn ? Number(M.edges[turn.out].na.id !== turn.node) : P.dir;
      const way = routeTo(M, target, { from, dir, missed });
      if (!way) return;
      this.detours.push(P.e.street || P.e.id);
      planned = new Map(way.steps.map(({ node, out }) => [node, out]));
      EX.plan = [...forced, ...way.steps];
    },
  };
}

function streetsOf(M, steps) {
  const names = [];
  for (const { out } of steps) {
    const { street, len } = M.edges[out];
    if (names.at(-1)?.street === street) names.at(-1).metres += len;
    else names.push({ street, metres: len });
  }
  return names;
}

export function keepSlowest(list, step) {
  if (list.length === SLOWEST && step.ms <= list.at(-1).ms) return;
  list.push(step);
  list.sort((a, b) => b.ms - a.ms);
  list.length = Math.min(list.length, SLOWEST);
}

export function memoryPauses(entries, { began, ended, slowest }) {
  const during = (from, to) => entries.filter((p) => p.startTime < to && p.startTime + p.duration > from);
  const pauses = during(began, ended);
  return {
    count: pauses.length,
    full: pauses.filter(({ detail }) => detail?.kind === FULL_CLEANING).length,
    longest: Math.max(0, ...pauses.map(({ duration }) => duration)),
    inSlowest: slowest.map(({ from, to }) => during(from, to).reduce((sum, { duration }) => sum + duration, 0)),
  };
}

async function watchMemory(drive) {
  const entries = [];
  const observer = new PerformanceObserver((list) => addAll(entries, list.getEntries()));
  observer.observe({ entryTypes: ['gc'] });
  const result = drive();
  await later(50);
  observer.disconnect();
  return { ...result, pauses: memoryPauses(entries, result) };
}

export function trip(pack, from, goal, { seed = 1, minutes = 90 } = {}) {
  const began = process.hrtime.bigint();
  JAM.drives = 0;
  const M = layOut({ ...pack, graph: startFrom(pack.graph, from) }, seed);
  const buildSeconds = Number(process.hrtime.bigint() - began) / 1e9;
  const target = pack.graph.starts.find(({ id }) => id === goal).at;
  const way = routeTo(M, target);
  if (!way) throw new Error(`No way over the streets from ${from} to ${goal}`);
  const { steps, seconds } = way;
  M.route = steps;
  const metres = steps.reduce((sum, { out }) => sum + M.edges[out].len, 0);
  M.info.openExam = false;
  startSimDrive('demo');
  EX.maxT = Infinity;
  const guide = navigator(M, target, steps);
  let driven = 0;
  let stood = 0;
  let longest = 0;
  let nearest = Infinity;
  let most = 0;
  const seen = new Set();
  const driveBegan = performance.now();
  const slowest = [];
  let count = 0;
  let gameMs = 0;
  let searchMs = 0;
  let longestSearch = 0;
  let t = 0;
  for (; t < minutes * 60 && EX.phase === 'drive' && !EX.crash && AP.on && stood < GIVE_UP; t += DT) {
    const { plan, astray } = EX;
    const from = performance.now();
    driveStep(DT, {}, null);
    const to = performance.now();
    const rerouted = EX.plan !== plan || (EX.astray && !astray);
    keepSlowest(slowest, { ms: to - from, from, to, t, street: P.e?.street || P.e?.id || 'junction', rerouted });
    const known = guide.detours.length;
    guide.watch();
    const search = performance.now() - to;
    if (guide.detours.length > known) {
      searchMs += search;
      longestSearch = Math.max(longestSearch, search);
    }
    gameMs += to - from;
    count++;
    driven += P.v * DT;
    stood = P.v < 0.3 ? stood + DT : 0;
    longest = Math.max(longest, stood);
    nearest = Math.min(nearest, Math.hypot(P.x - target[0], P.z - target[1]));
    most = Math.max(most, TR.veh.length);
    if (P.e?.street) seen.add(P.e.street);
    if (nearest < ARRIVED) break;
  }
  return {
    from,
    goal,
    seed,
    buildSeconds,
    planned: { metres, seconds, steps: steps.length, streets: streetsOf(M, steps) },
    arrived: nearest < ARRIVED,
    nearest,
    minutes: t / 60,
    driven,
    longest,
    most,
    end: { x: P.x, z: P.z, street: P.e?.street || P.e?.id || null, phase: EX.phase, autopilot: AP.on },
    streets: seen.size,
    began: driveBegan,
    ended: performance.now(),
    stepMs: gameMs / count,
    slowest,
    search: { total: searchMs, longest: longestSearch },
    crash: EX.crash?.en || null,
    detours: guide.detours,
    faults: EX.faults
      .filter((f) => f.sev > 0)
      .map(({ code, sev, road, t: at }) => ({ code, sev, road, minute: +((at ?? 0) / 60).toFixed(1) })),
    edges: MAP.edgeList.length,
  };
}

function print(r) {
  const n = (v, digits = 1) => Number(v.toFixed(digits));
  console.log(`${r.from} to ${r.goal}, seed ${r.seed}`);
  console.log(`  map of ${r.edges} streets laid out in ${n(r.buildSeconds)} s`);
  console.log(
    `  planned  ${n(r.planned.metres / 1000)} km, ${n(r.planned.seconds / 60)} min, ${r.planned.steps} junctions`,
  );
  const long = r.planned.streets
    .filter(({ metres }) => metres > 200)
    .map(({ street, metres }) => `${street} ${n(metres, 0)} m`);
  console.log(`  streets  ${long.join(', ')}`);
  console.log(
    `  driven   ${n(r.driven / 1000)} km in ${n(r.minutes)} min, ${r.arrived ? 'ARRIVED' : 'NOT ARRIVED'} (nearest ${n(r.nearest, 0)} m), at most ${r.most} other cars`,
  );
  console.log(`  longest stop ${n(r.longest, 0)} s, one game step ${n(r.stepMs, 2)} ms on average`);
  console.log('  slowest game steps');
  for (const [k, { ms, t, street, rerouted }] of r.slowest.entries())
    console.log(
      `    ${n(ms)} ms at ${n(t / 60, 2)} min (${n(t, 2)} s), ${street}, ${rerouted ? 'new route' : 'no new route'}, ` +
        `memory pause ${n(r.pauses.inSlowest[k])} ms`,
    );
  console.log(
    `  memory   ${r.pauses.count} pauses, ${r.pauses.full} of them full, longest ${n(r.pauses.longest)} ms, ` +
      `in ${r.pauses.inSlowest.filter((ms) => ms > 0).length} of the ${r.slowest.length} slowest steps`,
  );
  console.log(
    `  tool     ${r.detours.length} route searches of its own, ${n(r.search.total)} ms, longest ${n(r.search.longest)} ms`,
  );
  console.log(
    `  crash    ${r.crash || 'none'}, new route ${r.detours.length} times${r.detours.length ? ': ' + r.detours.join(', ') : ''}`,
  );
  console.log(
    `  faults   ${r.faults.length ? r.faults.map((f) => `${f.code} (${f.sev}) ${f.road} min ${f.minute}`).join(', ') : 'none'}`,
  );
  if (!r.arrived) console.log(`  ended at ${JSON.stringify(r.end)}`);
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      seeds: { type: 'string', default: '1' },
      minutes: { type: 'string', default: '90' },
    },
  });
  if (!values.dir || !values.from || !values.to)
    throw new Error('Usage: node tools/trip.js --dir=<joined pack> --from=<start> --to=<start> [--seeds=1,2]');
  const pack = openPack(path.resolve(values.dir));
  for (const seed of values.seeds.split(',').map(Number)) {
    const options = { seed, minutes: Number(values.minutes) };
    const result = await watchMemory(() => trip(pack, values.from, values.to, options));
    print(result);
    if (!result.arrived || result.crash) process.exitCode = 1;
  }
}
