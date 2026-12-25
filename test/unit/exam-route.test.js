import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAP, START, setCityGraph } from '../../js/core/map.js';
import { useBayTable } from '../../js/core/bays.js';
import { mapOf, worldOf } from '../../js/core/place-maps.js';
import { testFile, testNumber } from '../../js/core/world-format.js';
import { PLACES } from '../../js/data/places.js';
import { isCountryRoad, planSeconds } from '../../js/core/exam-route.js';
import { EX, EXAM_MAX_S, exInit, exStep } from '../../js/sim/examiner.js';
import { clockExit } from '../../js/sim/exam-clock.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, trafficInit, updatePlayerNav } from '../../js/sim/traffic.js';
import { AUTOBAHN_SEEDS, CITY_GRAPH, useCity } from '../helpers/fingerprint.js';
import { closeCity } from '../helpers/exam-drive.js';
import { assertDrivable, edgeOf, tasksOf } from '../helpers/exam-plan.js';
import { carAtStart, town } from '../helpers/game.js';
import { realTown } from '../helpers/real-town.js';
import { alwaysAutobahn } from '../../tools/plan_routes.js';

const inCity = (name, run) =>
  test(name, () => {
    try {
      run();
    } finally {
      closeCity();
    }
  });
function useOtherCity() {
  const PARKING_LOT = 32;
  const graph = JSON.parse(fs.readFileSync(CITY_GRAPH, 'utf8'));
  Object.assign(graph, { id: 'elsewhere', site: undefined, gate: undefined });
  for (const e of graph.edges) e[3] &= ~PARKING_LOT;
  setCityGraph(graph);
  Object.assign(MAP, { town: graph.id, city: true, cityOnly: true, built: false, route: [] });
}

inCity('a city without a test-centre yard gets exams that start in one of its streets', () => {
  useOtherCity();
  const routes = new Set();
  for (const seed of [1, 2, 3]) {
    town(seed);
    assert.ok(MAP.route.length > 10, `seed ${seed}: ${MAP.route.length} steps`);
    assert.ok(!MAP.edges[START.edge].lot);
    assertDrivable(MAP.edges[START.edge], MAP.route, `seed ${seed}`);
    assert.ok(tasksOf(MAP.route).includes('gb'));
    routes.add(MAP.route.map((st) => st.out).join());
  }
  assert.equal(routes.size, 3);
});

const START_NUMBERS = 12;
const SLOW_CITIES = { paderborn: 6 };
const FEWEST_STORED = 10;
const streetsOf = (route) => route.map((st) => st.out).join();
const publicFile = (...at) => new URL(['../../public', ...at].join('/'), import.meta.url);
const readFile = (...at) => JSON.parse(fs.readFileSync(publicFile(...at), 'utf8'));

function plannedRoutes(pack, count) {
  realTown(pack);
  useBayTable(readFile('towns', pack, 'v1', 'bays.json'));
  return alwaysAutobahn(() =>
    Array.from({ length: count }, (_, k) => {
      Object.assign(MAP, { cityOnly: false, built: false, route: [] });
      town(k + 1);
      return streetsOf(MAP.route);
    }),
  );
}

for (const place of PLACES.filter(({ testCentre }) => testCentre)) {
  const map = mapOf(place);
  if (worldOf(place))
    test(
      `${place.id}: the stored mock tests all have different routes, and the next number is always another one`,
      { skip: !fs.existsSync(publicFile('worlds', map, 'world.json')) && 'fetch the map with npm run maps' },
      () => {
        const world = readFile('worlds', map, 'world.json');
        const count = world.tests[place.id];
        assert.ok(count >= FEWEST_STORED, `${count} mock tests`);
        const stored = Array.from({ length: count }, (_, k) =>
          streetsOf(readFile('worlds', map, testFile(place.id, k + 1)).route),
        );
        assert.equal(new Set(stored).size, count);
        for (let seed = 1; seed <= 48; seed++)
          assert.notEqual(testNumber(world, place.id, seed), testNumber(world, place.id, seed + 1));
      },
    );
  else
    inCity(
      `${place.id}: mock tests with different start numbers never have the same route, also with the Autobahn`,
      () => {
        const count = SLOW_CITIES[map] || START_NUMBERS;
        assert.equal(new Set(plannedRoutes(map, count)).size, count);
      },
    );
}

inCity('the city-only drive never plans the Autobahn', () => {
  useCity(AUTOBAHN_SEEDS[0], 'city');
  assert.ok(MAP.route.length && !MAP.route.some((st) => st.ab));
});

function lateDrive(seed, seconds) {
  useCity(seed, 'exam');
  carAtStart();
  trafficInit(P);
  exInit('exam', P);
  TR.veh.length = 0;
  EX.started = true;
  EX.t = seconds;
  EX.clock.driven = seconds;
  let at = MAP.edges[START.edge];
  const kinds = () => EX.plan.filter((st) => st.goal).map((st) => st.kind);
  const cross = () => {
    const st = EX.plan.shift();
    const n = MAP.nodes[st.node];
    const out = edgeOf(st);
    clockExit(n, at, out);
    at = out;
    assertDrivable(at, EX.plan, `${Math.round(seconds)} s late`);
  };
  return { cross, kinds, left: () => planSeconds(MAP, at, 0, EX.plan, 0) };
}

inCity('a driver in good time keeps the whole route', () => {
  const drive = lateDrive(5, 60);
  const before = drive.kinds();
  for (let k = 0; k < 3; k++) drive.cross();
  assert.deepEqual(drive.kinds(), before.slice(-drive.kinds().length));
  assert.ok(before.length - drive.kinds().length <= 1, 'only the goal just passed is gone');
  assert.deepEqual(EX.clock.dropped, []);
});

inCity(
  'a late driver first gets a nearer finish, then loses turning round, then the emergency stop, never the end',
  () => {
    const seed = [12, 13, 15, 16].find((s) => {
      useCity(s, 'exam');
      return tasksOf(MAP.route).includes('turn');
    });
    assert.ok(seed, 'a route with turning round');
    const planned = MAP.info.route.min * 60;
    const drive = lateDrive(seed, EXAM_MAX_S - planned + 60);
    for (let k = 0; k < 2; k++) drive.cross();
    assert.ok(drive.left() < planned - 40, 'a shorter way');
    assert.ok(drive.kinds().includes('gb') && drive.kinds().includes('fast'));
    EX.t = EXAM_MAX_S - 500;
    EX.clock.driven = EX.t;
    for (let k = 0; k < 2; k++) drive.cross();
    assert.ok(EX.clock.dropped.includes('turn'), 'left out: ' + EX.clock.dropped);
    assert.equal(drive.kinds().at(-1), 'last');
    assert.ok(EX.plan.at(-1).task, 'still ends with a task');
  },
);

inCity(
  'when the last task is out of reach the examiner asks for a safe stop, ends at a standstill and names what is missing',
  () => {
    useCity(2, 'exam');
    const e = MAP.edgeList.find(
      (x) => x.kind === 'town' && x.sw && !x.oneway && !x.narrow && !x.bay && x.core.len > 200,
    );
    const q = e.lane[0].at(30);
    playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 8);
    trafficInit(P);
    exInit('exam', P);
    TR.veh.length = 0;
    EX.started = true;
    updatePlayerNav(P);
    P.navEv.length = 0;
    const said = [];
    EX.onSay = (de) => said.push(de);
    EX.t = EXAM_MAX_S - 30;
    exStep(1 / 60, null);
    assert.equal(EX.task?.type, 'halt');
    assert.match(said.at(-1), /^Die Prüfungszeit ist um\. Bitte halten Sie/);
    assert.equal(EX.phase, 'drive', 'no end while the car is moving');
    P.v = 0;
    P.sv = 0;
    for (let k = 0; k < 90 && EX.phase === 'drive'; k++) exStep(1 / 60, null);
    EX.onSay = null;
    assert.equal(EX.phase, 'done');
    const note = EX.faults.find((f) => f.code === 'timeout');
    assert.equal(note.sev, 0);
    assert.match(note.de, /Landstraße/);
    assert.match(note.en, /emergency stop/);
  },
);

inCity(
  'a late driver who already had a country road on a way of their own does not have to take the planned one',
  () => {
    let shorter = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const drive = lateDrive(seed, EXAM_MAX_S - 700);
      assert.ok(drive.kinds().includes('fast'));
      EX.clock.fast = 200;
      drive.cross();
      if (!drive.kinds().includes('fast')) shorter++;
      assert.ok(!EX.clock.dropped.includes('fast'), `seed ${seed}: nothing is missing`);
      assert.equal(drive.kinds().at(-1), 'last');
    }
    assert.ok(shorter > 0, 'no route got shorter without its country road');
  },
);

inCity('when the time runs out on a country road the exam goes on to a safe place instead of ending at speed', () => {
  useCity(2, 'exam');
  const e = MAP.edgeList.find((x) => isCountryRoad(x) && x.core.len > 400);
  const q = e.lane[0].at(60);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 20);
  trafficInit(P);
  exInit('exam', P);
  TR.veh.length = 0;
  EX.started = true;
  updatePlayerNav(P);
  P.navEv.length = 0;
  for (const late of [1, 60, 110]) {
    EX.t = EXAM_MAX_S + late;
    exStep(1 / 60, null);
    assert.equal(EX.phase, 'drive', `${late} s after the end of the time`);
    assert.equal(EX.task, null, 'no stop on a country road');
  }
});
