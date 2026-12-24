import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { EX, exInit, exStep, portalAhead } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, trafficInit, updatePlayerNav } from '../../js/sim/traffic.js';
import { driveStep } from '../../js/sim/drive.js';
import { useCity } from '../helpers/fingerprint.js';
import { close, demo } from '../helpers/city-edge.js';

const WARNING = 'Bitte wenden Sie, sobald es möglich ist.';

test('a learner who drives out of town past the soft edge is asked to turn round, then put back on the route, and the exam goes on', () => {
  try {
    const { log, run } = demo(1, 'city');
    run(() => EX.back && AP.g && AP.mode === 'road');
    const out = MAP.edgeList
      .filter((q) => q.street === 'Frankfurter Straße' && !q.oneway)
      .flatMap((q) =>
        [0, 1].map((dir) => ({ e: q, dir, a: portalAhead({ e: q, dir, es: dir ? q.len : 0, jx: null }) })),
      )
      .filter((q) => q.a && q.a.d > 700 && q.a.d < 1000)
      .sort((p, q) => q.a.d - p.a.d)[0];
    assert.ok(out, 'Frankfurter Straße leads out of the city');
    const { e, dir } = out;
    const q = e.lane[dir].at(10);
    EX.teleport = { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 0, clear: 40, turned: true };
    AP.astray = true;
    run(() => log.fades > 0, 10);
    assert.equal(log.fades, 1);
    const k = log.said.indexOf(WARNING);
    assert.ok(k >= 0 && k < log.said.indexOf('Wir fahren hier weiter.'));
    for (let s = 0; s < 3; s++) driveStep(1 / 60, {}, null);
    assert.ok(P.e.id === EX.back.e, 'on the route again');
    assert.equal(P.hand, false, 'the demo car drives on without the hand brake');
    assert.ok(portalAhead(P) === null, 'not heading out of the city');
    AP.astray = false;
    const left = EX.plan.length;
    run(() => EX.plan.length < left - 2, 10);
    assert.ok(EX.plan.length < left - 2, 'the exam goes on along the route');
    assert.equal(EX.phase, 'drive');
  } finally {
    close();
  }
});

test('a learner who misses the last left turn on Frankfurter Straße is warned at once and has time to turn before the fade', () => {
  try {
    const { log, run } = demo(1, 'city');
    run(() => EX.back && AP.g && AP.mode === 'road');
    const e = MAP.edges.q3149;
    const q = e.lane[1].at(5);
    EX.teleport = { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 0, clear: 40, turned: true };
    for (let s = 0; s < 3; s++) driveStep(1 / 60, {}, null);
    EX.plan = [{ node: 'Q101', out: 'q168' }];
    EX.astray = false;
    EX.edgeSaid = false;
    assert.equal(portalAhead(P), null, 'on the route the street ahead does not count');
    EX.astray = true;
    assert.ok(portalAhead(P).d > 220, 'once off the route the street actually ahead counts');
    EX.astray = false;
    AP.astray = true;
    const at = {};
    EX.onSay = (de) => {
      log.said.push(de);
      if (de === WARNING) at.warn = { t: EX.t, d: portalAhead(P).d, x: P.x, z: P.z };
    };
    run(() => EX.fade != null, 10);
    at.fadeD = portalAhead(P).d;
    run(() => log.fades > 0, 10);
    assert.equal(log.fades, 1);
    assert.ok(at.warn, 'the examiner warns');
    const fadeAt = EX.fade.t0;
    assert.ok(at.warn.d > 190, `warned with ${Math.round(at.warn.d)} m to the border, at the start of the street`);
    assert.ok(fadeAt - at.warn.t >= 3.5, `${(fadeAt - at.warn.t).toFixed(1)} s between warning and fade`);
    assert.ok(at.fadeD >= 100, 'the fade starts while the border is still far away');
  } finally {
    close();
  }
});

function standOnTheWayOut(dir) {
  const e = MAP.edges.q3178;
  const at = e.lane[dir].at(e.lane[dir].len * 0.6);
  playerReset(at.x, at.z, Math.atan2(at.dz, at.dx), 0);
  trafficInit(P);
  exInit('exam', P);
  TR.veh.length = 0;
  updatePlayerNav(P);
  P.navEv.length = 0;
  Object.assign(EX, { started: true, plan: [], back: { e: e.id, idx: dir, plan: [] } });
}

test('during the last task on a street that leads out of town the car is not put back, without a task it is', () => {
  try {
    useCity(2, 'exam');
    const fades = (task) =>
      [0, 1].map((dir) => {
        standOnTheWayOut(dir);
        EX.task = task && { type: 'last', st: 0, t: 0 };
        let faded = false;
        for (let k = 0; k < 60 * 12; k++) {
          exStep(1 / 60, null);
          faded ||= EX.fade != null;
        }
        return faded;
      });
    assert.ok(fades(false).includes(true), 'the street leads to the edge of the map');
    assert.deepEqual(fades(true), [false, false]);
  } finally {
    close();
  }
});

test('the examiner says nothing about turning round once the test is over', () => {
  try {
    useCity(2, 'exam');
    const warned = (phase) =>
      [0, 1].map((dir) => {
        standOnTheWayOut(dir);
        const said = [];
        Object.assign(EX, { phase, onSay: (de) => said.push(de) });
        for (let k = 0; k < 60 * 12; k++) exStep(1 / 60, null);
        EX.onSay = null;
        return said.includes(WARNING);
      });
    assert.ok(warned('drive').includes(true), 'the street leads to the edge of the map');
    assert.deepEqual(warned('done'), [false, false]);
  } finally {
    close();
  }
});

test('on the way to the last task the examiner does not ask to turn round, although that street leads out of town', () => {
  try {
    useCity(2, 'exam');
    const n = MAP.nodes.Q1806;
    const last = { node: 'Q1806', out: 'q3178' };
    const e = MAP.edges.q2510;
    const at = { e, dir: e.nb === n ? 0 : 1, es: e.len / 2, jx: null };
    exInit('exam', P);
    EX.astray = false;
    EX.plan = [last];
    assert.equal(portalAhead(at), null);
    EX.astray = true;
    assert.ok(portalAhead(at).d < 650, 'a learner who left the route is still warned');
  } finally {
    EX.astray = false;
    close();
  }
});
