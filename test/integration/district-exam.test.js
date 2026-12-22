import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { closeCity } from '../helpers/exam-drive.js';
import { DISTRICTS, DT, useTown } from '../helpers/district.js';
import { MAP } from '../../js/core/map.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX, exSummary } from '../../js/sim/examiner.js';

after(closeCity);

const SEEDS = { frankfurt: 1, 'frankfurt-kalbach': 4, 'frankfurt-rebstock': 4 };

for (const id of DISTRICTS)
  test(`a careful driver passes the mock test in ${id} within twenty minutes and stays on the map`, () => {
    useTown(id, SEEDS[id]);
    startSimDrive('demo');
    const said = [];
    EX.onSay = (de) => said.push(de);
    const tasks = MAP.route.filter((st) => st.task).length;
    let moved = 0;
    while (EX.phase === 'drive' && AP.on && !EX.crash && EX.t < 23 * 60) {
      driveStep(DT, {}, null);
      if (EX.fade) moved++;
    }
    assert.equal(EX.crash, null);
    assert.equal(EX.phase, 'done');
    assert.ok(EX.t > 9 * 60 && EX.t <= 20 * 60 + 5, `${id}: ${EX.t} s`);
    assert.equal(moved, 0);
    assert.ok(tasks >= 1);
    assert.equal(said.filter((de) => /Sackgasse|Hier endet die Karte/.test(de)).length, 0);
    assert.equal(exSummary().verdict, 'pass');
  });
