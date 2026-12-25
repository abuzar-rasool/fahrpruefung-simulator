import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, yieldsTo } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { P, playerReset } from '../../js/sim/player.js';
import { crossingPeds } from '../../js/sim/situations.js';
import {
  TR,
  mkVeh,
  navInfo,
  placeOnLane,
  setPose,
  stepVeh,
  trafficInit,
  trafficStep,
  updatePlayerNav,
  waitingPoint,
} from '../../js/sim/traffic.js';
import { DT, moveTo, putCar, useTown } from '../helpers/district.js';
import { gapBetween, laneTo, lightFor } from '../helpers/red-light.js';

const green = (c, later = 0) => lightFor(c, later) === 'g';
const SECONDS = Array.from({ length: 150 }, (_, t) => t);
const together = (a, b) => SECONDS.filter((t) => green(a, t) && green(b, t)).length > 8;
const forCars = (c) => !c.bike && !c.closed && !c.far && !c.in.noAI && !c.out.noAI;
const evenly = (list, most) => list.filter((_, k) => k % Math.ceil(list.length / most) === 0);

function emptyStreets() {
  playerReset(-9999, -9999, 0, 0);
  trafficInit(P);
  Object.assign(TR, { veh: [], peds: [], trams: [], bus: null, player: null, time: 0, density: 0, spawnT: 1e9 });
}
function leftTurn(c) {
  if (c.turn !== 'left' || !forCars(c) || !waitingPoint(c)) return null;
  const crossing = c.node.conns.filter((o) => o.in !== c.in && forCars(o) && !!c.node.cr[c.id + '|' + o.id]);
  const comes = crossing.find((o) => o.turn === 'straight' && yieldsTo(c, o) && together(c, o));
  const side = crossing.find((o) => o.turn === 'straight' && o.in !== comes?.in && !together(c, o));
  const opposite = crossing.filter((o) => o.turn === 'left' && o.in === comes?.in && together(c, o));
  return comes ? { c, comes, side, opposite } : null;
}
const leftTurns = () =>
  MAP.nodeList.filter((n) => n.type === 'light').flatMap((n) => n.conns.map(leftTurn).filter(Boolean));
const onOpenStreets = () => leftTurns().filter(({ c, comes }) => [c, comes].every((o) => laneTo(o).len > 30));

function put(c, metres, v = 0) {
  const lane = laneTo(c);
  const w = Object.assign(mkVeh('car'), { aggr: false, v0f: 0.9, goes: c });
  placeOnLane(w, c.in, c.inIdx, Math.max(2.5, lane.len - metres));
  Object.assign(w, { next: c, after: null, poly: lane, v });
  setPose(w);
  TR.veh.push(w);
  return w;
}
const STREAM = { queue: [4, 11, 18], every: 2.4, from: 80, room: 14 };
function startStream({ c, comes, side }) {
  emptyStreets();
  while (green(c)) TR.time += 0.1;
  while (!green(c)) TR.time += 0.1;
  TR.time -= 3;
  const v = put(c, 4);
  const { len } = laneTo(comes);
  for (const metres of STREAM.queue) if (metres < len - 4) put(comes, metres);
  if (side) put(side, 4);
  let next = 0;
  const step = () => {
    TR.time += DT;
    const from = Math.min(STREAM.from, len - 3);
    const free = !TR.veh.some((w) => w.goes === comes && !w.conn && w.e === comes.in && len - w.s > from - STREAM.room);
    if (TR.time > next && free) {
      put(comes, from, 8);
      next = TR.time + STREAM.every;
    }
    for (const w of TR.veh) navInfo(w);
    for (const w of TR.veh) {
      stepVeh(w, DT);
      navInfo(w);
    }
    TR.veh = TR.veh.filter((w) => w === v || !(w.e === w.goes.out && !w.conn && w.s > Math.min(30, w.poly.len - 3)));
  };
  return { v, step };
}
function turnAgainstStream(turn, most = 200) {
  const { c } = turn;
  const { v, step } = startStream(turn);
  const seen = { greens: 0, gap: Infinity, brake: 0 };
  for (let t = 0, was = false; t < most && !(v.e === c.out && !v.conn); t += DT) {
    step();
    if (green(c) && !was) seen.greens++;
    was = green(c);
    for (const w of TR.veh) {
      if (w === v) continue;
      if (v.conn && w.v > 0.5) seen.gap = Math.min(seen.gap, gapBetween(v, w));
      if (w.brakesFor === v && w.v > 1) seen.brake = Math.min(seen.brake, w.acc);
    }
  }
  return { ...seen, through: v.e === c.out && !v.conn };
}
const pastLine = (v) => v.s + v.len / 2 - (v.conn ? 0 : v.poly.len);
function waitsInside(turn) {
  const { v, step } = startStream(turn);
  for (let t = 0; t < 40; t += DT) {
    step();
    if (v.inside && v.v < 0.05 && pastLine(v) > waitingPoint(turn.c) - 0.5 && green(turn.c)) return v;
  }
  return null;
}

const JAMS = [
  ['offenbach', 'Eberhard-von-Rochow-Straße', 'Dietzenbacher Straße'],
  ['frankfurt-rebstock', 'Oeserstraße', 'Am Römerhof'],
];
for (const [id, from, to] of JAMS)
  test(`${from} → ${to}: a car turns left in one green although cars keep coming towards it`, () => {
    useTown(id);
    const turn = leftTurns().find(({ c }) => c.in.street === from && c.out.street === to);
    const { through, greens, gap } = turnAgainstStream(turn);
    assert.ok(through, 'still waits after 200 s');
    assert.equal(greens, 1);
    assert.ok(gap > 0.3, `${gap.toFixed(2)} m beside another car`);
  });

for (const { id } of CITIES) {
  test(`${id}: a car that turns left at a light clears the junction, and nobody has to brake hard for it`, () => {
    useTown(id);
    const places = evenly(onOpenStreets(), 8);
    assert.ok(places.length > 0, 'no such place');
    for (const turn of places) {
      const { through, greens, gap, brake } = turnAgainstStream(turn);
      const at = `${turn.c.node.id} ${turn.c.id}`;
      assert.ok(through && greens <= 2, `${at}: ${through ? greens + ' greens' : 'never through'}`);
      assert.ok(gap > 0.3, `${at}: ${gap.toFixed(2)} m beside another car`);
      assert.ok(brake > -3.5, `${at}: another car brakes with ${brake.toFixed(1)} m/s²`);
    }
  });

  test(`${id}: a learner who drives straight on passes the car that waits in the junction`, () => {
    useTown(id);
    let passed = 0;
    for (const turn of evenly(onOpenStreets(), 12)) {
      const v = waitsInside(turn);
      if (!v) continue;
      const { c, comes } = turn;
      const lane = laneTo(comes);
      const [, crossed] = c.node.cr[c.id + '|' + comes.id];
      putCar(comes.in, comes.inIdx, 26, 8);
      TR.veh = [v];
      for (let way = -28; way < crossed; way += 8 * DT) {
        if (way < 0) moveTo(lane, lane.len + way, 8);
        else moveTo(comes.poly, way, 8);
        updatePlayerNav(P);
        navInfo(v);
        stepVeh(v, DT);
        const at = `${c.node.id} ${c.id}, learner ${way.toFixed(0)} m behind the line`;
        assert.ok(gapBetween(v, P) > 0.5, `${at}: ${gapBetween(v, P).toFixed(2)} m`);
        assert.ok(!v.commit, `${at}: the car sets off`);
      }
      passed++;
    }
    assert.ok(passed > 0, 'no car waited in a junction');
  });

  test(`${id}: a car that waits in the junction leaves the way of the opposite left turner free`, () => {
    useTown(id);
    for (const { c, opposite } of leftTurns())
      for (const other of opposite) {
        emptyStreets();
        const v = put(c, 4);
        const s = waitingPoint(c) - v.len / 2;
        Object.assign(v, s < 0 ? { s: v.poly.len + s } : { s, conn: c, poly: c.poly });
        setPose(v);
        for (let way = 0; way < other.poly.len; way += 0.5) {
          moveTo(other.poly, way);
          assert.ok(gapBetween(v, P) > 0.2, `${c.node.id} ${c.id}: ${other.id} touches it after ${way} m`);
        }
      }
  });
}

test('a car that waits in the junction lets people cross first, also when the light turns yellow', () => {
  useTown('frankfurt-rebstock');
  const turn = onOpenStreets().find((q) => crossingPeds(q.c, 0, 1).length > 0 && !!waitsInside(q));
  const { c } = turn;
  const v = waitsInside(turn);
  TR.veh = [v];
  while (lightFor(c) === 'g') TR.time += DT;
  const [person] = crossingPeds(c, 0, 1);
  const back = (person.x - person.cx) * person.dirX + (person.z - person.cz) * person.dirZ + c.out.hw - 0.3;
  Object.assign(person, { state: 'cross', delay: 0 });
  Object.assign(person, { x: person.x - person.dirX * back, z: person.z - person.dirZ * back });
  let waited = 0;
  for (let t = 0; t < 30 && !(v.e === c.out && !v.conn); t += DT) {
    trafficStep(DT);
    TR.veh = [v];
    if (person.state !== 'cross') continue;
    waited += DT;
    assert.ok(v.v < 0.5, `drives while the person still crosses after ${waited.toFixed(1)} s`);
  }
  assert.ok(waited > 2, 'nobody crossed');
  assert.ok(v.e === c.out && !v.conn, 'the car clears the junction');
});
