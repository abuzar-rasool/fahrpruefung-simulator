import test from 'node:test';
import assert from 'node:assert/strict';
import { DT } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { P } from '../../js/sim/player.js';
import { RUN } from '../../js/sim/situation-plan.js';
import { situationOf } from '../../js/sim/situations.js';
import { TR, trafficInit, trafficStep } from '../../js/sim/traffic.js';
import { useRoute } from '../helpers/mock-test.js';
import { driveWithCare, driveWithoutLooking, placesOnMap } from '../helpers/planned-place.js';
import {
  brakeForRed,
  cycleLaneEndsAt,
  cyclistBehind,
  isBeside,
  laneTo,
  leftLanesWithSameExit,
  lightFor,
  putAtLight,
  straightOn,
  toTheEdge,
  turnsRed,
  waitWithCyclist,
  watchCyclist,
  waysAtLights,
} from '../helpers/red-light.js';

const PLACES = 3;
const COMES_FROM = 28;

const roomBeside = (c, back) => {
  const lane = laneTo(c);
  return toTheEdge({ e: c.in, idx: c.inIdx }, lane.at(lane.len - back)) - P.wid / 2;
};
const between = (least, most) => (c) =>
  !c.in.blane && [0, 10, 20, 30].every((back) => roomBeside(c, back) >= least && roomBeside(c, back) <= most);
const withRoom = between(1, 2.2);
const withoutRoom = between(0.2, 0.8);
const usual = ({ out, outIdx }) => !out.vb && out.lane[outIdx].len > 30;
const roomToCome = (c) => laneTo(c).len > COMES_FROM + 15;
const longEnough = (c) => roomToCome(c) && usual(c);
const usualWays = () => waysAtLights().filter(longEnough);
const goesStraight = (c) => c.turn === 'straight' && Math.abs(c.poly.turn(0, c.poly.len)) < 0.1;
const staysStraight = (c) => goesStraight(c) && Math.abs(c.out.lane[c.outIdx].turn(0, 20)) < 0.1;
const turnsFromSameLane = (c) => c.turn === 'right' && !!straightOn(c) && laneTo(straightOn(c)) === laneTo(c);
const besideCycleLane = (c) => situationOf('bikeRight').who(c);
const cyclistIsGone = (bike) => !!bike.lastConn && !bike.conn;
const followsClose = (_, seconds) => seconds > 3.5;

function ridesSafely({ gap, edge, brake }, where, most = 3) {
  assert.ok(gap > 0.2, `${where}: ${gap.toFixed(2)} m to a car`);
  assert.ok(edge > 0.25, `${where}: ${edge.toFixed(2)} m to the edge of the road`);
  assert.ok(brake > -most, `${where}: brakes with ${brake.toFixed(1)} m/s²`);
}

function goesFirst({ beside, first, faults }, where) {
  assert.ok(beside > 1, `${where}: beside the learner for ${beside.toFixed(1)} s`);
  assert.equal(first, 'cyclist', where);
  assert.deepEqual(faults, [], where);
}

function isOneMistake({ beside, faults }, where) {
  assert.ok(beside > 1, `${where}: beside the learner for ${beside.toFixed(1)} s`);
  assert.deepEqual(
    faults.filter((fault) => !fault.startsWith('crash')),
    ['rowH2'],
    where,
  );
}

const SAME_LANE = { fits: (c) => withRoom(c) && turnsFromSameLane(c), options: {} };
const CYCLE_LANE = { fits: besideCycleLane, options: { onCycleLane: true, metres: 12 } };
const LEFT_LANE = {
  ways: leftLanesWithSameExit,
  fits: (c) => roomToCome(c) && roomToCome(straightOn(c)) && !c.out.vb,
  check({ beside, first, faults, brake }, where) {
    assert.ok(beside > 1, `${where}: beside the learner for ${beside.toFixed(1)} s`);
    assert.deepEqual({ first, faults }, { first: 'car', faults: [] }, where);
    assert.ok(brake > -3, `${where}: brakes with ${brake.toFixed(1)} m/s²`);
  },
};
const CASES = [
  {
    name: 'a cyclist rolls up beside the learner at a red light and goes first when the learner turns right',
    ...SAME_LANE,
    goes: cyclistIsGone,
    check(seen, where) {
      goesFirst(seen, where);
      ridesSafely(seen, where);
    },
  },
  {
    name: 'a cyclist waits behind the learner where there is no room beside the car',
    fits: (c) => withoutRoom(c) && goesStraight(c),
    check({ beside, first, faults }, where) {
      assert.deepEqual({ beside, first, faults }, { beside: 0, first: 'car', faults: [] }, where);
    },
  },
  {
    name: 'who drives straight on at green beside a cyclist gets no fault for the small gap',
    fits: (c) => withRoom(c) && staysStraight(c),
    check({ beside, faults }, where) {
      assert.ok(beside > 1, `${where}: beside the learner for ${beside.toFixed(1)} s`);
      assert.deepEqual(faults, [], where);
    },
  },
  {
    name: 'who drives on from the left lane beside a cyclist gets no fault, and the cyclist follows calmly',
    ...LEFT_LANE,
    options: { most: 3.8 },
  },
  { name: 'the cyclist also follows calmly when the learner only rolls', ...LEFT_LANE, options: { most: 2 } },
  { name: 'turning right in front of a cyclist in the same lane is one mistake', ...SAME_LANE, check: isOneMistake },
  { name: 'turning right in front of a cyclist on the cycle lane is one mistake', ...CYCLE_LANE, check: isOneMistake },
  { name: 'waiting for a cyclist on the cycle lane is right', ...CYCLE_LANE, goes: cyclistIsGone, check: goesFirst },
  { name: 'turning right close behind the cyclist is right', ...CYCLE_LANE, goes: followsClose, check: goesFirst },
];

const citiesWith = new Map(CASES.map(({ name }) => [name, 0]));
const cities = CITIES.filter(({ mockTest }) => mockTest);
for (const city of cities)
  for (const { name, ways = usualWays, fits, options, goes, check } of CASES)
    test(`${city.id}: ${name}`, (t) => {
      useRoute(city, 1);
      trafficInit(P);
      let tried = 0;
      for (const c of ways().filter(fits)) {
        const seen = waitWithCyclist(c, { ...options, goes });
        if (!seen.found) continue;
        check(seen, c.id);
        if (++tried === PLACES) break;
      }
      if (tried) citiesWith.set(name, citiesWith.get(name) + 1);
      else t.skip('no such place');
    });

const LANE_ENDS =
  'where the cycle lane ends at a red light, a cyclist rides on or waits behind the learner, always calmly';
const USUAL_STOP = 5;
citiesWith.set(LANE_ENDS, 0);
for (const city of cities)
  test(`${city.id}: ${LANE_ENDS}`, (t) => {
    useRoute(city, 1);
    trafficInit(P);
    const places = waysAtLights().filter((c) => c.turn === 'straight' && cycleLaneEndsAt(c) && laneTo(c).len > 100);
    const tried = places.slice(0, PLACES).flatMap((c) =>
      [2, 10, 18].flatMap((stop) =>
        [4, 14, 24].map((behind) => {
          const seen = brakeForRed(c, { stop, behind });
          if (!seen.found) return false;
          const where = `${c.id}, ${behind} m behind a learner who stops ${stop} m before the line`;
          ridesSafely(seen, where, USUAL_STOP);
          assert.deepEqual(seen.faults, [], where);
          return true;
        }),
      ),
    );
    if (tried.some(Boolean)) citiesWith.set(LANE_ENDS, citiesWith.get(LANE_ENDS) + 1);
    else t.skip('no such place');
  });

const CARS_AFTER_GREEN = 12;
function queueWithCyclist(c) {
  setRng(mulberry32(1));
  trafficInit();
  Object.assign(TR, { player: null, density: 0, veh: [], parked: [], peds: [], trams: [], ab: [] });
  const light = turnsRed(c);
  const cars = [0, 6.5].map((behind) => putAtLight('car', c, behind));
  const bike = cyclistBehind(c, COMES_FROM);
  const { seen, step } = watchCyclist(c, () => cars);
  for (let green = 0; light.found && green < CARS_AFTER_GREEN; green += lightFor(c) === 'g' ? DT : 0) {
    trafficStep(DT);
    step(bike);
  }
  light.restore();
  return { ...seen, found: light.found };
}

const ALSO_CARS = 'other cars that turn right let the cyclist beside them go first';
citiesWith.set(ALSO_CARS, 0);
for (const city of cities)
  test(`${city.id}: ${ALSO_CARS}`, (t) => {
    useRoute(city, 1);
    const places = waysAtLights().filter((c) => longEnough(c) && SAME_LANE.fits(c));
    const tried = places.slice(0, PLACES).map((c) => {
      const seen = queueWithCyclist(c);
      if (!seen.found) return false;
      assert.equal(seen.first, 'cyclist', c.id);
      ridesSafely(seen, c.id);
      return true;
    });
    if (tried.some(Boolean)) citiesWith.set(ALSO_CARS, citiesWith.get(ALSO_CARS) + 1);
    else t.skip('no such place');
  });

function driveToRed(planned, drive) {
  const { conn } = planned;
  let light = null;
  let beside = 0;
  const watch = () => {
    if (!light && P.apNode === conn.node && P.e === conn.in && P.apDist < 35) light = turnsRed(conn);
    const [bike] = RUN.now?.actors ?? [];
    if (light && lightFor(conn) !== 'g' && P.v < 0.3 && bike?.v < 0.3 && isBeside(bike)) beside += DT;
  };
  const seen = drive(planned, { watch });
  light?.restore();
  return { ...seen, beside, red: !!light?.found };
}

const PLANNED = 'the cyclist of a mock test also comes while the learner waits at red';
citiesWith.set(PLANNED, 0);
for (const city of cities)
  test(`${city.id}: ${PLANNED}`, (t) => {
    useRoute(city, 1);
    const places = placesOnMap('bikeRight').filter(({ conn }) => conn.node.type === 'light');
    for (const planned of places.take(PLACES)) {
      const careful = driveToRed(planned, driveWithCare);
      if (!careful.red || careful.state !== 'met') continue;
      assert.ok(careful.beside > 1, `${planned.conn.id}: ${careful.beside.toFixed(1)} s`);
      assert.deepEqual(careful.codes, [], planned.conn.id);
      const careless = driveToRed(planned, driveWithoutLooking);
      assert.ok(careless.codes.includes('rowH'), `${planned.conn.id}: ${careless.codes}`);
      citiesWith.set(PLANNED, citiesWith.get(PLANNED) + 1);
      return;
    }
    t.skip('no such place');
  });

test('the examples above cover every case in at least three cities', () => {
  for (const [name, count] of citiesWith) assert.ok(count >= 3, `${name}: ${count}`);
});
