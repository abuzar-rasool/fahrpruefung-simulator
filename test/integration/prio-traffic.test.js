import test from 'node:test';
import assert from 'node:assert/strict';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { TR, endNode, mustWait, zebraBusy } from '../../js/sim/traffic.js';
import { town } from '../helpers/game.js';

const DT = 1 / 60;

function somethingJustAhead(v) {
  const ch = Math.cos(v.h);
  const sh = Math.sin(v.h);
  const others = [...TR.veh, ...TR.peds.filter((p) => p.onRoad), TR.player, TR.bus].filter(Boolean);
  return others.some((W) => {
    if (W === v) return false;
    const dx = W.x - v.x;
    const dz = W.z - v.z;
    const ahead = dx * ch + dz * sh;
    return ahead > 0 && ahead < 14 && Math.abs(-dx * sh + dz * ch) < 2.2;
  });
}

function reasonToStand(v, n) {
  const c = v.next;
  const front = v.poly.len - v.s - v.len / 2;
  if (mustWait({ ...v }, n, c, front, DT)) return 'must wait';
  if (somethingJustAhead(v)) return 'blocked';
  if ((c.out.zebra != null && zebraBusy(c.out)) || (v.e.zebra != null && zebraBusy(v.e))) return 'zebra';
  if (c.out.narrow || v.e.narrow || v.e.rail != null || v.e.bus) return 'road';
  if (v.sb > 0) return 'brake test';
  if (v.jamHold) return 'holds a queue';
  return null;
}

for (let seed = 1; seed <= 20; seed++)
  test(`town ${seed}: no car on the priority road stops before a junction without a reason`, () => {
    town(seed);
    startSimDrive('demo');
    const bad = [];
    const idle = new Map();
    for (let i = 0; i < 60 * 2200 && EX.phase === 'drive' && !EX.crash && AP.on; i++) {
      driveStep(DT, {}, null);
      for (const v of TR.veh) {
        if (v.conn || !v.next || v.isGhost || v.pull || v.siren || v.v > 0.3) continue;
        const n = endNode(v.e, v.idx);
        if (n.type !== 'prio' || !n.prio.includes(v.e.id) || v.poly.len - v.s - v.len / 2 > 45) continue;
        const secondsIdle = reasonToStand(v, n) ? 0 : (idle.get(v) || 0) + DT;
        idle.set(v, secondsIdle);
        if (secondsIdle > 1 && secondsIdle - DT <= 1) bad.push(`car ${v.id} at ${n.id}, t ${Math.round(EX.t)} s`);
      }
    }
    assert.deepEqual(bad.slice(0, 5), []);
  });
