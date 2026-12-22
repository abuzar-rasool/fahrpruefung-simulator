import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CW } from '../../js/core/carriageway.js';
import { SIM } from '../../js/core/state.js';
import { EX, exInit, exStep, portalAhead } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { JAM } from '../../js/sim/jam.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, trafficInit, updatePlayerNav } from '../../js/sim/traffic.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { useCity } from '../helpers/fingerprint.js';

const close = () => {
  MAP.city = false;
  MAP.cityOnly = false;
  MAP.fullExam = false;
  MAP.town = undefined;
  MAP.built = false;
};

function demo(seed, route) {
  SIM.opt.townStyle = 'auto';
  JAM.drives = 0;
  useCity(seed, route);
  startSimDrive('demo');
  EX.maxT = Infinity;
  const log = { said: [], names: [CW.name], fades: 0, onWest: false, from: null, to: null };
  EX.onSay = (de) => log.said.push(de);
  const step = () => {
    driveStep(1 / 60, {}, null);
    if (CW.name !== log.names[log.names.length - 1]) log.names.push(CW.name);
    if (CW.name !== 'main' && log.from == null) log.from = EX.t;
    if (EX.fade && EX.fade.at === EX.t) log.fades++;
    if (CW.name === 'back' && P.e && CW.chain.includes(P.e.id)) log.onWest = true;
    else if (log.onWest && log.to == null && P.e && !P.jx) log.to = EX.t;
  };
  const run = (until, minutes = 90) => {
    for (let k = 0; k < minutes * 3600 && EX.phase === 'drive' && AP.on && !EX.crash && !until(); k++) step();
  };
  return { log, run };
}
const serious = (from = -1, to = Infinity) =>
  EX.faults
    .filter((f) => f.sev >= 2 && f.t >= from && f.t <= to)
    .map((f) => `${f.code}${f.sev}@${Math.round(f.t)} ${f.road}`);

test('a learner who misses AS 53 drives on to AS 54, comes back westbound and finishes the full exam with no teleport', () => {
  try {
    const { log, run } = demo(1, 'full');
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

test('past AS 54 too, the examiner asks for the next exit, then a short fade puts the car on the AS 54 exit ramp and the exam goes on', () => {
  try {
    const { log, run } = demo(1, 'full');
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

test('a learner who drives out of town past the soft edge is asked to turn round, then put back on the route, and the exam goes on', () => {
  try {
    const { log, run } = demo(1, 'city');
    run(() => EX.back && EX.t > 120);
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
    const k = log.said.indexOf('Bitte wenden Sie, sobald es möglich ist.');
    assert.ok(k >= 0 && k < log.said.indexOf('Wir fahren hier weiter.'));
    for (let s = 0; s < 3; s++) driveStep(1 / 60, {}, null);
    assert.ok(P.e.id === EX.back.e, 'on the route again');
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
    run(() => EX.back && EX.t > 120);
    const e = MAP.edges.q3133;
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
      if (de === 'Bitte wenden Sie, sobald es möglich ist.') at.warn = { t: EX.t, d: portalAhead(P).d, x: P.x, z: P.z };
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

test('during the last task on a street that leads out of town the car is not put back, without a task it is', () => {
  try {
    useCity(2, 'exam');
    const e = MAP.edges.q3162;
    const fades = (task) =>
      [0, 1].map((dir) => {
        const at = e.lane[dir].at(e.lane[dir].len * 0.6);
        playerReset(at.x, at.z, Math.atan2(at.dz, at.dx), 0);
        trafficInit(P);
        exInit('exam', P);
        TR.veh.length = 0;
        updatePlayerNav(P);
        P.navEv.length = 0;
        EX.started = true;
        EX.plan = [];
        EX.back = { e: e.id, idx: dir, plan: [] };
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
