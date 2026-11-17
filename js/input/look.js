// Where the driver is looking: keys, gamepad and head tracking turn the view; holding it on a mirror or over a
// shoulder long enough counts as a look for the examiner (returned by lookStep, see app/main.js step).
import { EX } from '../sim/examiner.js';
import { INPUT, down } from './controls.js';
import { P } from '../sim/player.js';
import { HT_CFG, htSnapView } from './headtrack.js';

// Directions (lookYaw, lookPitch) of the three mirrors from the driver's eye; left is positive yaw.
export const LOOK_AT = { mirror: [-0.72, 0.2], mirL: [0.7, -0.2], mirR: [-1.07, -0.13] };
export function lookStep(dt, ht) {
  let ty = 0, tp = 0, fast = 12;
  const htOn = !!(ht && ht.on && ht.face);
  // Snap-Look (headtrack.js): a running animated shoulder check overrides the head curve; its start counts at once
  const sv = htOn ? htSnapView(performance.now()) : null;
  const snapNow = htOn && ht.snapPending ? ht.snapPending : null; if (ht && ht.snapPending) ht.snapPending = null;
  if (htOn) { ty = sv ? sv.yaw : ht.yaw; tp = sv ? sv.pitch : ht.pitch; fast = sv ? 30 : 18; }
  if (ht && ht.on) { const u = sv ? sv.u * Math.sign(sv.yaw) : 0; ht.leanX = (ht.leanB || 0) + u * HT_CFG.lean; ht.leanF = (ht.leanFB || 0) + Math.abs(u) * HT_CFG.leanF; }
  if (P.padLook != null) ty = P.padLook;
  // A tap on a look key counts at once; the view stays there for a moment so the glance is visible
  const keyP = down('shL') ? 'shL' : down('shR') ? 'shR' : down('mirror') ? 'mirror' : INPUT.tap || null, pressed = keyP || snapNow; INPUT.tap = null;
  if (keyP) { P.lookKey = keyP; P.lookKeyT = 0.55; } else if (P.lookKeyT > 0) P.lookKeyT -= dt; else P.lookKey = null;
  const key = P.apLook || P.lookKey;
  if (key === 'shL') { ty = 1.45; tp = 0; fast = 10; } else if (key === 'shR') { ty = -1.9; tp = 0; fast = 10; }   // the same views as Snap-Look else if (key === 'mirror') { ty = LOOK_AT.mirror[0]; tp = LOOK_AT.mirror[1]; fast = 14; }
  P.lookYaw += (ty - P.lookYaw) * Math.min(1, dt * fast); P.lookPitch += (tp - P.lookPitch) * Math.min(1, dt * fast);
  const y = P.lookYaw, p = P.lookPitch;
  // Reported for as long as the driver keeps looking, once the glance has lasted long enough
  const out = []; if (pressed) out.push(pressed);
  // Only an actual turn of the view towards the target counts, never a mirror that is merely in sight.
  // P.lookAt: 'mirror' | 'mirrorL' | 'mirrorR' | 'shL' | 'shR' | null, set after the view has been held there
  // for 0.3 s (head tracking, gamepad) or at once on a key press (the key then swings the view there).
  // Each mirror has a generous elliptical cone (yaw x pitch, radians): interior 0.45 x 0.6, left 0.45 x 0.6,
  // right 0.4 x 0.6. d < 1 is inside; once inside, the look is kept until d > 1.3 so it cannot flicker.
  const dist = (m, ry, rp) => Math.hypot((y - m[0]) / ry, (p - m[1]) / rp);
  const D = P.lookD = { mirror: dist(LOOK_AT.mirror, 0.45, 0.6), mirrorL: dist(LOOK_AT.mirL, 0.45, 0.6), mirrorR: dist(LOOK_AT.mirR, 0.4, 0.6) };
  let tgt = null, best = 1;
  for (const k in D) { const lim = k === P.lookPrev ? 1.3 : 1; if (D[k] < lim && D[k] / lim < best) { best = D[k] / lim; tgt = k; } }
  if (y > 1.25 || (P.lookPrev === 'shL' && y > 1.1)) tgt = 'shL'; else if (y < -1.25 || (P.lookPrev === 'shR' && y < -1.1)) tgt = 'shR';
  else if (!tgt && htOn && ht.eyeZone) tgt = ht.eyeZone;   // eye glance at a mirror zone (mode 'snapEye')
  if (sv) tgt = sv.dir > 0 ? 'shL' : 'shR';                 // the whole animated shoulder check is one look
  P.lookTgt = tgt; P.lookHold = tgt && tgt === P.lookPrev ? (P.lookHold || 0) + dt : 0; P.lookPrev = tgt;
  P.lookAt = pressed || (tgt && (sv || P.lookHold >= (tgt[0] === 's' ? 0.15 : 0.2)) ? tgt : null);
  P.lookAtMirror = P.lookAt === 'mirror' ? 'I' : P.lookAt === 'mirrorR' ? 'R' : P.lookAt === 'mirrorL' ? 'L' : null;
  if (P.lookAt && P.lookAt !== pressed) out.push(P.lookAt[0] === 's' ? P.lookAt : 'mirror');
  // Event for the examiner's timing rules: each new look, with side, source and time
  // (one event per glance: the same look again within 1 s is the same glance)
  const tNow = performance.now();
  if (P.lookAt && P.lookAt !== P.lookEvPrev && !(P.lookAt === P.lookEvLast && tNow - P.lookEvT < 1000)) {
    const k = P.lookAt, src = keyP ? 'key' : snapNow ? 'snap' : P.apLook ? 'auto' : htOn && ht.eyeZone === k && !(D[k] < 1) ? 'eye' : htOn ? 'head' : 'pad';
    const ev = { kind: k[0] === 's' ? 'shoulder' : 'mirror', side: k === 'shL' || k === 'mirrorL' ? 'L' : k === 'shR' || k === 'mirrorR' ? 'R' : 'I', look: k, src, t: tNow, simT: EX ? EX.t : null };
    (P.lookLog || (P.lookLog = [])).push(ev); if (P.lookLog.length > 60) P.lookLog.shift();
    try { window.dispatchEvent(new CustomEvent('fahrsim:look', { detail: ev })); } catch (e) { /* no window (tests) */ }
  }
  if (P.lookAt) { P.lookEvLast = P.lookAt; P.lookEvT = tNow; }
  P.lookEvPrev = P.lookAt;
  return out;
}

