import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { EXAM, autobahnSeconds, isCountryRoad, roadSeconds } from '../../js/core/exam-route.js';
import { longestSeconds, routeSeconds } from '../../js/core/exam-tasks.js';
import { CW } from '../../js/core/carriageway.js';
import { AUTOBAHN_SEEDS, useCity } from '../helpers/fingerprint.js';
import { closeCity } from '../helpers/exam-drive.js';
import { assertDrivable, edgeOf, tasksOf } from '../helpers/exam-plan.js';
import { realTown } from '../helpers/real-town.js';

const SEEDS = 16;
const CITY_ONLY = [4, 8, 12];
const exams = [];
const worksInTheWay = [];
const sum = (list, of) => list.reduce((all, x) => all + of(x), 0);

function noteWorks(label) {
  for (const e of MAP.edgeList)
    if (e.narrow && (e.lanes || e.blane))
      worksInTheWay.push(`${label}: ${e.id} has ${e.blane ? 'a cycle lane' : 'several lanes'}`);
}

function checkExam(label) {
  const { route, info } = MAP;
  assert.equal(info.attempt, 0, `${label}: the first town already has a route`);
  assertDrivable(MAP.edges[START.edge], route, label);
  const planned = routeSeconds(MAP, MAP.edges[START.edge], 0, route, autobahnSeconds(CW));
  assert.ok(Math.abs(planned - info.route.min * 60) < 5, `${label}: ${planned} s against ${info.route.min} min`);
  assert.ok(planned <= longestSeconds() && planned >= EXAM.shortest, `${label}: ${planned} s`);
  const streets = route.map(edgeOf);
  assert.ok(sum(streets.filter(isCountryRoad), roadSeconds) >= EXAM.fast.enough, `${label}: country road`);
  const zone = streets.filter((e) => e.kind === 'zone');
  assert.ok(sum(zone, (e) => e.len) >= EXAM.zone, `${label}: 30 zone`);
  const tasks = tasksOf(route);
  assert.equal(new Set(tasks).size, 3, `${label}: three basic exercises, not ${tasks}`);
  assert.ok(tasks.includes('gb') && ['rev', 'last'].includes(tasks.at(-1)), `${label}: ${tasks}`);
  assert.ok(route.at(-1).task, `${label}: ends with its last task`);
  assert.equal(route.find((st) => st.task === 'gb').out, MAP.role.gb);
  if (tasks.at(-1) === 'last') assert.ok(MAP.edges[MAP.role.park].bay.gap && route.at(-1).out === MAP.role.park);
}

function noteExam(seed) {
  const { route, info } = MAP;
  const goals = route.filter((st) => st.goal).map((st) => st.kind);
  exams.push({
    seed,
    tags: info.route.tags,
    autobahn: route.filter((st) => st.ab).length,
    streets: new Map(route.map((st) => [st.out, edgeOf(st).len])),
    way: route.map((st) => st.out).join(),
    order: goals.join(),
    finish: route.at(-1).out,
  });
}

const failures = [];
const attempt = (check) => {
  try {
    check();
  } catch (error) {
    failures.push(error.message);
  }
};

before(() => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    useCity(seed, 'exam');
    noteWorks(`offenbach ${seed}`);
    attempt(() => checkExam(`seed ${seed}`));
    noteExam(seed);
  }
  for (const seed of CITY_ONLY) {
    useCity(seed, 'city');
    attempt(() => checkExam(`seed ${seed} without the Autobahn`));
  }
  for (const seed of [1, 2, 3]) {
    realTown('frankfurt', seed);
    noteWorks(`frankfurt ${seed}`);
  }
});
after(closeCity);

test('every seed gets an exam of 30 minutes at most with a 30 zone, a country road, the emergency stop and a last task', () => {
  assert.deepEqual(failures, []);
});

test('two seeds rarely share their streets, the order of the goals or the place to finish', () => {
  const different = (key) => new Set(exams.map((exam) => exam[key])).size;
  assert.ok(different('way') >= SEEDS - 1, `${different('way')} different ways`);
  assert.ok(different('order') >= 5, `${different('order')} orders of the goals`);
  assert.ok(different('finish') >= 8, `${different('finish')} places to finish`);
  const total = (streets) => sum([...streets.values()], (len) => len);
  const shared = [];
  for (const [k, { streets: a }] of exams.entries())
    for (const { streets: b } of exams.slice(k + 1)) {
      const common = sum([...a], ([id, len]) => (b.has(id) ? len : 0));
      shared.push(common / Math.min(total(a), total(b)));
    }
  shared.sort((a, b) => a - b);
  const median = shared[Math.floor(shared.length / 2)];
  assert.ok(median < 0.5, `half of all pairs share ${Math.round(median * 100)} % or more`);
});

test('every exam has a country road, and some have the Autobahn too', () => {
  for (const { seed, tags, autobahn } of exams) {
    assert.ok(tags.includes('landstrasse'), `seed ${seed}`);
    assert.equal(autobahn, tags.includes('autobahn') ? 1 : 0, `seed ${seed}`);
  }
  const withAutobahn = exams.filter((exam) => exam.autobahn).map(({ seed }) => seed);
  assert.ok(withAutobahn.length >= 3 && withAutobahn.length <= 10, `Autobahn with the seeds ${withAutobahn}`);
  for (const seed of AUTOBAHN_SEEDS) assert.ok(withAutobahn.includes(seed), `seed ${seed} is used by other tests`);
});

test('roadworks and delivery vans never narrow a street with a cycle lane or with several lanes per direction', () => {
  assert.deepEqual(worksInTheWay, []);
});
