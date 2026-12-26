import { clamp, hyp, ms, wrapPi } from '../core/util.js';
import { SIM } from '../core/state.js';
import { MAP, START, limitNow } from '../core/map.js';
import { CW } from '../core/carriageway.js';
import { signalSide } from '../core/roundabouts.js';
import {
  TR,
  carComing,
  edgeS,
  endNode,
  idm,
  laneIndex,
  laneOf,
  mkVeh,
  navInfo,
  placeOnLane,
  stepVeh,
} from './traffic.js';
import { EX, connFor, doorTip, emergencyStopCommanded, exLook, parkPose, signalWait, straightOn } from './examiner.js';
import { CAR, WHEEL_MAX } from './player.js';
import { reverseSteer } from './basictasks.js';
import { boxWay } from './box-task.js';
import { hurryStopRoom } from './street-events.js';
import { strollerRoom } from './junction-scene.js';
import { stillPullingOut } from './local-traffic.js';
import { bikeGapNeed, onAdvisoryLane, roomForCyclists } from './cyclist-room.js';

export const AP = {
  on: false,
  mode: 'pull',
  t: 0,
  g: null,
  off: 0,
  prevOff: 0,
  ab: null,
  haltV: null,
  miss: new Set(),
  astray: false,
};
const smooth = (t) => t * t * (3 - 2 * t);
const PASS_LATER = 1;
const mustStopSoon = () => !!EX.task && EX.task.type !== 'gb';

export function apStart() {
  AP.on = true;
  AP.mode = 'pull';
  AP.t = 0;
  AP.g = null;
  AP.off = 0;
  AP.prevOff = 0;
  AP.ab = null;
  AP.haltV = null;
  AP.pk = null;
  AP.rev = false;
  AP.wheel = null;
  AP.lc = null;
  AP.exitLane = null;
  AP.lastPoly = null;
  AP.box = null;
  AP.setsOffT = 0;
  AP.miss = new Set();
  AP.astray = false;
  Object.assign(GAZE, { queue: [], cur: null, t: 0, gap: 0, last: {}, seen: {} });
}

export function apTurned(P) {
  const g = AP.g;
  if (AP.mode === 'ab' && g && P.e) AP.mode = 'road';
  if (!g || !P.e || AP.mode !== 'road') return;
  const idx = P.e.oneway ? 0 : P.dir;
  Object.assign(g, { dead: false, lo: 0, loH: 0, v: 0 });
  placeOnLane(g, P.e, idx, laneOf(g, P.e, idx).project(P.x, P.z).s);
  P.hand = false;
  AP.off = 0;
  AP.prevOff = 0;
  AP.wheel = null;
  AP.lc = null;
  AP.lastPoly = null;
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
const SETS_OFF = 1.5;
const BEFORE_PULL_OUT = { mirror: 0.4, shoulder: 1, go: 1.8 };
function looksBeforePullOut(dt) {
  if (!EX.pullOut) {
    AP.setsOffT = 0;
    return false;
  }
  AP.setsOffT += dt;
  if (AP.setsOffT > BEFORE_PULL_OUT.mirror) exLook('mirror');
  if (AP.setsOffT > BEFORE_PULL_OUT.shoulder) exLook(EX.pullOut.side < 0 ? 'shL' : 'shR');
  return AP.setsOffT < BEFORE_PULL_OUT.go;
}
function stillStraight(poly, s) {
  return Math.abs(poly.turn(0, Math.min(poly.len, s + 6))) < 0.35;
}
function planConn(c, from = 0) {
  const n = endNode(c.out, c.outIdx);
  const st = EX.plan.slice(from, from + 4).find((s) => s.node === n.id && !s.ab);
  if (!st) return null;
  const after = EX.plan[EX.plan.indexOf(st) + 1];
  return connFor(n, c.out, st.out, after ? after.out : null) || null;
}
function apRoute(g) {
  const n = endNode(g.e, g.idx);
  const st = EX.plan.slice(0, 3).find((s) => s.node === n.id && !s.ab);
  const astray = AP.astray && straightOn(n, g.e);
  if (astray) g.next = astray;
  else if (st) {
    const after = EX.plan[EX.plan.indexOf(st) + 1];
    const c = connFor(n, g.e, st.out, after ? after.out : null);
    if (c) g.next = c;
  }
  const T = EX.task;
  if (T && T.corner && !T.passed && g.e === T.I.A && g.idx === T.I.ai) g.next = T.I.approach;
  if (!g.conn) g.poly = (g.next && (g.next.appr || g.next.lead)) || laneOf(g, g.e, g.idx);
  laneBeyond(g, g.next);
}
const WAYS_BEYOND = 400;
function waysBeyond(c) {
  const ways = [];
  let metres = 0;
  while (c && metres < WAYS_BEYOND) {
    c = planConn(c, ways.length);
    if (c) ways.push(c);
    metres += c ? c.in.lane[c.inIdx].len + c.poly.len : 0;
  }
  return ways;
}
function laneBeyond(g, c) {
  const beyond = MAP.info.city && c ? waysBeyond(c) : [];
  const nc = beyond[0] || null;
  Object.assign(g, { beyond, yc: nc, aheadFor: c, ahead: nc?.appr || nc?.lead || null });
}
function apAhead(g) {
  laneBeyond(g, g.conn);
  const { yc } = g;
  g.aheadLead = !!yc?.lead && !yc.appr && yc.lead.len < 80;
}
const PULL_OUT = { seconds: 5, metres: 12 };
const carFromBehind = (g) =>
  TR.veh.some((w) => {
    if (w.isGhost || w.v < 0.3) return false;
    const back = (g.x - w.x) * Math.cos(w.h) + (g.z - w.z) * Math.sin(w.h);
    const aside = Math.abs((g.z - w.z) * Math.cos(w.h) - (g.x - w.x) * Math.sin(w.h));
    return (
      Math.cos(w.h - g.h) > 0.7 &&
      aside < 6 &&
      back > -PULL_OUT.metres &&
      back < PULL_OUT.metres + w.v * PULL_OUT.seconds
    );
  });
function wayAhead(g) {
  const c = g.conn || g.next;
  if (!c) return [g.poly];
  const lane = (g.aheadFor === c && g.ahead) || laneOf(g, c.out, c.outIdx);
  const beyond = g.yc?.in === c.out ? [g.yc.poly, laneOf(g, g.yc.out, g.yc.outIdx)] : [];
  return [g.poly, ...(g.conn ? [] : [c.poly]), lane, ...beyond];
}
function onWayAhead(g, w) {
  const way = wayAhead(g);
  let from = -g.s;
  for (const poly of way) {
    const { s, d, dist } = poly.project(w.x, w.z);
    if (s < poly.len || poly === way.at(-1)) return { ahead: from + s, d, dist };
    from += poly.len;
  }
}
const BEHIND_BIKE = { reach: 30, room: 2, seconds: 0.5, ease: 0.5, brake: 4 };
function sidewaysTo(g, w, room, d, dist) {
  if (g.over) return Math.abs(d + g.lo);
  if (!onAdvisoryLane(w)) return dist;
  return Math.abs(d + (room > BEHIND_BIKE.room ? roomForCyclists(g, [w]) : g.lo));
}
function junctionAhead(g) {
  let front = g.poly.len - g.s - g.len / 2;
  for (const c of [g.conn || g.next, ...(g.beyond || [])]) {
    const within = !!g.conn && c === g.conn;
    if (!within && c?.node.type !== 'pass') return { c, front };
    front += (within ? 0 : c.poly.len) + c.out.lane[c.outIdx].len;
  }
  return {};
}
const TURN_SECONDS = 6.5;
export const comesWhileTurning = (w, room, front, pace) =>
  (front - room - w.len) / Math.max(w.v, w.vb) < front / pace + TURN_SECONDS;
function turnsInFrontOf(g, w, room) {
  const { c, front } = junctionAhead(g);
  if (c?.turn !== 'right' || !w.carLane || w.conn?.node === c.node) return false;
  return comesWhileTurning(w, room, front, ms(limitNow(c.in, SIM.env)) * g.v0f);
}
function stayBehindBikes(g, dt) {
  for (const w of TR.veh) {
    if (w.type !== 'bike' || hyp(w.x - g.x, w.z - g.z) > BEHIND_BIKE.reach || Math.cos(w.h - g.h) < 0.6) continue;
    const { ahead, d, dist } = onWayAhead(g, w);
    const room = ahead - (g.len + w.len) / 2;
    const beside = sidewaysTo(g, w, room, d, dist) - (g.wid + w.wid) / 2;
    if (room < -1 || (beside >= bikeGapNeed(g.e, w) && !turnsInFrontOf(g, w, room))) continue;
    const spare = room - BEHIND_BIKE.room - BEHIND_BIKE.seconds * w.v;
    const pace = Math.max(0, w.v + spare * BEHIND_BIKE.ease);
    g.v = Math.max(Math.min(g.v, pace), g.v - BEHIND_BIKE.brake * dt);
  }
}
const SIGNAL_FROM = { told: { lane: 78, turn: 45 }, untold: { lane: 66, turn: 28 } };
function signalFrom(n, changesLane) {
  const step = EX.plan.slice(0, 4).find((s) => s.node === n.id);
  const waits = !!step && !step.said && step.laneAt == null;
  return SIGNAL_FROM[waits ? 'untold' : 'told'][changesLane ? 'lane' : 'turn'];
}
function signalBeyond(g, pass, toExit) {
  let c = pass;
  let front = toExit;
  while (c?.node.type === 'pass' && front < SIGNAL_FROM.told.lane) {
    if (c !== pass) front += c.poly.len;
    front += c.out.lane[c.outIdx].len;
    c = planConn(c);
  }
  const side = signalSide(c);
  if (!side || front > signalFrom(c.node, !!(c.appr || c.lead))) return 0;
  if (!g.conn && signalWait(g.e, g.idx, g.e.poly.project(g.x, g.z).s, front, c.turn)) return 0;
  exLook('mirror');
  return side;
}
export function apStep(dt, P) {
  AP.t += dt;
  P.brakeIn = 0;
  P.throttle = 0;
  if (AP.mode !== 'road') AP.lastPoly = null;
  if (AP.mode === 'ab') return apAb(dt, P);
  if (AP.mode === 'park') return apPark(dt, P);
  if (AP.mode === 'corner') return apCorner(dt, P);
  if (AP.mode === 'box') return apBox(dt, P);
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
    if (AP.t < 2.4 || (AP.t < PARK_WAIT.longest && carFromBehind(g))) return;
    AP.mode = 'road';
  }
  if (looksBeforePullOut(dt)) {
    Object.assign(P, { ind: EX.pullOut.side, v: 0, yawRate: 0 });
    g.v = 0;
    return;
  }
  if (!g.conn) {
    g.aheadLead = false;
    apRoute(g);
  } else apAhead(g);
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
    if (b && (b.st === 'out' || (b.st === 'go' && stillPullingOut(b))) && !g.conn && g.e === b.e && g.idx === b.idx) {
      const bd = b.s - g.s - 12;
      if (bd > -4 && bd < 45) g.v = Math.min(g.v, Math.sqrt(2 * 2 * Math.max(0, bd)));
    }
  }
  if (TR.bus?.e === g.e && TR.bus.haz && !g.conn) {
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
  stayBehindBikes(g, dt);
  const personRoom = (find) => (g.conn ? null : find(g.poly, g.s, g.len));
  const hurryRoom = personRoom(hurryStopRoom) ?? personRoom(strollerRoom);
  if (hurryRoom != null && hurryRoom > 0)
    g.v = Math.min(g.v, Math.max(Math.sqrt(2 * 2.5 * Math.max(0, hurryRoom - 4)), g.v - 5 * dt));
  if (SIM.env) {
    if (SIM.env.dark || SIM.env.rain || SIM.env.fog) P.lights = true;
    if (SIM.env.rain) P.wiper = true;
  }
  if (MAP.role.abEntry && g.e.id === MAP.role.abEntryRamp && !g.conn && g.s >= g.poly.len - 0.5) {
    joinAutobahn(g);
    return;
  }
  navInfo(g);
  if (mustStopSoon() && !g.over) g.overT = TR.time + PASS_LATER;
  const crossing = g.conn;
  stepVeh(g, dt);
  if (crossing && !g.conn && !g.dead) apRoute(g);
  if (EX.task?.type === 'gb' && EX.task.st === 1) g.v = Math.min(g.v, ms(30));
  if (g.dead) {
    if (g.e.id === 'r1') joinAutobahn(g);
    else if (!EX.fade) AP.on = false;
    return;
  }
  if (!g.conn && g.next) {
    const n = endNode(g.e, g.idx);
    const c = g.next;
    const front = g.poly.len - g.s - g.len / 2;
    const side = signalSide(c);
    if (side) {
      const early = c.appr || c.lead;
      const wait = signalWait(g.e, g.idx, g.e.poly.project(g.x, g.z).s, front, c.turn);
      if (front < signalFrom(n, !!early) && !wait) ind = side;
      if (front < (early ? 74 : 28)) exLook('mirror');
      if (front < 9 || (early && front < 66 && front > 40)) exLook(side < 0 ? 'shL' : 'shR');
    } else if (n.type === 'pass') ind = signalBeyond(g, c, front + c.poly.len);
    else if (n.type !== 'roundabout' && c.lead) {
      if (front < 80 && front > (MAP.info.city ? Math.min(24, g.poly.len / 2 - g.len / 2) : 24)) ind = -1;
      if (front < 78 && front > 30) exLook('mirror');
      if (front < 70 && front > 50) exLook('shL');
    }
  } else if (g.conn) {
    const c = g.conn;
    if (c.node.type === 'roundabout') {
      if (P.jx && c.poly.len - g.s < 15) ind = 1;
    } else if (signalSide(c)) {
      ind = signalSide(c);
      const standing = g.v < SETS_OFF;
      if (standing) exLook('mirror');
      if (standing || stillStraight(c.poly, g.s)) exLook(ind < 0 ? 'shL' : 'shR');
    } else if (g.aheadLead && g.poly.len - g.s < 30) {
      ind = -1;
      exLook('mirror');
      if (g.poly.len - g.s < 12) exLook('shL');
    } else ind = signalBeyond(g, c, g.poly.len - g.s - g.len / 2);
  }
  if (g.e.narrow && !g.conn && g.idx === (g.e.narrow.side < 0 ? 1 : 0)) {
    const es = edgeS(g);
    const nw = g.e.narrow;
    const d = g.idx === 0 ? nw.s0 - 10 - es : es - nw.s1 - 10;
    if (d > -6 && d < 30) {
      ind = -1;
      exLook('mirror');
      if (d < 12) exLook('shL');
    } else if (!ind && d < -(nw.s1 - nw.s0 + 8) && d > -(nw.s1 - nw.s0 + 26)) ind = 1;
  }
  if (AP.off > 0 && g.e.id === START.edge && !g.conn) {
    off = AP.off * (1 - smooth(clamp((g.s - AP.s0) / 12, 0, 1)));
    if (off > 0.3) ind = -1;
    else if (off < 0.01) AP.off = 0;
  }
  if (EX.task && EX.task.type === 'park' && g.e.id === MAP.role.park && !g.conn) {
    const G = parkPose();
    const dist = reversesFrom(G) - G.u;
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
  if (EX.task?.type === 'box' && EX.task.phase === 'in' && g.e.id === EX.task.edge && !g.conn) {
    off = toBox(g, P);
    ind = 1;
  } else if (AP.box?.left && !g.conn) off = fromBox(g);
  if (EX.task && EX.task.type === 'halt' && !g.conn && !g.over) {
    ind = 1;
    exLook('mirror');
    AP.haltV = Math.max(0, Math.min(AP.haltV ?? g.v, g.v) - 1.5 * dt);
    g.v = AP.haltV;
  } else AP.haltV = null;
  if (emergencyStopCommanded()) {
    g.v = Math.max(0, g.v - 9 * dt);
    P.brakeIn = 1;
  }
  if (sir && !g.conn && !g.e.zone) {
    AP.sirOff = Math.min(0.45, (AP.sirOff || 0) + 0.4 * dt);
  } else AP.sirOff = Math.max(0, (AP.sirOff || 0) - 0.4 * dt);
  off += AP.sirOff + offFromExitLane(g);
  if (MAP.info.city) {
    const lc = laneShift(g, P);
    off += lc;
    if (Math.abs(lc) > 0.3) ind = lc > 0 ? -1 : 1;
    else if (!AP.lc) ind = laneDrift(g, P, ind);
  }
  if (g.over) {
    ind = g.ind;
    exLook('mirror');
    if (g.over.st === 'back') exLook('shR');
    else if (g.lo < 0.3) exLook('shL');
  }
  off -= g.lo;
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
  P.ind = EX.pullOut?.side ?? ind;
}
const DRIFT = { step: 2, look: 3.5, inside: 1.7, sh: 1.6 };
const multiLane = (e, idx) => !!(e.lanes && e.lanes[idx] && e.lanes[idx].length > 1);
function laneAt(e, idx, x, z, prev) {
  const pr = e.poly.project(x, z);
  return laneIndex(e, idx, idx === 0 ? pr.d : -pr.d, prev);
}
function driftOn(e, idx, poly, s, d, ln, reach, fresh = false) {
  if (!multiLane(e, idx)) return null;
  for (; d <= reach && s <= poly.len; s += DRIFT.step, d += DRIFT.step) {
    const p = poly.at(s);
    const k = laneAt(e, idx, p.x, p.z, ln);
    if (ln == null || fresh) ln = k;
    else if (k !== ln) return { side: k > ln ? -1 : 1, d };
    fresh = false;
  }
  return null;
}
function driftAhead(g, P) {
  const inside = g.conn && g.conn.node.type !== 'pass';
  const reach = inside ? g.v * DRIFT.inside : g.v * DRIFT.look + 10;
  if (g.conn) {
    const c = g.conn;
    const poly = (g.aheadFor === c && g.ahead) || laneOf(g, c.out, c.outIdx);
    return driftOn(c.out, c.outIdx, poly, 0, g.poly.len - g.s, P.ln, reach, P.e !== c.out);
  }
  const ln = P.e === g.e && P.dir === g.idx ? P.ln : null;
  const here = driftOn(g.e, g.idx, g.poly, g.s, 0, ln, reach);
  const c = g.next;
  if (here || !c || c.node.type !== 'pass') return here;
  const poly = (g.yc && g.yc.in === c.out && (g.yc.appr || g.yc.lead)) || laneOf(g, c.out, c.outIdx);
  return driftOn(c.out, c.outIdx, poly, 0, g.poly.len - g.s + c.poly.len, P.ln, reach, true);
}
function laneDrift(g, P, ind) {
  const q = driftAhead(g, P);
  if (!q) return ind;
  if (ind && ind !== q.side && q.d > g.v * 2 + 6) return ind;
  exLook('mirror');
  if (q.d < g.v * DRIFT.sh + 4) exLook(q.side < 0 ? 'shL' : 'shR');
  return q.side;
}
function laneShift(g, P) {
  const was = AP.lastPoly;
  AP.lastPoly = g.poly;
  if (g.conn) {
    AP.lc = null;
    return 0;
  }
  if (was && was !== g.poly) {
    const jump = g.poly.project(P.x, P.z).d - AP.prevOff;
    if (Math.abs(jump) > 1) {
      const tl = g.e.tl && g.e.tl[g.idx];
      const rem = Math.max(12, g.poly.len - g.s - (tl ? tl.len + tl.taper : 0) - 4);
      const hold = Math.min(Math.max(g.v * 1.6, 6), rem * 0.35);
      AP.lc = { d: (AP.lc ? AP.lc.now : 0) + jump, s0: g.s, hold, move: Math.min(Math.max(g.v * 2.6, 12), rem - hold) };
      AP.prevOff += jump;
    }
  }
  const L = AP.lc;
  if (!L) return 0;
  const k = g.s - L.s0;
  L.now = L.d * (1 - smooth(clamp((k - L.hold) / L.move, 0, 1)));
  if (k > L.hold + L.move) AP.lc = null;
  else {
    exLook('mirror');
    if (k > L.hold * 0.5) exLook(L.d > 0 ? 'shL' : 'shR');
  }
  return L.now;
}
function joinAutobahn(g) {
  AP.mode = 'ab';
  const f = CW.local(g.x, g.z);
  AP.ab = CW.accel
    ? { s: f.s, d: f.d, v: g.v, ph: 'acc', td: CW.dAux, hold: 0 }
    : { s: f.s, d: f.d, v: g.v, ph: 'cruise', td: CW.laneE[0], hold: 0 };
}
const LANE_ENDS = { stops: 15, slowly: 80 };
const GAP_BEHIND = { rolling: 2.2, standing: 4.4, stands: 3 };
function apAb(dt, P) {
  const a = AP.ab;
  let ind = 0;
  let v0 = ms(118);
  const lead = (lz) => {
    let gap = 1e9;
    let lv = 0;
    for (const c of TR.ab)
      if (c.dir > 0 && Math.abs(c.d - lz) < 2.5 && c.s > a.s) {
        const g = c.s - a.s - (c.len + 4.3) / 2;
        if (g < gap) {
          gap = g;
          lv = c.v;
        }
      }
    return { gap, lv };
  };
  const free = (lz) => {
    const closing = a.v < GAP_BEHIND.stands ? GAP_BEHIND.standing : GAP_BEHIND.rolling;
    for (const c of TR.ab)
      if (c.dir > 0 && (Math.abs(c.d - lz) < 2.6 || CW.laneE[c.ln] === lz)) {
        const dx = c.s - a.s;
        const dv = Math.max(0, c.v - a.v);
        if (dx > -(8 + c.v * 0.8 + (dv * dv) / closing) && dx < Math.max(14, a.v * 1.3) + Math.max(0, a.v - c.v) * 3)
          return false;
      }
    return true;
  };
  if (a.ph === 'acc') {
    ind = -1;
    v0 = ms(112);
    if (a.s > CW.accel[0] + 30) {
      exLook('mirror');
      exLook('shL');
      if ((a.v > ms(74) || a.s > CW.accel[1] - LANE_ENDS.slowly) && free(CW.laneE[0])) {
        a.ph = 'cruise';
        a.td = CW.laneE[0];
        a.hold = 3.5;
      }
      let al = null;
      for (const c of TR.ab)
        if (
          c.dir > 0 &&
          Math.abs(c.d - CW.laneE[0]) < 2.6 &&
          c.s - a.s > -20 &&
          c.s - a.s < 30 &&
          (!al || Math.abs(c.s - a.s) < Math.abs(al.s - a.s))
        )
          al = c;
      if (al) {
        const need = (al.s - a.s + al.len / 2 + 2.2 + 16) / Math.max(0.1, a.v + 1 - al.v);
        const left = (CW.accel[1] - 30 - a.s) / Math.max(a.v, 1);
        v0 = need < left ? ms(115) : Math.max(ms(62), al.v - ms(24));
      } else if (a.s > CW.accel[1] - 120) v0 = ms(85);
      a.v = Math.min(a.v, Math.sqrt(8 * Math.max(0, CW.accel[1] - LANE_ENDS.stops - a.s)));
    }
    if (a.v < Math.min(v0, ms(100))) a.v += (CW.chain ? 2 : 0.9) * dt;
  } else if (a.ph === 'cruise') {
    if (a.hold > 0) {
      a.hold -= dt;
      ind = -1;
    }
    const skip = AP.miss.has(CW.name);
    if (a.s > CW.indicateExit && !skip) {
      ind = 1;
      exLook('mirror');
      if (a.s > CW.shoulderCheckExit) exLook('shR');
    }
    if (a.s >= CW.decel[0] + 8 && !skip) {
      a.ph = 'exit';
      a.td = CW.dAux;
    }
  } else {
    ind = 1;
    if (Math.abs(a.d - CW.dAux) < 1.2) v0 = Math.sqrt(ms(50) ** 2 + 4.2 * Math.max(0, CW.decel[1] - a.s));
  }
  if (a.ph !== 'exit') {
    let k0 = 0;
    CW.laneE.forEach((d, k) => {
      if (Math.abs(d - a.d) < Math.abs(CW.laneE[k0] - a.d)) k0 = k;
    });
    for (const c of TR.ab)
      if (
        c.dir > 0 &&
        CW.laneE.some((d, k) => k > k0 && Math.abs(c.d - d) < 1.2) &&
        c.s - a.s > -8 &&
        c.s - a.s < 30 + Math.max(0, a.v - c.v) * 4
      )
        v0 = Math.min(v0, c.s > a.s ? c.v : c.v + 1.5);
  }
  const L = lead(a.d);
  if (CW.chain && a.ph === 'cruise')
    for (const c of TR.ab)
      if (c.dir > 0 && c.d < a.d - 2 && c.s - a.s > -6 && c.s - a.s < 80 && c.v < a.v)
        v0 = Math.min(v0, Math.max(c.v + 1, ms(60)));
  const L2 = Math.abs(a.td - a.d) > 0.3 ? lead(a.td) : L;
  const gap = Math.min(L.gap, L2.gap);
  const lv = gap === L.gap ? L.lv : L2.lv;
  a.v = Math.max(0, a.v + clamp(idm(a.v, v0, gap, lv, 2.5, 2.1), -6, 2.2) * dt);
  a.s += a.v * dt;
  if (a.ph === 'cruise' && CW.drop && a.s > CW.drop[0] - 400 && AP.miss.has(CW.name) && a.td > CW.laneE[CW.dropN] + 1) {
    exLook('mirror');
    exLook('shL');
    a.lk = (a.lk || 0) + dt;
    if (a.lk > 1.5 && free(CW.laneE[CW.dropN])) {
      a.td = CW.laneE[CW.dropN];
      a.hold = 3.5;
    } else if (a.lk > 1.5) a.v = Math.max(ms(55), a.v - 3 * dt);
  }
  const vz = clamp((a.td - a.d) * 1.2, -1.1, 1.1);
  a.d += vz * dt;
  const h = CW.worldHeading(a.s, Math.atan2(vz, Math.max(a.v, 1)));
  const q = CW.world(a.s, a.d);
  P.x = q.x;
  P.z = q.z;
  P.yawRate = wrapPi(h - P.h) / dt;
  P.h = h;
  P.v = a.v;
  P.ind = ind;
  if (a.ph === 'exit') leaveAutobahn(a, P);
}
function turnOntoRamp() {
  const ramp = MAP.edges[MAP.role.exitRamp];
  return CW.chain && ramp.na.conns.find((c) => c.out === ramp && !c.bike && CW.chain.includes(c.in.id));
}
function offFromExitLane(g) {
  const L = AP.exitLane;
  return L && L.turn === g.conn ? L.d * (1 - smooth(clamp((g.s - L.s) / (g.poly.len - L.s), 0, 1))) : 0;
}
function leaveAutobahn(a, P) {
  const g = AP.g;
  const turn = turnOntoRamp();
  const { s, d } = turn ? turn.poly.project(P.x, P.z) : { s: a.s - CW.decel[1], d: 0 };
  if (turn ? s <= 0 : s < 0) return;
  g.dead = false;
  if (turn) {
    Object.assign(g, { e: turn.in, idx: turn.inIdx, conn: turn, next: null, poly: turn.poly, s });
    AP.exitLane = { turn, d, s };
    AP.prevOff = d;
  } else placeOnLane(g, MAP.edges.r2, 0, s);
  g.v = a.v;
  AP.mode = 'road';
}

const PARK_WAIT = { before: 7, during: 3, longest: 40 };
const PARK_TURN = { steer: CAR.maxSteer * 0.97, angle: 0.72, kerb: 1.15, early: 0.12, behind: 1.01 };
const PARK_RADIUS = CAR.L / Math.tan(PARK_TURN.steer);
const slantedWay = (G) =>
  Math.max(0, G.kerb - PARK_TURN.kerb - PARK_TURN.early - G.lat - 2 * PARK_RADIUS * (1 - Math.cos(PARK_TURN.angle))) /
  Math.tan(PARK_TURN.angle);
export const reversesFrom = (G) => G.gu1 + CAR.len / 2 - PARK_TURN.behind + slantedWay(G);

function apPark(dt, P) {
  const K = AP.pk;
  const G = parkPose();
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
    if (K.t > 2.2 && (K.t > PARK_WAIT.longest || !carComing(P, PARK_WAIT.before))) {
      K.ph = 'r1';
      K.t = 0;
    }
    AP.wheel = WHEEL_MAX * clamp(K.t / 0.8, 0, 1) * (K.t > 1.4 ? 1 : 0);
  } else if (K.ph !== 'done' && carComing(P, PARK_WAIT.during) && (K.held = (K.held || 0) + dt) < PARK_WAIT.longest) {
    exLook('shL');
  } else if (K.ph === 'r1' || K.ph === 'r2' || K.ph === 'r3') {
    const predLat = G.lat - CAR.cRear * Math.sin(G.dh) + PARK_RADIUS * (1 - Math.cos(G.dh)) + PARK_TURN.early;
    const latT = G.kerb - PARK_TURN.kerb;
    if (K.ph === 'r1') {
      d = PARK_TURN.steer;
      if (G.dh < -PARK_TURN.angle || predLat >= latT) {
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
      d = -PARK_TURN.steer;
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

const WAY_OUT = { room: 0.4, next: [0.4, 1, 1.6] };
const BOX_LANE = { ease: 14, back: 12, speed: 0.8 };
function besideLane(e, way) {
  const lane = e.lane[e.bay.side > 0 ? 0 : 1];
  const q = lane.at(lane.len / 2);
  return way.lat + e.hw - e.poly.project(q.x, q.z).dist;
}

function toBox(g, P) {
  AP.box ??= { way: boxWay(g.e), phase: 'look', t: 0, u: 0 };
  const { way } = AP.box;
  const start = way.at(0);
  const dist = (start.x - P.x) * Math.cos(start.h) + (start.z - P.z) * Math.sin(start.h);
  exLook('mirror');
  g.v = Math.min(g.v, Math.sqrt(2 * Math.max(0, dist)));
  if (dist < 0.05) {
    g.v = 0;
    AP.mode = 'box';
  }
  return besideLane(g.e, way) * smooth(clamp((BOX_LANE.ease - dist) / BOX_LANE.back, 0, 1));
}

function fromBox(g) {
  const { left, way } = AP.box;
  const k = clamp((g.s - left) / BOX_LANE.back, 0, 1);
  if (k === 1) AP.box = null;
  return besideLane(g.e, way) * (1 - smooth(k));
}

function inTheWay({ x, z, h }) {
  const { len, wid } = EX.P;
  return TR.veh.some((v) => {
    const c = Math.cos(h);
    const s = Math.sin(h);
    const dx = v.x - x;
    const dz = v.z - z;
    const along = Math.abs(Math.cos(v.h - h));
    const across = Math.abs(Math.sin(v.h - h));
    return (
      Math.abs(dx * c + dz * s) < (len + along * v.len + across * v.wid) / 2 + WAY_OUT.room &&
      Math.abs(dz * c - dx * s) < (wid + along * v.wid + across * v.len) / 2 + WAY_OUT.room
    );
  });
}
const swingBlocked = ({ way, u }, sign) => WAY_OUT.next.some((m) => inTheWay(way.at(clamp(u + sign * m, 0, way.len))));
const wayOutBlocked = (K) =>
  K.u > K.way.arc ? [0, K.way.arc / 2].some((u) => inTheWay(K.way.at(u))) : swingBlocked(K, -1);

function boxLook(K, backwards, next) {
  if (K.t > 0.4) exLook('mirror');
  if (K.t > 0.9) exLook('shR');
  if (K.t > 1.5) exLook('shL');
  const free = K.t > PARK_WAIT.longest || !carComing(EX.P, PARK_WAIT.before);
  if (K.t > 2.2 && free && !(next === 'out' && wayOutBlocked(K))) Object.assign(K, { phase: next, t: 0 });
  EX.P.gear = backwards ? 'R' : 'D';
}

function apBox(dt, P) {
  const K = AP.box;
  const { way } = K;
  K.t += dt;
  let v = 0;
  AP.rev = false;
  P.ind = K.phase === 'look' || K.phase === 'in' ? 1 : 0;
  if (K.phase === 'look') boxLook(K, way.backwards, 'in');
  else if (K.phase === 'stand') {
    P.gear = 'N';
    if (EX.task?.phase !== 'in' && K.t > 1) Object.assign(K, { phase: 'lookOut', t: 0 });
  } else if (K.phase === 'lookOut') boxLook(K, !way.backwards, 'out');
  else if (K.phase === 'out' ? wayOutBlocked(K) : K.phase === 'in' && swingBlocked(K, 1)) exLook('shL');
  else if (carComing(P, PARK_WAIT.during) && K.u < way.arc && (K.held = (K.held || 0) + dt) < PARK_WAIT.longest)
    exLook('shL');
  else {
    const into = K.phase === 'in';
    const sign = into ? way.sign : -way.sign;
    v = sign * BOX_LANE.speed * clamp(K.t / 0.8, 0.2, 1);
    K.u = clamp(K.u + (into ? 1 : -1) * Math.abs(v) * dt, 0, way.len);
    exLook('mirror');
    exLook(Math.floor(K.t) % 2 ? 'shR' : 'shL');
    AP.rev = sign < 0;
    if (into && K.u >= way.len) Object.assign(K, { phase: 'stand', t: 0, held: 0 });
  }
  const q = way.at(K.u);
  P.yawRate = wrapPi(q.h - P.h) / dt;
  Object.assign(P, { x: q.x, z: q.z, h: q.h, v: Math.abs(v) });
  AP.wheel = K.u < way.arc && K.u > 0 ? way.steer * CAR.ratio : 0;
  if (K.phase !== 'out' || K.u > 0) return;
  const g = AP.g;
  g.dead = false;
  const idx = g.e.bay.side > 0 ? 0 : 1;
  placeOnLane(g, g.e, idx, laneOf(g, g.e, idx).project(P.x, P.z).s);
  g.v = P.v;
  P.gear = 'D';
  K.left = g.s;
  AP.prevOff = besideLane(g.e, way);
  AP.mode = 'road';
  AP.rev = false;
  AP.wheel = null;
}
