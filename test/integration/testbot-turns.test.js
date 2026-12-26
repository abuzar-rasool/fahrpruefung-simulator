import test from 'node:test';
import assert from 'node:assert/strict';
import { counterLane } from '../../js/core/counter-lane.js';
import { CITIES } from '../../js/data/cities.js';
import { MAP, sigState } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { INPUT, inputLoadMap } from '../../js/input/controls.js';
import { boxWay, startBox } from '../../js/sim/box-task.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { RIDER, TR, mkVeh, placeOnLane } from '../../js/sim/traffic.js';
import { useTown } from '../helpers/district.js';
import { gameBot } from '../helpers/testbot.js';

const RUN_UP = 30;
const RUN_OUT = 8;
const LONGEST = 70;
const SAMPLE = 15;
const HAIRPIN = (125 * Math.PI) / 180;
const FAST_ROADS = ['ramp', 'motorway'];

function plainLane(e, idx) {
  const special = e.private || e.cut || e.lot || e.bay || e.lanes?.[idx]?.length > 1 || FAST_ROADS.includes(e.kind);
  return !special && e.lane[idx].len > RUN_UP;
}

function sharpestTurns(bot) {
  return MAP.nodeList
    .filter((n) => n.type !== 'roundabout' && n.type !== 'pass')
    .flatMap((n) => n.conns || [])
    .filter((c) => !c.bike && !c.closed && !c.far && !c.appr && c.turn !== 'straight')
    .filter((c) => plainLane(c.in, c.inIdx) && plainLane(c.out, c.outIdx))
    .filter((c) => Math.abs(c.poly.turn(0, c.poly.len)) < HAIRPIN && bot.tight(c))
    .sort((a, b) => b.sharpest - a.sharpest)
    .slice(0, SAMPLE);
}

function botBefore(c, runUp = RUN_UP) {
  const bot = gameBot();
  inputLoadMap(null);
  INPUT.held.clear();
  SIM.lesson = null;
  SIM.cond.dens = '0';
  SIM.state = 'drive';
  setRng(mulberry32(1));
  startSimDrive('free', true, {
    edgeId: c.in.id,
    dir: c.inIdx,
    s: c.in.lane[c.inIdx].len - runUp,
    plan: [{ node: c.node.id, out: c.out.id, said: true, said2: true }],
  });
  P.hand = false;
  return bot;
}

function problemInTurn(c) {
  const bot = botBefore(c);
  let out = null;
  bot.run(() => {
    Object.assign(TR, { veh: [], peds: [], parked: [] });
    if (out == null && P.e === c.out && !P.jx) out = EX.dist;
    return !!EX.crash || (out != null && EX.dist > out + RUN_OUT);
  }, LONGEST);
  if (EX.crash) return 'crash';
  if (out == null) return 'does not get through';
  return EX.faults.find((f) => f.code.startsWith('kerb'))?.code;
}

for (const { id } of CITIES)
  test(`${id}: the test bot takes the sharpest turns without a wheel on the kerb`, () => {
    useTown(id, 1);
    const turns = sharpestTurns(gameBot());
    assert.ok(turns.length > 0);
    const wrong = turns.map((c) => [c.id, problemInTurn(c)]).filter(([, problem]) => problem);
    assert.deepEqual(wrong, []);
  });

const LIGHTS = 2;
const COMES = 16;
const STAYS = 5;
const IN_THE_WAY = 7;

const lamp = (c, t) => sigState(c.node, c.in.id, t, c.sigTurn || c.turn);

function lampShows(c, colour, seconds) {
  for (let t = 0; t < 200; t++) if ([0, 0.25, 0.5, 0.75, 1].every((k) => lamp(c, t + k * seconds) === colour)) return t;
  return null;
}

function turnsAtLights() {
  const list = MAP.nodeList
    .filter((n) => n.type === 'light' && !n.gp && !n.rarr && !n.arrows)
    .flatMap((n) => n.conns.filter((c) => c.turn !== 'straight' && c.poly.len > IN_THE_WAY).slice(0, 1))
    .filter((c) => !c.bike && !c.closed && !c.far && !c.appr && !c.lead && plainLane(c.in, c.inIdx))
    .filter((c) => lampShows(c, 'g', COMES) != null && lampShows(c, 'r', 2 * STAYS) != null);
  return list.filter((_, i) => i % Math.ceil(list.length / LIGHTS) === 0);
}

function stopsOverTheLine(c) {
  const bot = botBefore(c);
  const { x, z, dx, dz } = c.poly.at(IN_THE_WAY);
  const other = { type: 'car', parked: true, x, z, h: Math.atan2(dz, dx), v: 0, len: 4.3, wid: 1.8, ind: 0 };
  const run = (parked, until, seconds) =>
    bot.run(() => {
      Object.assign(TR, { veh: [], peds: [], parked });
      return until();
    }, seconds);
  TR.time = lampShows(c, 'g', COMES);
  run([], () => P.apDist < 1, COMES);
  run([other], () => P.v === 0, STAYS);
  const nose = P.jx ? null : P.apDist;
  TR.time = lampShows(c, 'r', 2 * STAYS);
  run([other], () => false, 1);
  run([], () => false, STAYS);
  const waits = !P.jx && P.e === c.in;
  TR.time = lampShows(c, 'g', COMES);
  run([], () => !P.jx && P.e === c.out, COMES);
  return { nose, waits, through: P.e === c.out, red: EX.faults.some((f) => f.code === 'red') };
}

test('the test bot that had to stop with its nose over the line stays there when the light turns red', () => {
  let over = 0;
  for (const { id } of CITIES) {
    useTown(id, 1);
    for (const c of turnsAtLights()) {
      const { nose, ...drive } = stopsOverTheLine(c);
      if (nose < 0) over++;
      assert.deepEqual(drive, { waits: true, through: true, red: false }, `${id} ${c.id} with the nose at ${nose}`);
    }
  }
  assert.ok(over >= 6, `only ${over} stops over the line`);
});

const PASSING = { runUp: 80, ahead: 22, places: 3 };

function rightTurnsWithCyclists() {
  const open = (c) => !c.bike && !c.closed && !c.in.noAI && !c.out.noAI;
  const list = MAP.nodeList
    .filter((n) => n.type === 'prio' || n.type === 'light')
    .flatMap((n) => n.conns.filter((c) => open(c) && c.turn === 'right' && c.in.advisory))
    .map((c) => ({ c, on: c.node.conns.find((q) => open(q) && q.in === c.in && q.turn === 'straight') }))
    .filter(({ c, on }) => on && c.in.lane[c.inIdx].len > PASSING.runUp + 5);
  return list.filter((_, i) => i % Math.ceil(list.length / PASSING.places) === 0);
}

function turnsRightNearCyclist({ c, on }) {
  const bot = botBefore(c, PASSING.runUp);
  const rider = Object.assign(mkVeh('bike'), { v: 4.5, vb: 4.5 });
  placeOnLane(rider, c.in, c.inIdx, c.in.lane[c.inIdx].len - PASSING.runUp + PASSING.ahead);
  if (rider.carLane) Object.assign(rider, { next: on, after: null });
  let passed = false;
  bot.run(() => {
    Object.assign(TR, { veh: rider.dead ? [] : [rider], peds: [], parked: [] });
    const ahead = (rider.x - P.x) * Math.cos(P.h) + (rider.z - P.z) * Math.sin(P.h);
    passed ||= !P.jx && P.e === c.in && ahead < 0;
    return P.e === c.out && !P.jx;
  }, LONGEST);
  return { passed, through: P.e === c.out, faults: EX.faults.filter((f) => f.sev > 0).map((f) => f.code) };
}

test('the test bot stays behind a cyclist before it turns right', () => {
  let driven = 0;
  for (const { id } of CITIES) {
    useTown(id, 1);
    for (const place of rightTurnsWithCyclists()) {
      driven++;
      assert.deepEqual(
        turnsRightNearCyclist(place),
        { passed: false, through: true, faults: [] },
        `${id} ${place.c.id}`,
      );
    }
  }
  assert.ok(driven >= 9, `only ${driven} places`);
});

const COMING = { ahead: 36, pace: 4.5, street: 50, places: 2 };

function turnsTowardsCyclists() {
  const list = MAP.nodeList
    .filter((n) => n.type !== 'roundabout' && n.type !== 'pass')
    .flatMap((n) => n.conns || [])
    .filter((c) => !c.bike && !c.closed && !c.far && !c.appr && c.turn !== 'straight' && counterLane(c.out))
    .filter((c) => plainLane(c.in, c.inIdx) && c.out.lane[c.outIdx].len > COMING.street)
    .filter((c) => [15, 30, 45].every((at) => Math.abs(c.out.core.turn(0, at)) < 0.1));
  return list.filter((_, i) => i % Math.ceil(list.length / COMING.places) === 0);
}

function meetsCyclistAfterTurn(c) {
  const bot = botBefore(c);
  const rider = Object.assign(mkVeh('bike'), { v: COMING.pace, vb: COMING.pace, carLane: true, lo: RIDER.lane });
  let comes = false;
  bot.run(() => {
    if (!comes && P.jx) placeOnLane(rider, c.out, 1 - c.outIdx, counterLane(c.out).len - COMING.ahead);
    comes ||= !!P.jx;
    Object.assign(TR, { veh: comes ? [rider] : [], peds: [], parked: [] });
    const ahead = (rider.x - P.x) * Math.cos(P.h) + (rider.z - P.z) * Math.sin(P.h);
    return !!EX.crash || (P.e === c.out && !P.jx && ahead < -P.len);
  }, LONGEST);
  return EX.faults.filter((f) => f.sev > 0).map((f) => f.code);
}

test('the test bot slows down for a cyclist who may come towards it behind a turn into a one-way street', () => {
  let met = 0;
  for (const { id } of CITIES) {
    useTown(id, 1);
    for (const c of turnsTowardsCyclists()) {
      met++;
      assert.deepEqual(meetsCyclistAfterTurn(c), [], `${id} ${c.id}`);
    }
  }
  assert.ok(met >= 10, `only ${met} meetings`);
});

const TO_THE_BAY = { runUp: 45, look: 5, seconds: 150 };

function bayOn(e) {
  const idx = e.bay.side > 0 ? 0 : 1;
  const lane = e.lane[idx];
  const start = boxWay(e).at(0);
  const { s } = lane.project(start.x, start.z);
  const from = Math.max(3, s - TO_THE_BAY.runUp);
  const besideStraightLine = (at) => {
    const q = lane.at(at);
    return (q.z - start.z) * Math.cos(start.h) - (q.x - start.x) * Math.sin(start.h);
  };
  let bend = 0;
  for (let at = from; at < s; at += TO_THE_BAY.look)
    bend = Math.max(bend, Math.abs(besideStraightLine(at) - besideStraightLine(s)));
  return { e, idx, from, bend };
}

function parkInBay({ e, idx, from }) {
  const bot = gameBot();
  inputLoadMap(null);
  INPUT.held.clear();
  SIM.lesson = null;
  SIM.cond.dens = '0';
  SIM.state = 'drive';
  setRng(mulberry32(1));
  startSimDrive('free', true, { edgeId: e.id, dir: idx, s: from });
  P.hand = false;
  startBox(e);
  bot.run(() => {
    Object.assign(TR, { veh: [], peds: [] });
    return !!EX.crash || !EX.task;
  }, TO_THE_BAY.seconds);
  const mistakes = EX.faults.filter((f) => f.sev > 0).map((f) => f.code);
  return EX.crash ? ['crash'] : EX.faults.some((f) => f.code === 'boxok') ? mistakes : ['not parked', ...mistakes];
}

test('the test bot follows a bend to a parking bay and touches neither the kerb nor a parked car', () => {
  for (const { id } of CITIES) {
    useTown(id, 1);
    const bays = MAP.role.boxes.map((street) => bayOn(MAP.edges[street])).sort((a, b) => b.bend - a.bend);
    assert.deepEqual(parkInBay(bays[0]), [], `${id} ${bays[0].e.id}`);
  }
});

const BENDS_BACK = ['q724>q725', 'q1384>q1399'];

test('the test bot stays on a street that bends back beside the turn it came from', () => {
  useTown('offenbach', 1);
  for (const id of BENDS_BACK) {
    const c = MAP.nodeList.flatMap((n) => n.conns || []).find((q) => q.id === id);
    const bot = botBefore(c);
    const atTheEnd = () => P.e === c.out && !P.jx && P.apDist < RUN_OUT;
    bot.run(() => {
      Object.assign(TR, { veh: [], peds: [], parked: [] });
      return !!EX.crash || atTheEnd();
    }, 120);
    const mistakes = EX.faults.filter((f) => f.sev > 0).map((f) => f.code);
    assert.deepEqual({ end: atTheEnd(), mistakes }, { end: true, mistakes: [] }, id);
  }
});
