import test from 'node:test';
import assert from 'node:assert/strict';
import { Poly, mulberry32, setRng } from '../../js/core/util.js';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { busOn } from '../../js/core/events.js';
import { closuresOf } from '../../js/core/closures.js';
import { EX, connFor, describe, exInit, exLook, exStep, exSummary } from '../../js/sim/examiner.js';
import { TR, mkVeh, updatePlayerNav } from '../../js/sim/traffic.js';
import { exam } from '../helpers/game.js';

const DT = 1 / 60;
const TOWN = { anlieger: 34, works: 10, turnban: 5, noentry: 44, oneway: 56 };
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

test('sign 260 Anlieger frei: going straight on past the called turn gives no fault, and the examiner confirms and goes on', () => {
  const trap = trapExam('anlieger');
  const said = [];
  EX.onSay = (de) => said.push(de);
  drive(pathThrough(trap, trap.out), 8);
  EX.onSay = null;
  assert.match(said[0], /^Bitte biegen Sie .* nach (links|rechts) ab\.$/);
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

test('the trap call uses the same words as a normal direction and is never joined with the next one', () => {
  const trap = trapExam('anlieger');
  drive(pathThrough(trap, trap.out), 8, { to: 60 });
  const n = MAP.nodes[trap.node];
  const normal = describe(n, MAP.edges[trap.inEdge], trap.edge);
  assert.equal(EX.said.de, normal[0]);
  assert.equal(EX.said.en, normal[1]);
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

test('braking hard at a sign trap with nothing ahead is a minor fault', () => {
  const trap = trapExam('anlieger');
  const path = pathThrough(trap, trap.out);
  drive(path, 12, { brakeAt: path.mouth - 30 });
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

test('free driving: the examiner calls a turn into a closed road in at most 1 of 3 drives, and only once in a drive', () => {
  const trap = trapExam('anlieger');
  setRng(mulberry32(5));
  const drives = 30;
  let withTrap = 0;
  for (let d = 0; d < drives; d++) {
    exInit('free', EX.P);
    let calls = 0;
    for (let i = 0; i < 8; i++) {
      EX.plan = [];
      EX.dist = 10;
      EX.t += 31;
      const before = EX.trap;
      drive(pathThrough(trap, trap.out), 8, { to: 70 });
      if (EX.trap && EX.trap !== before && EX.trap.exitT == null) calls++;
      EX.trap = null;
    }
    assert.ok(calls <= 1, 'drive ' + d + ': ' + calls + ' calls');
    withTrap += calls;
  }
  assert.ok(withTrap >= 1 && withTrap <= drives / 3 + 2, withTrap + ' of ' + drives + ' drives');
});

for (const kind of ['works', 'oneway']) {
  test(`${kind}: the examiner says nothing about the sign before the driver has driven into the closed road`, () => {
    const trap = trapExam(kind);
    assert.notEqual(trap.planTurn, 'straight');
    const said = [];
    EX.onSay = (de) => said.push(de);
    const path = pathThrough(trap, trap.edge);
    const side = trap.side === 'left' ? -1 : trap.side === 'right' ? 1 : 0;
    drive(path, 3, { ind: side, to: path.into });
    EX.onSay = null;
    assert.ok(!said.some((q) => /^Richtig/.test(q)), said.join(' | '));
    assert.equal(serious().length, 1);
  });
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

test('waiting in the junction at a sign trap for a car that has the right of way is not a fault', () => {
  for (const [metres, speed] of [
    [70, 50 / 3.6],
    [80, 50 / 3.6],
    [60, 30 / 3.6],
  ]) {
    const trap = trapExam('works', 32);
    const n = MAP.nodes[trap.node];
    assert.equal(n.type, 'rvl');
    const a = n.armOf[trap.inEdge];
    const right = n.arms.find((o) => o !== a && o.canIn && -a.d.x * o.d.z + a.d.z * o.d.x > 0.5);
    assert.ok(right, 'a road comes in from the right');
    const lane = right.e.lane[right.inIdx];
    const car = mkVeh('car');
    Object.assign(car, { x: 1e5, z: 1e5, v: speed });
    TR.veh.push(car);
    let carS = null;
    const path = pathThrough(trap, trap.out);
    drive(path, 7, {
      stopAt: path.mouth + 0.5,
      each: (s, stood) => {
        if (!stood) return;
        if (carS == null) carS = lane.len - metres;
        carS += speed * DT;
        const p = lane.at(Math.max(0, Math.min(lane.len, carS)));
        car.x = p.x;
        car.z = p.z;
      },
    });
    assert.ok(!codes().includes('trapstop'), metres + ' m, ' + Math.round(speed * 3.6) + ' km/h: ' + codes().join(','));
  }
});
