import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { clamp, wrapPi } from '../../js/core/util.js';
import { laneHeadingForKeySteering } from '../../js/sim/drive.js';
import { CAR, P, WHEEL_MAX, playerReset, playerStep } from '../../js/sim/player.js';
import { updatePlayerNav } from '../../js/sim/traffic.js';
import { exam } from '../helpers/game.js';

const DT = 1 / 60;
const SPEED = 12 / 3.6;
const REACTION = 0.3;

function turnsAtPlainJunctions(turn) {
  const found = [];
  for (const n of MAP.nodeList)
    if (n.type === 'rvl' || n.type === 'prio')
      for (const conns of Object.values(n.connMap || {}))
        for (const c of conns)
          if (!c.bike && !c.appr && c.turn === turn && c.in.len > 45 && c.out.len > 45 && !c.in.bay && !c.out.bay)
            found.push(c);
  return found.filter((_, i) => i % 6 === 0).slice(0, 8);
}

function pathThrough(c) {
  const into = c.in.lane[c.inIdx];
  const out = c.out.lane[c.outIdx];
  const points = [];
  for (let s = into.len - 22; s < into.len; s += 0.1) points.push(into.at(s));
  for (let s = 0; s <= c.poly.len; s += 0.1) points.push(c.poly.at(s));
  for (let s = 0.1; s < 24; s += 0.1) points.push(out.at(s));
  return points;
}

function nearestIndex(points, from) {
  let best = from;
  let bestDistance = Infinity;
  for (let i = from; i < Math.min(points.length, from + 60); i++) {
    const distance = Math.hypot(points[i].x - P.x, points[i].z - P.z);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

function wheelTowards(target, seen) {
  const rearX = seen.x - Math.cos(seen.h) * CAR.cRear;
  const rearZ = seen.z - Math.sin(seen.h) * CAR.cRear;
  const angle = wrapPi(Math.atan2(target.z - rearZ, target.x - rearX) - seen.h);
  const distance = Math.hypot(target.x - rearX, target.z - rearZ);
  return clamp(Math.atan((2 * CAR.L * Math.sin(angle)) / distance) * CAR.ratio, -WHEEL_MAX, WHEEL_MAX);
}

function driveWithKeys(c) {
  const points = pathThrough(c);
  const first = points[0];
  playerReset(first.x, first.z, Math.atan2(first.dz, first.dx), SPEED);
  Object.assign(P, { hand: false, gear: 'D' });
  const seen = [];
  let at = 0;
  let kerbOverlap = -Infinity;
  const frames = Math.round((2 * points.length * 0.1) / SPEED / DT);
  for (let frame = 0; frame < frames && at < points.length - 40; frame++) {
    updatePlayerNav(P);
    at = nearestIndex(points, at);
    if (P.e && P.loc && !P.jx) kerbOverlap = Math.max(kerbOverlap, P.loc.dist - P.e.hw + P.wid / 2);
    seen.push({ x: P.x, z: P.z, h: P.h, at, wheel: P.wheel });
    const then = seen[Math.max(0, seen.length - 1 - Math.round(REACTION / DT))];
    const target = points[Math.min(points.length - 1, then.at + Math.round((3.2 + SPEED * 0.45) / 0.1))];
    const miss = wheelTowards(target, then) - then.wheel;
    const ctl = { right: miss > 0.25, left: miss < -0.25, keySteer: true };
    P.sv = P.v = SPEED;
    playerStep(DT, { trans: 'auto', isa: 0, laneHeading: laneHeadingForKeySteering(ctl) }, ctl);
  }
  updatePlayerNav(P);
  const end = points[at];
  return { lost: at < points.length - 40, kerbOverlap, headingOff: Math.abs(wrapPi(P.h - Math.atan2(end.dz, end.dx))) };
}

for (const turn of ['right', 'left'])
  test(`a key driver makes a 90 degree ${turn} turn at 12 km/h at a real junction of town 7 and ends in the right-hand lane without touching the kerb`, () => {
    exam(7);
    const turns = turnsAtPlainJunctions(turn);
    assert.ok(turns.length >= 4, 'town 7 has such junctions');
    for (const c of turns) {
      const run = driveWithKeys(c);
      const where = `${c.id} at ${c.node.id}`;
      assert.ok(!run.lost, `${where}: lost the path`);
      assert.equal(P.e, c.out, `${where}: ended on another road`);
      assert.equal(P.dir, c.outIdx, `${where}: ended against the traffic`);
      assert.ok(P.lat - P.wid / 2 > c.out.cs / 2 - 0.1, `${where}: ${P.lat.toFixed(2)} m, over the centre line`);
      assert.ok(run.kerbOverlap < 0.15, `${where}: ${run.kerbOverlap.toFixed(2)} m over the kerb`);
      assert.ok(run.headingOff < 0.12, `${where}: ${run.headingOff.toFixed(2)} rad off the lane`);
    }
  });
