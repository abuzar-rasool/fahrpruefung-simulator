import { START, planCityTest } from '../js/core/map.js';
import { startFrom } from '../js/core/starts.js';
import { realAutobahn } from '../js/core/autobahn.js';
import { noCarriageway } from '../js/core/carriageway.js';
import { offersTrap } from '../js/core/closures.js';
import { boxPlaces, placePracticeBoxes } from '../js/core/bays.js';
import { worldKey } from '../js/core/world-format.js';

export function position(M, start) {
  const p = M.edges[start.edge].poly.at(start.s);
  return { x: p.x, z: p.z, h: Math.atan2(p.dz, p.dx) };
}

function motorway(ab) {
  return {
    ref: ab.ref,
    roads: Object.entries(ab.list).map(([name, { spec, roles, next, after, from, to }]) => ({
      name,
      chain: spec.chain,
      exits: [from, to],
      roles,
      next,
      after,
    })),
  };
}

const quietStreets = ({ role }) =>
  [role.gb, ...(role.sites || []).flatMap(({ A, B, S }) => [A, B, S])].filter((id) => id != null);
const usedBays = ({ role, route }) =>
  new Set([role.park, ...route.filter((st) => st.task === 'box').map((st) => st.out)]);
const allBays = (M) => new Map(M.edgeList.map((e) => [e, e.bay]));

function keepBays(M, bays, used) {
  for (const [e, bay] of bays) if (!used.has(e.id)) e.bay = bay;
}

const bayInTheWay = (M, bays, tests) =>
  tests.flatMap(quietStreets).some((id) => M.edges[id].bay && M.edges[id].bay !== bays.get(M.edges[id]));

const ROUNDS = 4;
const ATTEMPTS = { withTrap: 2, all: 12 };

const standsInTheWayOf = (M, bays, test) =>
  bayInTheWay(M, bays, [test]) || quietStreets(M).some((id) => usedBays(test).has(id));

export function withoutBlockers(count, plan) {
  const skip = new Set();
  let best = null;
  for (let round = 0; round < ROUNDS; round++) {
    const now = plan(skip);
    if (!best || now.tests.length > best.tests.length) best = now;
    const [worst] = [...now.blocked].sort((a, b) => b[1] - a[1]);
    if (now.tests.length >= count || !worst) break;
    skip.add(worst[0]);
  }
  return best;
}

export function planTests(M, graph, count, stage) {
  if (!graph.areas?.length) return [];
  const starts = graph.starts?.filter((s) => s.exam) ?? [{ id: graph.id }];
  const home = { ...START };
  const { role, info, route, cityOnly, ab } = M;
  const tests = [];
  const mapped = allBays(M);
  for (const { id } of starts) {
    const town = graph.starts ? startFrom(graph, id) : graph;
    Object.assign(START, graph.starts ? info.centres[id] : home);
    const start = { ...START };
    const centre = position(M, start);
    const base = { ...role, start: start.edge };
    M.role = base;
    M.ab = null;
    noCarriageway();
    M.cityOnly = !realAutobahn(M, town);
    const roads = M.cityOnly ? null : motorway(M.ab);
    const empty = allBays(M);
    const testsFrom = (skip) => {
      keepBays(M, empty, new Set());
      const found = [];
      const seen = new Set();
      const blocked = new Map();
      for (let attempt = 0; seen.size < count && attempt < count * ATTEMPTS.all; attempt++) {
        const seed = M.seed + attempt;
        if (skip.has(seed)) continue;
        M.role = { ...base };
        M.info = { ...info };
        M.route = [];
        const bays = allBays(M);
        const planned = planCityTest(M, town, seed);
        stage?.('plan test ' + id + ' seed ' + seed);
        const key = M.route.map((st) => st.out).join();
        const fits = planned && !seen.has(key) && (attempt >= count * ATTEMPTS.withTrap || offersTrap(M));
        const used = fits ? usedBays(M) : new Set();
        keepBays(M, bays, used);
        if (!used.size) continue;
        if (bayInTheWay(M, mapped, [...tests, ...found, M])) {
          for (const test of found)
            if (standsInTheWayOf(M, mapped, test)) blocked.set(test.seed, (blocked.get(test.seed) || 0) + 1);
          keepBays(M, bays, new Set());
          continue;
        }
        seen.add(key);
        const { route, plan, routeDrafts, openExam } = M.info;
        found.push({
          id,
          number: seen.size,
          seed,
          start,
          centre,
          role: { ...M.role, boxes: undefined },
          route: M.route,
          traps: [],
          info: { route, plan, routeDrafts, openExam },
          motorway: route.tags.includes('autobahn') ? roads : null,
        });
      }
      return { tests: found, blocked, bays: allBays(M) };
    };
    const planned = withoutBlockers(count, testsFrom);
    keepBays(M, planned.bays, new Set());
    if (!planned.tests.length) throw new Error('No test route from ' + id);
    for (const test of planned.tests) tests.push(test);
  }
  Object.assign(M, { role, info, route, cityOnly, ab });
  Object.assign(START, home);
  noCarriageway();
  return tests;
}

export function practiceBays(M, tests, starts) {
  const taken = new Set([...starts.map((start) => start.edge), ...tests.flatMap(quietStreets)]);
  for (const start of starts)
    placePracticeBoxes(M, boxPlaces(M), { tasks: taken, route: new Set(), home: position(M, start) });
}

export function testCells(M, test, eachBox) {
  const { role, route, motorway } = test;
  const keys = new Set();
  const ids = new Set([role.start, role.gb, role.park]);
  for (const step of route) {
    ids.add(step.out);
    const n = M.nodes[step.node];
    keys.add(worldKey(n.x, n.z));
  }
  for (const { chain, roles } of motorway?.roads || []) {
    for (const id of chain) ids.add(id);
    ids.add(roles.abEntryRamp);
    ids.add(roles.exitRamp);
  }
  for (const s of role.sites || []) for (const id of [s.A, s.B, s.S]) ids.add(id);
  for (const id of ids) if (id) eachBox(M.edges[id].bb, (c) => keys.add(c.key));
  return [...keys].sort();
}
