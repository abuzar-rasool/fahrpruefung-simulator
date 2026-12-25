import { EX } from '../sim/examiner.js';
import { INPUT, down } from './controls.js';
import { P } from '../sim/player.js';
import { HT_CFG, SHORT_LOOK, htMode, htSnapView, newLook, viewMayStay, viewWasAhead } from './headtrack.js';

const LOOK_AT = { mirror: [-0.72, 0.2], mirL: [0.7, -0.2], mirR: [-1.07, -0.13] };
const BACK_YAW = -2.9;
const BACK_HOLD = 0.5;
const NEARLY_AHEAD = 0.5;
function backStep(key, dt) {
  const pressed = key === 'shR';
  if (P.gear !== 'R' || key === 'shL') P.lookBack = false;
  else if (pressed && !P.lookBackKey) {
    P.lookBack = !P.lookBack;
    P.lookBackT = 0;
  } else if (pressed) P.lookBackT += dt;
  else if (P.lookBackKey && P.lookBackT > BACK_HOLD) P.lookBack = false;
  P.lookBackKey = pressed;
}
const isShoulder = (key) => key === 'shL' || key === 'shR';
function untilLookIsOver(key, dt) {
  if (key !== P.lookHeld || INPUT.tap === key) Object.assign(P, newLook());
  P.lookHeld = key;
  return !isShoulder(key) || viewMayStay(P, dt) ? key : null;
}
function noteSameLook(key, ht) {
  const look = ht?.on && ht.dsh ? ht.dsh : isShoulder(key) ? P : null;
  if (look) P.lookAgain = viewWasAhead(look);
  else if (!isShoulder(P.lookKey) && Math.abs(P.lookYaw) < NEARLY_AHEAD) P.lookAgain = false;
}
function stillLooking(ht) {
  if (ht?.on && ht.dStays) return ht.dStays.side > 0 ? 'shL' : 'shR';
  return isShoulder(P.lookHeld) && P.lookLasts <= SHORT_LOOK.longest ? P.lookHeld : null;
}
export function lookStep(dt, ht) {
  let ty = 0;
  let tp = 0;
  let fast = 12;
  const htOn = !!(ht && ht.on && ht.face);
  const sv = htOn ? htSnapView(performance.now()) : null;
  const snapNow = htOn && ht.snapPending ? ht.snapPending : null;
  if (ht && ht.snapPending) ht.snapPending = null;
  if (htOn) {
    ty = sv ? sv.yaw : ht.yaw;
    tp = sv ? sv.pitch : ht.pitch;
    fast = sv ? 30 : htMode() === 'direct' ? 24 : 18;
  }
  if (ht && ht.on) {
    const u = sv ? sv.u * Math.sign(sv.yaw) : 0;
    ht.leanX = (ht.leanB || 0) + u * HT_CFG.lean;
    ht.leanF = (ht.leanFB || 0) + Math.abs(u) * HT_CFG.leanF;
  }
  if (P.padLook != null && INPUT.lookKeys) ty = P.padLook;
  const held = !INPUT.lookKeys
    ? null
    : down('shL')
      ? 'shL'
      : down('shR')
        ? 'shR'
        : down('mirror')
          ? 'mirror'
          : INPUT.tap || null;
  const keyP = untilLookIsOver(held, dt);
  const pressed = keyP || snapNow;
  const began = keyP && (P.lookKey !== keyP || INPUT.tap === keyP);
  INPUT.tap = null;
  backStep(keyP, dt);
  P.lookKeyT = began ? (keyP === 'mirror' ? 0.76 : 0.24) : Math.max(0, (P.lookKeyT || 0) - dt);
  if (keyP) P.lookKey = keyP;
  else if (!P.lookKeyT || !INPUT.lookKeys) P.lookKey = null;
  const key = P.apLook || P.lookKey;
  const reversing = P.gear === 'R';
  if (key === 'shL') {
    ty = 1.45;
    tp = 0;
    fast = P.apLook ? 10 : 20;
  } else if (key === 'shR' && (P.apLook || !reversing)) {
    ty = -1.9;
    tp = 0;
    fast = P.apLook ? 10 : 20;
  } else if (P.apLook && LOOK_AT[P.apLook]) {
    [ty, tp] = LOOK_AT[P.apLook];
    fast = 9;
  }
  if (P.lookShort && isShoulder(key) && !P.apLook && !reversing) ty = Math.sign(ty) * SHORT_LOOK.yaw;
  if (reversing && (P.lookBack || ty < -1.25)) {
    ty = BACK_YAW;
    tp = 0;
  }
  if (!htOn && !P.apLook && P.padLook == null) {
    const change = (ty - P.lookYaw) * (1 - Math.exp(-dt * Math.max(fast, 16)));
    P.lookYaw += Math.max(-14.5 * dt, Math.min(14.5 * dt, change));
  } else P.lookYaw += (ty - P.lookYaw) * Math.min(1, dt * fast);
  P.lookPitch += (tp - P.lookPitch) * Math.min(1, dt * fast);
  noteSameLook(keyP, ht);
  const y = P.lookYaw;
  const p = P.lookPitch;
  const out = [];
  if (pressed) out.push(pressed);
  const dist = (m, ry, rp) => Math.hypot((y - m[0]) / ry, (p - m[1]) / rp);
  const D = (P.lookD = {
    mirror: dist(LOOK_AT.mirror, 0.45, 0.6),
    mirrorL: dist(LOOK_AT.mirL, 0.45, 0.6),
    mirrorR: dist(LOOK_AT.mirR, 0.4, 0.6),
  });
  let tgt = null;
  let best = 1;
  for (const k in D) {
    const lim = k === P.lookPrev ? 1.3 : 1;
    if (D[k] < lim && D[k] / lim < best) {
      best = D[k] / lim;
      tgt = k;
    }
  }
  const eyeCand =
    htOn && !sv && !ht.dsh && !ht.dOut && !keyP && !P.apLook && P.padLook == null ? ht.eyeCand || null : null;
  if (eyeCand && (!tgt || tgt === eyeCand || (tgt === 'mirror' && eyeCand === 'mirrorR'))) tgt = eyeCand;
  if (y > 1.25 || (P.lookPrev === 'shL' && y > 1.1)) tgt = 'shL';
  else if (y < -1.25 || (P.lookPrev === 'shR' && y < -1.1)) tgt = 'shR';
  if (sv) tgt = sv.dir > 0 ? 'shL' : 'shR';
  P.lookTgt = tgt;
  P.lookHold = tgt && tgt === P.lookPrev ? (P.lookHold || 0) + dt : 0;
  P.lookPrev = tgt;
  const need = tgt && tgt[0] === 's' ? 0.05 : tgt && tgt === eyeCand ? 0.12 : 0.2;
  P.lookAt = pressed || (tgt && (sv || P.lookHold >= need) ? tgt : null);
  P.lookAtMirror = P.lookAt === 'mirror' ? 'I' : P.lookAt === 'mirrorR' ? 'R' : P.lookAt === 'mirrorL' ? 'L' : null;
  if (P.lookAt && P.lookAt !== pressed) out.push(P.lookAt[0] === 's' ? P.lookAt : 'mirror');
  const still = stillLooking(ht);
  if (still && !out.includes(still)) out.push(still);
  const tNow = performance.now();
  const sameLook = P.lookAgain && isShoulder(P.lookAt);
  if (P.lookAt && P.lookAt !== P.lookEvPrev && !sameLook && !(P.lookAt === P.lookEvLast && tNow - P.lookEvT < 1000)) {
    const k = P.lookAt;
    const src = keyP ? 'key' : snapNow ? 'snap' : P.apLook ? 'auto' : htOn ? 'head' : 'pad';
    const ev = {
      kind: k[0] === 's' ? 'shoulder' : 'mirror',
      side: k === 'shL' || k === 'mirrorL' ? 'L' : k === 'shR' || k === 'mirrorR' ? 'R' : 'I',
      look: k,
      src,
      t: tNow,
      simT: EX ? EX.t : null,
    };
    (P.lookLog || (P.lookLog = [])).push(ev);
    if (P.lookLog.length > 60) P.lookLog.shift();
    try {
      window.dispatchEvent(new CustomEvent('fahrsim:look', { detail: ev }));
    } catch (e) {}
  }
  if (P.lookAt) {
    P.lookEvLast = P.lookAt;
    P.lookEvT = tNow;
  }
  P.lookEvPrev = P.lookAt;
  return out;
}
