import { EX } from '../../js/sim/examiner.js';
import { TR, endNode, mustWait, zebraBusy } from '../../js/sim/traffic.js';
import { DT } from './demo-drive.js';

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
  if (v.fresh || (v.situation && !v.v0f)) return 'waits out of sight for the learner';
  return null;
}

export function watchPriorityRoads(bad) {
  const idle = new Map();
  return () => {
    for (const v of TR.veh) {
      if (v.conn || !v.next || v.isGhost || v.pull || v.siren || v.v > 0.3) continue;
      const n = endNode(v.e, v.idx);
      if (n.type !== 'prio' || !n.prio.includes(v.e.id) || v.poly.len - v.s - v.len / 2 > 45) continue;
      const secondsIdle = reasonToStand(v, n) ? 0 : (idle.get(v) || 0) + DT;
      idle.set(v, secondsIdle);
      if (secondsIdle > 1 && secondsIdle - DT <= 1) bad.push(`car ${v.id} at ${n.id}, t ${Math.round(EX.t)} s`);
    }
  };
}
