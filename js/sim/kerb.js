import { CORNER_FIT, KERB, cornerKerbs, driveDepth, kerbFlare, mouthExt, onYard } from '../core/kerbs.js';
import { MAP } from '../core/map.js';
import { bayDepth } from '../core/bays.js';
import { wrapPi } from '../core/util.js';
import { CAR } from './player.js';

export const TYRE = { side: 0.8, touch: 0.05, over: 0.5 };
const KERB_PUSH = { high: 2.4, lowered: 0.3 };
const WHEELS = [
  [CAR.L - CAR.cRear, 1],
  [CAR.L - CAR.cRear, -1],
  [-CAR.cRear, 1],
  [-CAR.cRear, -1],
];
const REACH = 3;
const LINE_CLEAR = 0;
const NODE_NEAR = 4;
const DRIVE_ENTRY = (15 * Math.PI) / 180;
const NONE = { overlap: -Infinity, kind: 'none', h: 0 };

function inBay(e, s, side) {
  const b = e.bay;
  return !!b && side === b.side && s > b.s0 - 1 && s < b.s1 + 1;
}

const bayRoom = (e) => (e.bay?.boxes ? bayDepth(e.bay) : 0);
function edgeContact(e, x, z) {
  const pr = e.poly.project(x, z);
  if (pr.s < e.trimA || pr.s > e.len - e.trimB || pr.dist > e.hw + Math.max(e.sw || 0, bayRoom(e)) + REACH) return null;
  const side = pr.d >= 0 ? 1 : -1;
  const nearA = pr.s < e.trimA + CORNER_FIT.pull;
  const nearB = pr.s > e.len - e.trimB - CORNER_FIT.pull;
  if ((nearA && pr.s < e.trimA + mouthExt(e, 0, side)) || (nearB && pr.s > e.len - e.trimB - mouthExt(e, 1, side)))
    return null;
  if (inBay(e, pr.s, side)) {
    if (!e.bay.boxes) return null;
    return { overlap: pr.dist - e.hw - bayDepth(e.bay), e, s: pr.s, side, kind: 'high', h: KERB.high, k: null };
  }
  const k = e.sw ? kerbFlare(e, pr.s, side) : { kind: 'edge', h: 0, piece: null };
  return { overlap: pr.dist - e.hw, e, s: pr.s, side, kind: k.kind, h: k.h, k: k.piece };
}

const nearer = (a, b) => (!b || Math.abs(a.overlap) < Math.abs(b.overlap) ? a : b);

function cornerContact(corners, x, z) {
  let best = null;
  for (const c of corners) {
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

export const wheelsOf = ({ x, z, h }) => WHEELS.map((_, k) => wheelAt(x, z, h, k));

function streetUnder(streets, w) {
  let street = null;
  for (const e of streets) {
    const c = edgeContact(e, w.x, w.z);
    if (c && c.overlap <= 0 && (!street || c.overlap > street.overlap)) street = c;
  }
  return street;
}

function wheelContact(edges, streets, corners, w) {
  if (onYard(w.x, w.z)) return NONE;
  const street = streetUnder(streets, w);
  if (street) return street;
  let best = null;
  for (const e of edges) {
    const c = edgeContact(e, w.x, w.z);
    if (c) best = nearer(c, best);
  }
  const c = cornerContact(corners, w.x, w.z);
  if (c) best = nearer(c, best);
  return best || NONE;
}

function boxAround({ p }, pad) {
  const xs = p.map((q) => q.x);
  const zs = p.map((q) => q.z);
  return {
    x0: Math.min(...xs) - pad,
    x1: Math.max(...xs) + pad,
    z0: Math.min(...zs) - pad,
    z1: Math.max(...zs) + pad,
  };
}
const inBox = ({ x0, x1, z0, z1 }, { x, z }) => x >= x0 && x <= x1 && z >= z0 && z <= z1;

function wheelLines(n) {
  const lines = [];
  for (const from in n.connMap)
    for (const k of n.connMap[from]) {
      if (k.bike) continue;
      for (let i = 0; i < WHEELS.length; i++)
        for (let s = 0; s <= k.poly.len; s += 0.25) {
          const p = k.poly.at(s);
          const h = Math.atan2(p.dz, p.dx);
          lines.push(wheelAt(p.x + Math.cos(h) * CAR.cRear, p.z + Math.sin(h) * CAR.cRear, h, i));
        }
    }
  return lines;
}

function reachedByCars(c, lines) {
  const box = boxAround(c.poly, REACH);
  const away = { x: 0, z: 0, room: 0 };
  return lines.some((w) => {
    if (!inBox(box, w) || Math.hypot(w.x - away.x, w.z - away.z) < away.room) return false;
    const pr = c.poly.project(w.x, w.z);
    Object.assign(away, { x: w.x, z: w.z, room: pr.dist - REACH });
    return pr.s >= 0.05 && pr.s <= c.poly.len - 0.05 && pr.dist <= REACH && pr.d * c.out > LINE_CLEAR;
  });
}

export function liveCorners(n) {
  if (!n.kerbsLive) {
    const lines = wheelLines(n);
    n.kerbsLive = cornerKerbs(n).filter((c) => !reachedByCars(c, lines));
  }
  return n.kerbsLive;
}

function nearNode(P) {
  if (P.jx) return P.jx.node;
  const l = P.loc;
  if (!l || !l.e) return null;
  if (l.s < l.e.trimA + NODE_NEAR) return l.e.na;
  if (l.s > l.e.len - l.e.trimB - NODE_NEAR) return l.e.nb;
  return null;
}

function contactAt(P, node, x, z, h) {
  const near = node || nearNode(P);
  const edges = node ? node.arms.map((a) => a.e) : P.e && !P.jx ? [P.e] : [];
  const streets = near ? near.arms.map((a) => a.e) : edges;
  const corners = node ? cornerKerbs(node) : near ? liveCorners(near) : [];
  const wheels = WHEELS.map((_, k) => wheelContact(edges, streets, corners, wheelAt(x, z, h, k)));
  let worst = wheels[0];
  for (const w of wheels) if (w.overlap > worst.overlap) worst = w;
  return { wheels, worst };
}

const LAST = { place: [], contact: null };
export function kerbContact(P, node) {
  if (!P.isPlayer) return contactAt(P, node, P.x, P.z, P.h);
  const place = [P.x, P.z, P.h, P.e, P.jx, P.loc?.e, P.loc?.s, node ?? null, MAP.edges];
  if (!LAST.contact || place.some((v, i) => v !== LAST.place[i]))
    Object.assign(LAST, { place, contact: contactAt(P, node, P.x, P.z, P.h) });
  return LAST.contact;
}

const MET = new WeakMap();
function heldWheels(P, wheels) {
  const met = MET.get(P) || [];
  MET.set(P, met);
  return wheels.map((c, i) => {
    const m = met[i];
    if (c.overlap <= TYRE.touch || c.s == null) met[i] = null;
    else if (m && m.e === c.e && m.side === c.side) return { ...c, kind: m.kind, h: m.h, k: m.k };
    else met[i] = c.h < KERB.high ? c : null;
    return c;
  });
}

export function kerbState(P, node) {
  const wheels = heldWheels(P, kerbContact(P, node).wheels);
  let worst = wheels[0];
  for (const w of wheels) if (w.overlap > worst.overlap) worst = w;
  return { wheels, worst };
}

function movedPose(P, ds) {
  const steer = Math.tan((P.wheel || 0) / CAR.ratio) / CAR.L;
  const dh = ds * steer;
  const rx = P.x - Math.cos(P.h) * CAR.cRear + Math.cos(P.h + dh / 2) * ds;
  const rz = P.z - Math.sin(P.h) * CAR.cRear + Math.sin(P.h + dh / 2) * ds;
  const h = P.h + dh;
  return { x: rx + Math.cos(h) * CAR.cRear, z: rz + Math.sin(h) * CAR.cRear, h };
}

function roadAngle(w, h) {
  if (w.s == null) return Math.PI / 2;
  const q = w.e.poly.at(w.s);
  const a = Math.abs(wrapPi(h - Math.atan2(q.dz, q.dx)));
  return Math.min(a, Math.PI - a);
}

export function driveEntry(P, r, held) {
  const w = r.worst;
  if (w.kind !== 'drive') return r.wheels.some((x) => x.kind === 'drive' && x.overlap > TYRE.touch) ? held : null;
  if (w.k === held) return held;
  const steer = P.h + (P.wheel || 0) / CAR.ratio;
  return Math.max(roadAngle(w, P.h), roadAngle(w, steer)) >= DRIVE_ENTRY ? w.k : held;
}

function travelDir(P) {
  if (Math.abs(P.sv) > 0.01) return Math.sign(P.sv);
  if (P.gear === 'R' || P.mg === -1) return -1;
  return P.gear === 'N' ? 0 : 1;
}

export function kerbResist(P, node) {
  const dir = travelDir(P);
  if (!dir) return 0;
  const now = kerbState(P, node);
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

export function kerbDeflect(P, node) {
  if (P.sv < 2.2 || P.gear === 'R') return 0;
  const now = kerbState(P, node);
  const w = now.worst;
  if (w.kind !== 'high' || w.overlap <= TYRE.touch || w.overlap > 0.28 || w.s == null || !w.side) return 0;
  const q = w.e.poly.at(w.s);
  const heading = Math.atan2(q.dz, q.dx) + (P.dir ? Math.PI : 0);
  const drift = wrapPi(P.h - heading);
  const relSide = P.dir ? -w.side : w.side;
  if (Math.abs(drift) > 0.28 || drift * relSide < -0.04) return 0;
  const push = Math.min(1, (w.overlap - TYRE.touch) / 0.16);
  return -relSide * (0.28 + 0.55 * push);
}

export function onPavement(loc) {
  return !!loc && !!loc.e.sw && loc.dist <= loc.e.hw + loc.e.sw + 0.3 + driveDepth(loc);
}
