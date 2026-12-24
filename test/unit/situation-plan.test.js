import test from 'node:test';
import assert from 'node:assert/strict';
import { closuresOf } from '../../js/core/closures.js';
import { MAP } from '../../js/core/map.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { JAM } from '../../js/sim/jam.js';
import { RUN, planRoute, stretches } from '../../js/sim/situation-plan.js';
import { startRun } from '../../js/sim/situation-run.js';
import { useRoute } from '../helpers/mock-test.js';

const MOST = { rvl: 2, left: 2, side: 1, turn: 1 };
const APART = { any: 200, same: 600 };
const AWAY = 80;

const inShort = (plan) => plan.map(({ id, at }) => `${id} after ${Math.round(at)} m`);
const kindsOf = (plan) => {
  const had = { rvl: 0, left: 0, side: 0, turn: 0 };
  for (const { kind } of plan) had[kind]++;
  return had;
};

function spreadOut(plan) {
  for (const [i, a] of plan.entries())
    for (const b of plan.slice(i + 1)) {
      const room = a.id === b.id ? APART.same : APART.any;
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

for (const city of CITIES.filter(({ mockTest }) => mockTest))
  test(`${city.id}: the route number alone decides on at most six traffic situations, spread over the mock test`, () => {
    useRoute(city, 1);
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
    startSimDrive('exam');
    assert.deepEqual(inShort(RUN.plan), first);

    const more = planRoute(MAP, EX.plan, 2);
    spreadOut(more);
    assert.ok(more.length >= plan.length && more.length <= 12, 'with hints there may be twice as many');
  });

test('free roam plans nothing ahead', () => {
  startRun('free');
  assert.deepEqual(RUN.plan, []);
});
