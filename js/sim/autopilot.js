import { clamp, hyp, ms, wrapPi } from '../core/util.js';
import { SIM } from '../core/state.js';
import { AB, MAP, START } from '../core/map.js';
import { TR, edgeS, endNode, idm, laneOf, mkVeh, navInfo, placeOnLane, stepVeh } from './traffic.js';
import { EX, connFor, doorTip, exLook, parkPose } from './examiner.js';
import { CAR, WHEEL_MAX } from './player.js';
import { reverseSteer } from './basictasks.js';

export const AP = { on: false, mode: 'pull', t: 0, g: null, off: 0, prevOff: 0, ab: null };
const smooth = (t) => t * t * (3 - 2 * t);

export function apStart() {
  AP.on = true;
  AP.mode = 'pull';
  AP.t = 0;
  AP.g = null;
  AP.off = 0;
  AP.prevOff = 0;
  AP.ab = null;
  AP.pk = null;
  AP.rev = false;
  AP.wheel = null;
  Object.assign(GAZE, { queue: [], cur: null, t: 0, gap: 0, last: {}, seen: {} });
}

const GLANCE_S = { mirror: 0.75, mirL: 0.6, mirR: 0.6, shL: 0.75, shR: 0.75 };
const GAZE = { queue: [], cur: null, t: 0, gap: 0, last: {}, seen: {} };
function wantGlance(kind) {
  const ind = EX.P ? EX.P.ind : 0;
  const glances = kind === 'mirror' ? ['mirror', ind < 0 ? 'mirL' : ind > 0 ? 'mirR' : null] : [kind];
  for (const g of glances) {
    if (!g || g === GAZE.cur || GAZE.queue.includes(g)) continue;
    if (EX.t - (GAZE.last[g] ?? -99) < (g === 'shL' || g === 'shR' ? 1.8 : 3.5)) continue;
    GAZE.queue.push(g);
  }
}
export function apGaze(dt) {
  for (const kind of ['mirror', 'shL', 'shR']) {
    const at = EX.look[kind];
    if (at === GAZE.seen[kind]) continue;
    GAZE.seen[kind] = at;
    if (EX.t - at < 0.05) wantGlance(kind);
  }
  if (GAZE.cur) {
    GAZE.t += dt;
    if (GAZE.t >= GLANCE_S[GAZE.cur]) {
      GAZE.last[GAZE.cur] = EX.t;
      GAZE.cur = null;
      GAZE.gap = 0.3;
    }
  } else if (GAZE.gap > 0) GAZE.gap -= dt;
  else if (GAZE.queue.length) {
    GAZE.cur = GAZE.queue.shift();
    GAZE.t = 0;
  } else if (EX.P && EX.P.v > 4 && EX.t - Math.max(-99, ...Object.values(GAZE.last)) > 9) {
    GAZE.queue.push(GAZE.last.mirror > (GAZE.last.mirR ?? -99) + 20 ? 'mirR' : 'mirror');
  }
  return GAZE.cur;
}
function stillStraight(poly, s) {
  const a = poly.at(0);
  const b = poly.at(Math.min(poly.len, s + 6));
  return Math.abs(wrapPi(Math.atan2(b.dz, b.dx) - Math.atan2(a.dz, a.dx))) < 0.35;
}
function apRoute(g) {
  const n = endNode(g.e, g.idx);
  const st = EX.plan.slice(0, 3).find((s) => s.node === n.id && !s.ab);
  if (st) {
    const c = connFor(n, g.e, st.out);
    if (c) g.next = c;
  }
  const T = EX.task;
  if (T && T.corner && !T.passed && g.e === T.I.A && g.idx === T.I.ai) g.next = T.I.approach;
  if (!g.conn) g.poly = (g.next && g.next.appr) || laneOf(g, g.e, g.idx);
}
export function apStep(dt, P) {
  AP.t += dt;
  P.brakeIn = 0;
  P.throttle = 0;
  if (AP.mode === 'ab') return apAb(dt, P);
  if (AP.mode === 'park') return apPark(dt, P);
  if (AP.mode === 'corner') return apCorner(dt, P);
  if (!AP.g) {
    const e = MAP.edges[START.edge];
    const ln = e.lane[0];
    AP.g = mkVeh('car');
    Object.assign(AP.g, { isGhost: true, aggr: false, v0f: 0.93, T: 2.1 });
    placeOnLane(AP.g, e, 0, ln.project(P.x, P.z).s);
    AP.off = e.hw + 1.15 - e.lw / 2;
    AP.s0 = AP.g.s;
    AP.prevOff = AP.off;
  }
  const g = AP.g;
  let ind = 0;
  let off = 0;
  if (AP.mode === 'pull') {
    P.ind = -1;
    if (AP.t > 1) exLook('mirror');
    if (AP.t > 1.6) exLook('shL');
    if (AP.t < 2.4) return;
    AP.mode = 'road';
  }
  if (!g.conn) apRoute(g);
  const sir = TR.siren && !TR.siren.dead && EX.sir && !EX.sir.done;
  if (sir) {
    exLook('mirror');
    g.v = Math.max(Math.min(g.v, ms(40)), g.v - 3 * dt);
  }
  for (const w of TR.veh)
    if (w.pull && hyp(w.x - P.x, w.z - P.z) < 45 && (w.x - P.x) * Math.cos(P.h) + (w.z - P.z) * Math.sin(P.h) > 0)
      g.v = Math.max(Math.min(g.v, ms(14)), g.v - 3.5 * dt);
  {
    const b = TR.bus;
    if (b && (b.st === 'out' || (b.st === 'go' && b.lo > 0.6)) && !g.conn && g.e === b.e && g.idx === b.idx) {
      const bd = b.s - g.s - 12;
      if (bd > -6 && bd < 45) g.v = Math.min(g.v, Math.sqrt(2 * 2 * Math.max(0, bd)));
    }
  }
  if (TR.bus && TR.bus.haz && g.e.bus && !g.conn) {
    const es = edgeS(g);
    const ahead = g.idx === 0 ? g.e.bus.s - es : es - g.e.bus.s;
    if (ahead > -8 && ahead < 70) g.v = Math.min(g.v, Math.sqrt(ms(8) ** 2 + 2 * 1.6 * Math.max(0, ahead - 10)));
  }
  if (EX.ballEv && !EX.ballEv.done) g.v = Math.max(Math.min(g.v, ms(8)), g.v - 6 * dt);
  if (EX.doorEv && EX.doorEv.c.door > 0.02 && !g.conn) {
    const q = doorTip(EX.doorEv.c);
    const pr = g.poly.project(q.x, q.z);
    const dd = pr.s - g.s - g.len / 2;
    if (pr.dist < 1.85 && dd > -1 && dd < 45) g.v = Math.min(g.v, Math.sqrt(2 * 2.5 * Math.max(0, dd - 3)));
  }
  if (SIM.env) {
    if (SIM.env.dark || SIM.env.rain || SIM.env.fog) P.lights = true;
    if (SIM.env.rain) P.wiper = true;
  }
  navInfo(g);
  stepVeh(g, dt);
  if (g.dead) {
    if (g.e.id === 'r1') {
      AP.mode = 'ab';
      AP.ab = { x: g.x, z: g.z, v: g.v, ph: 'acc', tz: AB.zAux, hold: 0 };
    } else AP.on = false;
    return;
  }
  if (!g.conn && g.next) {
    const n = endNode(g.e, g.idx);
    const c = g.next;
    const front = g.poly.len - g.s - g.len / 2;
    if (n.type !== 'pass' && n.type !== 'roundabout' && c.turn !== 'straight') {
      const side = c.turn === 'left' ? -1 : 1;
      if (front < (c.appr ? 78 : 45)) ind = side;
      if (front < (c.appr ? 74 : 28)) exLook('mirror');
      if (front < 9 || (c.appr && front < 66 && front > 40)) exLook(side < 0 ? 'shL' : 'shR');
    }
  } else if (g.conn) {
    const c = g.conn;
    if (c.node.type === 'roundabout') {
      if (c.poly.len - g.s < 15) ind = 1;
    } else if (c.node.type !== 'pass' && c.turn !== 'straight') {
      ind = c.turn === 'left' ? -1 : 1;
      if (stillStraight(c.poly, g.s)) exLook(ind < 0 ? 'shL' : 'shR');
    }
  }
  if (g.e.narrow && !g.conn && g.idx === (g.e.narrow.side < 0 ? 1 : 0)) {
    const es = edgeS(g);
    const nw = g.e.narrow;
    const d = g.idx === 0 ? nw.s0 - 10 - es : es - nw.s1 - 10;
    if (d > -6 && d < 30) {
      ind = -1;
      exLook('mirror');
    } else if (d <= -6 && d > -(nw.s1 - nw.s0 + 26)) ind = d < -(nw.s1 - nw.s0 + 8) ? 1 : 0;
  }
  if (AP.off > 0 && g.e.id === START.edge && !g.conn) {
    off = AP.off * (1 - smooth(clamp((g.s - AP.s0) / 12, 0, 1)));
    if (off > 0.3) ind = -1;
    else if (off < 0.01) AP.off = 0;
  }
  if (EX.task && EX.task.type === 'park' && g.e.id === MAP.role.park && !g.conn) {
    const G = parkPose();
    const dist = (G.gu0 + G.gu1) / 2 + 5.9 - G.u;
    ind = 1;
    exLook('mirror');
    g.v = Math.min(g.v, Math.sqrt(2 * Math.max(0, dist)));
    if (dist < 0.05) {
      g.v = 0;
      AP.mode = 'park';
      AP.pk = { ph: 'look', t: 0 };
    }
  }
  if (EX.task && EX.task.corner && g.e === EX.task.I.B && g.idx === EX.task.I.iB && !g.conn) {
    const dist = EX.task.I.stopS - g.s;
    ind = 1;
    exLook('mirror');
    g.v = Math.min(g.v, Math.sqrt(2 * Math.max(0, dist)));
    if (dist < 0.05) {
      g.v = 0;
      AP.mode = 'corner';
      AP.ck = { ph: 'look', t: 0 };
    }
  }
  if (EX.task && EX.task.type === 'gb' && EX.task.st === 2) {
    g.v = Math.max(0, g.v - 9 * dt);
    P.brakeIn = 1;
  }
  if (sir && !g.conn && !g.e.zone) {
    AP.sirOff = Math.min(0.45, (AP.sirOff || 0) + 0.4 * dt);
  } else AP.sirOff = Math.max(0, (AP.sirOff || 0) - 0.4 * dt);
  off += AP.sirOff;
  const p = g.poly.at(g.s);
  const ca = g.poly.at(g.s - 1.2);
  const cb = g.poly.at(g.s + 1.2);
  const drift = g.v > 0.5 ? clamp(Math.atan((off - AP.prevOff) / (g.v * dt)), -0.3, 0.3) : 0;
  AP.prevOff = off;
  const ht = Math.atan2(cb.z - ca.z, cb.x - ca.x) + drift;
  const h = P.h + wrapPi(ht - P.h) * Math.min(1, dt * 12);
  const cl = Math.max(1e-6, hyp(cb.x - ca.x, cb.z - ca.z));
  const cdx = (cb.x - ca.x) / cl;
  const cdz = (cb.z - ca.z) / cl;
  P.x = p.x - cdz * off;
  P.z = p.z + cdx * off;
  P.yawRate = wrapPi(h - P.h) / dt;
  P.h = h;
  P.v = g.v;
  P.ind = ind;
}
function apAb(dt, P) {
  const a = AP.ab;
  let ind = 0;
  let v0 = ms(118);
  const lead = (lz) => {
    let gap = 1e9;
    let lv = 0;
    for (const c of TR.ab)
      if (c.dir > 0 && Math.abs(c.z - lz) < 2.5 && c.x > a.x) {
        const g = c.x - a.x - (c.len + 4.3) / 2;
        if (g < gap) {
          gap = g;
          lv = c.v;
        }
      }
    return { gap, lv };
  };
  const free = (lz) => {
    for (const c of TR.ab)
      if (c.dir > 0 && Math.abs(c.z - lz) < 2.6) {
        const dx = c.x - a.x;
        const dv = Math.max(0, c.v - a.v);
        if (dx > -(8 + c.v * 0.8 + (dv * dv) / 2.2) && dx < Math.max(14, a.v * 1.3) + Math.max(0, a.v - c.v) * 3)
          return false;
      }
    return true;
  };
  if (a.ph === 'acc') {
    ind = -1;
    v0 = ms(112);
    if (a.x > AB.accel[0] + 30) {
      exLook('mirror');
      exLook('shL');
      if ((a.v > ms(74) || a.x > AB.accel[1] - 20) && free(AB.laneE[0])) {
        a.ph = 'cruise';
        a.tz = AB.laneE[0];
        a.hold = 3.5;
      }
      let al = null;
      for (const c of TR.ab)
        if (
          c.dir > 0 &&
          Math.abs(c.z - AB.laneE[0]) < 2.6 &&
          c.x - a.x > -20 &&
          c.x - a.x < 30 &&
          (!al || Math.abs(c.x - a.x) < Math.abs(al.x - a.x))
        )
          al = c;
      if (al) {
        const need = (al.x - a.x + al.len / 2 + 2.2 + 16) / Math.max(0.1, a.v + 1 - al.v);
        const left = (AB.accel[1] - 30 - a.x) / Math.max(a.v, 1);
        v0 = need < left ? ms(115) : Math.max(ms(62), al.v - ms(24));
      } else if (a.x > AB.accel[1] - 120) v0 = ms(85);
      a.v = Math.min(a.v, Math.sqrt(8 * Math.max(0, AB.accel[1] + 35 - a.x)));
    }
    if (a.v < Math.min(v0, ms(100))) a.v += 0.9 * dt;
  } else if (a.ph === 'cruise') {
    if (a.hold > 0) {
      a.hold -= dt;
      ind = -1;
    }
    if (a.x > 2110) {
      ind = 1;
      exLook('mirror');
      if (a.x > 2170) exLook('shR');
    }
    if (a.x >= AB.decel[0] + 8) {
      a.ph = 'exit';
      a.tz = AB.zAux;
    }
  } else {
    ind = 1;
    if (Math.abs(a.z - AB.zAux) < 1.2) v0 = Math.sqrt(ms(50) ** 2 + 4.2 * Math.max(0, AB.decel[1] - a.x));
  }
  const L = lead(a.z);
  const L2 = Math.abs(a.tz - a.z) > 0.3 ? lead(a.tz) : L;
  const gap = Math.min(L.gap, L2.gap);
  const lv = gap === L.gap ? L.lv : L2.lv;
  a.v = Math.max(0, a.v + clamp(idm(a.v, v0, gap, lv, 2.5, 2.1), -6, 2.2) * dt);
  a.x += a.v * dt;
  const vz = clamp((a.tz - a.z) * 1.2, -1.1, 1.1);
  a.z += vz * dt;
  const h = Math.atan2(vz, Math.max(a.v, 1));
  P.x = a.x;
  P.z = a.z;
  P.yawRate = wrapPi(h - P.h) / dt;
  P.h = h;
  P.v = a.v;
  P.ind = ind;
  if (a.ph === 'exit' && a.x >= AB.decel[1]) {
    const g = AP.g;
    g.dead = false;
    placeOnLane(g, MAP.edges.r2, 0, a.x - AB.decel[1]);
    g.v = a.v;
    AP.mode = 'road';
  }
}

function apPark(dt, P) {
  const K = AP.pk;
  const G = parkPose();
  const R = CAR.L / Math.tan(CAR.maxSteer * 0.97);
  K.t += dt;
  let v = 0;
  let d;
  P.ind = K.ph === 'done' ? 0 : 1;
  AP.rev = false;
  if (K.ph === 'look') {
    P.gear = 'R';
    if (K.t > 0.4) exLook('mirror');
    if (K.t > 0.9) exLook('shR');
    if (K.t > 1.5) exLook('shL');
    if (K.t > 2.2) {
      K.ph = 'r1';
      K.t = 0;
    }
    AP.wheel = WHEEL_MAX * clamp(K.t / 0.8, 0, 1) * (K.t > 1.4 ? 1 : 0);
  } else if (K.ph === 'r1' || K.ph === 'r2' || K.ph === 'r3') {
    const predLat = G.lat - CAR.cRear * Math.sin(G.dh) + R * (1 - Math.cos(G.dh)) + 0.12;
    const latT = G.kerb - 1.15;
    if (K.ph === 'r1') {
      d = CAR.maxSteer * 0.97;
      if (G.dh < -0.72 || predLat >= latT) {
        K.ph = 'r2';
        K.t = 0;
      }
    } else if (K.ph === 'r2') {
      d = 0;
      if (predLat >= latT) {
        K.ph = 'r3';
        K.t = 0;
      }
    } else {
      d = -CAR.maxSteer * 0.97;
      if (G.dh > -0.01) {
        K.ph = 'done';
        K.t = 0;
      }
    }
    const turn = clamp(K.t / 0.7, 0.15, 1);
    v = -0.75 * (K.ph === 'r2' ? 1 : turn);
    AP.rev = true;
    exLook('mirror');
    AP.wheel = d * CAR.ratio;
    const rx = P.x - Math.cos(P.h) * CAR.cRear;
    const rz = P.z - Math.sin(P.h) * CAR.cRear;
    const yaw = (v / CAR.L) * Math.tan(d);
    P.h = wrapPi(P.h + yaw * dt);
    const nx = rx + Math.cos(P.h) * v * dt;
    const nz = rz + Math.sin(P.h) * v * dt;
    P.x = nx + Math.cos(P.h) * CAR.cRear;
    P.z = nz + Math.sin(P.h) * CAR.cRear;
    P.yawRate = yaw;
  } else {
    AP.wheel = 0;
    P.hand = true;
    P.gear = 'N';
  }
  P.v = Math.abs(v);
}

export const siteClear = (I) =>
  !TR.veh.some(
    (w) =>
      !w.isGhost &&
      ((w.e === I.S && !w.conn) ||
        (w.conn && w.conn.node === I.n) ||
        (w.v > 0.3 && hyp(w.x - I.n.x, w.z - I.n.z) < 32)),
  );
function apCorner(dt, P) {
  const K = AP.ck;
  const T = EX.task;
  K.t += dt;
  P.ind = 0;
  AP.rev = false;
  if (!T || !T.corner) {
    AP.mode = 'road';
    AP.wheel = null;
    return;
  }
  const I = T.I;
  let v = 0;
  let d = 0;
  if (K.ph === 'look') {
    P.gear = 'R';
    P.ind = 1;
    if (K.t > 0.4) exLook('mirror');
    if (K.t > 0.9) exLook('shR');
    if (K.t > 1.5) exLook('shL');
    if (K.t > 2.2 && siteClear(I)) {
      K.ph = 'rev';
      K.t = 0;
    }
  } else if (K.ph === 'rev') {
    const r = reverseSteer(I.rev, P.x, P.z, P.h, CAR.L, CAR.cRear);
    d = clamp(r.d, -CAR.maxSteer, CAR.maxSteer);
    v = -0.8 * clamp(K.t / 0.8, 0.2, 1);
    AP.rev = true;
    if (Math.floor(K.t * 2) % 3 === 0) exLook('mirror');
    else exLook('shR');
    const rx = P.x - Math.cos(P.h) * CAR.cRear;
    const rz = P.z - Math.sin(P.h) * CAR.cRear;
    const yaw = (v / CAR.L) * Math.tan(d);
    P.h = wrapPi(P.h + yaw * dt);
    const nx = rx + Math.cos(P.h) * v * dt;
    const nz = rz + Math.sin(P.h) * v * dt;
    P.x = nx + Math.cos(P.h) * CAR.cRear;
    P.z = nz + Math.sin(P.h) * CAR.cRear;
    P.yawRate = yaw;
    if (I.rev.project(P.x, P.z).s >= I.sEnd) {
      K.ph = 'stop';
      K.t = 0;
    }
  } else if (K.t > 1.2) {
    if (T.type === 'rev') {
      P.hand = true;
      P.gear = 'N';
    } else {
      const g = AP.g;
      const ln = I.S.lane[I.iS];
      g.dead = false;
      placeOnLane(g, I.S, I.iS, ln.project(P.x, P.z).s);
      g.next = I.outA;
      g.v = 0;
      P.gear = 'D';
      AP.mode = 'road';
      AP.ck = null;
    }
  }
  AP.wheel = AP.mode === 'corner' ? d * CAR.ratio : null;
  P.v = Math.abs(v);
}
