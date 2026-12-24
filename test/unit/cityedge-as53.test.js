import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CW } from '../../js/core/carriageway.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { P } from '../../js/sim/player.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { close, demo, serious, startBeforeAutobahn } from '../helpers/city-edge.js';
import { AUTOBAHN_SEEDS } from '../helpers/fingerprint.js';

test('a learner who misses AS 53 drives on to AS 54, comes back westbound and finishes the exam with no teleport', () => {
  try {
    const { log, run } = demo(AUTOBAHN_SEEDS[0], 'exam');
    startBeforeAutobahn(run);
    AP.miss.add('main');
    run(() => false);
    assert.equal(
      EX.phase,
      'done',
      `${EX.crash?.en ?? AP.mode} at ${EX.t.toFixed(2)}s on ${P.e?.id} ${P.e?.street} (${P.x.toFixed(2)}, ${P.z.toFixed(2)})`,
    );
    assert.ok(log.from != null && log.to != null);
    assert.deepEqual(serious(log.from - 5, log.to + 60), [], 'no serious fault on the way round');
    assert.ok(log.said.includes('Fahren Sie bitte bis zur nächsten Ausfahrt und dort ab.'));
    assert.ok(!log.said.includes('Ausfahrt verpasst. Ich setze Sie vor die Ausfahrt zurück.'));
    assert.deepEqual(log.names, ['main', 'detour', 'back']);
    assert.ok(log.onWest, 'drove on the westbound carriageway');
    assert.equal(log.fades, 0);
    assert.ok(!EX.faults.some((f) => f.code === 'nav' && f.sev > 0), 'a missed exit is no fault of its own');
    startSimDrive('demo');
    assert.equal(CW.name, 'main', 'the next drive starts on the eastbound carriageway again');
    assert.equal(MAP.role.exitRamp, MAP.ab.list.main.roles.exitRamp);
  } finally {
    close();
  }
});
