import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { Poly, bezQ } from '../../js/core/util.js';
import { EX, IND_TIME, TURN_PREP, exInit, exLook, exStep, indLate, signalWait } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, trafficInit, updatePlayerNav } from '../../js/sim/traffic.js';
import { town } from '../helpers/game.js';

const SPEED = 6;
const RUN_IN = 70;

function plainTurns() {
  town(7);
  const out = [];
  for (const n of MAP.nodeList) {
    if (n.type === 'pass' || n.type === 'roundabout' || n.arms.length < 3) continue;
    for (const a of n.arms) {
      const e = a.e;
      const lane = a.canIn && e.lane[a.inIdx];
      if (!lane || lane.len < RUN_IN + 10 || e.tl[a.inIdx] || e.narrow) continue;
      if (e.lanes && e.lanes[a.inIdx].length > 1) continue;
      const conns = (n.connMap[e.id] || []).filter((c) => !c.bike && !c.appr && !c.lead);
      const left = conns.find((c) => c.turn === 'left');
      const right = conns.find((c) => c.turn === 'right');
      if (left && right) out.push({ n, e, a, lane, left, right });
    }
  }
  return out;
}

let SITE = null;
const site = () => SITE || (SITE = plainTurns()[0]);

function begin() {
  playerReset(-9999, -9999, 0, 0);
  trafficInit(P);
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.parked.length = 0;
  exInit('exam', P);
  EX.started = true;
  EX.faults = [];
}

function turnPath(lane, c, off) {
  const pts = [];
  const side = (q, d) => ({ x: q.x - q.dz * d, z: q.z + q.dx * d });
  for (let s = lane.len - RUN_IN; s <= lane.len; s += 1) pts.push(side(lane.at(s), off));
  const out = c.out.lane[c.outIdx];
  for (const q of bezQ(side(lane.at(lane.len), off), { x: c.node.x, z: c.node.z }, out.at(0), 20)) pts.push(q);
  for (let s = 1; s < 25; s++) pts.push(out.at(s));
  return new Poly(pts);
}

function drive(turn, { off = 0, ind, indAt = 40, onStep } = {}) {
  const { n, lane, left, right } = site();
  const c = turn === 'left' ? left : right;
  const side = turn === 'left' ? -1 : 1;
  begin();
  EX.plan = [{ node: n.id, out: c.out.id, said: true }];
  const path = turnPath(lane, c, off);
  const q0 = path.at(0);
  playerReset(q0.x, q0.z, Math.atan2(q0.dz, q0.dx), SPEED);
  P.hand = false;
  const signal = ind == null ? side : ind;
  for (let s = 0; s < path.len; s += SPEED / 60) {
    const q = path.at(s);
    Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: SPEED, sv: SPEED });
    const toMouth = RUN_IN - s;
    if (toMouth <= indAt && toMouth > -8) P.ind = signal;
    else if (toMouth <= -8) P.ind = 0;
    if (toMouth < 30 && toMouth > 28) exLook('mirror');
    if (toMouth < 6 && toMouth > 4) exLook(side < 0 ? 'shL' : 'shR');
    if (onStep) onStep(toMouth);
    updatePlayerNav(P);
    exStep(1 / 60);
  }
  return EX.faults.filter((f) => f.sev > 0);
}
const codes = (list) => list.map((f) => f.code);
const free = () => (site().e.lw - P.wid) / 2;

test('a plain junction with one lane each way exists in the test town', () => {
  assert.ok(site(), 'no junction with one lane, a left and a right turn');
});

test('indicating to the other side before a turn is a serious, misleading fault', () => {
  const left = drive('left', { ind: 1 });
  assert.ok(codes(left).includes('indside'), codes(left).join());
  assert.equal(left.find((f) => f.code === 'indside').sev, 2);
  assert.ok(!codes(left).includes('ind'));
  const right = drive('right', { ind: -1 });
  assert.ok(codes(right).includes('indside'), codes(right).join());
});

test('indicating in good time, about 40 m before the turn, gives no indicator fault', () => {
  for (const turn of ['left', 'right']) {
    const f = codes(drive(turn)).filter((c) => /^ind/.test(c));
    assert.deepEqual(f, [], turn);
  }
});

test('indicating only about 12 m before the turn is too late', () => {
  const f = drive('right', { indAt: 12 });
  const late = f.find((q) => q.code === 'ind');
  assert.ok(late, codes(f).join());
  assert.equal(late.sev, 1);
  assert.match(late.de, /^Zu späte/);
});

test('indicating 30 m before the turn at town speed is not too late', () => {
  assert.deepEqual(
    codes(drive('right', { indAt: IND_TIME.lateRun + 5 })).filter((c) => /^ind/.test(c)),
    [],
  );
});

test('between two junctions a second apart nobody can signal longer than the street is', () => {
  const signalled = (indDur, t) => indLate({ indDur, indRun: indDur * 6, fair: { t, run: t * 6 } });
  assert.equal(signalled(1.1, 1.3), false);
  assert.equal(signalled(0.4, 1.3), true, 'most of the short street without a signal');
  assert.equal(signalled(1.1, 10), true, 'a long street leaves time enough');
});

test('a late signal is called late and says when to indicate', () => {
  const late = drive('right', { indAt: 12 }).find((q) => q.code === 'ind');
  assert.match(late.de, /3 Sekunden vor dem Abbiegen/);
  assert.match(late.en, /too late: .*3 seconds before/);
});

test('with only four and a half seconds between two turns, signalling for half of them is enough', () => {
  const after = (indDur) => indLate({ indDur, indRun: indDur * 7, fair: { t: 4.5, run: 31 } });
  assert.equal(after(2.3), false);
  assert.equal(after(1), true);
});

test('an indicator that is off again before the turn is not called missing', () => {
  const off = (from) => (toMouth) => {
    if (toMouth < from) P.ind = 0;
  };
  const early = drive('right', { onStep: off(8) }).filter((q) => q.code === 'ind');
  assert.deepEqual([early.length, early[0].sev], [1, 2]);
  assert.match(early[0].de, /wieder aus$/);
  assert.match(early[0].en, /off again before the turn/);
  assert.equal(drive('right', { onStep: off(2) }).find((q) => q.code === 'ind').sev, 1);
  assert.match(drive('right', { ind: 0 }).find((q) => q.code === 'ind').de, /^Unterlassene/);
});

test('right after another junction, a short signal before the next turn is not called late', () => {
  const f = drive('right', {
    indAt: 12,
    onStep: (toMouth) => {
      if (toMouth < 16 && toMouth > 15) EX.turnExitT = EX.t;
    },
  });
  assert.ok(!codes(f).includes('ind'), codes(f).join());
});

function driveway(toMouth, side) {
  const { e, lane, a } = site();
  const q = lane.at(lane.len - toMouth);
  const s = e.poly.project(q.x, q.z).s;
  e.drives = [{ id: 'test', e: e.id, s, side: side * (a.inIdx === 0 ? 1 : -1), w: 3.2 }];
}

test('indicating before a driveway on the same side, well before the turn, is too early', () => {
  driveway(45, 1);
  const f = drive('right', { indAt: 60 });
  site().e.drives = [];
  assert.ok(codes(f).includes('indearly'), codes(f).join());
});

test('indicating after that driveway, or past a driveway on the other side, is not too early', () => {
  driveway(45, 1);
  const after = drive('right', { indAt: 32 });
  driveway(45, -1);
  const other = drive('right', { indAt: 60 });
  driveway(IND_TIME.early - 10, 1);
  const close = drive('right', { indAt: 40 });
  site().e.drives = [];
  assert.ok(!codes(after).includes('indearly'), codes(after).join());
  assert.ok(!codes(other).includes('indearly'), codes(other).join());
  assert.ok(!codes(close).includes('indearly'), 'a driveway inside the normal signal distance does not count');
});

test('staying at the right edge before a left turn is an Einordnen fault', () => {
  const f = drive('left', { off: free() });
  assert.ok(codes(f).includes('posL'), codes(f).join());
  assert.equal(f.find((q) => q.code === 'posL').cat, 'FP');
});

test('in the middle of the lane, as the driving help holds the car, a left or a right turn is no position fault', () => {
  for (const turn of ['left', 'right']) {
    const f = codes(drive(turn, { off: 0 }));
    assert.ok(!f.includes('posL') && !f.includes('posR'), turn + ': ' + f.join());
  }
});

test('moving towards the centre line before a left turn is correct', () => {
  const f = codes(drive('left', { off: -free() }));
  assert.ok(!f.includes('posL'), f.join());
});

test('swinging out to the centre line before a right turn is an Einordnen fault', () => {
  const f = codes(drive('right', { off: -(free() + 0.1) }));
  assert.ok(f.includes('posR'), f.join());
});

test('keeping close to the right edge before a right turn is correct', () => {
  const f = codes(drive('right', { off: free() - 0.1 }));
  assert.ok(!f.includes('posR'), f.join());
});

test('a short swerve in the last 30 m does not count: most of the way must be wrong', () => {
  const f = codes(
    drive('right', {
      onStep: (toMouth) => {
        if (toMouth < 20 && toMouth > 20 - TURN_PREP.share * 20) {
          const d = -(free() + 0.1);
          P.x += -Math.sin(P.h) * d;
          P.z += Math.cos(P.h) * d;
        }
      },
    }),
  );
  assert.ok(!f.includes('posR'), f.join());
});

test('moving left to pass a parked car before a right turn is no position fault', () => {
  const { lane } = site();
  const q = lane.at(lane.len - 20);
  TR.parked.length = 0;
  const f = codes(
    drive('right', {
      off: -(free() + 0.1),
      onStep: () => {
        if (!TR.parked.length) TR.parked.push({ x: q.x - q.dz * 2, z: q.z + q.dx * 2 });
      },
    }),
  );
  TR.parked.length = 0;
  assert.ok(!f.includes('posR'), f.join());
});

test('the model drive and the test bot wait with the indicator until they pass a driveway on that side', () => {
  const { e, lane, a } = site();
  const at = (toMouth) => e.poly.project(lane.at(lane.len - toMouth).x, lane.at(lane.len - toMouth).z).s;
  driveway(40, 1);
  assert.equal(signalWait(e, a.inIdx, at(44), 44, 'right'), true);
  assert.equal(signalWait(e, a.inIdx, at(44), 44, 'left'), false);
  assert.equal(signalWait(e, a.inIdx, at(35), 35, 'right'), false);
  site().e.drives = [];
  assert.equal(signalWait(e, a.inIdx, at(44), 44, 'right'), false);
});
