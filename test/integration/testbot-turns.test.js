import test from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../../js/data/cities.js';
import { MAP, sigState } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { INPUT, inputLoadMap } from '../../js/input/controls.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { TR } from '../../js/sim/traffic.js';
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

function botBefore(c) {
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
    s: c.in.lane[c.inIdx].len - RUN_UP,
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
