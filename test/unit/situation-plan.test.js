import test from 'node:test';
import assert from 'node:assert/strict';
import { closuresOf } from '../../js/core/closures.js';
import { defaultProgress, recordDrive } from '../../js/core/learning.js';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { JAM } from '../../js/sim/jam.js';
import { RUN, planRoute, stretches } from '../../js/sim/situation-plan.js';
import { startRun } from '../../js/sim/situation-run.js';
import { SITUATIONS } from '../../js/sim/situations.js';
import { useRoute } from '../helpers/mock-test.js';
import { openOneWays } from '../helpers/one-way.js';

const MOST = { rvl: 2, left: 2, side: 1, turn: 1, rider: 1, meet: 1 };
const APART = { any: 200, same: 600, rest: 100 };
const AWAY = 80;

const inShort = (plan) => plan.map(({ id, at }) => `${id} after ${Math.round(at)} m`);
const kindsOf = (plan) => {
  const had = { rvl: 0, left: 0, side: 0, turn: 0, rider: 0, meet: 0 };
  for (const { kind } of plan) had[kind]++;
  return had;
};

function spreadOut(plan) {
  for (const [i, a] of plan.entries())
    for (const b of plan.slice(i + 1)) {
      const room = Math.max(a.id === b.id ? APART.same : APART.any, b.last + APART.rest);
      assert.ok(b.at - a.at >= room, `${a.id} and ${b.id} are ${Math.round(b.at - a.at)} m apart`);
    }
}

function keepsAway(plan) {
  const { traps } = closuresOf(MAP);
  for (const { st, c, line } of stretches(MAP, EX.plan)) {
    const what = st.task || (st === JAM.step && 'jam') || (c && traps[`${st.node}|${c.in.id}`] && 'sign');
    if (what) for (const p of plan) assert.ok(line - p.at > AWAY || p.at > line, `${p.id} just before: ${what}`);
  }
}

const LEARNER = recordDrive(
  defaultProgress(),
  0,
  SITUATIONS.map(({ id }, i) => ({ id, state: i % 2 ? 'missed' : 'met' })),
);

const ROUTE_WITH_ROOM = { bamberg: 2 };

for (const city of CITIES.filter(({ mockTest }) => mockTest))
  test(`${city.id}: the route number alone decides on at most six traffic situations, spread over the mock test`, () => {
    useRoute(city, ROUTE_WITH_ROOM[city.id] ?? 1);
    setRng(mulberry32(3));
    startSimDrive('exam');
    const plan = RUN.plan;
    assert.ok(plan.length >= 1 && plan.length <= 6, inShort(plan).join(', '));
    const had = kindsOf(plan);
    for (const kind of Object.keys(MOST)) assert.ok(had[kind] <= MOST[kind], `${had[kind]} of ${kind}`);
    spreadOut(plan);
    keepsAway(plan);
    const first = inShort(plan);

    setRng(mulberry32(99));
    SIM.learned = LEARNER;
    startSimDrive('exam');
    SIM.learned = null;
    assert.deepEqual(inShort(RUN.plan), first);

    const more = planRoute(MAP, EX.plan, 2);
    spreadOut(more);
    assert.ok(more.length >= plan.length && more.length <= 12, 'with hints there may be twice as many');
    for (const { id } of plan) {
      const often = (need) => planRoute(MAP, EX.plan, 2, need).filter((q) => q.id === id).length;
      assert.ok(often((q) => (q === id ? 3 : 1)) >= often((q) => (q === id ? 1 : 3)), `with hints ${id} comes by need`);
    }
  });

for (const city of CITIES.filter(({ mockTest }) => mockTest))
  test(`${city.id}: at least nine in ten of the first 30 mock tests have a traffic situation`, () => {
    const planned = Array.from({ length: 30 }, (_, k) => {
      useRoute(city, k + 1);
      startSimDrive('exam');
      return RUN.plan.length;
    });
    assert.ok(planned.filter(Boolean).length >= 27, planned.join(', '));
  });

const CYCLISTS = { rider: 'a cyclist at a right turn', meet: 'a cyclist who may ride against a one-way street' };
for (const [kind, who] of Object.entries(CYCLISTS))
  test(`${who} comes in some mock tests only, with hints in each one that has room for it`, () => {
    const comes = (seed, share) => planRoute({ ...MAP, seed }, EX.plan, share).some((p) => p.kind === kind);
    const outOf20 = (share) => Array.from({ length: 20 }, (_, k) => comes(1000 * k, share)).filter(Boolean).length;
    const hasRoom = (city, seed) => {
      useRoute(city, seed);
      openOneWays();
      startSimDrive('exam');
      return comes(MAP.seed, 2) && outOf20(2) === 20;
    };
    const found = CITIES.find((city) => city.mockTest && [1, 2, 3, 4, 5, 6].some((seed) => hasRoom(city, seed)));
    assert.ok(found);
    assert.ok(outOf20(1) > 4 && outOf20(1) < 16, `${found.id}: ${outOf20(1)} of 20`);
  });

test('free roam plans nothing ahead', () => {
  startRun('free');
  assert.deepEqual(RUN.plan, []);
});
