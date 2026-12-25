import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, cornerSites, pickBasicTasks, yieldsTo } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { Poly, wrapPi } from '../../js/core/util.js';
import { TR, endNode, mkVeh, mustWait, placeOnLane, updatePlayerNav } from '../../js/sim/traffic.js';
import { EX, exInit, exLook, exStep } from '../../js/sim/examiner.js';
import { CAR, P, playerReset } from '../../js/sim/player.js';
import { reverseSteer, siteInfo, startCornerTask } from '../../js/sim/basictasks.js';
import { driveStep } from '../../js/sim/drive.js';
import { exam, town } from '../helpers/game.js';

const DT = 1 / 60;

test('every exam has three basic tasks as in FeV Anlage 7: one reversing task at the end, two on the way', () => {
  for (let seed = 1; seed <= 12; seed++) {
    town(seed);
    const tasks = MAP.route.filter((s) => s.task).map((s) => s.task);
    const last = tasks[tasks.length - 1];
    assert.ok(last === 'last' || last === 'rev', `seed ${seed}: the drive ends with ${last}`);
    assert.equal(tasks.length, 3, `seed ${seed}: tasks ${tasks}`);
    assert.ok(tasks.includes('gb') && tasks.includes('turn'), `seed ${seed}: tasks ${tasks}`);
    const k = MAP.route.findIndex((s) => s.task === 'turn');
    const st = MAP.route[k];
    const back = MAP.route[k + 1];
    assert.ok(
      st.site && back.back && back.out === st.out && back.node === st.site.node,
      `seed ${seed}: no way back after turning round`,
    );
  }
});

test('the task choice follows the rules: without a suitable junction the drive ends with parallel parking', () => {
  const seq = (...v) => {
    let i = 0;
    return () => v[i++ % v.length];
  };
  assert.deepEqual(pickBasicTasks(seq(0.1), []), { mid: ['gb'], last: 'park' });
  assert.equal(pickBasicTasks(seq(0.2, 0.9), [{}, {}]).last, 'rev');
  assert.equal(pickBasicTasks(seq(0.7, 0.9), [{}]).last, 'park');
  assert.deepEqual(pickBasicTasks(seq(0.2, 0.9), [{}]).mid, ['gb']);
});

function atSite(type, seed = 7, before = null) {
  town(seed);
  const q = cornerSites()[0];
  const I = siteInfo(q);
  const ln = I.A.lane[I.ai];
  const p = ln.at(ln.len - 35);
  playerReset(p.x, p.z, Math.atan2(p.dz, p.dx), 5);
  P.gear = 'D';
  P.hand = false;
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.parked.length = 0;
  TR.player = P;
  exInit('exam', P);
  EX.started = true;
  EX.plan = type === 'turn' ? [{ node: q.node, out: q.A, back: true }] : [];
  updatePlayerNav(P);
  P.navEv.length = 0;
  if (before) before(I);
  startCornerTask(type, q);
  return { q, I };
}
function move(v, d) {
  const rx = P.x - Math.cos(P.h) * CAR.cRear;
  const rz = P.z - Math.sin(P.h) * CAR.cRear;
  P.h = wrapPi(P.h + (v / CAR.L) * Math.tan(d) * DT);
  P.x = rx + Math.cos(P.h) * v * DT + Math.cos(P.h) * CAR.cRear;
  P.z = rz + Math.sin(P.h) * v * DT + Math.sin(P.h) * CAR.cRear;
  P.v = Math.abs(v);
  P.sv = v;
  P.gear = v < 0 ? 'R' : P.gear === 'R' && v > 0 ? 'D' : P.gear;
  updatePlayerNav(P);
  exStep(DT);
}
function follow(path, v, until = () => false) {
  for (let i = 0; i < 60 * 60 && !until(); i++) {
    const rx = P.x - Math.cos(P.h) * CAR.cRear;
    const rz = P.z - Math.sin(P.h) * CAR.cRear;
    const pr = path.project(rx, rz);
    if (pr.s >= path.len - 0.3) return;
    const q = path.at(pr.s + 3);
    const a = wrapPi(Math.atan2(q.z - rz, q.x - rx) - P.h);
    move(v, Math.atan((2 * CAR.L * Math.sin(a)) / Math.hypot(q.x - rx, q.z - rz)));
  }
}
const wait = (sec, then) => {
  for (let i = 0; i < sec * 60; i++) {
    if (then) then();
    move(0, 0);
  }
};
function reverseIn(I, { look = true } = {}) {
  const A = I.A.lane[I.ai];
  const pts = [];
  for (let s = A.len - 36; s <= A.len; s += 1) pts.push(A.at(s));
  for (let s = 0; s <= I.approach.poly.len; s += 0.5) pts.push(I.approach.poly.at(s));
  for (let s = 0; s <= I.stopS + 3; s += 1) pts.push(I.B.lane[I.iB].at(s));
  follow(new Poly(pts), 4, () => P.e === I.B && I.B.lane[I.iB].project(P.x, P.z).s >= I.stopS);
  wait(
    1,
    look
      ? () => {
          exLook('mirror');
          exLook('shR');
          exLook('shL');
        }
      : null,
  );
  for (let i = 0; i < 60 * 90; i++) {
    const r = reverseSteer(I.rev, P.x, P.z, P.h, CAR.L, CAR.cRear);
    if (I.rev.project(P.x, P.z).s >= I.sEnd) break;
    move(-0.8, Math.max(-CAR.maxSteer, Math.min(CAR.maxSteer, r.d)));
  }
}
const faults = () => EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev);
const notes = () => EX.faults.filter((f) => f.sev === 0).map((f) => f.code);

test('reversing round a corner, done properly: close to the kerb and parallel, praised, and the drive ends', () => {
  const { I } = atSite('rev');
  reverseIn(I);
  P.hand = true;
  wait(2.5);
  assert.deepEqual(faults(), []);
  assert.ok(notes().includes('revok'), 'no praise: ' + notes());
  assert.equal(EX.phase, 'done');
  assert.equal(I.S.noAI, false, 'the side street must be open to traffic again');
});

test('after a practised reversing task nobody says that the test is over', () => {
  for (const drive of [reverseIn, () => {}]) {
    const { I } = atSite('rev');
    const said = [];
    EX.mode = 'free';
    EX.onSay = (de, en) => said.push(de, en);
    drive(I);
    P.hand = true;
    if (drive === reverseIn) wait(2.5);
    else EX.task.t = EX.t - 241;
    wait(0.1);
    assert.equal(EX.phase, 'done');
    assert.doesNotMatch(said.join(), /Prüfungsfahrt|the test/);
    EX.onSay = null;
  }
});

test('reversing round a corner without looking round first is a fault', () => {
  const { I } = atSite('rev');
  EX.look = { mirror: -99, shL: -99, shR: -99 };
  reverseIn(I, { look: false });
  P.hand = true;
  wait(2.5);
  assert.ok(faults().includes('revLook1'), 'faults: ' + faults());
});

test('reversing round a corner: driving into the side street forwards does not pass the task', () => {
  const { I } = atSite('rev');
  const A = I.A.lane[I.ai];
  const right = (I.n.connMap[I.A.id] || []).find((c) => !c.bike && c.out === I.S);
  const pts = [];
  for (let s = A.len - 36; s <= A.len; s += 1) pts.push(A.at(s));
  for (let s = 0; s <= right.poly.len; s += 0.5) pts.push(right.poly.at(s));
  for (let s = 0; s <= 12; s += 1) pts.push(I.S.lane[1 - I.iS].at(s));
  follow(new Poly(pts), 4);
  P.hand = true;
  wait(8);
  assert.ok(faults().includes('revBad2'), 'faults: ' + faults());
  assert.equal(EX.phase, 'done');
});

test('turning round the best way (reverse into the side street on the right, drive out to the left) is praised', () => {
  const { I } = atSite('turn');
  reverseIn(I);
  wait(1.5, () => {
    P.ind = -1;
    exLook('mirror');
    exLook('shL');
  });
  const S = I.S.lane[I.iS];
  const pts = [];
  for (let s = S.project(P.x, P.z).s; s <= S.len; s += 1) pts.push(S.at(s));
  for (let s = 0; s <= I.outA.poly.len; s += 0.5) pts.push(I.outA.poly.at(s));
  for (let s = 0; s <= 25; s += 1) pts.push(I.A.lane[1 - I.ai].at(s));
  follow(new Poly(pts), 3, () => !EX.task);
  assert.equal(EX.task, null, 'the task did not finish');
  assert.deepEqual(faults(), []);
  assert.ok(notes().includes('umkehrok'), 'notes: ' + notes());
  assert.equal(EX.plan.length, 0, 'the step back along the street must be done');
});

test('turning round on the road itself is allowed, with a note that a side street is better', () => {
  const { I } = atSite('turn');
  for (let i = 0; i < 60 * 3.2; i++) move(1.2, -CAR.maxSteer);
  wait(0.5, () => {
    exLook('shR');
    exLook('shL');
  });
  for (let i = 0; i < 60 * 3; i++) move(-1, CAR.maxSteer);
  wait(0.5);
  for (let i = 0; i < 60 * 6 && EX.task; i++)
    move(
      2,
      -CAR.maxSteer *
        (Math.abs(wrapPi(P.h - Math.atan2(I.A.lane[1 - I.ai].at(5).dz, I.A.lane[1 - I.ai].at(5).dx))) > 0.1 ? 1 : 0),
    );
  assert.equal(EX.task, null, 'the task did not finish: car on ' + (P.e && P.e.id));
  assert.ok(notes().includes('turnHint'), 'notes: ' + notes());
  assert.ok(!faults().some((f) => /^turn/.test(f)), 'faults: ' + faults());
});

test('driving away instead of turning round: task not done (serious), and the examiner finds a new way', () => {
  const { I } = atSite('turn');
  const B = I.B.lane[I.iB];
  const pts = [];
  const A = I.A.lane[I.ai];
  for (let s = A.len - 36; s <= A.len; s += 1) pts.push(A.at(s));
  for (let s = 0; s <= I.approach.poly.len; s += 0.5) pts.push(I.approach.poly.at(s));
  for (let s = 0; s <= B.len; s += 1) pts.push(B.at(s));
  follow(new Poly(pts), 8, () => !EX.task);
  assert.ok(faults().includes('turnBad2'), 'faults: ' + faults());
  assert.equal(EX.phase, 'drive');
});

test('while the car reverses at the junction, other traffic waits at the line; afterwards it does not', () => {
  const { I } = atSite('rev');
  const other = I.n.arms.find((a) => a.e !== I.S && a.canIn);
  const c = (I.n.connMap[other.e.id] || []).find((x) => !x.bike);
  const car = { id: 1, type: 'car', v: 3, stopped: false, stopT: 0, waitT: 0, len: 4.3 };
  reverseIn(I);
  move(-0.5, 0);
  assert.equal(mustWait(car, I.n, c, 10, DT), 1);
  P.hand = true;
  wait(2.5);
  assert.equal(TR.hold, null);
});

test('a car that had chosen to drive into the side street before the reversing task starts takes another road', () => {
  let car = null;
  const { I } = atSite('rev', 7, (I) => {
    const far = I.S.na === I.n ? I.S.nb : I.S.na;
    const c = far.conns.find((x) => !x.bike && x.out === I.S && x.in !== I.S);
    assert.ok(c, 'a road leads into the side street from its other end');
    const idx = c.in.lane.findIndex((l, i) => l && endNode(c.in, i) === far);
    car = mkVeh('car');
    placeOnLane(car, c.in, idx, c.in.lane[idx].len - 60);
    car.next = c;
    TR.veh.push(car);
  });
  assert.notEqual(car.next && car.next.out, I.S);
});

function emergencyStop(pedals) {
  exam();
  Object.assign(SIM.opt, { trans: 'auto', steer: 'keys' });
  const lane = MAP.edges[MAP.role.gb].lane[0];
  const start = lane.at(8);
  playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), 30 / 3.6);
  updatePlayerNav(P);
  EX.started = true;
  let command = null;
  EX.onSay = (de) => {
    if (de === 'Jetzt!') command = EX.t;
  };
  const task = (EX.task = { type: 'gb', st: 0, t: EX.t });
  for (let frame = 0; frame < 1200 && EX.task === task; frame++) {
    if (command == null) P.sv = P.v = 30 / 3.6;
    driveStep(DT, command == null ? {} : pedals(EX.t - command), null);
  }
  EX.onSay = null;
  assert.notEqual(command, null, 'the examiner gave the command');
  return EX.faults.find((fault) => fault.code === 'gbok' || fault.code === 'gb')?.code;
}

function brakeOrders(kmhNow, spokenBefore) {
  exam();
  Object.assign(SIM.opt, { trans: 'auto', steer: 'keys' });
  const e = MAP.edges[MAP.role.gb];
  const start = e.lane[0].at(8);
  playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), kmhNow / 3.6);
  updatePlayerNav(P);
  const turn = (P.apNode.connMap[P.e.id] || []).find((c) => /left|right/.test(c.turn));
  EX.started = true;
  EX.plan = [{ node: P.apNode.id, out: turn.out.id }];
  EX.said = { de: 'Bitte biegen Sie nach links ab.', t: EX.t - spokenBefore };
  EX.task = { type: 'gb', st: 0, t: EX.t };
  const orders = [];
  const begin = EX.t;
  EX.onSay = (de) => orders.push({ de, t: EX.t - begin, left: P.apDist });
  for (let frame = 0; frame < 1800 && !P.jx && !orders.some(({ de }) => de === 'Jetzt!'); frame++) {
    P.sv = P.v = kmhNow / 3.6;
    driveStep(DT, {}, null);
  }
  EX.onSay = null;
  return orders;
}

test('nobody turns into the street of the emergency stop before the learner has braked there', () => {
  exam();
  const { out: street } = EX.plan.find(({ task }) => task === 'gb');
  const lanes = MAP.edgeList.flatMap((e) => [0, 1].filter((idx) => e.lane[idx]).map((idx) => ({ e, idx })));
  const comesThrough = ({ e, idx }) => {
    const v = mkVeh('car');
    placeOnLane(v, e, idx, 5);
    const way = [];
    for (let k = 0; k < 6 && v.next; k++) {
      way.push(v.next.out.id);
      placeOnLane(v, v.next.out, v.next.outIdx, 5);
    }
    return way.slice(1).includes(street);
  };
  driveStep(DT, {}, null);
  assert.equal(lanes.filter(comesThrough).length, 0);
  EX.plan = [];
  driveStep(DT, {}, null);
  assert.ok(lanes.filter(comesThrough).length > 5, 'afterwards the street is open again');
});

test('the emergency stop is explained in full before the command, and no turn is called in between', () => {
  const [explained, command] = brakeOrders(30, 60);
  assert.match(explained.de, /Gefahrbremsung durch/);
  assert.equal(command.de, 'Jetzt!');
  assert.ok(command.t - explained.t >= 8, `command ${command.t - explained.t} s after the explanation`);
  assert.ok(command.left > 40, `command ${command.left} m before the junction`);
});

test('the emergency stop does not cut off the direction spoken just before it', () => {
  const [explained] = brakeOrders(30, 0);
  assert.ok(explained.t >= 4, `explained ${explained.t} s after the direction`);
});

test('an emergency stop that finds no room is called off before the next turn is announced', () => {
  const orders = brakeOrders(25, 60);
  const off = orders.findIndex(({ de }) => /Gefahrbremsung lassen wir/.test(de));
  const turn = orders.findIndex(({ de }) => /biegen|ab\.$/.test(de));
  assert.ok(off > 0 && turn > off, orders.map(({ de }) => de).join(' | '));
});

test('emergency stop accepts the ordinary brake key pressed 0.8 seconds after the command and held', () => {
  assert.equal(
    emergencyStop((t) => ({ brake: t >= 0.8 })),
    'gbok',
  );
});

test('emergency stop still faults late, weak or released braking', () => {
  assert.equal(
    emergencyStop((t) => ({ brake: t >= 1.4 })),
    'gb',
  );
  assert.equal(
    emergencyStop((t) => ({ pad: { brake: t >= 0.2 ? 0.68 : 0 } })),
    'gb',
  );
  assert.equal(
    emergencyStop((t) => ({ pad: { brake: t < 0.2 ? 0 : t < 1.5 ? 0.35 : 1 } })),
    'gb',
  );
  assert.equal(
    emergencyStop((t) => ({ brake: (t >= 0.2 && t < 0.48) || t >= 0.68, kick: true })),
    'gb',
  );
});

test('while traffic is held for the reversing car, a car leaving the side street does not wait for a held car', () => {
  for (const kind of ['rev', 'turn']) {
    const { I } = atSite(kind);
    reverseIn(I);
    move(-0.5, 0);
    assert.equal(TR.hold.on, true);
    let pair = null;
    for (const out of (I.n.connMap[I.S.id] || []).filter((x) => !x.bike))
      for (const a of I.n.arms.filter((q) => q.e !== I.S && q.canIn))
        for (const held of (I.n.connMap[a.e.id] || []).filter((x) => !x.bike))
          if (!pair && yieldsTo(out, held)) pair = { out, held };
    if (!pair) continue;
    const leaving = { id: 1, type: 'car', v: 0, stopped: true, stopT: 0, waitT: 0, len: 4.3 };
    const heldCar = {
      id: 2,
      type: 'car',
      v: 2,
      len: 4.3,
      apNode: I.n,
      apConn: pair.held,
      apDist: 3,
      waiting: true,
      waitT: 5,
    };
    TR.veh.push(heldCar);
    assert.equal(mustWait(heldCar, I.n, pair.held, 3, DT), 1, kind + ': the car on the main road is held');
    assert.equal(mustWait(leaving, I.n, pair.out, 0.4, DT), 0, kind + ': the side-street car may go');
    TR.veh.splice(TR.veh.indexOf(heldCar), 1);
    return;
  }
  assert.fail('no site where the side street gives way to the main road');
});
