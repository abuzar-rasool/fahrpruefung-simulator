import test from 'node:test';
import assert from 'node:assert/strict';
import { bendsOf } from '../../js/core/bends.js';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { ms } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { EX, exStep } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { RUN } from '../../js/sim/situation-plan.js';
import { SURPRISE, surpriseCame, surpriseDue, surpriseInit } from '../../js/sim/surprises.js';
import { TR, mkVeh, placeOnLane } from '../../js/sim/traffic.js';
import { exam, onTheRoad } from '../helpers/game.js';
import { driveStreet } from '../helpers/learner.js';
import { useRoute } from '../helpers/mock-test.js';
import { behindParkedCar } from '../helpers/road-watch.js';

const DT = 1 / 60;
const KINDS = ['braking', 'child', 'door', 'hurry'];

test('one mock test in three has one surprise and the others have none, decided by the route number', () => {
  const first = Object.fromEntries(KINDS.map((kind) => [kind, 0]));
  const routes = 900;
  let some = 0;
  for (MAP.seed = 1; MAP.seed <= routes; MAP.seed++) {
    surpriseInit('exam');
    const { left, order, from } = SURPRISE;
    assert.ok(left === 0 || left === 1);
    assert.deepEqual([...order].sort(), KINDS);
    assert.ok(from >= 240 && from <= 900);
    surpriseInit('exam');
    assert.deepEqual([SURPRISE.left, SURPRISE.order, SURPRISE.from], [left, order, from]);
    some += left;
    if (left) first[order[0]]++;
  }
  assert.ok(Math.abs(some / routes - 1 / 3) < 0.05, `${some} of ${routes}`);
  for (const kind of KINDS) assert.ok(first[kind] > some / 8, `${kind} comes first in ${first[kind]} of ${some}`);
});

test('free roam has a surprise every ten minutes at most, and another one each time', () => {
  surpriseInit('free');
  const came = [];
  for (let t = 0; t < 7200; t++) {
    const kind = KINDS.find((k) => surpriseDue(k, t));
    if (!kind) continue;
    surpriseCame(kind, t);
    came.push({ kind, t });
  }
  assert.ok(came[0].t >= 120 && came.length >= 10);
  for (const [i, { kind, t }] of came.slice(1).entries()) {
    assert.ok(t - came[i].t >= 600);
    assert.notEqual(kind, came[i].kind);
  }
});

function carAheadBrakes(change = () => {}, seconds = 5) {
  exam(7);
  onTheRoad(12);
  const L = mkVeh('car');
  placeOnLane(L, P.e, P.dir, 5);
  const d = 20 + (L.len + P.len) / 2;
  Object.assign(L, { x: P.x + d * Math.cos(P.h), z: P.z + d * Math.sin(P.h), h: P.h, v: 12 });
  TR.veh.push(L);
  EX.started = true;
  Object.assign(SURPRISE, { left: 1, order: ['braking'], from: 0 });
  change(L);
  for (let t = 0; t < seconds; t += DT) {
    exStep(DT);
    if (L.sb > 0) return true;
  }
  return false;
}

test('no surprise in the first minute, or shortly before, during or after a task or a planned situation', () => {
  try {
    assert.ok(carAheadBrakes());
    assert.ok(!carAheadBrakes(() => Object.assign(EX.plan[1], { task: 'gb' })));
    assert.ok(!carAheadBrakes(() => (RUN.plan = [{ step: EX.plan[1] }])));
    assert.ok(!carAheadBrakes(() => (EX.busyT = 0)));
    assert.ok(carAheadBrakes(() => (EX.busyT = 0), 40));
    assert.ok(!carAheadBrakes(() => (EX.pullOutT = 0)));
    assert.ok(!carAheadBrakes((car) => (car.over = { st: 'out' })));
    assert.ok(!carAheadBrakes(() => (SIM.lesson = { id: 'left' })));
  } finally {
    SIM.lesson = null;
    RUN.plan = [];
  }
});

const WEATHER = { dry: null, wet: { wet: true, rain: false } };
const quietStreet = (e) =>
  e.sw && !e.noAI && !e.narrow && !e.cut && !e.bike && !e.bus && !e.zebraNear && e.zebra == null;
const noTightBend = (e) => bendsOf(e.lane[0]).every(({ turn }) => turn < 0.45);
const EVENTS = {
  child: {
    street: (e) => e.zone && e.limit === 30 && quietStreet(e) && e.core.len > 100,
    happens: () => TR.peds.some((p) => p.child || p.ball),
    hidden: () => TR.peds.filter((p) => p.child || p.ball).every(behindParkedCar),
  },
  door: {
    street: (e) => !e.zone && !e.oneway && e.limit <= 50 && quietStreet(e) && e.core.len > 150,
    happens: () => EX.doorEv?.c.door > 0.2,
    hidden: () => true,
  },
  braking: {
    street: (e) => !e.oneway && e.limit === 50 && quietStreet(e) && e.core.len > 230 && noTightBend(e),
    begin() {
      const car = mkVeh('car');
      const { len } = P;
      placeOnLane(car, P.e, P.dir, P.e.lane[P.dir].project(P.x, P.z).s + P.v * 1.4 + (len + car.len) / 2);
      Object.assign(car, { v: P.v, v0f: 0.95, aggr: false });
      TR.veh = [car];
    },
    happens: () => TR.veh.some((v) => v.sb > 0),
    hidden: () => true,
  },
};

function meets(kind) {
  const { street, happens, hidden, begin = () => {} } = EVENTS[kind];
  for (const e of MAP.edgeList.filter(street)) {
    let fair = null;
    let calm = 0;
    const force = () => {
      begin();
      Object.assign(SURPRISE, { left: 1, order: [kind], from: 0 });
    };
    const watch = (t) => {
      if (happens()) fair ??= hidden();
      calm = P.v < 0.1 ? calm + DT : 0;
      return (fair == null && t > 9) || calm > 3;
    };
    const spot = { edgeId: e.id, dir: 0, s: 6, v: ms(e.limit) * 0.95 };
    driveStreet(spot, { alarm: happens, begin: force, watch });
    if (fair != null)
      return { street: e.id, fair, crash: EX.crash?.en ?? null, faults: EX.faults.filter((f) => f.sev > 0) };
  }
  return null;
}

for (const city of CITIES.filter(({ mockTest }) => mockTest))
  test(`${city.id}: a driver who brakes after a second stops in time for a child, a door and a braking car, dry and wet`, () => {
    useRoute(city, 1);
    try {
      for (const weather of Object.keys(WEATHER))
        for (const kind of Object.keys(EVENTS)) {
          SIM.env = WEATHER[weather];
          const drive = meets(kind);
          const name = `${kind}, ${weather}`;
          assert.ok(drive, `${name}: never came`);
          assert.equal(drive.fair, true, `${name}: appears in view`);
          assert.equal(drive.crash, null, name);
          assert.deepEqual(
            drive.faults.filter((f) => f.sev > 1).map((f) => f.code),
            [],
            `${name} on ${drive.street}`,
          );
        }
    } finally {
      SIM.env = null;
    }
  });
