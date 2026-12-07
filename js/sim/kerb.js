import { KERB, cornerKerbs, driveDepth, kerbAt } from '../core/kerbs.js';
import { CAR } from './player.js';

export const TYRE = { side: 0.8, touch: 0.05, over: 0.5 };
export const KERB_PUSH = { high: 2.4, lowered: 0.3 };
const WHEELS = [
  [CAR.L - CAR.cRear, 1],
  [CAR.L - CAR.cRear, -1],
  [-CAR.cRear, 1],
  [-CAR.cRear, -1],
];
const REACH = 3;
const NONE = { overlap: -Infinity, kind: 'none', h: 0 };

function inBay(e, s, side) {
  const b = e.bay;
  return !!b && side === b.side && s > b.s0 - 1 && s < b.s1 + 1;
}

function edgeContact(e, x, z) {
  const pr = e.poly.project(x, z);
  if (pr.s < e.trimA || pr.s > e.len - e.trimB || pr.dist > e.hw + (e.sw || 0) + REACH) return null;
  const side = pr.d >= 0 ? 1 : -1;
  if (inBay(e, pr.s, side)) return null;
  const k = e.sw ? kerbAt(e, pr.s, side) : { kind: 'edge', h: 0 };
  return { overlap: pr.dist - e.hw, e, s: pr.s, side, kind: k.kind, h: k.h };
}

const nearer = (a, b) => (!b || Math.abs(a.overlap) < Math.abs(b.overlap) ? a : b);

function cornerContact(n, x, z) {
  let best = null;
  for (const c of cornerKerbs(n)) {
    const pr = c.poly.project(x, z);
    if (pr.s < 0.05 || pr.s > c.poly.len - 0.05 || pr.dist > REACH) continue;
    best = nearer({ overlap: pr.d * c.out, e: c.a.sw ? c.a : c.b, s: null, side: 0, kind: 'high', h: KERB.high }, best);
  }
  return best;
}

function wheelAt(x, z, h, k) {
  const [lon, sd] = WHEELS[k];
  const c = Math.cos(h);
  const s = Math.sin(h);
  return { x: x + c * lon - s * sd * TYRE.side, z: z + s * lon + c * sd * TYRE.side };
}

function wheelContact(edges, node, w) {
  let best = null;
  for (const e of edges) {
    const c = edgeContact(e, w.x, w.z);
    if (c) best = nearer(c, best);
  }
  const c = node && cornerContact(node, w.x, w.z);
  if (c) best = nearer(c, best);
  return best || NONE;
}

function contactAt(P, node, x, z, h) {
  const edges = node ? node.arms.map((a) => a.e) : P.e ? [P.e] : [];
  const wheels = WHEELS.map((_, k) => wheelContact(edges, node, wheelAt(x, z, h, k)));
  let worst = wheels[0];
  for (const w of wheels) if (w.overlap > worst.overlap) worst = w;
  return { wheels, worst };
}

export function kerbContact(P, node) {
  return contactAt(P, node, P.x, P.z, P.h);
}

function movedPose(P, ds) {
  const steer = Math.tan((P.wheel || 0) / CAR.ratio) / CAR.L;
  const dh = ds * steer;
  const rx = P.x - Math.cos(P.h) * CAR.cRear + Math.cos(P.h + dh / 2) * ds;
  const rz = P.z - Math.sin(P.h) * CAR.cRear + Math.sin(P.h + dh / 2) * ds;
  const h = P.h + dh;
  return { x: rx + Math.cos(h) * CAR.cRear, z: rz + Math.sin(h) * CAR.cRear, h };
}

export function travelDir(P) {
  if (Math.abs(P.sv) > 0.01) return Math.sign(P.sv);
  if (P.gear === 'R' || P.mg === -1) return -1;
  return P.gear === 'N' ? 0 : 1;
}

export function kerbResist(P, node) {
  const dir = travelDir(P);
  if (!dir) return 0;
  const now = kerbContact(P, node);
  if (now.worst.overlap <= TYRE.touch) return 0;
  const q = movedPose(P, dir * 0.05);
  const next = contactAt(P, node, q.x, q.z, q.h);
  let push = 0;
  now.wheels.forEach((w, k) => {
    if (w.overlap <= TYRE.touch || w.overlap > TYRE.over || next.wheels[k].overlap <= w.overlap) return;
    push = Math.max(push, w.h >= KERB.high ? KERB_PUSH.high : w.h > 0 ? KERB_PUSH.lowered : 0);
  });
  return push;
}

export function onPavement(loc) {
  return !!loc && !!loc.e.sw && loc.dist <= loc.e.hw + loc.e.sw + 0.3 + driveDepth(loc);
}
