import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { INPUT } from '../../js/input/controls.js';
import { EX, exStep } from '../../js/sim/examiner.js';
import {
  LOOK_REASONS,
  junctionLookInit,
  junctionLookStep,
  junctionLooks,
  lookKind,
  lookSides,
} from '../../js/sim/junction-look.js';
import { P } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';
import { capsHtml } from '../../js/ui/keycaps.js';
import { lookTip } from '../../js/ui/look-tip.js';
import { ruleStep } from '../../js/ui/taskhint.js';
import { DT, moveTo, putCar, useTown } from '../helpers/district.js';
import { CITY_IDS, INPUTS, atRest, follow, junctionSamples } from '../helpers/junction-look.js';

before(() => useTown(CITY_IDS.at(-1), 1));

const SPEED = 4;
const BEFORE = 20;

function roll(
  c,
  looks = [],
  { input = INPUTS.keys, mode = 'free', wait = 0, waitAt = 2, from = BEFORE, speed = SPEED } = {},
) {
  const lane = c.in.lane[c.inIdx];
  putCar(c.in, c.inIdx, from, speed, mode);
  junctionLookInit();
  atRest();
  const path = lane.len + c.poly.len - 0.5;
  let s = lane.len - from - P.len / 2;
  let stood = 0;
  let side = null;
  let lost = false;
  const hints = new Set();
  while (s < path) {
    const front = lane.len - s - P.len / 2;
    const waits = front <= waitAt && stood < wait;
    if (waits) stood += DT;
    else s += speed * DT;
    if (s <= lane.len) moveTo(lane, s, waits ? 0 : speed);
    else moveTo(c.poly, s - lane.len, speed);
    P.wantOut = c.node.id + '>' + c.out.id;
    P.ind = c.turn === 'left' ? -1 : c.turn === 'right' ? 1 : 0;
    const last = side;
    side = stood ? null : (looks.find((look) => front <= look.at && front > look.at - 2)?.side ?? null);
    follow(input, side, last);
    updatePlayerNav(P);
    lost ||= !!P.jx && P.jx.inEdge !== c.in;
    exStep(DT);
    TR.veh.length = TR.peds.length = 0;
    junctionLookStep();
    if (EX.ruleHint) hints.add(EX.ruleHint.text);
  }
  atRest();
  return { hints: [...hints].filter((text) => /schauen/.test(text)), passes: junctionLooks(), lost };
}

const BOTH = [
  { side: 'left', at: 12 },
  { side: 'right', at: 8 },
];
const roomy = ({ conn: c }) => c.in.lane[c.inIdx].len > BEFORE + 5 && c.poly.len > 4;
const samples = (each = 1) => junctionSamples(each).filter(roomy);
const name = (id, { key, conn }) => `${id} ${key} ${conn.id}`;

function inEachCity(check) {
  for (const id of CITY_IDS) {
    useTown(id, 1);
    check(id);
  }
}

function sampleOf(kind, sides) {
  const found = samples().find((s) => s.kind === kind && s.sides.join() === sides);
  assert.ok(found, `no ${kind} ${sides}`);
  return found.conn;
}

test('a missing look gives one hint and a careful look gives none, at every kind of junction in every city', () => {
  const kinds = new Set();
  let lost = 0;
  let driven = 0;
  inEachCity((id) => {
    for (const sample of samples()) {
      if (!sample.sides.length) continue;
      const where = name(id, sample);
      const without = roll(sample.conn);
      driven++;
      if (without.lost) {
        lost++;
        continue;
      }
      assert.equal(without.hints.length, 1, where);
      assert.match(without.hints[0], /§ \d+/, where);
      assert.deepEqual([...without.passes[0].missed].sort(), sample.sides, where);
      const careful = roll(sample.conn, BOTH);
      assert.deepEqual(careful.hints, [], where);
      assert.deepEqual(careful.passes[0].missed, [], where);
      kinds.add(sample.kind);
    }
  });
  assert.ok(lost < driven / 20, `the map lost the car at ${lost} of ${driven} junctions`);
  assert.deepEqual([...kinds].sort(), ['bend', 'giveWay', 'leave', 'right', 'ring', 'stop']);
});

test('green lights, priority and streets nobody comes from need no look', () => {
  inEachCity((id) => {
    for (const sample of samples()) {
      if (sample.sides.length) continue;
      const { hints, passes } = roll(sample.conn);
      assert.deepEqual([hints, passes], [[], []], name(id, sample));
    }
  });
});

test('the sides follow the rule: right before left asks for the right only, a light for none', () => {
  inEachCity((id) => {
    for (const n of MAP.nodeList)
      for (const c of n.conns || []) {
        const kind = lookKind(c);
        const sides = Object.keys(lookSides(c));
        const where = `${id} ${n.id} ${c.id} ${sides}`;
        if (kind === 'right') assert.ok(!sides.includes('left'), where);
        if (n.type === 'light' || n.type === 'pass') assert.deepEqual([kind, sides], [null, []], where);
        if (n.type === 'prio' && n.prio.includes(c.in.id) && !n.bend) assert.deepEqual(sides, [], where);
      }
  });
});

for (const [input, how] of Object.entries(INPUTS))
  test(`a look with ${input} is seen on both sides, and a look to one side does not stand for the other`, () => {
    const c = sampleOf('giveWay', 'left,right');
    assert.deepEqual(roll(c, BOTH, { input: how }).hints, []);
    assert.match(
      roll(c, [BOTH[0]], { input: how }).hints[0],
      /^Rechts schauen: Vorfahrt gewähren \(§ 8 Abs\. 2 StVO\)/,
    );
    assert.match(roll(c, [BOTH[1]], { input: how }).hints[0], /^Links schauen/);
  });

test('a look into the inside mirror is no look into the side street', () => {
  const c = sampleOf('right', 'right');
  const seen = new Set();
  const mirror = {
    camera: { on: true, face: true, yaw: 0, pitch: 0 },
    show(side) {
      Object.assign(this.camera, side ? { yaw: -0.72, pitch: 0.2 } : { yaw: 0, pitch: 0 });
      seen.add(P.lookAt);
    },
  };
  assert.equal(roll(c, BOTH, { input: mirror }).hints.length, 1);
  assert.deepEqual([...seen], [null, 'mirror']);
});

test('after a long wait the look before the wait no longer counts, after a short one it does', () => {
  const c = sampleOf('giveWay', 'left,right');
  assert.deepEqual(roll(c, BOTH, { wait: 3 }).hints, []);
  assert.equal(roll(c, BOTH, { wait: 20 }).hints.length, 1);
});

test('at walking pace out of a living street a look 17 metres before the junction still counts', () => {
  const early = BOTH.map(({ side }, k) => ({ side, at: 17 - 2 * k }));
  inEachCity((id) => {
    const sample = samples().find(({ kind, sides }) => kind === 'leave' && sides.length);
    assert.ok(sample, id);
    assert.deepEqual(roll(sample.conn, early, { speed: 1.6 }).hints, [], name(id, sample));
    assert.equal(roll(sample.conn, [], { speed: 1.6 }).hints.length, 1, name(id, sample));
  });
});

test('who leaves a living street looks both ways, and who passes one need not look into it', () => {
  const living = (e) => !!(e.vb || e.lot || e.private);
  let leavesPastTheLeft = 0;
  inEachCity((id) => {
    for (const n of MAP.nodeList.filter((q) => q.type === 'rvl'))
      for (const c of n.conns) {
        const sides = Object.keys(lookSides(c));
        const others = n.arms.filter((arm) => arm.canIn && arm.e !== c.in);
        if (living(c.in)) leavesPastTheLeft += sides.includes('left') ? 1 : 0;
        else if (others.every((arm) => living(arm.e))) assert.deepEqual(sides, [], `${id} ${n.id} ${c.id}`);
      }
  });
  assert.ok(leavesPastTheLeft > 0);
});

test('the mock test only remembers a missing look: no hint and no fault', () => {
  const c = sampleOf('giveWay', 'left,right');
  const { hints, passes } = roll(c, [], { mode: 'exam' });
  assert.deepEqual(hints, []);
  assert.deepEqual(passes[0].missed.sort(), ['left', 'right']);
  assert.deepEqual(
    EX.faults.filter((f) => /look/i.test(f.code)),
    [],
  );
});

test('two junctions in a row without a look give one hint, not two', () => {
  const c = sampleOf('right', 'right');
  roll(c);
  const first = EX.ruleHint;
  EX.ruleHint = null;
  Object.assign(P, {
    v: SPEED,
    sv: SPEED,
    jx: { node: c.node, inEdge: { id: 'other' } },
    conn: { ...c, in: { ...c.in, id: 'other' } },
  });
  junctionLookStep();
  assert.ok(first);
  assert.equal(junctionLooks().length, 2);
  assert.equal(EX.ruleHint, null);
});

test('the hint on the screen names the side and the key the player has chosen, and no key with the camera', () => {
  const c = sampleOf('giveWay', 'left,right');
  const step = ruleStep(roll(c).hints[0]);
  const { lookLeft, lookRight } = { lookLeft: roll(c, [BOTH[1]]).hints[0], lookRight: roll(c, [BOTH[0]]).hints[0] };
  assert.deepEqual(step.keys, ['shL', 'shR']);
  assert.deepEqual(ruleStep(lookLeft).keys, ['shL']);
  assert.deepEqual(ruleStep(lookRight).keys, ['shR']);
  const keep = INPUT.map.shL;
  try {
    INPUT.map.shL = ['KeyT', 'Pad:shL', 'Touch:shL'];
    assert.match(capsHtml(['shL'], 'keys'), />T</);
    INPUT.lookKeys = false;
    assert.equal(capsHtml(step.keys, 'keys'), '');
  } finally {
    INPUT.map.shL = keep;
    INPUT.lookKeys = true;
  }
});

test('the tip on the result page counts the junctions and names side and rule in both languages', () => {
  const seen = { kind: 'right', missed: [] };
  assert.equal(lookTip([]), null);
  assert.equal(lookTip([seen, seen]), null);
  const tip = lookTip([seen, { kind: 'right', missed: ['right'] }, { kind: 'right', missed: ['right'] }]);
  assert.deepEqual(tip.sides, ['right']);
  assert.match(
    tip.text[0],
    /^An 2 von 3 Kreuzungen .*nach rechts.*rechts vor links \(§ 8 Abs\. 1 StVO\).*nicht als Fehler/,
  );
  assert.match(tip.text[1], /^At 2 of 3 junctions .*right.*not count as a fault/);
  for (const kind of Object.keys(LOOK_REASONS))
    assert.ok(lookTip([{ kind, missed: ['left', 'right'] }]).text[0].includes('§'), kind);
});

test('nothing is asked in the introduction, during a basic task or before the start', () => {
  const c = sampleOf('giveWay', 'left,right');
  for (const calm of [{ quiet: true }, { started: false }, { task: { type: 'gb', st: 0 } }]) {
    roll(c);
    junctionLookInit();
    EX.ruleHint = null;
    Object.assign(EX, { quiet: false, started: true, task: null }, calm);
    Object.assign(P, { v: SPEED, sv: SPEED });
    junctionLookStep();
    assert.deepEqual([junctionLooks(), EX.ruleHint], [[], null], Object.keys(calm)[0]);
  }
  Object.assign(EX, { quiet: false, started: true, task: null });
});
