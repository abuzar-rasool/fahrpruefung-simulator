import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CW } from '../../js/core/carriageway.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { P } from '../../js/sim/player.js';
import { driveStep } from '../../js/sim/drive.js';
import { close, demo, serious, startBeforeAutobahn } from '../helpers/city-edge.js';
import { AUTOBAHN_SEEDS } from '../helpers/fingerprint.js';

test('past AS 54 too, the examiner asks for the next exit, then a short fade puts the car on the AS 54 exit ramp and the exam goes on', () => {
  try {
    const { log, run } = demo(AUTOBAHN_SEEDS[0], 'exam');
    startBeforeAutobahn(run);
    AP.miss.add('main');
    AP.miss.add('detour');
    run(() => log.fades > 0);
    assert.equal(log.fades, 1);
    assert.ok(log.said.includes('An der nächsten Ausfahrt bitte raus.'));
    assert.equal(log.said[log.said.length - 1], 'Wir fahren hier weiter.');
    for (let k = 0; k < 3; k++) driveStep(1 / 60, {}, null);
    assert.equal(P.e.id, MAP.ab.list.detour.roles.exitRamp, 'on the exit ramp, the right way round');
    assert.ok(AP.on && AP.mode === 'road');
    run(() => log.onWest && CW.local(P.x, P.z).s > CW.decel[1] + 200, 20);
    assert.ok(log.onWest, 'back on the A 3, westbound');
    assert.ok(P.e && !CW.chain.includes(P.e.id), 'left the A 3 at AS 53');
    assert.equal(EX.phase, 'drive');
    assert.deepEqual(serious(log.from - 5), []);
  } finally {
    close();
  }
});
