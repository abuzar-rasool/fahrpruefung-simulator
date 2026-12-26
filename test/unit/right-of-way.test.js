import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState } from '../../js/core/map.js';
import { DT } from '../../js/core/state.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX, forcedByLearner } from '../../js/sim/examiner.js';
import { openScene } from '../../js/sim/junction-scene.js';
import { P } from '../../js/sim/player.js';
import { hadToBrake, noteForced } from '../../js/sim/right-of-way.js';
import { TR, mkPed, mkVeh, placeOnLane } from '../../js/sim/traffic.js';
import { useCity } from '../helpers/fingerprint.js';
import { pedals, steering } from '../helpers/learner.js';
import { drive } from '../helpers/scene-driver.js';
import { streetOf, useSceneTown } from '../helpers/scene-town.js';
import { car, cyclist, lampShows, standingCar, tramOn } from '../helpers/scene-traffic.js';

const ACROSS = { from: 'yield.south', to: 'yield.north', back: 70 };
const LEFT = { from: 'yield.west', to: 'yield.north', back: 70 };
const LEFT_IN_A_ZONE = { from: 'rightBeforeLeft.west', to: 'rightBeforeLeft.north', back: 70 };
const LEFT_ON_GREEN = { from: 'light.west', to: 'light.north', back: 70 };
const LEFT_OVER_TRACKS = { from: 'tramRoad.west', to: 'tramRoad.north', back: 70 };
const RIGHT = { from: 'yield.west', to: 'yield.south', back: 110 };
const FROM_THE_RIGHT = { from: 'rightBeforeLeft.south', to: 'rightBeforeLeft.north', back: 70 };

const onPriorityRoad = (metres) => car({ on: 'yield.east', to: 'yield.west', metres, kmh: 48 });
const greenFor = (street, turn, seconds = 9) => {
  const e = streetOf(street);
  const way = e.nb.connMap[e.id].find((c) => c.turn === turn);
  lampShows(way, 'g', seconds);
};
const oncomingOnGreen = (metres) => {
  greenFor('light.west', 'left');
  return car({ on: 'light.east', to: 'light.west', metres, kmh: 48 });
};

function meet(scene, others, habits = {}) {
  useSceneTown();
  let other;
  const seen = { hardest: 0, forUs: false };
  const result = drive(
    {
      ...scene,
      traffic: (D) => {
        other = others(D);
      },
      act: (...now) => {
        scene.act?.(...now);
        seen.hardest = Math.min(seen.hardest, other.acc);
        seen.forUs ||= other.brakesFor === P && other.acc < -1;
      },
    },
    { givesWay: false, ...habits },
  );
  const texts = EX.faults.filter(({ code }) => /^(row|rowH|tramrow|lookout)$/.test(code)).map(({ de, en }) => [de, en]);
  const blamed = result.faults.filter((code) => /^(row|rowH|tramrow|lookout|crash)$/.test(code));
  return { ...result, ...seen, texts, blamed };
}

const standsAt = (metres) => ({
  kmh: (D) => {
    const room = D.way.parts.find(({ conn }) => conn).from - D.front - metres;
    return room < 0.15 ? 0 : Math.min(30, 3.6 * Math.sqrt(3.6 * room));
  },
});

for (const [who, scene, others, habits] of [
  ['a car on the priority road', ACROSS, () => onPriorityRoad(70)],
  ['an oncoming car while the learner waits to turn left', LEFT, () => onPriorityRoad(110), standsAt(0)],
  ['a car from the right', FROM_THE_RIGHT, () => car({ on: 'rightBeforeLeft.east', metres: 45, kmh: 28 })],
  ['a cyclist', ACROSS, () => cyclist({ on: 'yield.west', to: 'yield.east', metres: 20, kmh: 20 })],
  ['a tram', LEFT_OVER_TRACKS, () => tramOn({ on: 'tramRoad.east', at: 190, kmh: 30 })],
])
  test(`no mistake: ${who} goes first and drives on as before`, () => {
    const { blamed, forUs } = meet(scene, others, habits);
    assert.deepEqual(blamed, []);
    assert.equal(forUs, false, 'nobody brakes for the learner');
  });

for (const [who, code, scene, others, de, en, habits] of [
  [
    'a car on the priority road',
    'rowH',
    ACROSS,
    () => onPriorityRoad(120),
    'Vorfahrt nicht beachtet: Ein Auto von rechts (Teststraße) musste stark bremsen (§ 8, § 9 StVO)',
    'Did not give way: a car from the right (Teststraße) had to brake hard (§ 8, § 9 StVO)',
  ],
  [
    'an oncoming car',
    'rowH',
    LEFT_ON_GREEN,
    () => oncomingOnGreen(100),
    'Vorfahrt nicht beachtet: Ein Auto aus dem Gegenverkehr (Teststraße) musste stark bremsen (§ 8, § 9 StVO)',
    'Did not give way: a car coming towards you (Teststraße) had to brake hard (§ 8, § 9 StVO)',
  ],
  [
    'a cyclist from the left',
    'rowH',
    ACROSS,
    () => cyclist({ on: 'yield.west', to: 'yield.east', metres: 52, kmh: 20 }),
    'Vorfahrt nicht beachtet: Ein Radfahrer von links (Teststraße) musste stark bremsen (§ 8, § 9 StVO)',
    'Did not give way: a cyclist from the left (Teststraße) had to brake hard (§ 8, § 9 StVO)',
  ],
  [
    'a cyclist who goes straight on beside the learner',
    'rowH',
    RIGHT,
    () => cyclist({ on: 'yield.west', to: 'yield.east', metres: 52, kmh: 16 }),
    'Vorfahrt nicht beachtet: Ein Radfahrer in deiner Richtung (Teststraße) musste stark bremsen (§ 8, § 9 StVO)',
    'Did not give way: a cyclist going your way (Teststraße) had to brake hard (§ 8, § 9 StVO)',
    {
      keepsBack: false,
      moves: [
        { at: 15, by: -2.8, over: 25 },
        { at: 84, by: 2.8, over: 20 },
      ],
    },
  ],
  [
    'a tram',
    'tramrow',
    LEFT_OVER_TRACKS,
    () => tramOn({ on: 'tramRoad.east', at: 108, kmh: 30 }),
    'Vorrang der Straßenbahn (Teststraße) missachtet und sie gefährdet beim Abbiegen über die Gleise (§ 9 Abs. 3 StVO)',
    'Ignored the right of way of a tram (Teststraße) and put it in danger when turning across the tracks (§ 9 (3) StVO)',
  ],
])
  test(`a mistake: ${who} has to brake hard, and the report says who and where`, () => {
    const { blamed, texts } = meet(scene, others, habits);
    assert.deepEqual(blamed, [code]);
    assert.deepEqual(texts, [[de, en]]);
  });

test('a mistake: a planned car that still crosses has to brake hard for a learner who starts on green', () => {
  useSceneTown();
  const crossing = (D) => {
    const [{ node, in: from, out }] = D.way.conns;
    const spec = { node: node.id, from: from.id, out: out.id, nodes: [node.id] };
    openScene({ ...spec, hint: 'crossingLight', other: 'left', more: 0, calm: false });
  };
  drive({ from: 'light.west', to: 'light.east', back: 70, traffic: crossing }, { givesWay: false });
  const [fault] = EX.faults.filter(({ code }) => code === 'lookout');
  assert.match(fault.de, /Ein Auto von links \(Teststraße\) musste stark bremsen/);
  assert.match(fault.en, /a car from the left \(Teststraße\) had to brake hard/);
});

test('test failed: they would hit each other if nobody reacts', () => {
  const { severity } = meet(ACROSS, () => onPriorityRoad(130));
  assert.equal(severity.row, 3);
});

const someoneStandsOn = (street, metres) => {
  const { x, z } = streetOf(street).lane[1].at(metres);
  TR.peds.push(Object.assign(mkPed(x, z), { onRoad: true, v: 0, dirX: 0, dirZ: 1, act: () => {} }));
};
const inTheJunction = (then) => {
  let done = false;
  return () => {
    if (done || !P.jx) return;
    done = true;
    then();
  };
};

test('no mistake: the other car brakes hard for the car in front of it', () => {
  let first;
  const { blamed, hardest, forUs } = meet({ ...ACROSS, act: inTheJunction(() => (first.sb = 2)) }, () => {
    first = onPriorityRoad(170);
    return onPriorityRoad(180);
  });
  assert.ok(hardest < -4, `it brakes with ${hardest}`);
  assert.equal(forUs, false);
  assert.deepEqual(blamed, []);
});

test('no mistake: the other car brakes hard for its red light', () => {
  let other;
  const { blamed, hardest } = meet(
    { from: 'light.south', to: 'light.north', back: 70, act: inTheJunction(() => (other.v = 16)) },
    () => {
      greenFor('light.south', 'straight');
      other = car({ on: 'light.east', to: 'light.west', metres: 78, kmh: 20 });
      return other;
    },
  );
  assert.ok(hardest < -4, `it brakes with ${hardest}`);
  assert.deepEqual(blamed, []);
});

test('no mistake: a person on the road is the reason, not the learner', () => {
  const blamedWith = (people) =>
    meet(ACROSS, () => {
      if (people) someoneStandsOn('yield.north', 12);
      return onPriorityRoad(120);
    }).blamed;
  assert.deepEqual(blamedWith(false), ['rowH']);
  assert.deepEqual(blamedWith(true), []);
});

const SET_OFF = 12;
const setsOffFromTheLine = {
  kmh: (D) => (D.t < SET_OFF ? standsAt(0.5).kmh(D) : 30),
};
for (const [where, scene, on, to] of [
  ['oncoming at a light', LEFT_ON_GREEN, 'light.east', 'light.west'],
  ['oncoming on the priority road', LEFT, 'yield.east', 'yield.west'],
  ['oncoming where right goes before left', LEFT_IN_A_ZONE, 'rightBeforeLeft.east', 'rightBeforeLeft.west'],
  ['from the right', FROM_THE_RIGHT, 'rightBeforeLeft.east', 'rightBeforeLeft.west'],
  ['from the side on the priority road', ACROSS, 'yield.east', 'yield.west'],
])
  test(`no mistake: a car ${where} stood still like the learner, and both set off`, () => {
    let braked = false;
    for (const later of [0, 0.5, 1]) {
      let other;
      const act = (D) => {
        if (D.t > SET_OFF + later && other.jamHold) other.jamHold = null;
      };
      const { blamed, forUs } = meet(
        { ...scene, act },
        () => {
          if (on === 'light.east') greenFor('light.west', 'left', SET_OFF + 2);
          other = standingCar({ on, to, metres: 4.5 });
          return other;
        },
        setsOffFromTheLine,
      );
      braked ||= forUs;
      assert.deepEqual(blamed, [], `the other car starts ${later} s after the learner`);
    }
    assert.ok(braked, 'it brakes for the learner at least once');
  });

test('no mistake: the other car had to wait, but drove off before the learner', () => {
  const { blamed, forUs } = meet(ACROSS, () => Object.assign(onPriorityRoad(120), { tookPrio: true }));
  assert.equal(forUs, true, 'it brakes for the learner');
  assert.deepEqual(blamed, []);
});

test('no mistake: the learner rolls into the junction and waits short of the way of the oncoming car', () => {
  for (const metres of [84, 92, 100, 108]) {
    const { blamed } = meet({ ...LEFT, back: 25 }, () => onPriorityRoad(metres), standsAt(-4));
    assert.deepEqual(blamed, [], `oncoming car ${metres} m away`);
  }
});

test('no mistake: a car behind the learner in the same street braked before the learner came to the junction', () => {
  meet(ACROSS, () => onPriorityRoad(70));
  const e = streetOf('light.west');
  const [its, own] = ['straight', 'left'].map((turn) => e.nb.connMap[e.id].find((c) => c.turn === turn && !c.bike));
  const forced = (inside, node = own.node) =>
    forcedByLearner({ type: 'car', forced: { t: TR.time, inside, node } }, its, own);
  assert.equal(forced(false), false);
  assert.equal(forced(true), true, 'it counts when the learner turns in front of it');
  assert.equal(forced(true, e.na), false, 'a brake at another junction does not count here');
});

test('no mistake: a car brakes hard at one junction, and within 2 s the learner turns left at the next one', () => {
  useCity(1);
  const eIn = MAP.edges.q3146;
  const eMid = MAP.edges.q3088;
  const eOut = MAP.edges.q854;
  const eOpp = MAP.edges.q3158;
  const first = MAP.nodes.Q484;
  const next = MAP.nodes.Q544;
  const c1 = first.conns.find((c) => c.id === 'q3146>q3088');
  const c2 = next.conns.find((c) => c.id === 'q3088>q854');
  const w1 = next.conns.find((c) => c.id === 'q3158>q3088+left');
  const w2 = first.conns.find((c) => c.id === 'q3088>q752');
  startSimDrive('free', true, {
    edgeId: 'q3146',
    dir: 1,
    s: eIn.lane[1].len - 28,
    v: 8,
    plan: [
      { node: 'Q484', out: 'q3088' },
      { node: 'Q544', out: 'q854' },
    ],
  });
  TR.veh = [];
  TR.spawnT = 1e9;
  let t0 = 0;
  while (
    !/g/.test(sigState(first, 'q3146', t0, 'straight')) ||
    !/g/.test(sigState(next, 'q3088', t0 + 3, 'left')) ||
    !/g/.test(sigState(next, 'q3158', t0, 'straight'))
  )
    t0 += 1;
  TR.time = t0;
  const other = Object.assign(mkVeh('car'), { aggr: false, v0f: 1 });
  placeOnLane(other, eOpp, 1, eOpp.lane[1].len - 18);
  other.v = 7;
  other.next = w1;
  other.after = { e: eMid, idx: 1, c: w2 };
  TR.veh.push(other);
  const points = [];
  for (const poly of [eIn.lane[1], c1.poly, eMid.lane[0], c2.poly, eOut.lane[0]])
    for (let s = 0; s < poly.len; s += 0.5) points.push(poly.at(s));
  const way = { points };
  const state = { k: 0 };
  let hardest = 0;
  let lastForced = null;
  let enteredNext = null;
  for (let k = 0; k < 600; k++) {
    driveStep(DT, { keySteer: false, pad: { steer: steering(way, state), wheel: true, ...pedals(6) } }, null);
    if (other.brakesFor === P) hardest = Math.min(hardest, other.acc);
    if (other.forced) lastForced = other.forced.t;
    if (P.jx?.node === next && enteredNext == null) enteredNext = TR.time;
  }
  assert.ok(hardest < -4, `other car braked hard at Q484 (${hardest})`);
  assert.ok(enteredNext != null && lastForced != null && enteredNext - lastForced < 2, 'entered Q544 within 2 s');
  const blamed = EX.faults.filter(({ code }) => /^(row|rowH)$/.test(code)).map(({ code }) => code);
  assert.deepEqual(blamed, []);
});

test('a mistake: a car in a roundabout has to brake hard', () => {
  const { blamed } = meet({ from: 'ring.south', to: 'ring.north', back: 70 }, () =>
    car({ on: 'ring.west', metres: 20, kmh: 35 }),
  );
  assert.deepEqual(blamed, ['rowH']);
});

test('a mistake: a car brakes hard at a junction just after the learner has left it', () => {
  let spawned = null;
  let hardInside = null;
  const act = () => {
    if (!spawned && !P.jx && EX.lastExit) spawned = car({ on: 'yield.west', to: 'yield.east', metres: 8, kmh: 48 });
    if (spawned?.forced && hardInside == null) hardInside = !!P.jx;
  };
  const { blamed } = meet({ from: 'yield.south', to: 'yield.east', back: 20, act }, () => onPriorityRoad(10), {
    kmh: 8,
  });
  assert.equal(hardInside, false, 'the hard braking happened after the learner left the junction');
  assert.deepEqual(blamed, ['rowH']);
});

test('a mistake: a car that rolls slowly must stop for a learner who takes its way', () => {
  const slowCar = () => car({ on: 'yield.east', to: 'yield.west', metres: 28, kmh: 9 });
  const { blamed } = meet(ACROSS, () => Object.assign(slowCar(), { v0f: 9 / 50 }));
  assert.deepEqual(blamed, ['rowH']);
});

const INTO_ITS_EXIT = { from: 'rightBeforeLeft.south', to: 'rightBeforeLeft.west', back: 20 };
const wantsTheSameExit = (metres) => () =>
  car({ on: 'rightBeforeLeft.east', to: 'rightBeforeLeft.west', metres, kmh: 28 });
test('a mistake: a car must brake hard because the learner rolls slowly into its exit', () => {
  const { blamed, texts } = meet(INTO_ITS_EXIT, wantsTheSameExit(60), { kmh: 8 });
  assert.deepEqual(blamed, ['rowH']);
  assert.match(texts[0][0], /Ein Auto von rechts/);
});

test('one mistake, not two: the car still waits for the slow learner long after the first mistake', () => {
  const sameExit = { from: 'yield.south', to: 'yield.east', back: 20 };
  const { texts } = meet(sameExit, () => car({ on: 'yield.west', to: 'yield.east', metres: 75, kmh: 28 }), { kmh: 6 });
  assert.equal(texts.length, 1);
});

test('no mistake: a car slows down gently because the learner rolls slowly into its exit', () => {
  const { blamed, forUs } = meet(INTO_ITS_EXIT, wantsTheSameExit(75), { kmh: 8 });
  assert.deepEqual(blamed, []);
  assert.equal(forUs, true, 'it slows down for the learner');
});

test('no mistake: a car waits because a standing car fills its exit, not the learner', () => {
  const { blamed, hardest, forUs } = meet(
    INTO_ITS_EXIT,
    () => {
      standingCar({ on: 'rightBeforeLeft.west', dir: 1, at: 7 });
      return wantsTheSameExit(60)();
    },
    { kmh: 8 },
  );
  assert.deepEqual(blamed, []);
  assert.ok(hardest < -1, 'it brakes');
  assert.equal(forUs, false, 'not for the learner');
});

test('a hard braking counts as long as the other one still slows down for the learner', () => {
  const kept = { veh: TR.veh, time: TR.time };
  const first = { id: 'A' };
  const second = { id: 'B' };
  const learner = { v: 4, jx: { node: first } };
  const other = Object.assign(mkVeh('car'), { v: 8, acc: -7, brakesFor: learner });
  const after = (seconds, change) => {
    Object.assign(other, change);
    for (let t = 0; t < seconds; t += 0.1) {
      TR.time += 0.1;
      noteForced(learner, () => false);
    }
    return hadToBrake(other);
  };
  TR.veh = [other];
  try {
    assert.equal(after(0.1, { waitsForLearner: true }), false, 'a very short braking at the line is not a mistake');
    assert.equal(after(0.5, { waitsForLearner: false }), true);
    assert.equal(other.forced.node, first);
    learner.jx = { node: second };
    assert.equal(after(5, { v: 4, acc: -1 }), true, 'it still slows down for the learner');
    assert.equal(other.forced.node, first, 'ongoing soft braking keeps the junction where it began');
    assert.equal(after(0.5, { v: 8, acc: -7, brakesFor: learner }), true);
    assert.equal(other.forced.node, second, 'a new hard brake at the next junction gets the new junction');
    assert.equal(after(3, { acc: 1, brakesFor: null }), false, 'it drives on');
    assert.equal(after(0.5, { v: 8, acc: -7, brakesFor: learner }), true);
    learner.v = 0;
    assert.equal(after(0.5, { acc: -1 }), false, 'the learner stands and lets it go');
  } finally {
    Object.assign(TR, kept);
  }
});

const PASSED = { from: 'yield.west', to: 'yield.east', back: 130, until: (D) => D.t > 25 };
const slowRider = () => cyclist({ on: 'yield.west', to: 'yield.east', metres: 105, kmh: 16 });
const passesAndMovesBack = ({ at, over, slowsAfter = 0, kmh = 28 }) => ({
  keepsBack: false,
  kmh: (D) => (D.front > at + slowsAfter ? kmh : 28),
  moves: [
    { at: 5, by: -2.9, over: 20 },
    { at, by: 2.9, over },
  ],
});
const aboutTheRider = (codes) => codes.filter((code) => /^(row|rowH|bikecut|bikegap|crash)$/.test(code));

for (const [how, habits] of [
  ['and slows down', { at: 67, over: 12, slowsAfter: 4, kmh: 6 }],
  ['while still partly beside it', { at: 67, over: 12, kmh: 6 }],
  ['a long time after passing', { at: 90, over: 20, kmh: 6 }],
])
  test(`one mistake: the learner moves back right in front of a cyclist ${how}`, () => {
    const { faults, hardest, times } = meet(PASSED, slowRider, passesAndMovesBack(habits));
    assert.ok(hardest < -4, 'the cyclist brakes hard');
    assert.deepEqual(aboutTheRider(faults), ['bikecut']);
    assert.equal(times('bikecut'), 1);
  });

test('one mistake: who passes a cyclist too closely gets no second mistake for moving back early', () => {
  const { faults, hardest } = meet(PASSED, slowRider, passesAndMovesBack({ at: 55, over: 12 }));
  assert.ok(hardest < -4, 'the cyclist brakes hard');
  assert.deepEqual(aboutTheRider(faults), ['bikegap']);
});

test('no mistake: the learner moves back with room, and the cyclist slows down gently', () => {
  for (const habits of [
    { at: 70, over: 12 },
    { at: 80, over: 12, slowsAfter: 4, kmh: 6 },
  ]) {
    const { faults, forUs } = meet(PASSED, slowRider, passesAndMovesBack(habits));
    assert.deepEqual(aboutTheRider(faults), []);
    assert.equal(forUs, habits.kmh === 6, 'it slows down only when the learner does');
  }
});

const MOVES_BACK_A_LITTLE = [{ at: 100, by: 0.6, over: 6, side: 0 }];
for (const [to, expected, what, movesBack = []] of [
  ['yield.south', ['rowH'], 'one mistake: who turns right, right after passing a cyclist who goes straight on'],
  ['yield.east', [], 'no mistake: who only drives straight on, and the passed cyclist moves over by itself'],
  [
    'yield.east',
    [],
    'no mistake: who moves back beside the lane of a cyclist, who then swings out',
    MOVES_BACK_A_LITTLE,
  ],
])
  test(what, () => {
    let rider;
    const passes = { ...PASSED, to, stopShort: 90, until: (D) => D.t > 30 };
    const act = (D) => {
      if (D.front > 107 && rider.lo < 1.2) rider.lo += 0.05;
    };
    const { faults, hardest } = meet(
      { ...passes, act },
      () => (rider = cyclist({ on: 'yield.west', to: 'yield.east', metres: 86, kmh: 16 })),
      {
        keepsBack: false,
        kmh: (D) => (D.front > 111 ? 7 : 28),
        moves: [{ at: 5, by: -2.6, over: 20, side: 0 }, ...movesBack],
      },
    );
    assert.ok(hardest < -4, 'the cyclist brakes hard');
    assert.deepEqual(aboutTheRider(faults), expected);
  });

test('no mistake: a cyclist follows the learner, who never passed it, and brakes softly', () => {
  const behind = () => cyclist({ on: 'yield.west', to: 'yield.east', metres: 145, kmh: 16 });
  const { faults, forUs, hardest } = meet(PASSED, behind, { kmh: (D) => (D.front > 30 ? 6 : 16) });
  assert.equal(forUs, true, 'it slows down for the learner');
  assert.ok(hardest > -4, 'but not hard');
  assert.deepEqual(aboutTheRider(faults), []);
});
