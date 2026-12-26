import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { Poly, bezQ, hyp } from '../../js/core/util.js';
import { EX, exInit, exLook, exStep } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, trafficInit, updatePlayerNav } from '../../js/sim/traffic.js';
import { faultLabel, faultTitle } from '../../js/ui/faulttitles.js';
import { cameraOn } from '../helpers/camera.js';
import { useCity } from '../helpers/fingerprint.js';

let cityBuilt = false;
function wholeCity() {
  if (cityBuilt && MAP.city) return;
  useCity(1);
  cityBuilt = true;
}

test.before(() => cameraOn());
test.after(() => {
  MAP.town = null;
  MAP.city = false;
  MAP.cityOnly = false;
  MAP.built = false;
});

function multiLaneTurns() {
  wholeCity();
  const out = [];
  for (const n of MAP.nodeList.filter((q) => q.arms.length > 2))
    for (const a of n.arms) {
      const e = a.e;
      const lanes = e.lanes && a.canIn && e.lanes[a.inIdx];
      if (!lanes || lanes.length < 2 || e.tl[a.inIdx] || e.lane[a.inIdx].len < 70) continue;
      for (const c of n.connMap[e.id] || []) if (!c.bike && c.turn !== 'straight') out.push({ n, e, a, c, lanes });
    }
  return out;
}

function start(e, idx) {
  playerReset(-9999, -9999, 0, 0);
  trafficInit(P);
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.parked.length = 0;
  exInit('exam', P);
  EX.started = true;
  EX.faults = [];
}

function driveAlong(path, n, out, onStep) {
  EX.plan = [{ node: n.id, out: out.id, said: true, calledAt: -60 }];
  const q0 = path.at(0);
  playerReset(q0.x, q0.z, Math.atan2(q0.dz, q0.dx), 6);
  P.hand = false;
  for (let s = 0; s < path.len; s += 6 / 60) {
    const q = path.at(s);
    Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 6, sv: 6 });
    if (onStep) onStep(s);
    updatePlayerNav(P);
    exStep(1 / 60);
  }
  return EX.faults.filter((f) => f.sev > 0).map((f) => f.code);
}

function turnPath(lane, c, from) {
  const pts = [];
  for (let s = Math.max(0, lane.len - from); s <= lane.len; s += 1) pts.push(lane.at(s));
  const out = c.out.lane[c.outIdx];
  for (const q of bezQ(lane.at(lane.len), { x: c.node.x, z: c.node.z }, out.at(0), 20)) pts.push(q);
  for (let s = 1; s < 25; s++) pts.push(out.at(s));
  return new Poly(pts);
}

test('the whole city of Offenbach has streets with two lanes per direction, and a left turn there starts from the left lane', () => {
  const turns = multiLaneTurns();
  const lefts = turns.filter((t) => t.c.turn === 'left' && !t.c.appr);
  assert.ok(lefts.length > 3, 'too few left turns from a multi-lane approach: ' + lefts.length);
  for (const { c, lanes } of lefts) {
    const spec = c.in.turns && c.in.turns[c.inIdx];
    if (spec && spec.length === lanes.length && !spec[lanes.length - 1].includes('L')) continue;
    assert.ok(c.lead, c.id + ': no path into the left lane');
    const end = c.lead.at(c.lead.len);
    const left = lanes[lanes.length - 1];
    const q = left.at(left.len);
    assert.ok(hyp(end.x - q.x, end.z - q.z) < 0.5, c.id + ': the approach does not end in the left lane');
  }
});

test('on a street with two lanes, turning left from the right-hand lane is an Einordnen fault', () => {
  const { n, e, a, c } = multiLaneTurns().find((t) => t.c.turn === 'left' && !t.c.appr);
  start(e, a.inIdx);
  assert.ok(driveAlong(turnPath(e.lane[a.inIdx], c, 50), n, c.out).includes('einordnen'));
});

test('on a street with two lanes, turning left from the left-hand lane is no Einordnen fault', () => {
  const { n, e, a, c } = multiLaneTurns().find((t) => t.c.turn === 'left' && !t.c.appr);
  start(e, a.inIdx);
  const lanes = e.lanes[a.inIdx];
  assert.ok(!driveAlong(turnPath(lanes[lanes.length - 1], c, 50), n, c.out).includes('einordnen'));
});

function intoTheLeftLane(onStep) {
  const { n, e, a, c } = multiLaneTurns().find((t) => t.c.turn === 'left' && !t.c.appr && t.lanes.length === 2);
  start(e, a.inIdx);
  const lead = c.lead;
  return driveAlong(new Poly(lead.p.slice(0, Math.max(3, lead.p.length - 2))), n, c.out, onStep);
}

test('changing lanes on a multi-lane street without indicator, mirror and shoulder check is a fault each', () => {
  const faults = intoTheLeftLane();
  for (const code of ['lcInd', 'lcMir', 'lcSh']) assert.ok(faults.includes(code), code + ' missing in ' + faults);
});

test('changing lanes with indicator, mirror and shoulder check in time is no fault', () => {
  const faults = intoTheLeftLane((s) => {
    P.ind = -1;
    if (Math.round(s * 10) % 20 === 0) {
      exLook('mirror');
      exLook('shL');
    }
  });
  for (const code of ['lcInd', 'lcMir', 'lcSh']) assert.ok(!faults.includes(code), code + ' in ' + faults);
});

function overToTheLeftBehindAQueue({ looks, wait }) {
  const { n, e, a, c, lanes } = multiLaneTurns().find(
    (t) => t.c.turn === 'left' && !t.c.appr && t.lanes.length === 2 && t.lanes[0].len > 90,
  );
  start(e, a.inIdx);
  const at = (lane, back) => lane.at(lane.len - back);
  const path = new Poly([
    ...[80, 70, 60, 50, 40].map((back) => at(lanes[0], back)),
    ...[34, 30, 26, 22, 18].map((back) => at(lanes[1], back)),
  ]);
  let stopped = false;
  const faults = driveAlong(path, n, c.out, (s) => {
    P.ind = -1;
    if (looks && !stopped && Math.round(s * 10) % 10 === 0) {
      exLook('mirror');
      exLook('shL');
    }
    if (stopped || s < 1 || P.ln !== 1) return;
    stopped = true;
    P.v = P.sv = 0;
    for (let t = 0; t < wait * 60; t++) {
      updatePlayerNav(P);
      exStep(1 / 60);
    }
    P.v = P.sv = 6;
  });
  assert.ok(stopped, 'the car never crossed the line');
  return faults.filter((code) => /^lc/.test(code));
}

test('a red light in the middle of a lane change asks for no second look over the shoulder', () => {
  assert.deepEqual(overToTheLeftBehindAQueue({ looks: true, wait: 30 }), []);
  assert.deepEqual(overToTheLeftBehindAQueue({ looks: false, wait: 30 }), ['lcMir', 'lcSh']);
});

test('a signal that comes less than a second before the lane change is late, only one that is off is missing', () => {
  let changedAt = 0;
  let lane = 0;
  intoTheLeftLane((s) => {
    if (P.ln > lane) changedAt = s;
    lane = P.ln;
  });
  assert.ok(changedAt > 20);
  const card = (from, until = 0) => {
    intoTheLeftLane((s) => (P.ind = s > changedAt - 6 * from && (!until || s <= changedAt - 6 * until) ? -1 : 0));
    const fault = EX.faults.find((f) => f.code === 'lcInd');
    return fault && [faultLabel(fault).en, faultTitle(fault).en, faultTitle(fault).de];
  };
  const missing = ['Minor fault', 'Lane change: no signal', 'Spurwechsel ohne Blinker'];
  const late = ['Minor fault', 'Indicated too late', 'Zu spät geblinkt'];
  assert.deepEqual(card(0), missing);
  assert.deepEqual(card(0.9), late);
  assert.equal(card(1.1), undefined);
  assert.deepEqual(card(1.1, 0.3), late, 'on for 0.8 s, just switched off');
  assert.deepEqual(card(3, 1.5), missing, 'off again long before the lane change');
});

test('a signal that jumps to the wrong side for a moment still counts from its start', () => {
  let changedAt = 0;
  intoTheLeftLane((s) => {
    if (!changedAt && P.ln > 0) changedAt = s;
  });
  const lateWhenRightFor = (seconds) => {
    const back = changedAt - 6 * 0.5;
    intoTheLeftLane((s) => {
      P.ind = s < changedAt - 6 * 4 ? 0 : s > back - 6 * seconds && s <= back ? 1 : -1;
    });
    return EX.faults.some((f) => f.code === 'lcInd');
  };
  assert.equal(lateWhenRightFor(0.3), false);
  assert.equal(lateWhenRightFor(1.5), true, 'the wrong side for a longer time');
});

test('a bend in a street with two lanes is no junction: the car keeps its lane and needs no lane change', () => {
  wholeCity();
  const bends = MAP.nodeList.filter((n) => n.type === 'pass' && n.arms.some((a) => a.e.lanes));
  assert.ok(bends.length > 0);
  for (const n of bends) for (const c of n.conns) assert.ok(!c.lead, n.id + ' ' + c.id);
});
