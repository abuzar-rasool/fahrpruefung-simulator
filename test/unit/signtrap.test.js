import test from 'node:test';
import assert from 'node:assert/strict';
import { Poly, mulberry32, setRng } from '../../js/core/util.js';
import { armSide, closuresOf } from '../../js/core/closures.js';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { busOn } from '../../js/core/events.js';
import { EX, HAZARD_REST, connFor, describe, exInit, exLook, exStep, exSummary } from '../../js/sim/examiner.js';
import { startRun } from '../../js/sim/situation-run.js';
import { TR, mkPed, mkVeh, navInfo, placeOnLane, setPose, updatePlayerNav } from '../../js/sim/traffic.js';
import { exam } from '../helpers/game.js';

const DT = 1 / 60;
const TOWN = { anlieger: 11, works: 30, turnban: 7, noentry: 34, oneway: 12 };
const signs = [];
busOn('signTrap', (d) => signs.push(d));

function trapExam(kind, seed = TOWN[kind]) {
  exam(seed);
  SIM.mode = 'exam';
  const trap = Object.values(closuresOf(MAP).traps).find((t) => t.kind === kind);
  assert.ok(trap, 'town ' + seed + ' has a ' + kind + ' trap');
  EX.plan = MAP.route.slice(trap.k).map((s) => ({ ...s }));
  EX.dist = 10;
  EX.started = true;
  TR.peds.length = 0;
  signs.length = 0;
  return trap;
}

function lanePoints(lane, from, to) {
  const out = [];
  const step = from < to ? 2 : -2;
  for (let s = from; step > 0 ? s < to : s > to; s += step) out.push(lane.at(Math.max(0, Math.min(lane.len, s))));
  out.push(lane.at(Math.max(0, Math.min(lane.len, to))));
  return out;
}

function pathThrough(trap, outId) {
  const n = MAP.nodes[trap.node];
  const inE = MAP.edges[trap.inEdge];
  const a = n.armOf[inE.id];
  const inLane = inE.lane[a.inIdx];
  const pts = lanePoints(inLane, inLane.len - 150, inLane.len);
  const c = connFor(n, inE, outId);
  const lane = c ? c.out.lane[c.outIdx] : MAP.edges[outId].lane[0];
  const path = c
    ? new Poly([...pts, ...c.poly.p, ...lanePoints(lane, 0, 25)])
    : new Poly([...pts, { x: n.x, z: n.z }, ...lanePoints(lane, lane.len, lane.len - 25)]);
  return Object.assign(path, { mouth: new Poly(pts).len, into: path.len - 24.4 });
}

function drive(
  path,
  speed,
  { ind = 0, from = 0, to = path.len, stopAt = null, brakeAt = null, speedAt = null, each = null } = {},
) {
  const P = EX.P;
  let s = from;
  let v = speed;
  let stood = 0;
  while (s < to) {
    if (stopAt != null && s >= stopAt && stood < 5) {
      stood += DT;
      P.v = 0;
      P.acc = 0;
      if (each) each(s, stood);
      updatePlayerNav(P);
      exStep(DT);
      continue;
    }
    const q = path.at(s);
    const oldV = v;
    if (brakeAt != null && s >= brakeAt && v > 2) v = Math.max(2, v - 8 * DT);
    if (speedAt) v = speedAt(s);
    if (each) each(s, 0);
    Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v, ind: typeof ind === 'function' ? ind(s) : ind });
    P.acc = (v - oldV) / DT;
    updatePlayerNav(P);
    exStep(DT);
    s += v * DT;
  }
}

const codes = () => EX.faults.map((f) => f.code);
const serious = () => EX.faults.filter((f) => f.sev === 3).map((f) => f.code);

test('sign 260 Anlieger frei: going straight on past a restricted road gives no fault, and the examiner confirms and goes on', () => {
  const trap = trapExam('anlieger');
  const said = [];
  EX.onSay = (de) => said.push(de);
  drive(pathThrough(trap, trap.out), 8);
  EX.onSay = null;
  assert.match(said[0], /geradeaus|nächsten Möglichkeit links/);
  assert.ok(
    said.includes('Richtig, dort ist nur für Anlieger frei. Fahren Sie bitte geradeaus weiter.'),
    said.join(' | '),
  );
  assert.deepEqual(serious(), []);
  assert.ok(!codes().includes('nav'));
  assert.deepEqual(signs, [{ sign: 'anlieger', result: 'obeyed' }]);
  assert.notEqual(EX.plan[0].node, trap.node);
});

test('sign 260 Anlieger frei: turning into the street is a test-ending fault', () => {
  const trap = trapExam('anlieger');
  const path = pathThrough(trap, trap.edge);
  drive(path, 6, { to: path.into });
  assert.deepEqual(serious(), ['closed']);
  assert.match(EX.faults.find((f) => f.code === 'closed').de, /Zeichen 260.*Anlieger frei/);
  assert.equal(exSummary().verdict, 'fail');
  assert.ok(!codes().includes('nav'), 'no navigation note on top of the fault');
  assert.deepEqual(signs, [{ sign: 'anlieger', result: 'entered' }]);
});

for (const [kind, sign, words] of [
  ['noentry', '267', 'Richtig, dort ist die Einfahrt verboten.'],
  ['oneway', '220', 'Richtig, das ist eine Einbahnstraße.'],
  ['turnban', '214', 'Richtig, hier ist (Links|Rechts)abbiegen verboten.'],
  ['works', '250 and barriers', 'Richtig, die Straße ist wegen einer Baustelle gesperrt.'],
]) {
  test(`${kind} (sign ${sign}): taking the allowed way gives no fault and the examiner confirms it`, () => {
    const trap = trapExam(kind);
    const said = [];
    EX.onSay = (de) => said.push(de);
    const side = trap.planTurn === 'left' ? -1 : trap.planTurn === 'right' ? 1 : 0;
    drive(pathThrough(trap, trap.out), 7, { ind: side });
    EX.onSay = null;
    assert.deepEqual(serious(), []);
    assert.ok(!codes().includes('closed') && !codes().includes('wrongway'));
    assert.ok(
      said.some((s) => new RegExp('^' + words).test(s)),
      said.join(' | '),
    );
    assert.deepEqual(signs, [{ sign: kind, result: 'obeyed' }]);
  });
  test(`${kind} (sign ${sign}): driving into the closed road ends the test with one fault`, () => {
    const trap = trapExam(kind);
    const path = pathThrough(trap, trap.edge);
    drive(path, 6, { to: path.into });
    const oneWay = kind === 'noentry' || kind === 'oneway';
    assert.deepEqual(serious(), [oneWay ? 'wrongway' : 'closed']);
    assert.equal(exSummary().verdict, 'fail');
    assert.deepEqual(signs, [{ sign: kind, result: 'entered' }]);
  });
}

test('an examiner never directs the driver into a prohibited turn', () => {
  const trap = trapExam('anlieger');
  drive(pathThrough(trap, trap.out), 8, { to: 60 });
  const n = MAP.nodes[trap.node];
  assert.equal(describe(n, MAP.edges[trap.inEdge], trap.edge), null);
  assert.doesNotMatch(EX.said.en, /right|Then /);
  assert.doesNotMatch(EX.said.de, /rechts/);
  assert.match(EX.said.en, /straight on|next available left turn/);
  assert.doesNotMatch(EX.said.de, /Danach/);
});

test('indicating towards the trap and switching the indicator off before the junction is not a fault', () => {
  const trap = trapExam('anlieger');
  const path = pathThrough(trap, trap.out);
  const side = trap.side === 'left' ? -1 : 1;
  drive(path, 8, { ind: (s) => (s < path.mouth - 40 ? side : 0) });
  assert.deepEqual(
    codes().filter((c) => /^ind/.test(c)),
    [],
  );
  assert.deepEqual(serious(), []);
});

test('stopping in the junction at a sign trap for no reason is a minor fault', () => {
  const trap = trapExam('anlieger');
  const path = pathThrough(trap, trap.out);
  drive(path, 7, { stopAt: path.mouth + 3 });
  const f = EX.faults.find((q) => q.code === 'trapstop');
  assert.ok(f, codes().join(','));
  assert.equal(f.sev, 1);
});

test('sustained speeding ends the exam before the driver reaches the sign trap', () => {
  const trap = trapExam('anlieger');
  const path = pathThrough(trap, trap.out);
  drive(path, 12, { brakeAt: path.mouth - 30 });
  assert.equal(EX.phase, 'done');
  assert.deepEqual(serious(), ['speed3']);
  assert.ok(!codes().includes('trapbrake'));
});

test('braking hard at a sign trap with nothing ahead is a minor fault', () => {
  const trap = trapExam('anlieger');
  const path = pathThrough(trap, trap.out);
  drive(path, 8, { brakeAt: path.mouth - 30 });
  assert.deepEqual(serious(), []);
  const f = EX.faults.find((q) => q.code === 'trapbrake');
  assert.ok(f, codes().join(','));
  assert.equal(f.sev, 1);
});

test('taking another allowed road at a trap gives no navigation note and a new route', () => {
  const trap = trapExam('anlieger');
  const n = MAP.nodes[trap.node];
  const other = (n.connMap[trap.inEdge] || []).find(
    (c) => !c.bike && !c.closed && c.out.id !== trap.out && c.out.id !== trap.edge,
  );
  assert.ok(other, 'the trap junction has another open road');
  const said = [];
  EX.onSay = (de) => said.push(de);
  drive(pathThrough(trap, other.out.id), 6);
  EX.onSay = null;
  assert.ok(!codes().includes('nav'));
  assert.deepEqual(serious(), []);
  assert.ok(
    said.some((s) => /Ich sage Ihnen den Weg neu an\.$/.test(s)),
    said.join(' | '),
  );
  assert.ok(EX.plan.length > 0, 'a new route was planned');
});

test('after driving the wrong way into a one-way trap and turning round the examiner plans a route again', () => {
  const trap = trapExam('noentry');
  const said = [];
  EX.onSay = (de) => said.push(de);
  const path = pathThrough(trap, trap.edge);
  drive(path, 6, { to: path.into + 10 });
  assert.ok(said.includes('Bitte wenden Sie, sobald es sicher möglich ist.'), said.join(' | '));
  const lane = MAP.edges[trap.edge].lane[0];
  drive(new Poly(lanePoints(lane, lane.len - 40, lane.len)), 6, { from: 0, to: 20 });
  EX.onSay = null;
  assert.ok(EX.plan.length > 0, 'a route was planned again');
  assert.equal(EX.trap, null);
});

function freeApproaches(gap, drives, approaches) {
  const trap = trapExam('anlieger');
  setRng(mulberry32(5));
  const calls = [];
  for (let d = 0; d < drives; d++) {
    exInit('free', EX.P);
    const times = [];
    for (let i = 0; i < approaches; i++) {
      EX.plan = [];
      EX.dist = 10;
      EX.t += gap;
      const before = EX.trap;
      drive(pathThrough(trap, trap.out), 8, { to: 70 });
      if (EX.trap && EX.trap !== before && EX.trap.exitT == null) times.push(EX.t);
      EX.trap = null;
    }
    calls.push(times);
  }
  return calls;
}

test('free driving: about 4 of 10 restricted junctions are scored for sign awareness', () => {
  const calls = freeApproaches(HAZARD_REST + 10, 20, 8);
  const share = calls.flat().length / (20 * 8);
  assert.ok(share > 0.25 && share < 0.55, share.toFixed(2));
  assert.ok(calls.filter((t) => t.length).length >= 16, 'a trap in nearly every drive');
});

test('free driving: two sign traps are never closer than any two surprises', () => {
  for (const times of freeApproaches(31, 10, 12))
    for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= HAZARD_REST, times.join(','));
});

test('a drive to a practice place brings no sign trap', () => {
  startRun('free', true);
  const calls = freeApproaches(HAZARD_REST + 10, 5, 8);
  startRun('free');
  assert.deepEqual(calls.flat(), []);
});

for (const kind of Object.keys(TOWN))
  test(`${kind}: a driver who indicates towards the closed road and drives in never hears "Richtig" first`, () => {
    const trap = trapExam(kind);
    const said = [];
    EX.onSay = (de) => said.push(de);
    const path = pathThrough(trap, trap.edge);
    const side = trap.side === 'left' ? -1 : trap.side === 'right' ? 1 : 0;
    drive(path, 3, { ind: side, to: path.into });
    EX.onSay = null;
    assert.ok(!said.some((q) => /^Richtig/.test(q)), said.join(' | '));
    assert.equal(serious().length, 1);
    assert.deepEqual(signs, [{ sign: kind, result: 'entered' }]);
  });

for (const kind of ['works', 'oneway']) {
  test(`${kind}: a driver who reads the sign, indicates the allowed way in time and turns slowly gets no fault`, () => {
    const trap = trapExam(kind);
    const side = trap.planTurn === 'left' ? -1 : 1;
    const path = pathThrough(trap, trap.out);
    const said = [];
    let exitAt = 0;
    EX.onSay = (de) => said.push(de);
    let looked = 0;
    drive(path, 8.3, {
      ind: (s) => (s > path.mouth - 38 && s < path.mouth + 15 ? side : 0),
      speedAt: (s) => (s < path.mouth - 40 ? 8.3 : s < path.mouth ? 8.3 - (4.1 * (s - path.mouth + 40)) / 40 : 4.2),
      each: (s) => {
        if (looked < 1 && s > path.mouth - 30) {
          looked = 1;
          exLook('mirror');
        }
        if (looked < 2 && s > path.mouth - 4) {
          looked = 2;
          exLook(side < 0 ? 'shL' : 'shR');
        }
        if (!signs.length) exitAt = said.length;
      },
    });
    EX.onSay = null;
    assert.deepEqual(
      EX.faults.filter((f) => f.sev > 0).map((f) => f.code + ' ' + f.en),
      [],
    );
    assert.deepEqual(signs, [{ sign: kind, result: 'obeyed' }]);
    assert.ok(!said.slice(0, exitAt).some((q) => /^Richtig/.test(q)), said.join(' | '));
    assert.ok(
      said.slice(exitAt).some((q) => /^Richtig.*Gut, so fahren wir weiter\.$/.test(q)),
      said.join(' | '),
    );
  });
}

function carTowards(trap, side, turn, metres, speed) {
  const n = MAP.nodes[trap.node];
  const ai = n.armOf[trap.inEdge];
  const arm = n.arms.find((o) => o !== ai && o.canIn && armSide(ai, o) === side);
  assert.ok(arm, 'a road comes in from the ' + side);
  const c = (n.connMap[arm.e.id] || []).find((q) => !q.bike && q.turn === turn);
  assert.ok(c, 'a car from the ' + side + ' can go ' + turn);
  const car = mkVeh('car');
  placeOnLane(car, arm.e, arm.inIdx, arm.e.lane[arm.inIdx].len - metres);
  car.next = c;
  car.v = speed;
  navInfo(car);
  TR.veh.push(car);
  return car;
}

function waitAtTurnTrap(cars, { ind = -1, peds = [] } = {}) {
  const trap = trapExam('oneway');
  assert.equal(trap.planTurn, 'left');
  const moving = cars.map((q) => carTowards(trap, ...q));
  for (const p of peds) TR.peds.push(p(trap));
  const path = pathThrough(trap, trap.out);
  drive(path, 7, {
    ind,
    stopAt: path.mouth + 0.5,
    each: (s, stood) => {
      if (!stood) return;
      for (const car of moving) {
        car.s = Math.min(car.poly.len, car.s + car.v * DT);
        setPose(car);
        navInfo(car);
      }
    },
  });
  return codes();
}

test('waiting in the junction at a sign trap for a car from the right that has the right of way is not a fault', () => {
  for (const [metres, kmh] of [
    [40, 30],
    [70, 50],
    [80, 50],
  ]) {
    const got = waitAtTurnTrap([['right', 'straight', metres, kmh / 3.6]]);
    assert.ok(!got.includes('trapstop'), metres + ' m, ' + kmh + ' km/h: ' + got.join(','));
  }
});

test('waiting in the junction at a sign trap for oncoming traffic before turning left is not a fault', () => {
  const got = waitAtTurnTrap([['straight', 'straight', 50, 50 / 3.6]]);
  assert.ok(!got.includes('trapstop'), got.join(','));
});

test('waiting in the junction at a sign trap for a pedestrian on the road is not a fault', () => {
  const ped = (trap) => {
    const n = MAP.nodes[trap.node];
    return Object.assign(mkPed(n.x, n.z), { state: 'cross', onRoad: true });
  };
  const got = waitAtTurnTrap([], { peds: [ped] });
  assert.ok(!got.includes('trapstop'), got.join(','));
});

test('a car far away on the crossing road is no reason to stop in the junction at a sign trap', () => {
  const got = waitAtTurnTrap([['right', 'straight', 250, 50 / 3.6]]);
  assert.ok(got.includes('trapstop'), got.join(','));
});

test('a car close behind the learner is no reason to stop in the junction at a sign trap', () => {
  const trap = trapExam('oneway');
  const n = MAP.nodes[trap.node];
  const a = n.armOf[trap.inEdge];
  const lane = a.e.lane[a.inIdx];
  const path = pathThrough(trap, trap.out);
  const car = mkVeh('car');
  placeOnLane(car, a.e, a.inIdx, lane.len - 9);
  car.v = 0;
  navInfo(car);
  drive(path, 7, {
    ind: -1,
    stopAt: path.mouth + 0.5,
    each: (s, stood) => {
      if (stood && !TR.veh.includes(car)) TR.veh.push(car);
    },
  });
  assert.ok(TR.veh.includes(car));
  assert.equal(EX.crash, null);
  assert.ok(codes().includes('trapstop'), codes().join(','));
});

function turnLate(ind, used) {
  const trap = trapExam('oneway');
  if (used) EX.trapBook.used[trap.node + '|' + trap.inEdge] = true;
  const path = pathThrough(trap, trap.out);
  drive(path, 6, { ind: (s) => (s > path.mouth - 2 ? ind : 0) });
  return EX.faults.filter((f) => f.code === 'ind').map((f) => f.sev);
}

test('at a turn trap the learner who decides the allowed way late gets no "indicated too late" fault', () => {
  assert.deepEqual(turnLate(-1, false), []);
});

test('at a turn trap turning without any indicator is still a fault', () => {
  assert.deepEqual(turnLate(0, false), [2]);
});

test('the same late indicator at that junction without a sign trap is still too late', () => {
  assert.deepEqual(turnLate(-1, true), [1]);
});
