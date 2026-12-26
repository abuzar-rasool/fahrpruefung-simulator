import test from 'node:test';
import assert from 'node:assert/strict';
import { markSolids, solidLines } from '../../js/core/road-lines.js';
import { MAP } from '../../js/core/map.js';
import { ms, mulberry32 } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { JAM, jamStep, stageJam } from '../../js/sim/jam.js';
import { P } from '../../js/sim/player.js';
import { TRAMS } from '../../js/sim/trams.js';
import { TR, mkVeh, navInfo, placeOnLane, stepVeh } from '../../js/sim/traffic.js';
import { DT, moveTo, putCar, useTown } from '../helpers/district.js';
import { seedRng } from '../helpers/game.js';
import { drive } from '../helpers/scene-driver.js';
import { streetOf, useSceneTown } from '../helpers/scene-town.js';
import { cyclist, tramOn } from '../helpers/scene-traffic.js';
import { demoFrom } from '../helpers/topic-drive.js';

const KINDS = ['zone', 'town', 'main', 'land'];
const PER_KIND = 2;
const RIDES = { carLane: true, vb: 4.6, v: 4.6 };
const DRIVES = { v0f: 0.96, aggr: false, v: 7 };
const EDGE = -0.55;
const BEHIND = 24;
const TOGETHER = 12;
const PASS_TAKES = 20;

test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

const evenly = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);
const twoWay = (e) => !e.oneway && !e.noAI && !e.blane && e.lane[0].len > 170;
const withoutStop = (e) => twoWay(e) && !e.bus;
const roomNeeded = (e) => (e.kind === 'land' ? 2 : 1.5);

function clearRoad() {
  Object.assign(TR, { veh: [], ab: [], peds: [], parked: [], siren: null, player: null, bus: null });
  TR.time += 100;
}

function onLane(type, e, idx, s, about) {
  const v = Object.assign(mkVeh(type), about);
  placeOnLane(v, e, idx, s);
  TR.veh.push(v);
  return v;
}

function riderAndCar(e, idx, at) {
  const rider = onLane('bike', e, idx, at, RIDES);
  rider.lo = EDGE;
  return { rider, car: onLane('car', e, idx, at - BEHIND, DRIVES) };
}

function riderInFront({ e, idx, s }, metres = TOGETHER) {
  const front = onLane('bike', e, idx, s + metres, RIDES);
  front.lo = EDGE;
  return front;
}
const CYCLISTS = ['a cyclist', 'two cyclists'];
const ridersOf = ({ rider }, who) => (who === 'a cyclist' ? [rider] : [rider, riderInFront(rider)]);

function run(seconds, each) {
  for (let t = 0; t < seconds; t += DT) {
    TR.time += DT;
    for (const v of TR.veh) {
      stepVeh(v, DT);
      navInfo(v);
    }
    if (each(t)) return t;
  }
  return seconds;
}

const seenFrom = (w, v) => ({
  along: (v.x - w.x) * Math.cos(w.h) + (v.z - w.z) * Math.sin(w.h),
  left: (v.x - w.x) * Math.sin(w.h) - (v.z - w.z) * Math.cos(w.h),
});
const outOf = (v) => -v.poly.project(v.x, v.z).d;
const lineAhead = (v) => {
  if ((v.conn || v.next)?.node.type === 'pass') return Infinity;
  return v.conn ? 0 : v.poly.len - v.s - v.len / 2;
};

function watchPass({ rider, car }) {
  const reach = (car.len + rider.len) / 2;
  const side = (car.wid + rider.wid) / 2;
  const seen = {
    overtakes: false,
    ahead: false,
    passed: false,
    moved: 0,
    room: Infinity,
    cutIn: Infinity,
    hardest: 0,
    signalled: 0,
    signalledBack: 0,
    offRoad: false,
    line: Infinity,
  };
  return {
    seen,
    look() {
      const { along, left } = seenFrom(rider, car);
      const out = outOf(car);
      seen.overtakes ||= !!car.over;
      if (seen.moved < 0.15) seen.signalled = car.ind === -1 ? seen.signalled + DT : 0;
      else if (along > reach && car.ind === 1) seen.signalledBack += DT;
      seen.moved = Math.max(seen.moved, out);
      seen.hardest = Math.min(seen.hardest, car.acc);
      if (Math.abs(along) < reach) seen.room = Math.min(seen.room, left - side);
      if (along > reach && left < side + 0.3) seen.cutIn = Math.min(seen.cutIn, along - reach);
      if (!car.conn && car.e.poly.project(car.x, car.z).dist + car.wid / 2 > car.e.hw) seen.offRoad = true;
      seen.ahead = along > reach && Math.abs(out) < 0.15;
      seen.passed = seen.ahead && seen.overtakes;
      if (seen.passed) seen.line = lineAhead(car);
      return seen.ahead;
    },
  };
}

function watchAll(car, riders) {
  const all = riders.map((rider) => watchPass({ rider, car }));
  return { seen: all.map(({ seen }) => seen), look: () => all.map(({ look }) => look()).every(Boolean) };
}

function goodPass(seen, need, where) {
  assert.ok(seen.room >= need, `${where}: only ${seen.room.toFixed(2)} m of room`);
  assert.ok(seen.cutIn >= 8, `${where}: back in ${seen.cutIn.toFixed(1)} m in front of the cyclist`);
  assert.ok(seen.hardest >= -3, `${where}: brakes with ${seen.hardest.toFixed(1)}`);
  assert.ok(seen.signalled >= 0.8, `${where}: signals ${seen.signalled.toFixed(1)} s before it moves out`);
  assert.ok(seen.signalledBack >= 0.5, `${where}: signals ${seen.signalledBack.toFixed(1)} s on the way back`);
  assert.ok(!seen.offRoad, `${where}: leaves the road`);
  assert.ok(seen.line >= 10, `${where}: back only ${seen.line.toFixed(0)} m before the junction`);
}

const turned = (lane, from, to) => {
  const [a, b] = [lane.at(from), lane.at(to)];
  return Math.acos(Math.min(1, Math.max(-1, a.dx * b.dx + a.dz * b.dz)));
};
function sharpBend(lane) {
  for (let s = 80; s < lane.len - 60; s += 5) if (turned(lane, s, s + 30) > 0.9) return s;
  return null;
}

function putDemoBehindRider(e, idx) {
  seedRng(1);
  TR.density = 0;
  putCar(e, idx, e.lane[idx].len - 10, 7);
  const out = (idx === 0 ? e.nb : e.na).connMap[e.id]?.find((c) => !c.bike && !c.closed);
  EX.plan = out ? [{ node: out.node.id, out: out.out.id, said: true, calledAt: -60 }] : [];
  demoFrom({ dir: idx, s: 8, v: 7 });
  const rider = onLane('bike', e, idx, 32, RIDES);
  rider.lo = EDGE;
  return rider;
}

function demoBehindRider(e, idx, { oncoming, two }) {
  const last = putDemoBehindRider(e, idx);
  const rider = two ? riderInFront(last) : last;
  if (oncoming) onLane('car', e, 1 - idx, Math.max(5, e.lane[1 - idx].len - 8 - oncoming), DRIVES);
  const seen = { passed: false, room: Infinity };
  for (let t = 0; t < 40 && !seen.passed && !EX.crash && P.e === e && !P.jx; t += DT) {
    driveStep(DT, { keySteer: false }, null);
    const { along, left } = seenFrom(rider, P);
    if (Math.abs(along) < (P.len + rider.len) / 2) seen.room = Math.min(seen.room, left - (P.wid + rider.wid) / 2);
    seen.passed = along > 10 && left < 1.4;
  }
  AP.on = false;
  return { ...seen, crash: EX.crash, faults: EX.faults.filter((f) => f.sev > 0).map((f) => f.code) };
}

function askedToStopWhileOvertaking(e) {
  putDemoBehindRider(e, 0);
  let asked = false;
  for (let t = 0; t < (asked ? 90 : 40) && !EX.crash && !(asked && P.v < 0.05); t += DT) {
    driveStep(DT, { keySteer: false }, null);
    if (asked || AP.g.over?.st !== 'out' || AP.g.lo < 1) continue;
    asked = true;
    EX.plan = [];
    EX.task = { type: 'halt', t: EX.t, stillT: 0 };
  }
  AP.on = false;
  return { asked, stands: P.v < 0.05, aside: AP.g.poly.project(P.x, P.z).dist, crash: EX.crash };
}

const DOOR = { ahead: 16, aside: 2.8, warn: 0.5, hold: 5 };
function openDoorAhead({ poly, s }) {
  const q = poly.at(s + DOOR.ahead);
  const c = { type: 'car', len: 4.3, wid: 1.8, door: 0, h: Math.atan2(q.dz, q.dx) };
  Object.assign(c, { x: q.x - q.dz * DOOR.aside, z: q.z + q.dx * DOOR.aside });
  EX.doorEv = { c, t0: EX.t, warn: DOOR.warn, hold: DOOR.hold };
}
function doorOpensWhileOvertaking(e) {
  const rider = putDemoBehindRider(e, 0);
  const seen = { opened: false, stood: false, alone: 0 };
  for (let t = 0; t < 45 && !EX.crash && P.e === e && !P.jx; t += DT) {
    driveStep(DT, { keySteer: false }, null);
    if (!seen.opened && AP.g.over?.st === 'out' && AP.g.lo > 0.6) {
      openDoorAhead(AP.g);
      seen.opened = true;
    }
    seen.stood ||= !!EX.doorEv && P.v < 0.1;
    if (seen.stood && AP.g.lo > 0.5 && seenFrom(rider, P).along < -25) seen.alone += P.v * DT;
  }
  AP.on = false;
  EX.doorEv = null;
  return { ...seen, crash: EX.crash, faults: EX.faults.filter((f) => f.sev > 0).map((f) => f.code) };
}

const START = 30;
const atStart = (e) => [0, 1].map((idx) => ({ e, idx, at: START }));
const overPieces = (e) => ({ e, idx: 0, at: e.lane[0].len - 20, ends: true });
const passes = { atStart: 0, overPieces: 0 };

for (const { id, who } of CITIES.flatMap(({ id }) => CYCLISTS.map((who) => ({ id, who }))))
  test(`cars in ${id} overtake ${who} with enough room and come back calmly`, () => {
    useTown(id);
    const streets = MAP.edgeList.filter(twoWay);
    const some = KINDS.flatMap((kind) =>
      evenly(
        streets.filter((e) => e.kind === kind),
        PER_KIND,
      ),
    );
    const joined = evenly(
      streets.filter((e) => e.nb.type === 'pass'),
      6,
    );
    const before = passes.atStart;
    const pieces = who === 'a cyclist' ? joined.map(overPieces) : [];
    for (const { e, idx, at, ends } of [...some.flatMap(atStart), ...pieces]) {
      clearRoad();
      const scene = riderAndCar(e, idx, at);
      const { seen: all, look } = watchAll(scene.car, ridersOf(scene, who));
      const seen = all.at(-1);
      run(45, () => look() || scene.car.dead || scene.rider.dead);
      const where = `${id} ${e.id}/${idx} from metre ${at.toFixed(0)}`;
      const wasBeside = seen.room < Infinity;
      const drivesBy = (seen.ahead || !seen.overtakes) && wasBeside && seen.room >= roomNeeded(e);
      if (!seen.passed)
        assert.ok(seen.moved < 0.3 || scene.car.over || drivesBy, `${where}: moves out and does not pass`);
      if (!seen.passed) continue;
      passes[ends ? 'overPieces' : 'atStart']++;
      for (const one of all) goodPass(one, roomNeeded(e), where);
    }
    assert.ok(passes.atStart > before, `no car in ${id} overtakes`);
  });

for (const { id } of CITIES) {
  test(`cars in ${id} stay behind a cyclist before a sharp bend and in front of a bridge`, () => {
    useTown(id);
    const long = MAP.edgeList.filter((e) => !e.oneway && !e.noAI && !e.blane && e.lane[0].len > 150);
    const bends = long.map((e) => ({ e, at: sharpBend(e.lane[0]) })).filter(({ at }) => at);
    const bridges = long.flatMap((e) =>
      (e.levels || []).map(([start]) => ({ e, at: start - e.trimA })).filter(({ at }) => at > 40),
    );
    for (const { e, at } of [...evenly(bends, 4), ...evenly(bridges, 12)]) {
      clearRoad();
      const { car } = riderAndCar(e, 0, at - 10);
      run(20, () => {
        if (car.conn || car.s > at + 20) return true;
        assert.ok(outOf(car) < 0.3, `${id} ${e.id}: moves out ${(at - car.s).toFixed(0)} m before metre ${at}`);
        return false;
      });
    }
  });

  test(`the demo drive in ${id} overtakes a cyclist without a mistake, and waits for oncoming traffic`, () => {
    useTown(id);
    const streets = MAP.edgeList.filter((e) => ['town', 'main', 'land'].includes(e.kind) && withoutStop(e));
    let overtakes = 0;
    for (const e of evenly(streets, 4))
      for (const about of [{}, { two: true }, { oncoming: 90 }, { oncoming: 160 }]) {
        const { passed, room, crash, faults } = demoBehindRider(e, 0, about);
        const where = `${id} ${e.id} with ${JSON.stringify(about)}`;
        assert.deepEqual([crash, faults], [null, []], where);
        if (!passed) continue;
        overtakes++;
        assert.ok(room >= roomNeeded(e), `${where}: only ${room.toFixed(2)} m of room`);
      }
    assert.ok(overtakes > 0, `the demo drive in ${id} never overtakes`);
  });

  test(`the demo drive in ${id} goes back into its lane when it had to stop and the cyclist rode away`, () => {
    useTown(id);
    const streets = MAP.edgeList.filter((e) => ['town', 'main'].includes(e.kind) && withoutStop(e));
    const drives = evenly(streets, 4)
      .map((e) => ({ id: e.id, ...doorOpensWhileOvertaking(e) }))
      .filter(({ stood }) => stood);
    assert.ok(drives.length, `the demo drive in ${id} never stops while it overtakes`);
    for (const { id: street, alone, crash, faults } of drives) {
      assert.deepEqual([crash, faults], [null, []], street);
      assert.ok(alone < 30, `${street}: ${alone.toFixed(0)} m on the left with the cyclist far ahead`);
    }
  });

  test(`the demo drive in ${id} is back in its lane before it stops for the end of the test`, () => {
    useTown(id);
    const streets = MAP.edgeList.filter((e) => ['town', 'main'].includes(e.kind) && withoutStop(e));
    const stops = evenly(streets, 6)
      .map((e) => ({ id: e.id, ...askedToStopWhileOvertaking(e) }))
      .filter(({ asked }) => asked);
    assert.ok(stops.length, `the demo drive in ${id} never overtakes`);
    for (const { id: street, stands, aside, crash } of stops) {
      assert.deepEqual([stands, crash], [true, null], street);
      assert.ok(aside < 0.5, `${street}: stands ${aside.toFixed(1)} m beside its lane`);
    }
  });
}

const fromMiddle = (e, idx, { x, z }) => e.core.project(x, z).d * (idx === 0 ? 1 : -1);
const bendsToMiddle = ({ e, idx }) => {
  const lane = e.lane[idx];
  return fromMiddle(e, idx, lane.at(lane.len / 2)) - fromMiddle(e, idx, lane.at(lane.len)) > 1;
};

test('a bridge further on does not keep a car behind a cyclist, but one in its view does', () => {
  useTown('offenbach');
  const e = MAP.edgeList.find((q) => q.kind === 'land' && twoWay(q) && q.lane[0].len > 500 && !q.levels);
  const overtakesWith = (levels) => {
    clearRoad();
    const { rider, car } = riderAndCar(e, 0, START);
    const { seen, look } = watchPass({ rider, car });
    e.levels = levels;
    run(25, look);
    e.levels = undefined;
    return seen.passed;
  };
  const end = e.trimA + e.lane[0].len;
  assert.equal(overtakesWith(undefined), true, e.id);
  assert.equal(overtakesWith([[end - 20, end, 1]]), true, 'the bridge is far away');
  assert.equal(overtakesWith([[e.trimA + 150, e.trimA + 200, 1]]), false, 'nobody sees what comes over the bridge');
  assert.equal(overtakesWith([[0, e.trimA + 5, -1]]), false, 'nobody sees over the top of the way out of an underpass');
});

test('in every city a car that overtakes a cyclist never crosses the solid middle line where its lane bends to the middle', () => {
  let driven = 0;
  for (const { id } of CITIES) {
    useTown(id);
    const places = MAP.edgeList
      .filter((e) => !e.oneway && !e.noAI && solidLines(e).some(({ kind }) => kind === 'centre'))
      .flatMap((e) => [0, 1].map((idx) => ({ e, idx })))
      .filter(({ e, idx }) => e.nl?.[idx] > 1 && e.lane[idx].len > 60 && bendsToMiddle({ e, idx }));
    for (const { e, idx } of evenly(places, 6))
      for (const toEnd of [30, 50, 70]) {
        if (e.lane[idx].len - toEnd < BEHIND + 5) continue;
        clearRoad();
        const scene = riderAndCar(e, idx, e.lane[idx].len - toEnd);
        let closest = Infinity;
        run(15, () => {
          if (scene.car.e === e && !scene.car.conn) closest = Math.min(closest, fromMiddle(e, idx, scene.car));
          return scene.car.dead || (scene.car.e !== e && !scene.car.over);
        });
        driven++;
        assert.ok(closest > 0, `${id} ${e.id}/${idx}, ${toEnd} m before the end: ${closest.toFixed(1)} m`);
      }
  }
  assert.ok(driven > CITIES.length, `only ${driven} places`);
});

test('a car goes on overtaking where one piece of a street ends and the next begins', () => {
  assert.ok(passes.overPieces > 0);
});

function passOn(street, at, seconds = PASS_TAKES) {
  const scene = riderAndCar(streetOf(street), 0, at);
  const { seen, look } = watchPass(scene);
  run(seconds, look);
  return seen;
}

const STREETS = [
  { on: 'townStreet', what: 'in town', metres: [50, 90, 130, 170, 210, 250, 290, 330, 370], kmh: 48 },
  { on: 'country', what: 'outside town', metres: [80, 180, 280, 380, 480, 580, 680, 780, 880, 980], kmh: 90 },
];

const MEETINGS = STREETS.flatMap((street) =>
  ['car', 'learner'].flatMap((who) => CYCLISTS.map((cyclists) => ({ ...street, who, cyclists }))),
);
for (const { on, what, metres, kmh, who, cyclists } of MEETINGS)
  test(`${what} a car overtakes ${cyclists} only when an oncoming ${who} is far enough away`, () => {
    useSceneTown();
    const e = streetOf(on);
    const count = { before: 0, after: 0 };
    for (const away of metres) {
      clearRoad();
      const start = e.lane[1].len - (40 - BEHIND) - away;
      if (who === 'learner') putCar(e, 1, away + 40 - BEHIND, ms(kmh));
      const scene = riderAndCar(e, 0, 40);
      const coming = who === 'learner' ? P : onLane('car', e, 1, start, { ...DRIVES, v: ms(kmh) });
      const { seen, look } = watchAll(scene.car, ridersOf(scene, cyclists));
      const middle = (v) => e.poly.project(v.x, v.z).d;
      run(60, (t) => {
        if (who === 'learner') moveTo(e.lane[1], Math.min(start + ms(kmh) * t, e.lane[1].len), ms(kmh));
        const { along } = seenFrom(scene.car, coming);
        const gap = along - (scene.car.len + coming.len) / 2;
        const where = `${away} m, a gap of ${gap.toFixed(0)} m`;
        if (gap > 0 && middle(scene.car) < scene.car.wid / 2)
          assert.ok(gap / (scene.car.v + coming.v) > 1.5, `${where}: still on the other side of the road`);
        if (coming.lead === scene.car) assert.ok(coming.acc >= -1.5, `${where}: the other car must brake`);
        if (!look()) return false;
        count[gap > 0 ? 'before' : 'after']++;
        return true;
      });
      if (seen.every(({ passed }) => passed))
        for (const one of seen) goodPass(one, roomNeeded(e), `${what}, ${away} m`);
    }
    assert.ok(count.before && count.after, `${JSON.stringify(count)} overtake before and after the ${who}`);
  });

for (const { on, what } of STREETS)
  test(`${what} a car overtakes two cyclists who ride one behind the other in one go`, () => {
    useSceneTown();
    clearRoad();
    const e = streetOf(on);
    const scene = riderAndCar(e, 0, 60);
    const { car } = scene;
    const { seen, look } = watchAll(car, ridersOf(scene, 'two cyclists'));
    let starts = 0;
    let before = null;
    run(PASS_TAKES, () => {
      if (car.over && !before) starts++;
      before = car.over;
      return look();
    });
    assert.deepEqual([seen.map(({ passed }) => passed), starts], [[true, true], 1]);
    for (const one of seen) goodPass(one, roomNeeded(e), what);
  });

test('a car comes back between two cyclists who ride far apart', () => {
  useSceneTown();
  clearRoad();
  const { rider, car } = riderAndCar(streetOf('country'), 0, 40);
  const front = riderInFront(rider, 120);
  let between = false;
  run(60, () => {
    between ||= seenFrom(rider, car).along > 5 && seenFrom(front, car).along < -5 && outOf(car) < 0.2;
    return seenFrom(front, car).along > 10;
  });
  assert.ok(between, 'it stays on the left');
  assert.ok(seenFrom(front, car).along > 10, 'it overtakes the second cyclist too');
});

const DOUBLE_LINE = { markings: [{ lines: 'double', start: 0, end: 1 }] };
const ROADWORKS = { narrow: { s0: 330, s1: 345, side: 1 } };
const CYCLE_STREET = { bikeStreet: true };
const STAYS = [
  { where: 'in front of a zebra crossing', on: 'zebra', at: 130 },
  { where: 'over a double solid line', change: DOUBLE_LINE },
  { where: 'over the hatched area in the middle of the road', on: 'hatched', at: 250 },
  { where: 'on a cycle street', change: CYCLE_STREET },
  { where: 'where roadworks make the street narrow', change: ROADWORKS },
  { where: 'close behind another car', others: (e) => onLane('car', e, 0, 142, { ...DRIVES, v: 4.6, v0f: 0.33 }) },
];

for (const { where, on = 'townStreet', at = 130, change = {}, others } of STAYS)
  test(`a car does not overtake a cyclist ${where}`, () => {
    useSceneTown();
    clearRoad();
    assert.ok(passOn('townStreet', at).passed, 'nothing is in the way there');
    const e = streetOf(on);
    const before = Object.fromEntries(Object.keys(change).map((key) => [key, e[key]]));
    Object.assign(e, change);
    markSolids([e]);
    try {
      clearRoad();
      others?.(e);
      const { passed, moved } = passOn(on, at);
      assert.ok(!passed && moved < 0.3, `moves out by ${moved.toFixed(1)} m`);
    } finally {
      Object.assign(e, before);
      markSolids([e]);
    }
  });

test('a car overtakes a cyclist only when it is back in its lane well before the junction', () => {
  useSceneTown();
  const e = streetOf('townStreet');
  const passed = [];
  for (const left of [20, 50, 80, 110, 140, 170]) {
    clearRoad();
    const scene = riderAndCar(e, 0, e.lane[0].len - left);
    const { seen, look } = watchPass(scene);
    run(40, () => {
      if (outOf(scene.car) > 0.3) seen.line = Math.min(seen.line, lineAhead(scene.car));
      return look() || lineAhead(scene.car) < 3;
    });
    if (seen.passed) passed.push(left);
    assert.ok(seen.line >= 25, `from ${left} m: still out ${seen.line.toFixed(0)} m before the junction`);
  }
  assert.deepEqual(passed, [110, 140, 170]);
});

test('a car uses its own second lane to overtake a cyclist, also when somebody is coming', () => {
  useSceneTown();
  clearRoad();
  const e = streetOf('widening');
  onLane('car', e, 1, e.lane[1].len - 100, DRIVES);
  goodPass(passOn('widening', 40), 1.5, 'two lanes');
});

for (const { on, what, kmh, away } of [
  { on: 'townStreet', what: 'in town', kmh: 50, away: 110 },
  { on: 'country', what: 'outside town', kmh: 100, away: 260 },
])
  test(`${what} a car goes back behind the cyclist when somebody suddenly comes`, () => {
    useSceneTown();
    clearRoad();
    const e = streetOf(on);
    const { rider, car } = riderAndCar(e, 0, 40);
    run(20, () => outOf(car) > 0.8);
    const coming = onLane('car', e, 1, e.lane[1].len - car.s - away, { ...DRIVES, v: ms(kmh) });
    let hardest = 0;
    run(20, () => {
      hardest = Math.min(hardest, car.acc, coming.acc);
      const beside = Math.abs(seenFrom(car, coming).along) < (car.len + coming.len) / 2;
      if (beside) assert.ok(outOf(car) < 0.3, `${outOf(car).toFixed(1)} m out when they meet`);
      return seenFrom(car, coming).along < -10;
    });
    assert.ok(seenFrom(rider, car).along < 0, 'the car is behind the cyclist again');
    assert.ok(hardest >= -5, `somebody brakes with ${hardest.toFixed(1)}`);
  });

test('a car that went back waits some seconds before it tries again, also when nobody comes any more', () => {
  useSceneTown();
  clearRoad();
  const e = streetOf('townStreet');
  const { rider, car } = riderAndCar(e, 0, 40);
  run(20, () => outOf(car) > 0.8);
  onLane('car', e, 1, e.lane[1].len - car.s - 110, { ...DRIVES, v: ms(50) });
  run(3, () => car.over?.st === 'back');
  TR.veh = [rider, car];
  const again = run(30, () => car.ind === -1);
  assert.ok(again > 6 && again < 15, `tries again after ${again.toFixed(1)} s`);
});

test('a car moves out in time, so it does not brake behind the cyclist first', () => {
  useSceneTown();
  clearRoad();
  const { car } = riderAndCar(streetOf('townStreet'), 0, 130);
  let hardest = 0;
  run(PASS_TAKES, () => {
    if (car.over) hardest = Math.min(hardest, car.acc);
    return car.over?.st === 'back';
  });
  assert.ok(car.over && hardest > -0.3, `brakes with ${hardest.toFixed(1)}`);
});

test('two cars overtake a cyclist one after the other', () => {
  useSceneTown();
  clearRoad();
  const e = streetOf('country');
  const { rider, car } = riderAndCar(e, 0, 110);
  const second = onLane('car', e, 0, 20, DRIVES);
  let least = Infinity;
  run(60, () => {
    const { along, left } = seenFrom(second, car);
    if (Math.abs(left) < (car.wid + second.wid) / 2) least = Math.min(least, Math.abs(along) - car.len);
    return [car, second].every((v) => seenFrom(rider, v).along > 10 && Math.abs(outOf(v)) < 0.15);
  });
  assert.ok(seenFrom(rider, second).along > 10, 'the second car passes too');
  assert.ok(least > 2, `only ${least.toFixed(1)} m between the two cars`);
});

test('cars of a traffic jam overtake a cyclist after the jam, like all other cars', () => {
  useTown('offenbach');
  const jammed = [];
  for (const kind of ['town', 'main', 'land']) {
    const long = (c) => !c.bike && c.out.kind === kind && withoutStop(c.out) && c.out.lane[c.outIdx].len > 300;
    const c = MAP.nodeList.flatMap((n) => n.conns).find(long);
    if (!c) continue;
    clearRoad();
    const jam = stageJam(c.node, c, mulberry32(4));
    JAM.on = { ...jam, step: { node: c.node.id } };
    Object.assign(P, { x: c.node.x + 2000, z: c.node.z, jx: null, apNode: null, v: 0 });
    jamStep(DT, P, [], 'exam');
    assert.equal(JAM.on, null, 'the learner drives elsewhere, so the jam is over');
    const rider = riderInFront(jam.head, BEHIND);
    run(PASS_TAKES + 15, () => seenFrom(rider, jam.head).along > TOGETHER);
    jammed.push([kind, seenFrom(rider, jam.head).along > TOGETHER]);
  }
  assert.equal(jammed.length, 3);
  assert.deepEqual(
    jammed.filter(([, passed]) => !passed),
    [],
  );
});

test('a learner may stay left until the cyclist is a good distance behind, but not longer', () => {
  useSceneTown();
  const passAndReturn = (at) =>
    drive({
      from: 'townStreet',
      at: 60,
      v: 9,
      traffic: () => cyclist({ on: 'townStreet', at: 136, kmh: 10 }),
      moves: [
        { at: 60, by: -2.6, over: 30 },
        { at, by: 2.6, over: 30 },
      ],
    }).faults;
  assert.deepEqual(passAndReturn(131), []);
  assert.deepEqual(passAndReturn(190), ['wrong']);
});

test('a car stays behind a cyclist while a tram comes, or follows close behind', () => {
  useSceneTown();
  const e = streetOf('tramMain');
  const movesOut = (tram) => {
    clearRoad();
    const { car } = riderAndCar(e, 0, 110);
    TRAMS.list = [];
    TR.trams = [];
    if (tram) assert.ok(tramOn({ on: 'tramMain', kmh: 40, ...tram }));
    run(3, () => !!car.over);
    TRAMS.list = [];
    TR.trams = [];
    return !!car.over;
  };
  assert.equal(movesOut(null), true);
  assert.equal(movesOut({ at: 290, dir: 1 }), false);
  assert.equal(movesOut({ at: 76, dir: 0 }), false);
});
