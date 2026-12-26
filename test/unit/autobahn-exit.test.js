import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { MAP, buildMap } from '../../js/core/map.js';
import { CW } from '../../js/core/carriageway.js';
import { useAutobahn } from '../../js/core/autobahn.js';
import { ms } from '../../js/core/util.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { AP, apStart, apStep } from '../../js/sim/autopilot.js';
import { P } from '../../js/sim/player.js';
import { TR, mkVeh } from '../../js/sim/traffic.js';
import { realTown } from '../helpers/real-town.js';

const DT = 1 / 60;
const close = () => {
  AP.on = false;
  Object.assign(MAP, { city: false, cityOnly: false, town: undefined, built: false });
};
after(close);

function longestJump(name) {
  useAutobahn(MAP, name);
  Object.assign(TR, { veh: [], ab: [], peds: [], parked: [] });
  apStart();
  AP.g = Object.assign(mkVeh('car'), { isGhost: true, aggr: false });
  AP.mode = 'ab';
  AP.ab = { s: CW.decel[1] - 60, d: CW.dAux, v: ms(65), ph: 'exit', td: CW.dAux, hold: 0 };
  let jump = 0;
  let onRamp = false;
  let from = null;
  for (let t = 0; t < 8; t += DT) {
    apStep(DT, P);
    if (from) jump = Math.max(jump, Math.hypot(P.x - from.x, P.z - from.z) - P.v * DT);
    from = { x: P.x, z: P.z };
    onRamp ||= AP.g.e?.id === MAP.role.exitRamp && !AP.g.conn;
  }
  assert.ok(onRamp, `${name}: the demo drive reaches the exit road`);
  return jump;
}

for (const city of ['offenbach', 'paderborn', 'bamberg'])
  test(`the demo drive rolls off every Autobahn exit in ${city} without a jump`, () => {
    realTown(city);
    Object.assign(MAP, { cityOnly: false, built: false });
    buildMap();
    startSimDrive('demo');
    const names = Object.keys(MAP.ab.list);
    assert.ok(names.length > 0);
    for (const name of names) {
      const jump = longestJump(name);
      assert.ok(jump < 0.3, `${name}: jumps ${jump.toFixed(1)} m`);
    }
  });
