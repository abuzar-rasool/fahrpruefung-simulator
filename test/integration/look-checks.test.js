import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { wrapPi } from '../../js/core/util.js';
import { EX, exLook, exStep, latStart } from '../../js/sim/examiner.js';
import { CAR, P, playerReset } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';
import { exam } from '../helpers/game.js';

const DT = 1 / 60;
const SPEED = 12 / 3.6;

function rightTurns() {
  const found = [];
  for (const n of MAP.nodeList)
    if (n.type === 'rvl' || n.type === 'prio')
      for (const conns of Object.values(n.connMap || {}))
        for (const c of conns)
          if (!c.bike && !c.appr && c.turn === 'right' && c.in.len > 70 && c.out.len > 45 && !c.in.bay && !c.out.bay)
            found.push(c);
  return found.slice(0, 3);
}

function pathThrough(c) {
  const into = c.in.lane[c.inIdx];
  const out = c.out.lane[c.outIdx];
  const points = [];
  for (let s = into.len - 45; s < into.len; s += 0.1) points.push(into.at(s));
  for (let s = 0; s <= c.poly.len; s += 0.1) points.push(c.poly.at(s));
  for (let s = 0.1; s < 25; s += 0.1) points.push(out.at(s));
  return points;
}

function driveRightTurn(c, lookAt) {
  exam();
  TR.veh.length = 0;
  TR.peds.length = 0;
  const points = pathThrough(c);
  const h0 = Math.atan2(points[0].dz, points[0].dx);
  playerReset(points[0].x, points[0].z, h0, SPEED);
  Object.assign(P, { hand: false, gear: 'D', ind: 1, lastEdge: c.in });
  EX.started = true;
  EX.inBay = false;
  EX.wasBay = false;
  EX.task = null;
  const entry = Math.atan2(points[440].dz, points[440].dx);
  let began = null;
  for (let i = 0, s = 0; s < points.length - 2; i++, s += (SPEED * DT) / 0.1) {
    const k = Math.floor(s);
    const q = points[k];
    const ahead = points[Math.min(points.length - 1, k + 15)];
    const turnRate = wrapPi(Math.atan2(ahead.dz, ahead.dx) - Math.atan2(q.dz, q.dx)) / 1.5;
    const back = points[Math.max(0, k - 8)];
    const front = points[Math.min(points.length - 1, k + 8)];
    Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(front.z - back.z, front.x - back.x), v: SPEED, sv: SPEED });
    P.wheel = Math.atan(CAR.L * turnRate) * CAR.ratio;
    const turned = wrapPi(P.h - entry);
    if (began == null && turned > 0.15) began = EX.t;
    if (i === 30) exLook('mirror');
    if (lookAt && lookAt(EX.t, began, turned)) exLook('shR');
    updatePlayerNav(P);
    exStep(DT);
  }
  return EX.faults.filter((f) => f.code === 'sh');
}

exam();
for (const c of rightTurns()) {
  test(`right turn ${c.id}: a look that starts as the car has turned 20 degrees, after the wheel moved (owner's case), counts`, () => {
    const faults = driveRightTurn(c, (t, began, turned) => turned > 0.3 && turned < 0.42);
    assert.deepEqual(
      faults.map((f) => f.en),
      [],
    );
  });
  test(`right turn ${c.id}: no shoulder look at all is still a fault`, () => {
    assert.equal(driveRightTurn(c, null).length, 1);
  });
  test(`right turn ${c.id}: a look only when the car is already half round the corner is still a fault`, () => {
    const faults = driveRightTurn(c, (t, began, turned) => turned > 0.8 && turned < 1);
    assert.equal(faults.length, 1);
    assert.match(faults[0].en, /too late/);
  });
}

test('the start of a lane change is when the car begins to move sideways, not when it crosses the line', () => {
  exam();
  TR.veh.length = 0;
  const e = MAP.edgeList.find((x) => !x.oneway && x.kind === 'town' && x.len > 150 && !x.bay && !x.narrow);
  const q = e.lane[0].at(e.trimA + 10);
  const h = Math.atan2(q.dz, q.dx);
  playerReset(q.x, q.z, h, 10);
  Object.assign(P, { hand: false, gear: 'D', lastEdge: e });
  EX.started = true;
  let started = null;
  for (let i = 0; i < 4 / DT; i++) {
    if (i === Math.round(2 / DT)) {
      P.h = h - 0.06;
      started = EX.t;
    }
    P.x += Math.cos(P.h) * P.v * DT;
    P.z += Math.sin(P.h) * P.v * DT;
    updatePlayerNav(P);
    exStep(DT);
  }
  assert.ok(Math.abs(latStart(-1) - started) < 0.1, `left move began at ${started}, seen at ${latStart(-1)}`);
  assert.ok(EX.t - latStart(1) < 0.05, 'no move to the right');
});
