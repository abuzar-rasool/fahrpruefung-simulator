import test from 'node:test';
import assert from 'node:assert/strict';
import { twoCentres } from '../helpers/world.js';
import { bakeWorld, cellText } from '../../tools/split_world.js';
import { MAP, START } from '../../js/core/map.js';
import { DT, SIM } from '../../js/core/state.js';
import { setRng, mulberry32 } from '../../js/core/util.js';
import { streamDrive } from '../../js/sim/world-drive.js';
import { startSimDrive, driveStep } from '../../js/sim/drive.js';
import { AP } from '../../js/sim/autopilot.js';
import { EX, EXAM_MAX_S } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';

test('a driver reaches the end of a test from each centre on one shared map', async () => {
  const { world, records, tests } = bakeWorld(twoCentres(), { testCount: 2 });
  const files = new Map(world.keys.map((key) => [key, cellText(records, key)]));
  const drive = streamDrive(world, (key) => files.get(key));
  const wait = async (p) => {
    for (let i = 0; i < 5000; i++) {
      if (drive.ready(p)) return;
      await Promise.resolve();
      drive.work(() => true);
      if (drive.error) throw drive.error;
    }
    assert.fail('No map at the next checkpoint');
  };
  const centres = Object.keys(world.tests);
  assert.equal(centres.length, 2);
  for (const id of centres) {
    const exam = tests.find((t) => t.id === id && t.number === 1);
    drive.jump(exam.centre, exam);
    await wait(exam.centre);
    assert.deepEqual(START, world.centres[id].start);
    assert.ok(MAP.route.some((s) => s.task));
    setRng(mulberry32(world.seed));
    SIM.cond.dens = '0.6';
    startSimDrive('demo', true);
    for (let i = 0; i < EXAM_MAX_S / DT + 600 && EX.phase === 'drive' && !EX.crash && AP.on; i++) {
      if (!drive.ready(P)) await wait(P);
      driveStep(DT, {}, null);
    }
    assert.equal(EX.crash, null, id);
    assert.equal(EX.phase, 'done', id);
    assert.equal(EX.plan.length, 0, id);
    assert.ok(P.v < 0.1, id);
    assert.ok(!EX.faults.some((f) => f.code === 'timeout'), id);
  }
});
