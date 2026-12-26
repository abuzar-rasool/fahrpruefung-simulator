import test from 'node:test';
import assert from 'node:assert/strict';
import { DT } from '../../js/core/state.js';
import { kmh, ms } from '../../js/core/util.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep } from '../../js/sim/drive.js';
import { P } from '../../js/sim/player.js';
import { TR } from '../../js/sim/traffic.js';
import { busTurnsOutAt } from '../helpers/examiner-scenes.js';
import { drive, startAt, verdict } from '../helpers/scene-driver.js';
import { streetOf, useSceneTown } from '../helpers/scene-town.js';
import { car } from '../helpers/scene-traffic.js';
import { demoFrom } from '../helpers/topic-drive.js';

const HAZARDS = true;
const NO_HAZARDS = false;
const DIRECTIONS = [
  [0, 'behind the bus'],
  [1, 'the oncoming side'],
];
const PUSHY = { givesWay: false };

const pastStop = (dir, hazardStop, { leavesIn = 24, ...more } = {}) => ({
  from: 'bus',
  dir,
  at: 120,
  stopShort: 80,
  traffic: busTurnsOutAt(leavesIn, hazardStop),
  ...more,
});

function pass(scene, change) {
  useSceneTown();
  let slowest = Infinity;
  const act = () => {
    const { e } = TR.bus;
    if (P.e === e && Math.abs(P.es - e.bus.s) < 6) slowest = Math.min(slowest, kmh(P.v));
  };
  const seen = drive({ ...scene, act }, change);
  assert.equal(seen.crash, null);
  assert.ok(seen.arrived, 'the learner gets past the stop');
  return { ...seen, slowest };
}

const at = (pace) => ({
  ...PUSHY,
  kmh: () => {
    const before = Math.max(0, Math.abs(P.es - streetOf('bus').bus.s) - 12);
    return Math.min(46, kmh(Math.sqrt(ms(pace) ** 2 + 2 * 1.6 * before)));
  },
});

for (const [dir, from] of DIRECTIONS) {
  test(`from ${from}: past hazard lights a careful driver goes at walking pace and is praised`, () => {
    const { faults, praise, slowest } = pass(pastStop(dir, HAZARDS));
    assert.deepEqual(faults, []);
    assert.ok(praise.includes('busok'));
    assert.ok(slowest < 7, slowest);
  });

  for (const [pace, severity] of [
    [15, 2],
    [30, 3],
  ])
    test(`from ${from}: ${pace} km/h past hazard lights is a fault of severity ${severity}`, () => {
      const seen = pass(pastStop(dir, HAZARDS), at(pace));
      assert.deepEqual(seen.faults, ['bus']);
      assert.equal(seen.severity.bus, severity);
      assert.ok(!seen.praise.includes('busok'));
    });

  for (const pace of [7, 15, 30, 46])
    test(`from ${from}: ${pace} km/h past a bus without hazard lights is neither a fault nor walking pace`, () => {
      const seen = pass(pastStop(dir, NO_HAZARDS), at(pace));
      assert.deepEqual(seen.faults, []);
      assert.ok(!seen.praise.includes('busok'));
    });

  test(`from ${from}: a careful driver passes a bus without hazard lights ready to brake, not at walking pace`, () => {
    const { faults, slowest } = pass(pastStop(dir, NO_HAZARDS));
    assert.deepEqual(faults, []);
    assert.ok(slowest > 25 && slowest < 35, slowest);
  });

  test(`from ${from}: a driver who brakes at once for hazard lights that go on late gets no fault`, () => {
    let on = 0;
    const brakesAtOnce = () => {
      on = TR.bus.haz ? on + DT : 0;
      return on > 1 ? 6 : 46;
    };
    for (let seconds = 4; seconds < 10; seconds += 0.5) {
      const scene = pastStop(dir, HAZARDS, { leavesIn: 26 + seconds });
      const { faults } = pass(scene, { ...PUSHY, kmh: brakesAtOnce });
      assert.deepEqual(faults, [], `lights on after ${seconds} s`);
    }
  });
}

test('a driver who ignores hazard lights that went on in good time gets the fault', () => {
  const { faults } = pass(pastStop(0, HAZARDS, { leavesIn: 26 + 2 }), PUSHY);
  assert.deepEqual(faults, ['bus']);
});

test('late hazard lights give a fault if the learner stops, waits and then passes fast', () => {
  let stood = 0;
  let onAt = null;
  const scene = pastStop(0, HAZARDS, {
    at: 185,
    v: ms(50),
    leavesIn: 26 + 0.15,
    seconds: 35,
  });
  const kmhOf = () => {
    if (!TR.bus.haz) return 50;
    if (!onAt) onAt = { room: Math.abs(P.es - TR.bus.e.bus.s) - (P.len + TR.bus.len) / 2, v: kmh(P.v) };
    if (P.v < 0.2) stood += DT;
    return stood >= 5 ? 40 : 0;
  };
  const seen = pass(scene, { ...PUSHY, kmh: kmhOf });
  assert.ok(onAt.room > 24 && onAt.room < 30 && onAt.v > 48, JSON.stringify(onAt));
  assert.deepEqual(seen.faults, ['bus']);
  assert.equal(seen.severity.bus, 3);
});

test('late hazard lights also give a fault if the learner slows down and passes fast after braking time ran out', () => {
  const scene = pastStop(0, HAZARDS, {
    at: 185,
    v: ms(50),
    leavesIn: 26 + 0.15,
    seconds: 35,
  });
  const seen = pass(scene, { ...PUSHY, kmh: () => (!TR.bus.haz ? 50 : TR.bus.boardT < 5 ? 14 : 40) });
  assert.deepEqual(seen.faults, ['bus']);
  assert.equal(seen.severity.bus, 3);
});

test('hazard lights that go on while gently speeding up at 9 km/h beside the bus still allow reaction time', () => {
  const gentle = (reacts) => {
    let on = 0;
    let onAt = null;
    let crossedAt = null;
    const scene = pastStop(0, HAZARDS, {
      at: 215,
      stopShort: 200,
      v: ms(9),
      leavesIn: 26 + 0.2,
      seconds: 40,
    });
    const kmhOf = (D) => {
      if (TR.bus.haz) {
        if (!onAt) onAt = { room: Math.abs(P.es - TR.bus.e.bus.s) - (P.len + TR.bus.len) / 2, v: kmh(P.v) };
        on += DT;
        if (crossedAt == null && kmh(P.v) > 10) crossedAt = on;
      }
      if (reacts && on > 1) return 6;
      return 9 + D.t * 3.6;
    };
    return { seen: pass(scene, { ...PUSHY, kmh: kmhOf }), onAt, crossedAt };
  };
  const reacts = gentle(true);
  assert.ok(reacts.onAt.room <= 0 && reacts.onAt.v > 8 && reacts.onAt.v < 10, JSON.stringify(reacts.onAt));
  assert.ok(reacts.crossedAt > 0.15 && reacts.crossedAt < 0.6, String(reacts.crossedAt));
  assert.deepEqual(reacts.seen.faults, []);
  const ignores = gentle(false);
  assert.deepEqual(ignores.seen.faults, ['bus']);
});

for (const [dir, from] of DIRECTIONS)
  for (const hazardStop of [HAZARDS, NO_HAZARDS])
    test(`from ${from}: the demo driver passes a bus correctly, hazard lights: ${hazardStop}`, () => {
      useSceneTown();
      const e = streetOf('bus');
      const spot = { edgeId: e.id, dir, s: 120, v: 12 };
      startAt(spot, {}, 1);
      busTurnsOutAt(24, hazardStop)();
      demoFrom(spot);
      let slowest = Infinity;
      for (let t = 0; t < 40 && P.e === e; t += DT) {
        driveStep(DT, { keySteer: false }, null);
        if (P.e === e && Math.abs(P.es - e.bus.s) < 6) slowest = Math.min(slowest, kmh(P.v));
      }
      AP.on = false;
      const { faults, praise } = verdict();
      assert.deepEqual(faults, []);
      assert.ok(hazardStop || !praise.includes('busok'));
      assert.ok(hazardStop ? slowest < 9 : slowest > 25 && slowest < 35, slowest);
    });

for (const [hazardStop, name] of [
  [HAZARDS, 'with hazard lights'],
  [NO_HAZARDS, 'without hazard lights'],
]) {
  test(`a bus ${name} that signals left is let out by a careful driver, driving on is a fault`, () => {
    const careful = pass(pastStop(0, hazardStop, { leavesIn: 5 }));
    assert.deepEqual(careful.faults, []);
    assert.ok(careful.praise.includes('busoutok'));
    assert.deepEqual(pass(pastStop(0, hazardStop, { leavesIn: 3 }), PUSHY).faults, ['busout']);
  });

  test(`a bus ${name} that signals left asks nothing of the oncoming side`, () => {
    assert.deepEqual(pass(pastStop(1, hazardStop, { leavesIn: 3 }), PUSHY).faults, []);
  });

  for (const [dir, from] of DIRECTIONS)
    test(`from ${from}: other cars pass a bus ${name} at the right speed`, () => {
      let slowest = Infinity;
      let other;
      const scene = pastStop(1 - dir, hazardStop);
      useSceneTown();
      drive({
        ...scene,
        at: 20,
        careful: { kmh: 5 },
        seconds: 20,
        traffic: () => {
          scene.traffic();
          other = car({ on: 'bus', dir, metres: 330, kmh: 46 });
        },
        act: () => {
          const beside = other.e === TR.bus.e && Math.hypot(other.x - TR.bus.x, other.z - TR.bus.z) < 7;
          if (beside && !other.conn) slowest = Math.min(slowest, kmh(other.v));
        },
      });
      if (hazardStop) assert.ok(slowest > 5 && slowest <= 10, slowest);
      else assert.ok(slowest > 20 && slowest <= 32, slowest);
    });
}

test('the bus blinks on both sides at one kind of stop only, and signals left before it leaves at both', () => {
  for (const hazardStop of [HAZARDS, NO_HAZARDS]) {
    const lights = new Set();
    const act = () => TR.bus.st !== 'away' && lights.add(TR.bus.haz ? 'both' : TR.bus.ind);
    useSceneTown();
    drive({ ...pastStop(1, hazardStop, { leavesIn: 6 }), at: 20, stands: { at: 40, seconds: 25 }, act });
    assert.equal(lights.has('both'), hazardStop);
    assert.ok(lights.has(-1));
  }
});
