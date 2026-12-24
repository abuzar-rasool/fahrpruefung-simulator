import test from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../../js/data/cities.js';
import { MAP } from '../../js/core/map.js';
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

function problemInTurn(c) {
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
