// Webcam head tracking with MediaPipe Face Landmarker. Turning the head turns the view,
// amplified so a comfortable head turn becomes a full shoulder check on screen; moving the head
// sideways or forwards moves the eye point (to look round the A-pillar or into a mirror).
// The video never leaves the computer: the model runs locally in the browser.
//
// HT.raw (yaw, pitch in radians; x, w as below) is the unfiltered head pose, HT.zero the pose that
// counts as "straight ahead" (set by calibration, the recentre key, and slowly by auto-recentring).
// x: sideways head position in metres-ish (positive = driver's left), w: closeness (bigger = nearer).
import { clamp } from '../core/util.js';
import { SIM } from '../core/state.js';
import { P } from '../sim/player.js';

export const HT_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
export const HT_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
export const HT = {
  on: false, face: false, yaw: 0, pitch: 0, leanX: 0, leanF: 0, raw: null, zero: null, status: 'off', last: 0, gain: 4, video: null, fl: null, stream: null,
  seen: 0, still: 0, src: '', f: null, auto: true, deadzone: 0.03, err: '', starting: false, box: null, rel: null, ext: 0, prov: false,
  jit: 0, snap: null, armed: true, trigT: 0, snapPending: null, snapN: 0, leanB: 0, leanFB: 0, gaze: null, eyeZone: null,
};
// Interaction modes (SIM.opt.htMode), one setting:
//  'snap'    Snap-Look (default): the start of a real head turn (about 20 deg, eyes stay on the screen) starts a complete,
//            animated shoulder check that returns by itself; smaller turns move the view along an amplified curve
//            for the mirrors; sideways / forward head movement moves the eye point (lean to peek).
//  'snapEye' as 'snap', and an eye glance towards a calibrated mirror zone (with a small head turn) also counts.
//  'direct'  the view follows the head continuously (personal knots from the calibration, see htMap).
// All tunable numbers are here (angles in rad, times in ms). Defaults follow docs/head-tracking-research.md.
export const HT_CFG = {
  mode: 'direct',
  dead: 0.045,       // dead zone around straight ahead (2.5 deg); grows with measured camera jitter (jitK x jitter)
  jitK: 1.5,
  exp: 1.5,          // amplified curve (Snap-Look): a power curve from the dead zone up to mirA, where the view reaches
  mirA: 0.24,        // the right door mirror (1.07 rad, left mirror 0.7 at about 11-12 deg); beyond, slowly towards
                     // the shoulder threshold (1.25) at the trigger. mirA and fast scale with the personal trigger.
  trig: 0.35,        // hold trigger: head yaw (20 deg) ...
  holdMs: 120,       // ... held this long
  trigMin: 0.12,     // personal trigger = trigFrac x comfortable turn from the setup, clamped to [trigMin, trig]
                     // (in the tracker's own units: MediaPipe reads a large turn as less than it is, so the share matters)
  trigFrac: 0.7,
  fastV: 1.4,        // fast trigger: peak outward yaw speed of the movement (80 deg/s) ...
  fast: 0.30,        // ... once it has reached this yaw (17 deg; a quick door-mirror glance reaches 15); never inside the mirror range (mirA + fastGap)
  fastGap: 0.02,
  pitchMin: -0.26,   // a turn while looking down (keyboard, speedometer) below -15 deg never triggers
  lostFrac: 0.3,     // face lost on the way out after this fraction of the trigger (and outward speed lostV) = a turn
                     // (the last frame before the loss can be up to one detection, 30 ms, short of where the face went)
  lostV: 0.5,
  rearm: 0.5,        // the next snap needs the head back inside this fraction of the trigger
  snapYaw: 1.4,      // the animated shoulder check: view yaw (80 deg left; right snapYawR: further round, past the
  snapYawR: 1.9,     // passenger seat, see the shoulder-check pose in main.js render), ease in, hold, ease back
  inMs: 190, holdViewMs: 700, outMs: 260,   // long enough to see what is in the blind spot
  lean: 0.06, leanF: 0.03, // the body leans a little into the shoulder check
  contMax: 1.08,     // Snap-Look: the continuous curve stops short of a shoulder check (only a snap gives one)
  eye: { head: 0.1, headI: 0.05, blink: 0.5, sep: 0.12, k: 0.35, hyst: 1.3 },
  cueTrain: true,    // training drives: soft sound + edge glow when a look counts (never in the exam)
};
export const htMode = () => (SIM.opt && SIM.opt.htMode) || HT_CFG.mode;

// One-Euro filter (Casiez et al. 2012): heavy smoothing while the head is still, little lag when it moves.
export function htEuro(minCut, beta, dCut) {
  let x = null, dx = 0, t = 0;
  const alpha = (cut, dt) => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
  return {
    reset() { x = null; dx = 0; },
    step(v, now) {
      if (x === null) { x = v; t = now; return v; }
      const dt = Math.max(1e-3, (now - t) / 1000); t = now;
      const d = (v - x) / dt; dx += (d - dx) * alpha(dCut, dt);
      x += (v - x) * alpha(minCut + beta * Math.abs(dx), dt); return x;
    },
    get v() { return x; },
  };
}
export function htFilters() { return { yaw: htEuro(1.2, 0.9, 1), pitch: htEuro(1.0, 0.7, 1), x: htEuro(0.8, 2.0, 1), w: htEuro(0.8, 2.0, 1) }; }

// Starts camera and model. On failure HT.err says why, so the screen can tell the user what to do:
// 'denied' (permission refused), 'nocam' (no camera found), 'busy' (camera in use by another program),
// 'unsupported' (browser or page cannot use a camera), 'model' (the recognition model did not load).
export async function htStart(video, onStatus) {
  const say = (s) => { HT.status = s; if (onStatus) onStatus(s); };
  if (HT.starting || HT.on) return;
  HT.starting = true; HT.err = ''; let stage = 'cam';
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { stage = 'unsupported'; throw new Error('Kein Kamerazugriff in diesem Browser'); }
    say('Kamera wird gestartet …');
    HT.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
    video.srcObject = HT.stream; await video.play(); HT.video = video;
    stage = 'model'; say('Erkennungsmodell wird geladen …');
    if (!HT.fl) {
      const vision = await import(HT_CDN + '/vision_bundle.mjs');
      const files = await vision.FilesetResolver.forVisionTasks(HT_CDN + '/wasm');
      const opts = (d) => ({ baseOptions: { modelAssetPath: HT_MODEL, delegate: d }, runningMode: 'VIDEO', numFaces: 1, outputFacialTransformationMatrixes: true, outputFaceBlendshapes: true });
      try { HT.fl = await vision.FaceLandmarker.createFromOptions(files, opts('GPU')); } catch (e) { HT.fl = await vision.FaceLandmarker.createFromOptions(files, opts('CPU')); }
    }
    HT.on = true; HT.zero = null; HT.f = htFilters(); HT.seen = performance.now(); HT.starting = false; say('aktiv');
  } catch (e) {
    const n = e && e.name;
    const err = stage === 'unsupported' ? 'unsupported' : stage === 'model' ? 'model' : n === 'NotAllowedError' || n === 'SecurityError' ? 'denied' : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'nocam' : n === 'NotReadableError' || n === 'AbortError' ? 'busy' : 'cam';
    htStop(); HT.err = err; HT.starting = false; say('Fehler: ' + (e && e.message ? e.message : e));
  }
}
export function htStop() {
  HT.on = false; HT.face = false; HT.box = null; HT.ext = 0; HT.dsh = null; HT.dLock = 0; HT.dHold = 0; HT.rel = null; HT.snap = null; HT.snapPending = null; HT.gaze = null; HT.eyeZone = null;
  if (HT.stream) { for (const t of HT.stream.getTracks()) t.stop(); HT.stream = null; }
  if (HT.video) HT.video.srcObject = null;
  HT.status = 'off';
}
// Recentre (hotkey): the current head pose becomes straight ahead
export function htCalibrate() {
  const f = HT.f, r = HT.raw;
  if (f && f.yaw.v !== null) HT.zero = { yaw: f.yaw.v, pitch: f.pitch.v, x: f.x.v, w: f.w.v };
  else if (r) HT.zero = Object.assign({}, r);
  HT.hist = []; HT.med = null;   // set on purpose: the history starts afresh from this pose
}

// Head pose from one detection result. Prefers the facial transformation matrix (a real 3-D rotation
// and position); falls back to the nose against the face outline.
export function htPose(res) {
  const lm = res && res.faceLandmarks && res.faceLandmarks[0];
  if (!lm) return null;
  const mx = res.facialTransformationMatrixes && res.facialTransformationMatrixes[0];
  const d = mx && (mx.data || mx);
  if (d && d.length === 16) {
    // Column-major 4x4 (translation in d[12..14], in cm); accept row-major too
    const cm = Math.abs(d[14]) > Math.abs(d[11]);
    const at = (r, c) => (cm ? d[c * 4 + r] : d[r * 4 + c]);
    const fx = at(0, 2), fy = at(1, 2), fz = at(2, 2), tx = at(0, 3), tz = at(2, 3);
    // The camera image is not mirrored: a turn to the driver's own left points the face to image right (+x)
    return { yaw: Math.atan2(fx, fz), pitch: Math.atan2(fy, Math.hypot(fx, fz)), x: tx / 100, w: 50 / Math.max(10, Math.abs(tz)), src: 'matrix' };
  }
  const nose = lm[1], a = lm[234], b = lm[454], top = lm[10], chin = lm[152];
  const midX = (a.x + b.x) / 2, halfW = Math.max(1e-3, Math.abs(b.x - a.x) / 2), midY = (top.y + chin.y) / 2, halfH = Math.max(1e-3, Math.abs(chin.y - top.y) / 2);
  const yaw = Math.asin(clamp((nose.x - midX) / halfW, -1, 1));
  // Sideways position from the eye corners, minus the part that comes from turning the head
  const ex = (lm[33].x + lm[263].x) / 2 - Math.sin(yaw) * halfW * 0.55;
  return { yaw, pitch: Math.asin(clamp((midY - nose.y) / halfH, -1, 1)), x: ex * 0.55, w: halfW * 4, src: 'landmarks' };
}

// Head pose (relative to straight ahead) to view direction. A comfortable head turn (measured in
// calibration) becomes a full shoulder check. Gentle near the centre so small movements while driving
// do not swing the view.
// SIM.opt.htCal: { l, r } = comfortable head turn (rad) to each side for a shoulder check (first calibration format),
// plus optional pts = { mirror, mirL, mirR, shL, shR } with y, p = the head yaw and pitch (relative to straight
// ahead) that this driver uses for each target. With pts, each of those poses lands exactly on its target.
// The setup measures only the two shoulder checks; the mirrors then sit at fixed fractions of that turn (HT_FRAC),
// spaced so that each mirror and the shoulder check have a wide zone of their own.
export const HT_FRAC = { mirror: 0.4, mirL: 0.45, mirR: 0.68, shL: 1, shR: 1 };
export const HT_TGT = { mirror: [-0.72, 0.2], mirL: [0.7, -0.2], mirR: [-1.07, -0.13], shL: [1.85, 0], shR: [-1.85, 0] };
export let htKc = null, htKcFor = null;
// Knots per side: [head yaw, view yaw, head pitch at that pose, view pitch], in rising order of head yaw
export function htKnots(cal) {
  if (htKcFor === cal) return htKc;
  htKcFor = cal; htKc = null;
  if (!cal || !cal.pts) return null;
  const side = (keys, amax) => {
    const out = [[0, 0, 0, 0]]; let prev = 0;
    for (const k of keys) {
      const t = HT_TGT[k], v = Math.abs(t[0]), p = cal.pts[k];
      let a = p && isFinite(p.y) ? Math.abs(p.y) : amax * HT_FRAC[k];
      a = Math.max(a, prev + 0.03, 0.07);
      out.push([a, v, p && isFinite(p.p) ? p.p : 0, t[1]]); prev = a;
    }
    return out;
  };
  htKc = { l: side(['mirL', 'shL'], cal.l || 0.42), r: side(['mirror', 'mirR', 'shR'], cal.r || 0.42) };
  return htKc;
}
export const HT_DIRL = [[12, 40], [16, 52], [20, 62], [26, 132]], HT_DIRR = [[14, 58], [17, 64], [20, 68], [26, 132]];
// Direct mode while driving: the side zone (mirrors, side roads) is continuous and stops at 62 deg view, short of the
// shoulder check (72 deg). The shoulder check is a state with hysteresis, not a point on the curve: it starts when the
// head is at least `enter` deg turned for `holdMs` (or `fast` deg at once), stays while the head is at least `exit` deg
// to that side, and ends when the head comes back. So jitter at the edge cannot flip the view between 62 and 132 deg.
// After a check, the other side only works again once the head has passed the centre (no jump to the wrong side).
// A face lost by the camera keeps a running check for `lostMs`; it starts one only from close to the threshold.
export const HT_DIR = { enter: 23, fast: 29, holdMs: 150, exit: 17, arm: 10, view: 132, maxMs: 8000, lostMs: 2500, lostEnter: 0.85,
  knL: [[12, 40], [16, 52], [21, 62]], knR: [[14, 58], [21, 62]] };
export function htDirCurve(aDeg, kn, dz) {
  if (aDeg <= dz) return 0;
  if (aDeg < kn[0][0]) return kn[0][1] * Math.pow((aDeg - dz) / (kn[0][0] - dz), 1.5);
  for (let i = 1; i < kn.length; i++) if (aDeg < kn[i][0]) { const A = kn[i - 1], B = kn[i], u = (aDeg - A[0]) / (B[0] - A[0]); return A[1] + (B[1] - A[1]) * u; }
  return kn[kn.length - 1][1];
}
// One detection in direct mode: ya, pa = head yaw / pitch relative to straight ahead (rad). Returns the view.
export function htDirect(ya, pa, dt, now) {
  const D = HT_DIR, g = (SIM.opt.htGain || 4) / 4, side = Math.sign(ya) || 1, aDeg = Math.abs(ya) * g * 57.3;
  const dz = Math.max(HT.deadzone, HT_CFG.jitK * HT.jit) * 57.3;
  HT.dCen = aDeg < D.arm ? (HT.dCen || 0) + 1 : 0; if (HT.dCen >= 2) HT.dLock = 0;
  let S = HT.dsh;
  if (S) {
    S.below = side === S.side && aDeg >= D.exit ? 0 : S.below + 1;
    if (S.below >= 2 || now - S.t0 > D.maxMs) { HT.dLock = S.side; HT.dsh = S = null; HT.dHold = 0; }
  }
  const free = !HT.dLock || HT.dLock === side, up = pa >= HT_CFG.pitchMin;
  if (!S) {
    HT.dHold = free && up && aDeg >= D.enter ? (HT.dHold || 0) + dt * 1000 : 0;
    if (free && up && (HT.dHold >= D.holdMs || aDeg >= D.fast)) HT.dsh = S = { side, t0: now, below: 0 };
  }
  const pitch = clamp(Math.sign(pa) * Math.max(0, Math.abs(pa) - 0.05) * 1.4, -0.5, 0.6);
  if (S) return { yaw: S.side * D.view / 57.3, pitch: 0 };
  if (!free) return { yaw: 0, pitch };
  return { yaw: side * htDirCurve(aDeg, ya > 0 ? D.knL : D.knR, dz) / 57.3, pitch };
}
export function htMap(ya, pa) {
  // HT.prov: the setup is measuring, so the standard curve applies
  const cal = null, g = HT.prov ? 1 : (SIM.opt.htGain || 4) / 4, K = htKnots(cal);
  if (K) {
    const k = ya > 0 ? K.l : K.r, a = Math.abs(ya) * g, dz = Math.min(Math.max(HT.deadzone, HT_CFG.jitK * HT.jit), k[1][0] * 0.6);
    let i = 1; while (i < k.length - 1 && a > k[i][0]) i++;
    const A = k[i - 1], B = k[i];
    const u = i === 1 ? Math.max(0, (a - dz) / (B[0] - dz)) : (a - A[0]) / (B[0] - A[0]);
    const uc = Math.min(1, u), uy = i === 1 ? Math.pow(u, 1.3) : Math.min(u, 2.5);
    const yaw = Math.sign(ya) * Math.min(2.3, A[1] + (B[1] - A[1]) * uy);
    const dp = pa - (A[2] + (B[2] - A[2]) * uc), pt = A[3] + (B[3] - A[3]) * uc;
    return { yaw, pitch: clamp(pt + Math.sign(dp) * Math.max(0, Math.abs(dp) - 0.05) * 1.4, -0.5, 0.6) };
  }
  // Continuous curve with a calm side zone: the mirrors come early, then a wide range of head turn only moves the view
  // a little (to look at a side road or a car without slipping into the shoulder check at 72 deg view), and only a
  // clear, larger turn swings the view over the shoulder. Knots: [head deg, view deg]; +yaw = driver's left.
  const kn = ya > 0 ? HT_DIRL : HT_DIRR, a = Math.abs(ya) * g * 57.3, dz = Math.max(HT.deadzone, HT_CFG.jitK * HT.jit) * 57.3;
  let yawD = kn[kn.length - 1][1];
  if (a <= dz) yawD = 0;
  else if (a < kn[0][0]) yawD = kn[0][1] * Math.pow((a - dz) / (kn[0][0] - dz), 1.5);
  else for (let i = 1; i < kn.length; i++) if (a < kn[i][0]) { const A = kn[i - 1], B = kn[i], u = (a - A[0]) / (B[0] - A[0]); yawD = A[1] + (B[1] - A[1]) * (i === kn.length - 1 ? u * u * (3 - 2 * u) : u); break; }
  const yaw = clamp(Math.sign(ya) * yawD / 57.3, -2.3, 2.3);
  const pitch = clamp(Math.sign(pa) * Math.max(0, Math.abs(pa) - 0.05) * 1.4, -0.5, 0.6);
  return { yaw, pitch };
}

// ----- Snap-Look -----
export function htDead() { return Math.max(HT_CFG.dead, HT_CFG.jitK * HT.jit); }
// Personal hold trigger for a side (+1 = driver's left): a share of the comfortable turn measured in the setup
export function htTrig(side) { return HT_CFG.trig; }   // fixed for everyone; the sensitivity slider scales the head yaw instead
// Amplified curve (head yaw a >= 0 -> view yaw), see HT_CFG.exp / mirA
export function htCurve(a, T) {
  const C = HT_CFG, dz = htDead(), am = Math.max(dz + 0.05, C.mirA * T / C.trig);
  if (a <= dz) return 0;
  if (a <= am) return 1.07 * Math.pow((a - dz) / (am - dz), C.exp);
  return 1.07 + (a - am) / Math.max(0.02, T - am) * 0.18;
}
// Fast trigger angle for trigger T: never inside the mirror range
export function htFast(T) { const C = HT_CFG; return Math.max(C.fast * T / C.trig, Math.max(htDead() + 0.05, C.mirA * T / C.trig) + C.fastGap); }
export function htSnapFire(dir, now) {
  HT.snap = { dir, t0: now, start: now }; HT.armed = false; HT.trigT = 0; HT.snapN++;
  HT.snapPending = dir > 0 ? 'shL' : 'shR';   // lookStep reports it to the examiner at once
}
// The animated shoulder check: { yaw, u } while it runs (u = 0..1 how far it is turned), else null
export function htSnapView(now) {
  const s = HT.snap; if (!s) return null;
  const C = HT_CFG, t = now - s.t0, e = (u) => u * u * (3 - 2 * u);
  let u;
  if (t < 0) u = 0; else if (t < C.inMs) u = e(t / C.inMs); else if (t < C.inMs + C.holdViewMs) u = 1;
  else if (t < C.inMs + C.holdViewMs + C.outMs) u = 1 - e((t - C.inMs - C.holdViewMs) / C.outMs);
  else { HT.snap = null; return null; }
  return { yaw: s.dir * (s.dir > 0 ? C.snapYaw : C.snapYawR) * u, pitch: 0, u, dir: s.dir };
}
// While the head stays turned to the side of the running shoulder check (or the camera lost the face there), the view
// stays in the check; it goes back once the head comes back. So a long look is never cut short, and a short flick
// still returns by itself. At most 4 s.
export function htSnapKeep(ya, now) {
  const s = HT.snap, C = HT_CFG; if (!s) return;
  const held = C.inMs + C.holdViewMs - 20;
  if (s.dir * ya >= C.rearm * htTrig(s.dir) && now - s.t0 > held && now - s.start < 4000) s.t0 = now - held;
}
// Snap-Look decision for one detection. a = |head yaw| (gain applied), side = its sign, vOut = outward yaw speed
export function htSnapStep(ya, pa, vy, dt, now) {
  const g = (SIM.opt.htGain || 4) / 4, side = Math.sign(ya) || 1, a = Math.abs(ya) * g, T = htTrig(side), vOut = side * vy * g;
  // peak outward speed of the current movement (reset when the head moves back or rests near the centre)
  HT.vPk = vOut < -0.2 || a < htDead() || side !== HT.vSide ? Math.max(0, vOut) : Math.max(HT.vPk || 0, vOut); HT.vSide = side;
  // Re-armed only when the head really comes back through the centre: the unfiltered reading near the centre for
  // two detections in a row (the smoothed one passes the centre even when the reading just jumps). Near profile the
  // face model can jump to the wrong side for a few frames; such a jump never passes the centre, so it can never
  // start a check to the other side. A real left-then-right look does pass it, so both checks count.
  const rawA = HT.raw && HT.zero ? Math.abs(HT.raw.yaw - HT.zero.yaw) * g : a;
  HT.cen = rawA < HT_CFG.rearm * T && a < 0.8 * T ? (HT.cen || 0) + 1 : 0;
  if (!HT.armed) { if (HT.cen >= 2) HT.armed = true; else { HT.trigT = 0; return; } }
  if (pa < HT_CFG.pitchMin) { HT.trigT = 0; return; }
  HT.trigT = a >= T ? HT.trigT + dt * 1000 : 0;
  // the smoothed yaw lags in a quick flick: for the fast trigger the unfiltered angle counts too
  const ar = HT.raw && HT.zero ? side * (HT.raw.yaw - HT.zero.yaw) * g : a;
  if (HT.trigT >= HT_CFG.holdMs || (Math.max(a, ar) >= htFast(T) && HT.vPk >= HT_CFG.fastV)) htSnapFire(side, now);
}
// View for Snap-Look mode outside a snap: the amplified curve, stopped short of a shoulder check
export function htSnapMap(ya, pa) {
  const g = (SIM.opt.htGain || 4) / 4, side = Math.sign(ya), a = Math.abs(ya) * g;
  // after a snap, until the head is back near the centre, the view rests straight ahead (no mirror on the way back)
  const yaw = HT.armed ? side * Math.min(HT_CFG.contMax, htCurve(a, htTrig(side || 1))) : 0;
  return { yaw, pitch: clamp(Math.sign(pa) * Math.max(0, Math.abs(pa) - 0.05) * 1.4, -0.5, 0.6) };
}

// ----- eye glance (mode 'snapEye') -----
// Gaze from the eyeLook* blendshapes: h = sideways, v = up. Signs do not matter: the setup records each mirror zone.
export function htGaze(res) {
  const b = res && res.faceBlendshapes && res.faceBlendshapes[0]; if (!b || !b.categories) return null;
  const c = {}; for (const q of b.categories) c[q.categoryName] = q.score;
  if (c.eyeLookOutLeft === undefined) return null;
  return { h: (c.eyeLookOutLeft + c.eyeLookInRight - c.eyeLookInLeft - c.eyeLookOutRight) / 2, v: (c.eyeLookUpLeft + c.eyeLookUpRight - c.eyeLookDownLeft - c.eyeLookDownRight) / 2, blink: Math.max(c.eyeBlinkLeft || 0, c.eyeBlinkRight || 0) };
}
// Checks a calibration (SIM.opt.htEye = { c, mirror, mirrorL, mirrorR } as [h, v]): every zone far enough from the
// centre, and left and right on opposite sides. Webcam gaze is noisy; a weak calibration switches eye mode off.
export function htEyeOk(E) {
  if (!E || !E.c) return false; const S = HT_CFG.eye.sep, d = (k) => (E[k] ? Math.hypot(E[k][0] - E.c[0], E[k][1] - E.c[1]) : 0);
  return d('mirror') >= S && d('mirrorL') >= S && d('mirrorR') >= S && Math.sign(E.mirrorL[0] - E.c[0]) !== Math.sign(E.mirrorR[0] - E.c[0]);
}
// Which mirror zone the eyes (plus a small head turn the same way) point at, with hysteresis; null if none
export function htEyeZone(ya) {
  const E = SIM.opt.htEye, G = HT.gaze, C = HT_CFG.eye;
  if (htMode() !== 'snapEye' || !htEyeOk(E) || !G || G.blink > C.blink) return null;
  let best = null, bd = 1;
  for (const k of ['mirror', 'mirrorL', 'mirrorR']) {
    const zx = E[k][0] - E.c[0], zy = E[k][1] - E.c[1], r = Math.max(C.sep * 0.6, Math.hypot(zx, zy) * 0.55);
    const d = Math.hypot(G.h - E.c[0] - zx, G.v - E.c[1] - zy) / r / (k === HT.eyeZone ? C.hyst : 1);
    const head = k === 'mirrorL' ? ya >= C.head : k === 'mirrorR' ? ya <= -C.head : ya <= -C.headI;
    if (head && d < bd) { bd = d; best = k; }
  }
  return best;
}

// Recorder for real-world tests: the last 3 minutes of raw head poses, kept in memory only. With ?debug the
// pause screen offers to save them as a file; tools/htreplay.js plays such a file back through this code.
export const HT_REC = { f: [], max: 6000 };
export function htRecPush(now, raw, res) {
  const r = HT_REC.f, g = htGaze(res), q = (v) => Math.round(v * 1e4) / 1e4;
  const z = HT.zero;   // straight ahead before this frame (lets the replay start where the page was)
  r.push(raw ? [Math.round(now), q(raw.yaw), q(raw.pitch), q(raw.x), q(raw.w), raw.src === 'matrix' ? 1 : 0, g ? q(g.h) : null, g ? q(g.v) : null, g ? q(g.blink) : null, z ? q(z.yaw) : null, z ? q(z.pitch) : null] : [Math.round(now)]);
  if (r.length > HT_REC.max) r.splice(0, r.length - HT_REC.max);
}
export function htRecSave() {
  const o = (SIM.opt) || {}, data = { v: 1, date: new Date().toISOString(), ua: navigator.userAgent, opt: { htGain: o.htGain, htMode: o.htMode }, cfg: HT_CFG, cols: ['t', 'yaw', 'pitch', 'x', 'w', 'matrix', 'gazeH', 'gazeV', 'blink', 'zeroYaw', 'zeroPitch'], frames: HT_REC.f, looks: (P.lookLog) || [] };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = 'fahrsim-kopfdaten-' + data.date.slice(0, 19).replace(/[:T]/g, '-') + '.json'; document.body.appendChild(a); a.click(); a.remove();
  return HT_REC.f.length;
}
// A face seen almost in profile sometimes gives wild poses for a few frames, even on the wrong side. A reading counts
// only if a real head could get there from the last good one: not faster than 1000 deg/s (plus up to 170 deg/s
// across a gap), and not to the other side of straight ahead without the frames in between (a real look from left
// to right passes the centre frame by frame). A new pose that stays put for 0.4 s is real (the chain was lost).
export function htPlausible(raw, now) {
  const A = HT.acc, z = HT.zero ? HT.zero.yaw : 0;
  if (!A) { HT.acc = { yaw: raw.yaw, t: now }; return true; }
  const gap = Math.max(0, (now - A.t) / 1000 - 0.034), jump = Math.abs(raw.yaw - A.yaw);
  const flip = (A.yaw - z) * (raw.yaw - z) < 0 && Math.abs(A.yaw - z) > 0.35 && Math.abs(raw.yaw - z) > 0.17;
  if (!(jump > 0.6 + 3 * gap || flip)) { HT.acc = { yaw: raw.yaw, t: now }; HT.wc = null; return true; }
  if (HT.wc && Math.abs(raw.yaw - HT.wc.yaw) < 0.12) { if (now - HT.wc.t > 400) { HT.acc = { yaw: raw.yaw, t: now }; HT.wc = null; return true; } }
  else HT.wc = { yaw: raw.yaw, t: now };
  return false;
}
export function htTick() {
  if (!HT.on || !HT.video || HT.video.readyState < 2) return;
  const now = performance.now(); if (now - HT.last < 30) return;
  const dt = HT.last ? Math.min(0.2, (now - HT.last) / 1000) : 0.03; HT.last = now;
  let res; try { res = HT.fl.detectForVideo(HT.video, now); } catch (e) { return; }
  let raw = htPose(res);
  htRecPush(now, raw, res);   // recorded unfiltered, so a replay meets the same frames
  if (raw && !htPlausible(raw, now)) raw = null, res = null;   // a wild frame counts as a short dropout
  if (!raw) {
    // A webcam loses the face when the head turns far to one side (it sees a profile), sooner on the side away
    // from the camera. A face that vanishes while turned outward is therefore the rest of that turn: the view
    // goes on to the shoulder check and stays there until the face is back (4 s at most).
    const r = HT.rel, lost = now - HT.seen;
    if (htMode() !== 'direct' && !HT.prov) {
      // Snap-Look: a face lost on the way out is the start of a shoulder check
      if (HT.armed && HT.face && r && lost < 450) {
        // the smoothed yaw lags in a quick turn: the last unfiltered value counts too
        const g = (SIM.opt.htGain || 4) / 4, side = Math.sign(r.ya) || 1, rr = HT.raw && HT.zero ? side * (HT.raw.yaw - HT.zero.yaw) : 0;
        const a = Math.max(side * r.ya, rr) * g;
        if (a >= HT_CFG.lostFrac * htTrig(side) && side * r.vy * g >= HT_CFG.lostV && r.pa >= HT_CFG.pitchMin) htSnapFire(side, now);
      }
      if (HT.snap) { if (r && lost < 4000) htSnapKeep(r.ya * (SIM.opt.htGain || 4) / 4, now); HT.face = true; return; }
      // still turned away (the camera sees a profile): not a lost face, the view simply rests straight ahead
      if (r && lost < 4000 && Math.abs(r.ya) * (SIM.opt.htGain || 4) / 4 >= HT_CFG.lostFrac * htTrig(Math.sign(r.ya) || 1)) { HT.face = true; HT.yaw *= 0.7; HT.pitch *= 0.7; return; }
    } else if (HT.prov) {
      if (!HT.ext && HT.face && r && lost < 450) {
        const cal = HT.prov ? null : SIM.opt.htCal, K = htKnots(cal), k = K ? (r.ya > 0 ? K.l : K.r) : null, sh = k ? k[k.length - 1][0] : Math.max(0.12, cal ? (r.ya > 0 ? cal.l : cal.r) : 0.42);
        const a = Math.abs(r.ya) * (SIM.opt.htGain || 4) / 4, out = Math.sign(r.ya) * r.vy;
        if (a > 0.45 * sh && (out > 0.15 || a > 0.65 * sh)) HT.ext = Math.sign(r.ya);
      }
    } else {
      // Direct mode: a face lost on the way out, close to the shoulder threshold, is the rest of that turn; a running
      // check is held while the face is gone (2.5 s at most). A face lost at a mirror glance does nothing.
      if (!HT.dsh && HT.face && r && lost < 450) {
        const side = Math.sign(r.ya) || 1, aDeg = Math.abs(r.ya) * (SIM.opt.htGain || 4) / 4 * 57.3;
        if ((!HT.dLock || HT.dLock === side) && aDeg >= HT_DIR.lostEnter * HT_DIR.enter && side * r.vy > 0.15 && r.pa >= HT_CFG.pitchMin) HT.dsh = { side, t0: now, below: 0 };
      }
      if (HT.dsh) {
        if (lost < HT_DIR.lostMs) { HT.yaw += (HT.dsh.side * HT_DIR.view / 57.3 - HT.yaw) * 0.4; HT.pitch *= 0.6; HT.face = true; return; }
        HT.dLock = HT.dsh.side; HT.dsh = null;
      }
    }
    if (HT.ext) {
      if (lost < 4000) { HT.yaw += (HT.ext * 1.85 - HT.yaw) * 0.4; HT.pitch *= 0.6; HT.face = true; return; }
      HT.ext = 0;
    }
    // Hold the last view through a short dropout (blink, hand in front of the face) instead of snapping
    if (now - HT.seen > 450) { HT.face = false; HT.box = null; HT.rel = null; HT.gaze = null; HT.eyeZone = null; HT.trigT = 0; if (HT.f) for (const k in HT.f) HT.f[k].reset(); }
    return;
  }
  if (!HT.f || HT.src !== raw.src) { HT.f = htFilters(); HT.src = raw.src; if (HT.zero && HT.zero.src && HT.zero.src !== raw.src) HT.zero = null; }
  HT.seen = now; HT.raw = raw; HT.ext = 0;
  { // Face outline in the camera image (0..1), for the preview
    const lm = res.faceLandmarks[0], a = lm[234], b = lm[454], t = lm[10], c = lm[152];
    if (a && b && t && c) { const x0 = Math.min(a.x, b.x, t.x, c.x), x1 = Math.max(a.x, b.x, t.x, c.x), y0 = Math.min(t.y, c.y), y1 = Math.max(t.y, c.y); HT.box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; }
  }
  const f = HT.f, s = { yaw: f.yaw.step(raw.yaw, now), pitch: f.pitch.step(raw.pitch, now), x: f.x.step(raw.x, now), w: f.w.step(raw.w, now) };
  { const gz = htGaze(res), o = HT.gaze, k = HT_CFG.eye.k; HT.gaze = gz ? (o ? { h: o.h + (gz.h - o.h) * k, v: o.v + (gz.v - o.v) * k, blink: gz.blink } : gz) : null; }
  if (!HT.zero) { HT.zero = Object.assign({ src: raw.src }, s); HT.hist = []; HT.med = null; }
  const z = HT.zero, ya = s.yaw - z.yaw, pa = s.pitch - z.pitch;
  // HT.rel: the head pose relative to straight ahead when the face was last seen; vy = yaw speed (rad/s)
  { const o = HT.rel, v = o ? (ya - o.ya) / dt : 0; HT.rel = { ya, pa, vy: o ? o.vy + (v - o.vy) * 0.5 : 0, t: now }; }
  // Auto-recentre: while the head rests near the centre, let "straight ahead" follow it slowly, so a
  // slouch or a shifted chair does not leave the view permanently turned
  // (with a personal calibration a mirror glance can be a small turn, so the centre zone is narrower)
  const K = htKnots(HT.prov ? null : SIM.opt.htCal), nz = K ? clamp(Math.min(K.l[1][0], K.r[1][0]) * 0.5, 0.035, 0.1) : 0.1;
  const near = Math.abs(ya) < nz && Math.abs(pa) < 0.1, quiet = Math.abs(ya - (HT.pya || 0)) < 0.01 && Math.abs(pa - (HT.ppa || 0)) < 0.01;
  HT.still = near && quiet ? HT.still + dt : 0; HT.stillAny = quiet ? (HT.stillAny || 0) + dt : 0; HT.pya = ya; HT.ppa = pa;
  // camera jitter (how far a detection jumps around the smoothed pose while the head is still): widens the dead zone
  if (Math.abs(HT.rel.vy) < 0.4) HT.jit += (Math.min(0.1, Math.abs(raw.yaw - s.yaw)) - HT.jit) * 0.03;
  if (HT.auto && HT.still > 1.2) { const k = Math.min(1, dt * 0.25); z.yaw += ya * k; z.pitch += pa * k; z.x += (s.x - z.x) * k * 0.5; z.w += (s.w - z.w) * k * 0.5; }
  // "Straight ahead" starts at the first detection, which may catch the head turned (looking at the keyboard, at
  // someone in the room). A driver looks ahead most of the time; mirror glances and shoulder checks are short. So the
  // pose the head holds most (the median of the still poses of the last 20 s) is straight ahead: when it is clearly
  // away from the current one, straight ahead moves there. A wrong start corrects itself after about 3 s; a long look
  // at crossing traffic is less than half the time and moves nothing. The recentre key starts afresh.
  if (HT.auto) {
    const H = HT.hist || (HT.hist = []);
    if (Math.abs(HT.rel.vy) < 0.35 && (!H.length || now - H[H.length - 1][0] > 100)) H.push([now, s.yaw, s.pitch]);
    while (H.length && now - H[0][0] > 20000) H.shift();
    if (H.length >= 25 && now - (HT.medT || 0) > 400) {
      HT.medT = now; const med = (k) => { const v = H.map((q) => q[k]).sort((p, q) => p - q); return v[v.length >> 1]; };
      HT.med = { yaw: med(1), pitch: med(2) };
    }
    const M = HT.med;
    if (M) { const dy = M.yaw - z.yaw, dp = M.pitch - z.pitch, k = Math.min(1, dt * (Math.abs(dy) > 0.2 ? 1.5 : 0.25)); if (Math.abs(dy) > 0.05) z.yaw += dy * k; if (Math.abs(dp) > 0.05) z.pitch += dp * k; }
  }
  const snapMode = htMode() !== 'direct' && !HT.prov;
  if (snapMode) { htSnapStep(ya, pa, HT.rel.vy, dt, now); htSnapKeep(Math.sign(ya) * Math.abs(ya) * (SIM.opt.htGain || 4) / 4, now); HT.eyeZone = htEyeZone(ya); } else { HT.snap = null; HT.eyeZone = null; }
  if (snapMode || HT.prov) { HT.dsh = null; HT.dLock = 0; }
  const m = snapMode ? htSnapMap(ya, pa) : HT.prov ? htMap(ya, pa) : htDirect(ya, pa, dt, now);
  // the filter already smooths; this only rounds off the step between 30 ms detections
  HT.yaw += (m.yaw - HT.yaw) * 0.6; HT.pitch += (m.pitch - HT.pitch) * 0.6;
  // lean to peek: sideways / forward head movement moves the eye point (lookStep adds the lean of a snap)
  HT.leanB += (clamp((s.x - z.x) * 0.9, -0.2, 0.2) - HT.leanB) * 0.5;
  HT.leanFB += (clamp((s.w / z.w - 1) * 0.9, -0.1, 0.25) - HT.leanFB) * 0.5;
  HT.leanX = HT.leanB; HT.leanF = HT.leanFB;
  HT.face = true;
}
