import path from 'node:path';
import { parseArgs } from 'node:util';
import { EXAM, isCountryRoad, roadSeconds } from '../js/core/exam-route.js';
import { MAP } from '../js/core/map.js';
import { mulberry32 } from '../js/core/util.js';
import { layOut, openPack, viewsOf } from './city_check.js';

const TOWN_LIMIT = 50;
const GOAL = { country: EXAM.fast.enough, minutes: EXAM.max / 60 };

const wantsAutobahn = (seed, attempt = 0) => {
  const planSeed = seed + attempt * 1000003;
  return mulberry32((planSeed * 31337 + 7) | 0)() < EXAM.autobahnShare;
};

function autobahnMetres(M) {
  const { spec } = M.ab?.list?.main || {};
  return spec ? spec.decel[1] - Math.min(...Object.values(spec.exits)) : 0;
}

export function measureRoute(M) {
  const { plan, route } = M.info;
  if (!plan || !route || !M.route.length) return null;
  const roads = M.route.filter((step) => !step.back).map((step) => M.edges[step.out]);
  const sum = (keep, value = (e) => e.len) => roads.filter(keep).reduce((total, e) => total + value(e), 0);
  const autobahn = M.route.some(({ ab }) => ab) ? autobahnMetres(M) : 0;
  const country = new Map();
  for (const e of roads.filter(isCountryRoad)) country.set(e.street, (country.get(e.street) || 0) + e.len);
  return {
    minutes: route.min,
    km: sum(() => true) / 1000 + autobahn / 1000,
    countryKm: sum(isCountryRoad) / 1000,
    countrySeconds: sum(isCountryRoad, (e) => roadSeconds(e)),
    fastTownKm: sum((e) => !isCountryRoad(e) && e.limit > TOWN_LIMIT && e.kind !== 'ramp') / 1000,
    autobahnKm: autobahn / 1000,
    country: [...country].sort((a, b) => b[1] - a[1]).map(([street]) => street || 'no name'),
    area: plan.area,
    tags: route.tags,
  };
}

function reasonFor(M, seed, route) {
  const reasons = [];
  if (route.countrySeconds < GOAL.country) reasons.push('country road: shorter than the planner asks for');
  if (route.minutes > GOAL.minutes) reasons.push('longer than 30 minutes');
  if (route.autobahnKm) return reasons;
  if (!M.ab?.list?.main) reasons.push('Autobahn: no usable pair of exits for this start');
  else if (!wantsAutobahn(seed, M.info.attempt))
    reasons.push(`Autobahn: the planner tries it for ${Math.round(100 * EXAM.autobahnShare)} % of the seeds only`);
  else reasons.push('Autobahn: tried, but no draft fitted the time and the tasks');
  return reasons;
}

function planned(view, seed) {
  const began = process.hrtime.bigint();
  const M = layOut(view, seed, !view.graph.areas);
  const route = measureRoute(M);
  return { M, route, seconds: Number(process.hrtime.bigint() - began) / 1e9 };
}

export function alwaysAutobahn(run) {
  const { autobahnShare } = EXAM;
  EXAM.autobahnShare = 1;
  try {
    return run();
  } finally {
    EXAM.autobahnShare = autobahnShare;
  }
}

export function planRoutes(view, seeds, { reach = false } = {}) {
  return seeds.map((seed) => {
    const { M, route, seconds } = planned(view, seed);
    if (!route) return { seed, seconds, route: null, reasons: [view.graph.areas ? 'no plan' : 'no full test here'] };
    const reasons = reasonFor(M, seed, route);
    const row = { seed, seconds, attempt: M.info.attempt, route, reasons };
    if (reach && !route.autobahnKm && M.ab?.list?.main)
      row.withAutobahn = alwaysAutobahn(() => planned(view, seed).route);
    return row;
  });
}

const n = (value, digits = 1) => value.toFixed(digits);

function print({ id, name }, rows) {
  console.log(`\n### ${name} (${id})\n`);
  console.log('| seed | min | km | km at 70+ outside town | km Autobahn | streets at 70+ | not reached, because |');
  console.log('|---:|---:|---:|---:|---:|---|---|');
  for (const { seed, route, reasons, withAutobahn } of rows) {
    if (!route) {
      console.log(`| ${seed} | - | - | - | - | | no route: ${reasons.join('; ')} |`);
      continue;
    }
    const why = [...reasons];
    if (withAutobahn?.autobahnKm)
      why.push(`fits when it is tried: ${n(withAutobahn.minutes)} min with ${n(withAutobahn.autobahnKm)} km`);
    else if (withAutobahn !== undefined) why.push('does not fit when it is tried either');
    console.log(
      `| ${seed} | ${n(route.minutes)} | ${n(route.km)} | ${n(route.countryKm)} | ${n(route.autobahnKm)} | ` +
        `${route.country.slice(0, 3).join(', ')} | ${why.join('; ')} |`,
    );
  }
  const good = rows.filter(({ route }) => route);
  const count = (keep) => good.filter(({ route }) => keep(route)).length;
  console.log(
    `\n${good.length} of ${rows.length} planned, ${count((r) => r.countrySeconds >= GOAL.country)} with a road of 70 or more ` +
      `outside town, ${count((r) => r.autobahnKm)} on the Autobahn, longest ${n(Math.max(0, ...good.map(({ route }) => route.minutes)))} min, ` +
      `slowest layout and plan ${n(Math.max(...rows.map(({ seconds }) => seconds)))} s`,
  );
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: 'string' },
      seeds: { type: 'string', default: '1-10' },
      reach: { type: 'boolean', default: false },
    },
  });
  if (!values.dir)
    throw new Error('Usage: node tools/plan_routes.js --dir=<pack> [--seeds=1-10] [--reach] [start ...]');
  const [from, to = from] = values.seeds.split('-').map(Number);
  const seeds = Array.from({ length: to - from + 1 }, (_, k) => from + k);
  const pack = openPack(path.resolve(values.dir));
  const { starts = [{ id: pack.graph.id, name: pack.graph.centre, test: true }] } = pack.graph;
  for (const [k, view] of viewsOf(pack).entries()) {
    const start = starts[k];
    if (positionals.length ? !positionals.includes(start.id) : !start.test) continue;
    print(start, planRoutes(view, seeds, { reach: values.reach }));
  }
  Object.assign(MAP, { town: undefined, city: false, built: false });
}
