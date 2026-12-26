import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState, yieldsTo } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { liesOnOtherRoad } from '../../js/core/shared-lanes.js';
import { clamp, hyp } from '../../js/core/util.js';
import { P, playerReset } from '../../js/sim/player.js';
import { crossingPeds, situationOf } from '../../js/sim/situations.js';
import {
  TR,
  boxGap,
  chooseNext,
  endNode,
  hideout,
  mkPed,
  mkVeh,
  mustWait,
  navInfo,
  placeOnLane,
  setPose,
  spawnBall,
  spawnChild,
  spawnZebraPed,
  stepVeh,
  trafficInit,
  trafficStep,
  unseen,
  updatePlayerNav,
} from '../../js/sim/traffic.js';
import { REAL_TOWNS, connection, realTown } from '../helpers/real-town.js';

const DT = 1 / 60;

function emptyStreets(id, seed = 1) {
  realTown(id, seed);
  playerReset(-9999, -9999, 0, 0);
  trafficInit(P);
  Object.assign(TR, { veh: [], peds: [], player: null, time: 0 });
}

function learnerAt(e, s, idx = 0) {
  const line = e.lane[idx];
  const p = line.at(idx === 0 ? s - e.trimA : e.len - e.trimB - s);
  playerReset(p.x, p.z, Math.atan2(p.dz, p.dx), 0);
  P.e = null;
  updatePlayerNav(P);
  TR.player = P;
  return P;
}

function car(e, idx, toLine, next = null) {
  const v = mkVeh('car');
  Object.assign(v, { aggr: false, v0f: 1 });
  placeOnLane(v, e, idx, e.lane[idx].len - toLine);
  if (next) {
    v.next = next;
    v.poly = next.lead || next.appr || e.lane[idx];
    v.s = v.poly.len - toLine;
  }
  v.after = null;
  TR.veh.push(v);
  return v;
}

function step(seconds, each = () => {}) {
  for (let i = 0; i < seconds * 60; i++) {
    TR.time += DT;
    for (const v of TR.veh) navInfo(v);
    for (const v of TR.veh) {
      stepVeh(v, DT);
      navInfo(v);
    }
    each(i / 60);
  }
}

function overlap(a, b) {
  let deep = 0;
  for (const [W, o] of [
    [a, b],
    [b, a],
  ])
    for (const along of [-0.5, -0.25, 0, 0.25, 0.5])
      for (const across of [-0.5, 0.5]) {
        const x = o.x + Math.cos(o.h) * o.len * along - Math.sin(o.h) * o.wid * across;
        const z = o.z + Math.sin(o.h) * o.len * along + Math.cos(o.h) * o.wid * across;
        deep = Math.min(deep, boxGap(W, x, z));
      }
  return -deep;
}

const usable = (e, idx) => (endNode(e, idx).connMap?.[e.id] || []).filter((c) => !c.bike && !c.out.noAI && !c.closed);
const EDGE_ROAD = 60;
const leaves = (e, idx) => endNode(e, idx).type === 'portal' && e.lane[idx].len >= EDGE_ROAD;
const goesOn = (e, idx) => leaves(e, idx) || usable(e, idx).length > 0;
function goesFar(e, idx, wanted = 30) {
  const seen = new Set();
  const open = [{ e, idx }];
  while (open.length && seen.size < wanted) {
    const at = open.shift();
    const lane = at.e.lane[at.idx];
    if (seen.has(lane)) continue;
    if (leaves(at.e, at.idx)) return true;
    seen.add(lane);
    for (const c of usable(at.e, at.idx)) open.push({ e: c.out, idx: c.outIdx });
  }
  return seen.size >= wanted;
}

for (const id of REAL_TOWNS)
  test(`${id}: no car turns into a street it cannot leave while another way is open`, () => {
    emptyStreets(id);
    const trapped = [];
    for (const e of MAP.edgeList)
      for (const idx of [0, 1]) {
        if (!e.lane[idx] || e.noAI || !goesFar(e, idx)) continue;
        for (let k = 0; k < 6; k++) {
          const v = mkVeh('car');
          Object.assign(v, { e, idx });
          chooseNext(v);
          if (v.next && !goesOn(v.next.out, v.next.outIdx)) trapped.push(`${e.id} into ${v.next.out.id}`);
        }
      }
    assert.deepEqual([...new Set(trapped)], []);
  });

const against = (a, b) => a.dx * b.dx + a.dz * b.dz < -0.9;
const comesBack = (from, to) => against(from.at(from.len), to.at(0)) && against(from.at(from.len - 15), to.at(15));
const SHORT_PIECE = 15;
function waysRound(e, idx) {
  const steps = [];
  for (const c of usable(e, idx)) {
    if (c.out.lane[c.outIdx].len < SHORT_PIECE) steps.push({ e: c.out, idx: c.outIdx, lastConn: c });
  }
  return [{ e, idx }, ...steps];
}
for (const { id } of CITIES)
  test(`${id}: no car turns round the end of a traffic island and drives back beside its own road`, () => {
    emptyStreets(id);
    const back = [];
    let places = 0;
    for (const e of MAP.edgeList)
      for (const idx of [0, 1]) {
        if (!e.lane[idx] || e.noAI) continue;
        const returns = (c) => comesBack(e.lane[idx], c.out.lane[c.outIdx]);
        const onward = (c) => !returns(c) && !liesOnOtherRoad(MAP, c.out, c.outIdx) && goesFar(c.out, c.outIdx);
        for (const at of waysRound(e, idx)) {
          const ways = usable(at.e, at.idx).filter((c) => c.out !== e && c.out !== at.e);
          if (!ways.some(onward) || !ways.some(returns)) continue;
          places++;
          for (let k = 0; k < 8; k++) {
            const v = Object.assign(mkVeh('car'), at);
            chooseNext(v);
            if (v.next && returns(v.next)) back.push(`${e.id} ${v.next.id}`);
          }
        }
      }
    assert.ok(places > 0, 'no such place in this city');
    assert.deepEqual([...new Set(back)], []);
  });

test('cars keep out of a street end that lies on the stop lane of the road next to it', () => {
  emptyStreets('frankfurt');
  const ways = new Set();
  for (const from of ['q672', 'q547'])
    for (let k = 0; k < 40; k++) {
      const v = mkVeh('car');
      Object.assign(v, { e: MAP.edges[from], idx: 0 });
      chooseNext(v);
      ways.add(v.next.out.id);
    }
  assert.ok(ways.has('q268') && ways.has('q212'));
  assert.ok(!ways.has('q270'), 'q270 lies where cars on q548 wait to turn left');
});

test('a cyclist whose cycle lane ends at the lights rides on in the car lane without a jump', () => {
  emptyStreets('frankfurt');
  const e = MAP.edges.q674;
  const idx = endNode(e, 0).id === 'Q29' ? 0 : 1;
  assert.ok(e.blane[idx] && !endNode(e, idx).bconnMap?.[e.id]);
  const v = mkVeh('bike');
  placeOnLane(v, e, idx, e.blane[idx].len - 60);
  const lane = e.blane[idx].at(e.blane[idx].len - 60);
  assert.ok(hyp(v.x - lane.x, v.z - lane.z) < 0.3, 'starts on the cycle lane');
  TR.veh.push(v);
  let before = { x: v.x, z: v.z };
  let jump = 0;
  step(75, () => {
    jump = Math.max(jump, hyp(v.x - before.x, v.z - before.z));
    before = { x: v.x, z: v.z };
  });
  assert.equal(v.dead, false);
  assert.notEqual(v.e, e);
  assert.ok(jump < 0.25, `${jump} m in one step`);
});

const zebraOf = (id) => MAP.edgeList.find((e) => e.zebra != null && !e.noAI && e.zebra > e.trimA + 50 && e.sw >= 1.6);

test('nobody appears beside a zebra that the learner already sees', () => {
  emptyStreets('frankfurt', 2);
  const e = zebraOf();
  learnerAt(e, e.zebra - 38);
  TR.pedT = 0;
  const known = new Set();
  const near = [];
  for (let i = 0; i < 60 * 60; i++) {
    trafficStep(DT);
    for (const p of TR.peds) {
      if (known.has(p.id)) continue;
      known.add(p.id);
      if (p.zebra && !unseen(P, p.x, p.z)) near.push(Math.round(hyp(p.x - P.x, p.z - P.z)));
    }
  }
  assert.deepEqual(near, []);
});

const CAR_OFF_KERB = 1.05;
function parkBeside(e, s, side) {
  const q = e.poly.at(s);
  const lat = side * (e.hw + Math.min(CAR_OFF_KERB, e.sw * 0.55));
  const at = { x: q.x - q.dz * lat, z: q.z + q.dx * lat, h: Math.atan2(q.dz, q.dx) };
  TR.parked.push({ type: 'car', len: 4.4, wid: 1.8, ...at });
  return TR.parked.at(-1);
}
const behindParkedCar = (e) => {
  parkBeside(e, e.zebra + 10, 1);
  return hideout(P, 5, 60);
};

test('people who crossed walk on along the pavement and stay as long as the learner sees them', () => {
  for (const start of [
    (e) => [spawnZebraPed(e)],
    (e) => [spawnChild(behindParkedCar(e))],
    (e) => {
      spawnBall(behindParkedCar(e));
      return TR.peds.slice(-2);
    },
  ]) {
    emptyStreets('frankfurt', 2);
    const e = zebraOf();
    learnerAt(e, e.zebra - 24);
    const people = start(e);
    TR.pedT = 1e9;
    for (let i = 0; i < 60 * 30; i++) {
      trafficStep(DT);
      TR.veh = [];
    }
    const kind = people.map((p) => (p.ball ? 'ball' : p.child ? 'child' : 'person')).join(' and ');
    for (const p of people) {
      assert.ok(TR.peds.includes(p), `${kind} vanished`);
      const at = e.poly.project(p.x, p.z);
      assert.ok(at.dist > e.hw, `${kind} stands on the road`);
    }
  }
});

test('people who crossed do not walk through a parked car', () => {
  emptyStreets('frankfurt', 2);
  const e = zebraOf();
  learnerAt(e, e.zebra - 24);
  const cars = [1, -1].flatMap((side) => [-9, 9].map((along) => parkBeside(e, e.zebra + along, side)));
  const p = spawnZebraPed(e);
  TR.pedT = 1e9;
  let inside = 0;
  for (let i = 0; i < 60 * 30; i++) {
    trafficStep(DT);
    TR.veh = [];
    for (const c of cars) if (boxGap(c, p.x, p.z) < 0) inside++;
  }
  assert.equal(inside, 0);
});

test('somebody on the zebra stops in front of a car that stands on it', () => {
  emptyStreets('frankfurt', 2);
  const e = zebraOf();
  learnerAt(e, e.zebra);
  const p = spawnZebraPed(e);
  p.state = 'cross';
  TR.pedT = 1e9;
  let closest = 9;
  for (let i = 0; i < 60 * 20; i++) {
    trafficStep(DT);
    TR.veh = [];
    closest = Math.min(closest, boxGap(P, p.x, p.z));
  }
  assert.ok(closest > 0, `${closest} m`);
  assert.ok(TR.peds.includes(p));
});

test('a child that runs onto the road does not run through a car', () => {
  emptyStreets('frankfurt', 2);
  const e = zebraOf();
  learnerAt(e, e.zebra - 24);
  const p = spawnChild(behindParkedCar(e));
  playerReset(p.path.cx, p.path.cz, P.h, 0);
  TR.pedT = 1e9;
  let closest = 9;
  for (let i = 0; i < 60 * 6; i++) {
    trafficStep(DT);
    TR.veh = [];
    closest = Math.min(closest, boxGap(P, p.x, p.z));
  }
  assert.ok(closest > 0 && closest < 1.5, `${closest} m`);
});

test('people only cross an exit that has a pavement on both sides, not into the lane of the exit next to it', () => {
  emptyStreets('frankfurt');
  const turnPeds = situationOf('turnPeds');
  assert.equal(turnPeds.who(connection('q596>q370')), null);
  const others = MAP.nodeList.flatMap((n) => n.conns || []).filter((c) => !c.bike && turnPeds.who(c));
  assert.ok(others.length > 300, `${others.length} exits left`);
});

test('a car that hangs in front of the learner does not dissolve, one out of sight is taken away', () => {
  for (const [metres, stays] of [
    [28, true],
    [320, false],
  ]) {
    emptyStreets('frankfurt', 2);
    const c = connection('q596>q370');
    const v = car(c.in, c.inIdx, 0, c);
    Object.assign(v, { conn: c, poly: c.poly, s: 6, stuckT: 100 });
    setPose(v);
    const ahead = c.poly.at(6 + v.len);
    TR.peds.push(Object.assign(mkPed(ahead.x, ahead.z), { onRoad: true }));
    TR.pedT = 1e9;
    playerReset(v.x - Math.cos(v.h) * metres, v.z - Math.sin(v.h) * metres, v.h, 0);
    TR.player = P;
    trafficStep(DT);
    assert.equal(TR.veh.includes(v), stays, `${metres} m`);
  }
});

test('a planned car that waits in a narrow street for the learner is still there when they come', () => {
  emptyStreets('frankfurt-kalbach');
  const narrow = MAP.edgeList.find((e) => e.narrow && !e.oneway && e.lane[0].len > 60);
  const v = Object.assign(car(narrow, 0, 40), { v0f: 0, situation: true });
  TR.player = P;
  for (let t = 0; t < 20; t += DT) trafficStep(DT);
  assert.ok(TR.veh.includes(v));
});

const RING = { into: 'q76>q207', other: 'q76>q244' };
const roomWait = (v, c, seconds) => {
  let waits = 0;
  for (let t = 0; t < seconds; t += 1) waits = mustWait(v, c.node, c, v.poly.len - v.s - v.len / 2, 1) ? t : waits;
  return waits;
};

test('a car goes another way when the short street ahead of it stays full', () => {
  emptyStreets('frankfurt-rebstock');
  const c = connection(RING.into);
  car(c.out, c.outIdx, 3);
  const v = car(c.in, c.inIdx, 3, c);
  roomWait(v, c, 27);
  assert.equal(v.next.id, RING.other);
});

test('a car does not push into a full short street after 25 seconds and block the junction', () => {
  emptyStreets('frankfurt-rebstock');
  const c = connection(RING.into);
  const other = connection(RING.other);
  car(c.out, c.outIdx, 3);
  car(other.out, other.outIdx, other.out.lane[other.outIdx].len - 3);
  const v = car(c.in, c.inIdx, 3, c);
  assert.ok(roomWait(v, c, 100) > 90);
});

test('two cars from neighbouring lanes that run together after the lights do not touch', () => {
  emptyStreets('frankfurt');
  const left = connection('q596>q370');
  const right = connection('q596>q369');
  for (const behind of [0, 1.5, 4]) {
    TR.veh = [];
    TR.time = 0;
    while (sigState(left.node, 'q596', TR.time, 'left') !== 'g') TR.time += 0.5;
    const a = car(left.in, left.inIdx, 2.4, left);
    const b = car(right.in, right.inIdx, 2.4 + behind, right);
    let deepest = 0;
    step(70, () => {
      deepest = Math.max(deepest, overlap(a, b));
    });
    assert.ok(deepest < 0.1, `${deepest} m with ${behind} m between them`);
    assert.ok(a.conn !== left && b.conn !== right, 'both are through');
  }
});

test('two cars that stand nose to nose let go of each other', () => {
  emptyStreets('frankfurt');
  const e = MAP.edgeList.find((o) => o.lane[0]?.len > 120 && o.lane[1] && !o.noAI);
  const a = car(e, 0, 70);
  const b = car(e, 1, 70);
  const p = e.lane[0].at(e.lane[0].len - 60);
  const at = e.lane[1].project(p.x, p.z);
  Object.assign(b, { s: at.s, lo: -at.d });
  const from = a.s;
  let stood = 0;
  step(30, () => {
    if (a.v < 0.2 && a.e === e && a.s < from + 15) stood += DT;
  });
  assert.ok(stood < 12, `${stood} s`);
  assert.ok(a.e !== e || a.s > from + 15);
});

test('a car does not wait for a car with priority that is stuck behind it', () => {
  emptyStreets('offenbach');
  const n = MAP.nodeList.find(
    (m) => m.type === 'prio' && !m.stop.length && m.conns.some((a) => !a.bike && m.conns.some((b) => yieldsTo(a, b))),
  );
  const c = n.conns.find((a) => !a.bike && n.conns.some((b) => !b.bike && b.in !== a.in && yieldsTo(a, b)));
  const first = n.conns.find((b) => !b.bike && b.in !== c.in && yieldsTo(c, b));
  const waiting = car(c.in, c.inIdx, 3, c);
  const behind = car(first.in, first.inIdx, 6, first);
  Object.assign(behind, { v: 0, apNode: n, apConn: first, apDist: 4 });
  assert.equal(mustWait(waiting, n, c, 0.5, 0), 2);
  behind.lead = waiting;
  assert.equal(mustWait(waiting, n, c, 0.5, 0), 0);
});

test('a car that turns brakes for a learner who has set off at the same moment and stops in the junction', () => {
  emptyStreets('offenbach');
  const mine = connection('q622>q3375');
  const his = connection('q626>q625');
  const lane = mine.in.lane[mine.inIdx];
  for (const back of [0, 0.5, 1, 1.5, 2]) {
    Object.assign(TR, { veh: [], time: 0 });
    const v = car(his.in, his.inIdx, 1, his);
    Object.assign(v, { conn: his, jn: his.node, poly: his.poly, s: 0, v: 3.7, next: null });
    setPose(v);
    let s = lane.len - 4;
    const drive = (speed) => {
      const q = s < lane.len ? lane.at(s) : mine.poly.at(s - lane.len);
      Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: speed });
      updatePlayerNav(P);
    };
    playerReset(0, 0, 0, 0);
    drive(2);
    TR.player = P;
    s = lane.len - back;
    step(5, (t) => {
      const speed = t < 1.2 ? Math.min(3.2, 2.3 + 2 * t) : Math.max(0, 3.2 - 5 * (t - 1.2));
      s += speed * DT;
      drive(speed);
      assert.ok(overlap(P, v) <= 0, `${back} m before the line: hit at ${v.v.toFixed(1)} m/s after ${t.toFixed(1)} s`);
    });
  }
});

test('a car behind leaves room to reverse while the learner parks or reverses round a corner', () => {
  const gapBehind = (backsUp) => {
    emptyStreets('offenbach');
    const e = MAP.edges.q1372;
    const lane = e.lane[1];
    learnerAt(e, e.trimA + lane.len / 2, 1);
    TR.learnerBacksUp = backsUp;
    const v = car(e, 1, lane.len - lane.project(P.x, P.z).s + 45);
    v.v = 8;
    step(25);
    assert.ok(v.v < 0.1 && v.lead === P, 'waits behind the learner');
    return hyp(P.x - v.x, P.z - v.z) - (P.len + v.len) / 2;
  };
  const usual = gapBehind(false);
  const room = gapBehind(true);
  assert.ok(usual < 5, `${usual.toFixed(1)} m behind a learner who just stands`);
  assert.ok(room > usual + 5, `only ${room.toFixed(1)} m behind a learner who backs up`);
});

test('an oncoming car stops before the front of a learner who swings out while backing into a gap', () => {
  const hitAt = (away) => {
    emptyStreets('offenbach');
    const e = MAP.edges.q1384;
    playerReset(-627.9, 161.2, -1.05, 0);
    P.e = null;
    updatePlayerNav(P);
    TR.player = P;
    TR.learnerBacksUp = true;
    const his = e.lane[1 - P.dir];
    const v = car(e, 1 - P.dir, his.len - his.project(P.x, P.z).s + away);
    v.v = 7.6;
    let hit = 0;
    for (let t = 0; t < 6; t += DT) {
      const speed = -0.9 * clamp((t - 0.2) / 1.5, 0, 1);
      const yaw = t < 4 ? (speed / 2.63) * Math.tan(0.61) : 0;
      const h = P.h + yaw * DT;
      const rear = 1.3;
      Object.assign(P, {
        x: P.x + (Math.cos(h) - Math.cos(P.h)) * rear + Math.cos(h) * speed * DT,
        z: P.z + (Math.sin(h) - Math.sin(P.h)) * rear + Math.sin(h) * speed * DT,
      });
      Object.assign(P, { h, sv: speed, v: -speed, yawRate: yaw, gear: 'R' });
      updatePlayerNav(P);
      trafficStep(DT);
      if (overlap(P, v) > 0) hit = Math.max(hit, v.v);
    }
    return hit;
  };
  for (const away of [12, 16, 20]) assert.equal(hitAt(away), 0, `${away} m away`);
});

test('a learner who reversed out of a junction is seen again as soon as the car drives back into it', () => {
  emptyStreets('offenbach');
  const back = connection('q1677>q1680');
  const lane = back.in.lane[back.inIdx];
  const line = lane.at(lane.len);
  playerReset(line.x, line.z, Math.atan2(line.dz, line.dx), 0);
  TR.player = P;
  const drive = (along, speed) => {
    const q = along <= lane.len ? lane.at(along) : back.poly.at(along - lane.len);
    Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), sv: speed, v: Math.abs(speed) });
    updatePlayerNav(P);
  };
  for (let along = lane.len + 4; along > lane.len - 8; along -= 0.05) drive(along, -0.8);
  assert.equal(P.jx, null);
  P.ind = -1;
  for (let along = lane.len - 8; along < lane.len + 5; along += 0.05) {
    drive(along, 2);
    const at = (P.jx && P.jx.node) || P.apNode;
    assert.equal(at?.id, 'Q1063', `${(along - lane.len).toFixed(2)} m past the line`);
  }
  assert.equal(P.conn, back);
});

test('people who cross walk round the front of a standing car instead of waiting for each other for good', () => {
  const crossedAfter = (toLine, learner) => {
    emptyStreets('offenbach');
    const turn = connection('q1746>q1748');
    const e = turn.out;
    if (learner) {
      const q = e.lane[1].at(e.lane[1].len - toLine);
      playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 0);
      updatePlayerNav(P);
      TR.player = P;
    } else {
      car(e, 1, toLine);
      car(e, 1, toLine + 8);
    }
    const standing = learner ? P : TR.veh[0];
    const people = crossingPeds(turn, 0);
    for (const p of people) {
      const back = (p.x - p.cx) * p.dirX + (p.z - p.cz) * p.dirZ + e.hw - 0.3;
      Object.assign(p, { state: 'cross', delay: 0, x: p.x - p.dirX * back, z: p.z - p.dirZ * back });
    }
    let after = 0;
    let last = people.map((p) => [p.x, p.z]);
    for (; after < 60 && people.some((p) => p.state === 'cross'); after += DT) {
      trafficStep(DT);
      people.forEach((p, i) => {
        assert.ok(boxGap(standing, p.x, p.z) > 0, `walks through the car ${toLine} m before the line`);
        assert.ok(hyp(p.x - last[i][0], p.z - last[i][1]) < 0.06, 'nobody jumps');
      });
      last = people.map((p) => [p.x, p.z]);
    }
    return after;
  };
  for (const learner of [false, true])
    for (const toLine of [2.5, 4, 5, 6, 7, 8]) {
      const after = crossedAfter(toLine, learner);
      assert.ok(after < 30, `${learner ? 'learner' : 'car'} ${toLine} m before the line: still on the road`);
    }
});

test('four cars that block each other in a ring do not stand in front of the learner for minutes', () => {
  emptyStreets('frankfurt-kalbach');
  const inside = (id, s, lead) => {
    const c = connection(id);
    const v = car(c.in, c.inIdx, 1, c);
    Object.assign(v, { conn: c, jn: c.node, poly: c.poly, s, v: 0, next: null, lead });
    return v;
  };
  const queued = (id, s) => {
    const c = connection(id);
    return Object.assign(car(c.in, c.inIdx, c.in.lane[c.inIdx].len - s, c), { v: 0 });
  };
  inside('q264>q182', 6);
  queued('q181>q370', 2);
  inside('q351>q303', 5);
  queued('q181>q182', 2);
  const cars = [...TR.veh];
  for (const v of cars) setPose(v);
  learnerAt(MAP.edges.q183, MAP.edges.q183.len / 2);
  let freed = null;
  let formed = false;
  for (let t = 0; t < 200 && freed == null; t += DT) {
    trafficStep(DT);
    TR.veh = TR.veh.filter((v) => cars.includes(v));
    formed ||= t > 5 && cars.every((v) => v.v < 0.2 && v.lead);
    if (cars.some((v) => !TR.veh.includes(v) || (t > 10 && v.v > 1))) freed = t;
  }
  assert.ok(formed, 'the four cars block each other');
  assert.ok(freed < 70, `${freed} s`);
});

test('a car that waited in the junction to turn left clears it until the yellow light ends', () => {
  emptyStreets('frankfurt-rebstock');
  const n = MAP.nodes.Q22;
  const c = connection('q42>q44');
  const oncoming = n.conns.find((b) => !b.bike && b.in !== c.in && yieldsTo(c, b));
  const light = () => sigState(n, c.in.id, TR.time, c.sigTurn || c.turn);
  while (light() !== 'g') TR.time += DT;
  while (light() !== 'y') TR.time += DT;
  const v = car(c.in, c.inIdx, 3, c);
  const W = car(oncoming.in, oncoming.inIdx, 6, oncoming);
  Object.assign(W, { v: 0, apNode: n, apConn: oncoming, apDist: 4 });
  for (let past = 0; past < 2.4; past += 0.4, TR.time += 0.4) {
    assert.equal(light(), 'y');
    Object.assign(v, { waiting: past % 0.8 < 0.4, waitT: 8, v: past ? 1 : 0 });
    assert.equal(mustWait(v, n, c, 1, 0), 0, `${past.toFixed(1)} s into yellow`);
  }
});

const BEFORE_LINE = 6;
const reaches = (c, learner) => {
  for (let s = 0; s <= c.poly.len; s += 0.5) {
    const { x, z } = c.poly.at(s);
    if (boxGap(learner, x, z) < 1.3) return true;
  }
  return false;
};
const learnerBeforeLine = (e, inIdx, room) => {
  const along = e.lane[inIdx].len - room - P.len / 2;
  return learnerAt(e, inIdx === 0 ? along + e.trimA : e.len - e.trimB - along, inIdx);
};
function* waysPastTheLearner() {
  for (const n of MAP.nodeList) {
    if (!['prio', 'rvl'].includes(n.type)) continue;
    for (const { e, canIn, inIdx } of n.arms) {
      if (!canIn || e.noAI || e.lane[inIdx].len < 2 * BEFORE_LINE) continue;
      const atLine = { ...learnerBeforeLine(e, inIdx, 0) };
      learnerBeforeLine(e, inIdx, BEFORE_LINE);
      const ways = n.conns.filter((c) => !c.bike && c.in !== e && !c.in.noAI && !n.stop.includes(c.in.id));
      for (const c of ways) if (P.apNode === n && P.apConn && reaches(c, atLine) && !reaches(c, P)) yield c;
    }
  }
}
const placesBeforeLine = {};
for (const { id } of CITIES)
  test(`${id}: a car does not wait for good for a learner who stands a few metres before the line`, () => {
    emptyStreets(id);
    const stuck = [];
    let places = 0;
    for (const c of waysPastTheLearner()) {
      places++;
      Object.assign(TR, { veh: [], time: 0 });
      P.movedAt = 0;
      const waits = (front, v) => mustWait(Object.assign(car(c.in, c.inIdx, 5, c), { v }), c.node, c, front, DT, false);
      if (waits(2, 0) !== 1) stuck.push(`${c.id}: does not wait for a learner who rolls up`);
      if (waits(-1, 0) === 1) stuck.push(`${c.id}: stops behind its line`);
      TR.time = 5;
      if (waits(2, 0) === 1) stuck.push(`${c.id}: waits for good`);
    }
    placesBeforeLine[id] = places;
    assert.deepEqual(stuck, []);
  });

test('there are enough places where a learner stands a few metres before the line', () => {
  const { 'frankfurt-rebstock': smallest, ...others } = placesBeforeLine;
  assert.ok(smallest >= 0 && Object.values(others).every((places) => places > 0), JSON.stringify(placesBeforeLine));
});

test('a cyclist at the line moves into the lane in front of a car that stands behind', () => {
  emptyStreets('frankfurt-rebstock');
  const c = connection('q42>q44');
  const green = () => sigState(c.node, c.in.id, TR.time, c.sigTurn || c.turn) === 'g';
  while (green()) TR.time += DT;
  while (!green()) TR.time += DT;
  const bike = mkVeh('bike');
  Object.assign(bike, { carLane: true, cycleLo: -2, lo: -2, v0f: 1 });
  placeOnLane(bike, c.in, c.inIdx, c.in.lane[c.inIdx].len - 2.8);
  Object.assign(bike, { next: c, after: null });
  setPose(bike);
  TR.veh.push(bike);
  const standing = car(c.in, c.inIdx, 9);
  let entered = false;
  step(12, () => {
    standing.v = 0;
    entered ||= bike.conn === c;
  });
  assert.ok(entered, `the cyclist still stands ${(bike.poly.len - bike.s).toFixed(1)} m before the junction`);
});

const evenly = (list, most) => list.filter((_, k) => k % Math.ceil(list.length / most) === 0);
const straightWays = () =>
  MAP.nodeList
    .filter((n) => n.type === 'light')
    .flatMap((n) => n.conns)
    .filter((c) => !c.bike && !c.closed && c.turn === 'straight' && c.poly.len > 24 && !(c.vmax < 6));

function riderInJunction(way, s, lo) {
  const rider = mkVeh('bike');
  placeOnLane(Object.assign(rider, { carLane: true }), way.in, way.inIdx, 0);
  Object.assign(rider, { conn: way, poly: way.poly, next: null, s, lo, v: 4.5, vb: 4.5 });
  setPose(rider);
  TR.veh = [rider];
  return rider;
}

function learnerInJunction(way, s, v) {
  const p = way.poly.at(s);
  playerReset(p.x, p.z, Math.atan2(p.dz, p.dx), 0);
  Object.assign(P, { e: null, v });
  updatePlayerNav(P);
  TR.player = P;
}

test('a cyclist at the right edge rides on beside the learner in the middle of a junction', () => {
  for (const { id } of CITIES) {
    emptyStreets(id);
    const ways = evenly(straightWays(), 6);
    assert.ok(ways.length, id);
    for (const way of ways) {
      const rider = riderInJunction(way, 8, -2.4);
      let slowest = rider.v;
      for (let t = 0; t < 2; t += DT) {
        learnerInJunction(way, 4.4 + 5 * t, 5);
        stepVeh(rider, DT);
        slowest = Math.min(slowest, rider.v);
      }
      assert.ok(slowest > 4, `${id} ${way.id}: the cyclist slows down to ${slowest.toFixed(1)} m/s`);
    }
  }
});

test('a cyclist at the right edge rides past a car that waits in the middle of a junction', () => {
  for (const { id } of CITIES) {
    emptyStreets(id);
    const ways = evenly(straightWays(), 6);
    for (const way of ways) {
      const rider = riderInJunction(way, 1, -2.4);
      learnerInJunction(way, 14, 0);
      let slowest = rider.v;
      for (let t = 0; t < 2.5; t += DT) {
        stepVeh(rider, DT);
        slowest = Math.min(slowest, rider.v);
      }
      assert.ok(slowest > 4, `${id} ${way.id}: the cyclist slows down to ${slowest.toFixed(1)} m/s`);
    }
  }
});

test('a cyclist who finds no gap beside a queue to turn left rides on instead of standing at green', () => {
  emptyStreets('frankfurt-rebstock');
  const left = connection('q42>q44');
  const ahead = connection('q42>q46');
  const green = () => sigState(left.node, left.in.id, TR.time, left.sigTurn || left.turn) === 'g';
  while (green()) TR.time += DT;
  for (let k = 0; k < 9; k++) car(left.in, left.inIdx, 3 + 7 * k, ahead);
  const bike = mkVeh('bike');
  Object.assign(bike, { carLane: true, cycleLo: -2.4, lo: -2.4 });
  placeOnLane(bike, left.in, left.inIdx, left.in.lane[left.inIdx].len - 25);
  Object.assign(bike, { next: left, after: null });
  setPose(bike);
  TR.veh.push(bike);
  while (!green()) step(DT);
  assert.equal(bike.e, left.in);
  assert.ok(bike.poly.len - bike.s < 10, 'waits beside the first cars');
  while (green()) step(DT);
  assert.ok(bike.conn || bike.e !== left.in, 'still stands beside the queue');
});

for (const [town, id] of [
  ['frankfurt', 'q270'],
  ['frankfurt-rebstock', 'q214'],
])
  test(`${town}: a route avoids a street end that lies on the oncoming lane of another street`, () => {
    for (let seed = 1; seed <= 12; seed++) {
      realTown(town, seed);
      const e = MAP.edges[id];
      const shared = [e.nb, e.na].filter((_, idx) => e.lane[idx] && liesOnOtherRoad(MAP, e, idx));
      assert.ok(shared.length, `${id} lies on another road`);
      const wrong = MAP.route.filter((st) => st.out === id && !shared.includes(MAP.nodes[st.node]));
      assert.deepEqual(wrong, [], `seed ${seed}`);
    }
  });

const FULL_BRAKE = 9;
const lossPerSecond = (before, after) => (before - after) / DT;

for (const id of REAL_TOWNS)
  test(`${id}: a car told late to wait brakes to a stop before the line instead of standing still at once`, () => {
    emptyStreets(id);
    for (const type of ['light', 'prio', 'rvl']) {
      const ways = MAP.nodeList
        .filter((n) => n.type === type)
        .flatMap((n) => n.conns.filter((c) => !c.bike && !c.closed && c.in.lane[c.inIdx].len > 40))
        .slice(0, 8);
      assert.ok(ways.length, `no ${type} junction to look at`);
      for (const c of ways) {
        TR.veh = [];
        const v = car(c.in, c.inIdx, 2.15 + 1.7, c);
        v.v = 4;
        TR.hold = { node: c.node, on: true, free: null };
        let hardest = 0;
        let before = v.v;
        const stood = [];
        step(6, (t) => {
          hardest = Math.max(hardest, lossPerSecond(before, v.v));
          before = v.v;
          if (t > 2) stood.push(v.s);
        });
        TR.hold = null;
        assert.ok(hardest <= FULL_BRAKE + 1e-6, `${c.id}: ${hardest.toFixed(0)} m/s² in one step`);
        assert.equal(v.conn, null, `${c.id}: drove into the junction`);
        assert.ok(v.apDist > 0, `${c.id}: stands ${(-v.apDist).toFixed(1)} m past the line`);
        assert.ok(stood.at(-1) - stood[0] < 0.01, `${c.id}: creeps on while it waits`);
      }
    }
  });

for (const id of REAL_TOWNS)
  test(`${id}: a car with room to stop does not brake with full force`, () => {
    emptyStreets(id);
    const speed = 8;
    const room = 12;
    const needed = speed ** 2 / (2 * room);
    const ways = MAP.nodeList
      .filter((n) => ['light', 'prio', 'rvl'].includes(n.type))
      .flatMap((n) => n.conns.filter((c) => !c.bike && !c.closed && c.in.lane[c.inIdx].len > 60 && c.in.limit >= 30))
      .slice(0, 12);
    assert.ok(ways.length, 'no junction to look at');
    for (const c of ways) {
      TR.veh = [];
      const v = car(c.in, c.inIdx, 2.15 + 1.8 + (c.back || 0) + room, c);
      v.v = speed;
      TR.hold = { node: c.node, on: true, free: null };
      let hardest = 0;
      let before = v.v;
      step(8, () => {
        hardest = Math.max(hardest, lossPerSecond(before, v.v));
        before = v.v;
      });
      TR.hold = null;
      assert.ok(hardest < needed * 2, `${c.id}: ${hardest.toFixed(1)} m/s² where ${needed.toFixed(1)} are enough`);
      assert.ok(v.v < 0.1 && !v.conn && v.apDist > 0, `${c.id}: does not stand before the line`);
    }
  });

test('a bus that finds a car close ahead brakes instead of standing still at once', () => {
  emptyStreets('offenbach');
  const e = MAP.edgeList.find((x) => x.lane[0]?.len > 150 && !x.oneway && x.lane[0].turn(0, x.lane[0].len) < 0.05);
  const front = car(e, 0, e.lane[0].len - 60);
  const bus = { type: 'bus', e, idx: 0, s: 45, lo: 0, lane: 0, len: 12, wid: 2.5, v: 7, st: 'go', t: 0 };
  TR.bus = bus;
  let hardest = 0;
  for (let i = 0; i < 240; i++) {
    const before = bus.v;
    front.v = 0;
    front.s = 60;
    trafficStep(DT);
    hardest = Math.max(hardest, lossPerSecond(before, bus.v));
  }
  TR.bus = null;
  assert.ok(hardest <= FULL_BRAKE + 1e-6, `${hardest.toFixed(0)} m/s² in one step`);
  assert.ok(front.s - bus.s > (front.len + bus.len) / 2, 'the bus ran into the car');
});

const SHORT_STREET = 20;
const redFor = (n, c, from, seconds) =>
  Array.from({ length: seconds * 2 }, (_, k) => sigState(n, c.in.id, from + k / 2, c.sigTurn || c.turn)).every(
    (x) => x === 'r',
  );
const greenFor = (n, c, from, seconds) =>
  n.type !== 'light' ||
  Array.from({ length: seconds * 2 }, (_, k) => sigState(n, c.in.id, from + k / 2, c.sigTurn || c.turn)).every(
    (x) => x === 'g',
  );
function redBehindJunction() {
  const found = [];
  for (const n of MAP.nodeList) {
    if (!['light', 'prio'].includes(n.type)) continue;
    for (const c of n.conns) {
      if (c.bike || c.closed || c.turn !== 'straight' || c.out.lane[c.outIdx].len > SHORT_STREET) continue;
      if (c.in.lane[c.inIdx].len < 45 || (n.type === 'prio' && !n.prio.includes(c.in.id))) continue;
      const next = endNode(c.out, c.outIdx);
      const then = next.type === 'light' && usable(c.out, c.outIdx)[0];
      if (!then) continue;
      const time = Array.from({ length: 200 }, (_, k) => k / 2).find(
        (t) => greenFor(n, c, t, 7) && redFor(next, then, t, 14),
      );
      if (time != null) found.push({ c, then, time });
    }
  }
  return found;
}

for (const id of REAL_TOWNS)
  test(`${id}: a car sees the red light on a short street behind the junction in time`, (t) => {
    emptyStreets(id);
    const places = redBehindJunction();
    if (!places.length) return t.skip('no such place in this city');
    for (const { c, then, time } of places) {
      Object.assign(TR, { veh: [], time });
      const v = car(c.in, c.inIdx, 40, c);
      Object.assign(v, { v: 11, after: { e: c.out, idx: c.outIdx, c: then } });
      let hardest = 0;
      let before = v.v;
      step(14, () => {
        if (before > 2) hardest = Math.max(hardest, lossPerSecond(before, v.v));
        before = v.v;
      });
      const place = `${c.id} at ${c.node.id}, then ${c.out.lane[c.outIdx].len.toFixed(0)} m to ${then.node.id}`;
      assert.ok(v.e === c.out && !v.conn && v.apDist > 0, `${place}: did not stop at the red light`);
      assert.ok(hardest < 4, `${place}: brakes with ${hardest.toFixed(1)} m/s²`);
    }
  });

const SHORT_PIECES = { metres: 45, start: 25 };
const startNode = (c) => (c.inIdx === 0 ? c.in.na : c.in.nb);
const lengthOf = (c) => c.in.lane[c.inIdx].len;
const goesFirst = (c) => c.node.type === 'pass' || (c.node.type === 'prio' && c.node.prio.includes(c.in.id));
const wayInto = (c) =>
  startNode(c).conns.find(
    (q) => !q.bike && q.out === c.in && q.outIdx === c.inIdx && q.turn === 'straight' && goesFirst(q),
  );
function redBehindShortPieces() {
  const found = [];
  for (const n of MAP.nodeList.filter((x) => x.type === 'light'))
    for (const c of n.conns.filter((x) => !x.bike && !x.closed && !x.appr && !x.lead)) {
      const time = Array.from({ length: 200 }, (_, k) => k / 2).find((t) => redFor(n, c, t, 10));
      const ways = [c];
      let metres = lengthOf(c);
      while (metres < SHORT_PIECES.metres && wayInto(ways[0])) {
        ways.unshift(wayInto(ways[0]));
        if (lengthOf(ways[0]) > SHORT_PIECES.start) break;
        metres += lengthOf(ways[0]);
      }
      if (time != null && ways.length > 2 && lengthOf(ways[0]) > SHORT_PIECES.start) found.push({ ways, c, time });
    }
  return found;
}

test('in every city a car stops at a red light behind several very short pieces of its street', () => {
  let driven = 0;
  for (const { id } of CITIES) {
    emptyStreets(id);
    for (const { ways, c, time } of redBehindShortPieces()) {
      const [first, second] = ways;
      Object.assign(TR, { veh: [], time });
      const v = car(first.in, first.inIdx, Math.min(60, lengthOf(first) - 3), first);
      Object.assign(v, { v: 13, after: { e: first.out, idx: first.outIdx, c: second } });
      let ran = false;
      step(9, () => {
        if (v.conn?.node === c.node && v.s < 1)
          ran ||= sigState(c.node, c.in.id, TR.time, v.conn.sigTurn || v.conn.turn) === 'r';
      });
      driven++;
      assert.ok(!ran, `${id} ${ways.map((q) => q.id)}: drives through the red light at ${c.node.id}`);
    }
  }
  assert.ok(driven > 0, 'no such place in any city');
});
