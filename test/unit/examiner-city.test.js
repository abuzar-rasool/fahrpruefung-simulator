import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { closeCity } from '../helpers/exam-drive.js';
import { DISTRICTS, DT, connOf, crossJunction, driveThrough, moveTo, putCar, useTown } from '../helpers/district.js';
import { clamp, ms } from '../../js/core/util.js';
import { lanesFor } from '../../js/core/lane-choice.js';
import { MAP, sigState } from '../../js/core/map.js';
import { openRoads, stepsBack } from '../../js/core/open-roads.js';
import { onRing, ringsOf } from '../../js/core/roundabouts.js';
import { corrections } from '../../js/sim/basictasks.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX, EXAM_MAX_S, exStep } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { turnSide } from '../../js/ui/lookneed.js';
import { TR, spawnZebraPed, updatePlayerNav } from '../../js/sim/traffic.js';

after(closeCity);

const codes = () => EX.faults.map((f) => f.code + f.sev);
const serious = () => EX.faults.filter((f) => f.sev > 0).map((f) => f.code);

test('a mock test in every Frankfurt district is a real test with tasks and an end', () => {
  for (const id of DISTRICTS)
    for (const seed of [1, 2, 3]) {
      useTown(id, seed);
      startSimDrive('exam');
      assert.equal(EX.mode, 'exam', id);
      const tasks = EX.plan.filter((st) => st.task).map((st) => st.task);
      assert.ok(tasks.length >= 1, `${id} seed ${seed}: no task`);
      assert.ok(
        MAP.info.route.min >= 10 && MAP.info.route.min <= EXAM_MAX_S / 60,
        `${id} seed ${seed}: ${MAP.info.route.min} min`,
      );
      const { net, loop } = openRoads(MAP);
      for (const st of EX.plan) {
        const e = MAP.edges[st.out];
        const k = net.index.get(e) * 2 + (e.na.id === st.node ? 0 : 1);
        assert.ok(loop[k], `${id} seed ${seed}: ${st.out} has no way back`);
        assert.ok(!/ramp|motorway/.test(e.kind), `${id} seed ${seed}: ${st.out} is a ${e.kind}`);
      }
    }
});

test('serious speeding ends a mock test in a district', () => {
  useTown('frankfurt-kalbach');
  startSimDrive('exam');
  const { mode } = EX;
  const e = MAP.edgeList.find((q) => q.limit === 30 && !q.oneway && q.core.len > 150);
  putCar(e, 0, 140, 60 / 3.6, mode);
  for (let s = 5; s < 130 && EX.phase === 'drive'; s += (60 / 3.6) * DT) {
    moveTo(e.lane[0], s, 60 / 3.6);
    updatePlayerNav(P);
    exStep(DT);
  }
  assert.equal(EX.phase, 'done');
  assert.ok(serious().includes('speed3'), codes().join());
});

test('a mock test ends on time even while the car stays on a fast road', () => {
  useTown('frankfurt-kalbach');
  const e = MAP.edges.q269;
  assert.equal(e.kind, 'motorway');
  const at = (seconds) => {
    putCar(e, 0, 1100, 20, 'exam');
    EX.plan = [];
    EX.t = EX.maxT + 1;
    exStep(DT);
    assert.equal(EX.phase, 'drive');
    EX.t = EX.maxT + seconds;
    exStep(DT);
    return EX.phase;
  };
  assert.equal(at(100), 'drive');
  assert.equal(at(121), 'done');
});

test('free directions never lead where the car cannot get back', () => {
  for (const id of ['frankfurt-kalbach', 'frankfurt-rebstock']) {
    useTown(id);
    const { net, loop } = openRoads(MAP);
    let planned = 0;
    MAP.edgeList.forEach((e, j) => {
      for (const idx of e.oneway ? [0] : [0, 1]) {
        if (!loop[net.index.get(e) * 2 + idx] || e.core.len < 20) continue;
        putCar(e, idx, Math.min(60, e.core.len / 2), 5);
        exStep(DT);
        for (const st of EX.plan) {
          const out = MAP.edges[st.out];
          const back = stepsBack(MAP, out, out.na.id === st.node ? 0 : 1);
          assert.equal(back, 0, `${id} ${j}: ${e.id} to ${st.out}`);
        }
        planned += EX.plan.length;
      }
    });
    assert.ok(planned > 300, `${id}: ${planned} steps`);
  }
});

test('a one-way road off the map brings the car back to the streets, in a test and in free driving', () => {
  useTown('frankfurt-kalbach');
  for (const mode of ['exam', 'free']) {
    putCar(MAP.edges.q269, 0, 60, 25, mode);
    for (let i = 0; i < 180 && !EX.teleport; i++) {
      moveTo(MAP.edges.q269.lane[0], MAP.edges.q269.lane[0].len - 60 + i * 0.3, 25);
      updatePlayerNav(P);
      exStep(DT);
    }
    assert.ok(EX.teleport, mode);
    const { x, z } = EX.teleport;
    const near = MAP.edgeList.find((e) => !/motorway|ramp/.test(e.kind) && e.poly.project(x, z).dist < e.hw);
    assert.ok(near, mode);
    assert.deepEqual(serious(), []);
  }
});

test('the ring is found in the map and a flag in the data wins over the shape', () => {
  useTown('frankfurt-kalbach');
  const rings = ringsOf(MAP);
  for (const id of ['q212', 'q213', 'q227', 'q228', 'q218', 'q219', 'q230', 'q231'])
    assert.ok(rings.has(MAP.edges[id]), id);
  const flagged = { ...MAP, edges: {}, edgeList: MAP.edgeList.map((e) => ({ ...e, ring: e.id === 'q201' })) };
  assert.deepEqual(
    [...ringsOf(flagged)].map((e) => e.id),
    ['q201'],
  );
});

function ringRoute() {
  useTown('frankfurt-kalbach');
  openRoads(MAP);
  const enter = MAP.nodeList
    .flatMap((n) => n.conns)
    .find((c) => !c.bike && onRing(c.out) && !onRing(c.in) && c.turn === 'right');
  const path = [enter];
  const exits = [];
  while (exits.length < 3) {
    const from = path.at(-1).out;
    const list = from.nb.connMap[from.id].filter((c) => !c.bike);
    const leave = list.find((c) => !onRing(c.out));
    if (leave) exits.push(leave);
    if (exits.length < 3) path.push(list.find((c) => onRing(c.out)));
  }
  exits.forEach((c, k) => (c.closed = k === 0 && { kind: 'noentry' }));
  return [...path, exits[2]];
}

test('the roundabout is announced by its exit, once, before the entry, and a closed exit counts too', () => {
  const path = ringRoute();
  putCar(path[0].in, path[0].inIdx, Math.min(60, path[0].in.core.len - 5), 8);
  const said = [];
  EX.onSay = (de) => said.push(de);
  EX.plan = path.map((c) => ({ node: c.node.id, out: c.out.id }));
  exStep(DT);
  assert.deepEqual(said, ['Bitte verlassen Sie den Kreisverkehr an der dritten Ausfahrt.']);
  assert.ok(EX.plan.slice(0, path.length).every((st) => st.said));
});

test('in the roundabout only leaving is indicated', () => {
  const path = ringRoute();
  const drive = (into, leaving) => {
    putCar(path[0].in, path[0].inIdx, 5, 5);
    path.forEach((c, k) => {
      const last = k === path.length - 1;
      EX.t += 3;
      if (k === 0 && into) {
        EX.lastInd = into;
        EX.indSince = EX.t - 3;
      }
      crossJunction(c, { ind: k === 0 ? into : last ? leaving : 0 });
    });
    return codes();
  };
  assert.deepEqual(
    drive(0, 1).filter((code) => /^(ind|rb|mir|sh|turnok)/.test(code)),
    ['rbok0'],
  );
  assert.ok(drive(1, 1).includes('rbind1'));
  assert.ok(drive(0, 0).includes('rbexit1'));
  const wish = path.map((c) => {
    putCar(c.in, c.inIdx, 2, 5);
    EX.plan = [{ node: c.node.id, out: c.out.id, said: true }];
    return turnSide();
  });
  assert.deepEqual(wish, [0, ...path.slice(2).map(() => 0), 1]);
});

test('the light of the lane that is really driven decides, not the light of the neighbour', () => {
  useTown('offenbach');
  for (const [node, id] of [
    ['Q31', 'q3398>q3050'],
    ['Q344', 'q3369>q553'],
  ]) {
    const c = connOf(node, id);
    const shows = (left, straight) => {
      for (let t = 0; t < 400; t += 0.25)
        if (
          [t, t + 2].every(
            (at) =>
              sigState(c.node, c.in.id, at, 'left')[0] === left &&
              sigState(c.node, c.in.id, at, 'straight')[0] === straight,
          )
        )
          return t;
      return null;
    };
    const cross = (time) => {
      putCar(c.in, c.inIdx, 0.3, 5);
      TR.time = time;
      crossJunction(c, { ind: -1 });
      return codes().filter((code) => code === 'red3').length;
    };
    assert.equal(cross(shows('g', 'r')), 0, id + ' on the green arrow');
    assert.equal(cross(shows('r', 'g')), 1, id + ' on the red arrow');
  }
});

test('where only one way goes on, learner and traffic look at the same light', () => {
  useTown('frankfurt-rebstock');
  const c = connOf('Q159', 'q171>q248');
  assert.equal(c.turn, 'straight');
  const lamp = (time) => sigState(c.node, c.in.id, time, c.sigTurn || c.turn);
  for (let time = 0; time < 200; time += 2) {
    putCar(c.in, c.inIdx, 0.3, 5);
    TR.time = time;
    crossJunction(c);
    assert.equal(codes().includes('red3'), lamp(TR.time)[0] === 'r', 'at ' + time);
  }
});

function announced(c) {
  const front = Math.min(50, c.in.core.len / 2);
  putCar(c.in, c.inIdx, front, 10);
  const lane = c.in.lanes?.[c.inIdx]?.[lanesFor(c.in, c.inIdx, c)[0]];
  if (lane) moveTo(lane, lane.len - front - P.len / 2, 10);
  updatePlayerNav(P);
  const said = [];
  EX.onSay = (de) => said.push(de);
  EX.plan = [{ node: c.node.id, out: c.out.id }];
  exStep(DT);
  return said.join();
}

test('a fork is announced when the way leaves the street the car is on', () => {
  useTown('offenbach');
  for (const [node, id, side] of [
    ['Q1783', 'q2485>q2484', 'rechts'],
    ['Q1871', 'q2595>q2585', 'rechts'],
    ['Q1922', 'q2639>q2424', 'rechts'],
    ['Q728', 'q954>q1173', 'links'],
  ]) {
    const c = connOf(node, id);
    assert.equal(c.turn, 'straight');
    const [fork] = announced(c).split(/ (?=Danach )/);
    assert.equal(fork, `Bitte halten Sie sich an der nächsten Gabelung ${side}.`, node);
  }
});

test('going straight on is never called a turn, not even where another street forks off', () => {
  useTown('offenbach');
  for (const [node, id] of [
    ['Q134', 'q3206>q208'],
    ['Q119', 'q3270>q1516'],
    ['Q2090', 'q2777>q3392'],
  ])
    assert.equal(announced(connOf(node, id)), '', node);
});

test('indicating towards the announced side of a fork is no fault, indicating away from it is', () => {
  useTown('offenbach');
  const c = connOf('Q1783', 'q2485>q2484');
  const faults = (ind) => {
    putCar(c.in, c.inIdx, 2, 5);
    EX.t = 60;
    EX.indSince = 55;
    EX.lastInd = ind;
    crossJunction(c, { ind });
    return codes().filter((code) => /^ind/.test(code));
  };
  assert.deepEqual(faults(1), []);
  assert.deepEqual(faults(-1), ['indwrong1']);
});

test('in a real roundabout the cars in the ring have the right of way at every entry', () => {
  for (const id of ['offenbach', 'frankfurt-kalbach', 'frankfurt-rebstock']) {
    useTown(id);
    const entries = MAP.nodeList.filter((n) => n.type === 'prio' && n.arms.filter((a) => onRing(a.e)).length === 2);
    assert.ok(entries.length > 3, id);
    const signs = MAP.edgeList.flatMap((e) => e.msigns || []);
    for (const n of entries) {
      assert.ok(n.prio.length === 2 && n.prio.every((e) => onRing(MAP.edges[e])), id + ' ' + n.id);
      const shown = signs.filter((m) => m.draw && m.node === n.id && n.prio.includes(m.arm));
      assert.ok(!shown.some((m) => ['yield', 'stop'].includes(m.code)), 'give-way sign in the ring at ' + n.id);
    }
  }
});

test('a stop at the line counts right behind a car that waits beyond the line', () => {
  useTown('offenbach');
  const n = MAP.nodes.Q206;
  const e = MAP.edges.q317;
  const idx = e.nb === n ? 0 : 1;
  const stops = (front) => {
    putCar(e, idx, front);
    TR.veh = [{ type: 'car', x: 0, z: 0, h: P.h, v: 0, len: 4.3, wid: 1.8, gone: 0 }];
    const ahead = P.len / 2 + 4.3 / 2 + 2;
    Object.assign(TR.veh[0], { x: P.x + Math.cos(P.h) * ahead, z: P.z + Math.sin(P.h) * ahead });
    exStep(DT);
    exStep(DT);
    exStep(DT);
    assert.equal(EX.lead, TR.veh[0]);
    return EX.stopFlag === n;
  };
  assert.ok(n.stop.includes(e.id));
  assert.equal(stops(0.5), true);
  assert.equal(stops(2.8), false);
});

test('the own lane line is never a kerb', () => {
  for (const [town, places] of [
    ['frankfurt-kalbach', ['Q65 q113>q110']],
    ['frankfurt-rebstock', ['Q100 q179>q246']],
    [
      'frankfurt',
      ['Q55 q569>q78', 'Q118 q177>q175', 'Q274 q363>q557', 'Q328 q406>q409', 'Q366 q285>q563', 'Q372 q653>q566'],
    ],
    ['offenbach', ['Q1216 q1834>q1904', 'Q1631 q2372>q3363', 'Q2061 q131>q2399']],
  ]) {
    useTown(town);
    for (const place of places) {
      const [node, id] = place.split(' ');
      const kerbs = driveThrough(connOf(node, id)).filter((code) => /^kerb/.test(code) && !/1$/.test(code));
      assert.deepEqual(kerbs, [], town + ' ' + place);
    }
  }
});

test('the kerb beside the own lane still counts', () => {
  useTown('frankfurt-kalbach');
  const e = MAP.edgeList.find((q) => q.sw && !q.oneway && q.core.len > 100);
  const found = [30, 40, 50, 60, 70].filter((front) => {
    putCar(e, 0, front, 5);
    const side = e.hw - 0.1 - e.poly.project(P.x, P.z).d;
    Object.assign(P, { x: P.x - Math.sin(P.h) * side, z: P.z + Math.cos(P.h) * side });
    updatePlayerNav(P);
    exStep(DT);
    return serious().includes('kerb');
  });
  assert.ok(found.length >= 3, found.join());
});

test('a pedestrian who has passed the car and walks away is not endangered', () => {
  useTown('offenbach');
  const e = MAP.edges.q446;
  const run = (side, away) => {
    putCar(e, 0, 5, 3);
    const c = e.poly.at(e.zebra);
    const ped = spawnZebraPed(e);
    const walk = side * (away ? 1 : -1);
    const place = () => {
      const dy = P.lat - side;
      Object.assign(ped, { x: c.x - c.dz * dy, z: c.z + c.dx * dy, dirX: c.dz * walk, dirZ: -c.dx * walk });
      Object.assign(ped, { state: 'cross', onRoad: true });
    };
    for (let k = 0; k < 40; k++) {
      moveTo(e.lane[0], e.lane[0].project(c.x, c.z).s - 2.5 - 2.15 - 1 + k * 0.05, 3);
      updatePlayerNav(P);
      place();
      exStep(DT);
    }
    return codes().filter((code) => /^zebra[1-3]/.test(code));
  };
  assert.deepEqual(run(3, true), []);
  assert.deepEqual(run(3, false), ['zebra3']);
  assert.deepEqual(run(-3, true), []);
  assert.deepEqual(run(-3, false), ['zebra3']);
  assert.deepEqual(run(1, true), ['zebra3']);
});

test('two turns close together are announced in one sentence', () => {
  useTown('frankfurt-kalbach');
  openRoads(MAP);
  const open = (c) => !c.bike && !c.closed && !c.far && c.turn !== 'straight';
  const pairs = MAP.nodeList
    .flatMap((n) => n.conns || [])
    .filter((c) => open(c) && !onRing(c.out) && !onRing(c.in) && c.node.type !== 'pass' && c.in.core.len > 60)
    .flatMap((c) => (c.out.nb.id === c.node.id ? c.out.na : c.out.nb).connMap?.[c.out.id]?.map((d) => [c, d]) || [])
    .filter(
      ([c, d]) =>
        open(d) && c.out.limit >= 30 && !onRing(d.out) && d.node.type !== 'pass' && c.out.core.len + c.poly.len < 50,
    );
  assert.ok(pairs.length > 3);
  for (const [c, d] of pairs) {
    putCar(c.in, c.inIdx, 50, 8);
    const said = [];
    EX.onSay = (de) => said.push(de);
    EX.plan = [
      { node: c.node.id, out: c.out.id, laneFixed: true },
      { node: d.node.id, out: d.out.id },
    ];
    exStep(DT);
    assert.match(said.join(), /^Bitte .*\. Danach .*\.$/, c.id + ' then ' + d.id);
    assert.ok(EX.plan[1].said);
  }
});

test('a direction that comes in the last seconds excuses a late indicator', () => {
  useTown('frankfurt-kalbach');
  const c = MAP.nodeList
    .flatMap((n) => n.conns || [])
    .find((q) => !q.bike && !q.closed && q.turn === 'left' && q.node.type === 'prio' && q.in.core.len > 80);
  const late = (ago) => {
    putCar(c.in, c.inIdx, 1, 5);
    EX.t = 60;
    EX.turnExitT = 20;
    EX.odo = Array.from({ length: 60 }, (_, t) => [t, t * 5]);
    EX.plan = [{ node: c.node.id, out: c.out.id, said: true, said2: true, calledAt: 60 - ago }];
    EX.lastInd = -1;
    EX.indSince = 59.5;
    crossJunction(c, { ind: -1 });
    return codes().includes('ind1');
  };
  assert.equal(late(20), true);
  assert.equal(late(2), false);
});

test('standing at the start for half a minute is no fault in any town', () => {
  for (const id of ['offenbach', ...DISTRICTS]) {
    useTown(id);
    startSimDrive('exam');
    for (let i = 0; i < 30 * 60; i++) driveStep(DT, {}, null);
    assert.deepEqual(serious(), [], id);
  }
});

test('driving along a real cycle lane is still a fault', () => {
  useTown('frankfurt');
  const e = MAP.edgeList.find((q) => q.bike && !q.advisory && q.core.len > 100 && !q.lanes && !q.lot);
  putCar(e, 0, 80, 5);
  EX.t = 60;
  const lane = e.lane[0];
  const side = e.hw - e.bike / 2 - e.poly.project(P.x, P.z).d;
  for (let i = 0; i < 180; i++) {
    const q = lane.at(lane.len - 80 + i * 5 * DT);
    Object.assign(P, { x: q.x - q.dz * side, z: q.z + q.dx * side, h: Math.atan2(q.dz, q.dx), v: 5, sv: 5 });
    updatePlayerNav(P);
    exStep(DT);
  }
  assert.ok(serious().includes('bikelane'));
});

test('keeping on in front of a siren is a fault, slowing down or moving over is not', () => {
  useTown('offenbach');
  const e = MAP.edges.q2435;
  const lane = e.lane[0];
  const drive = (brake, right) => {
    putCar(e, 0, 300, 14);
    let v = 14;
    let s = 20;
    for (let i = 0; i < 9 * 60; i++) {
      if (brake) v = Math.max(8, v - DT);
      s += v * DT;
      moveTo(lane, s, v);
      const q = lane.at(s);
      Object.assign(P, { x: P.x - q.dz * right, z: P.z + q.dx * right });
      TR.siren = { x: q.x - q.dx * 30, z: q.z - q.dz * 30, h: P.h, v, len: 5, wid: 2, dead: false };
      if (i === 0) moveTo(lane, s, v);
      updatePlayerNav(P);
      exStep(DT);
    }
    TR.siren = null;
    return serious().filter((code) => code === 'siren').length;
  };
  assert.equal(drive(false, 0), 1);
  assert.equal(drive(true, 0), 0);
  assert.equal(drive(false, 0.6), 0);
});

test('correction moves are counted in correct German', () => {
  assert.deepEqual(
    [0, 1, 2].map((n) => corrections(n)[0]),
    ['0 Korrekturzüge', '1 Korrekturzug', '2 Korrekturzüge'],
  );
});

test('the demonstration waits for passing cars before it pulls out', () => {
  for (const seed of [2, 3]) {
    useTown('frankfurt', seed);
    startSimDrive('demo');
    for (let i = 0; i < 20 * 60 && !EX.crash; i++) driveStep(DT, {}, null);
    assert.equal(EX.crash, null);
    assert.ok(!serious().includes('pullcut'), 'seed ' + seed);
  }
});

function testBot(page) {
  const code = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'tools', 'testbot.js'), 'utf8');
  vm.runInNewContext(code.replace('window.BOT = ', 'window.BOT = this.BOT = '), Object.assign(page, { window: {} }));
  return page.BOT;
}

test('the test bot steers firmly away from a kerb at walking pace and gently at driving speed', () => {
  const clear = { overlap: -2 };
  const steer = (gap, v) => {
    const wheels = [clear, { overlap: -gap }, clear, clear];
    const bot = testBot({
      P: { v, e: { town: true } },
      TR: { veh: [] },
      EX: { task: null },
      clamp,
      kerbContact: () => ({ wheels }),
    });
    return Math.abs(bot.kerbAway());
  };
  assert.equal(steer(0.55, 3), 0);
  assert.ok(steer(0.3, 3) > 2, 'thirty centimetres at walking pace: ' + steer(0.3, 3));
  assert.ok(steer(0.02, 6.6) < 2.5, 'two centimetres at 24 km/h: ' + steer(0.02, 6.6));
});

test('the test bot slows down in a junction when the light right behind it is red', () => {
  let light = 'r';
  const e = { id: 'link', lane: [{ len: 6 }] };
  e.nb = { type: 'light', armOf: { link: {} } };
  const bot = testBot({ ms, TR: { time: 0 }, sigState: () => light });
  const c = { out: e, outIdx: 0, poly: { len: 26 } };
  assert.ok(bot.nextJunction(c).speed < ms(10));
  light = 'g';
  assert.ok(bot.nextJunction(c).speed > ms(50));
});

test('the test bot does not wait at a parked van for the queue behind itself', () => {
  const bot = testBot({});
  const e = { id: 'street' };
  const own = 1;
  assert.ok(bot.turnsInAgainst({ type: 'car', conn: { out: e, outIdx: 0 } }, e, own));
  assert.ok(bot.turnsInAgainst({ type: 'car', next: { out: e, outIdx: 0 }, apDist: 20 }, e, own));
  assert.ok(!bot.turnsInAgainst({ type: 'car', conn: { out: e, outIdx: 1 } }, e, own));
  assert.ok(!bot.turnsInAgainst({ type: 'car', next: { out: e, outIdx: 1 }, apDist: 20 }, e, own));
});
