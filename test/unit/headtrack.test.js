'use strict';
// Head tracking (js/headtrack.js + lookStep in js/player.js), driven by a virtual head:
//   test/headtrack/direct.js  the default mode: mirrors, side view, shoulder check with hysteresis, face loss
//   test/headtrack/snap.js    Snap-Look mode, eye glance mode, wrong-side readings, 5 minutes of normal driving
// Each script prints one PASS/FAIL line per case; here they run as part of `npm test`.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

for (const name of ['direct', 'snap']) {
  test(`head tracking: ${name} mode`, () => {
    let out;
    try { out = execFileSync(process.execPath, [path.join(__dirname, '..', 'headtrack', name + '.js')], { encoding: 'utf8' }); }
    catch (e) { assert.fail((e.stdout || '').split('\n').filter((l) => l.startsWith('FAIL')).join('\n') || String(e)); }
    const m = out.match(/(\d+)\/(\d+) passed/);
    assert.ok(m && m[1] === m[2], out.split('\n').filter((l) => l.startsWith('FAIL')).join('\n'));
  });
}
