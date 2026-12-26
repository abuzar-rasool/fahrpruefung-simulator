import { clamp } from '../core/util.js';
import { SIM } from '../core/state.js';
import { P } from '../sim/player.js';
import { busEmit } from '../core/events.js';

const HT_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const HT_MODEL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
export const HT = {
  on: false,
  face: false,
  yaw: 0,
  pitch: 0,
  leanX: 0,
  leanF: 0,
  raw: null,
  zero: null,
  status: 'off',
  last: 0,
  gain: 4,
  video: null,
  fl: null,
  stream: null,
  seen: 0,
  rest: true,
  asideS: 0,
  src: '',
  f: null,
  auto: true,
  deadzone: 0.038,
  err: '',
  starting: false,
  box: null,
  lm: null,
  rel: null,
  jit: 0,
  jitP: 0,
  jaw: 0,
  snap: null,
  armed: true,
  trigT: 0,
  snapPending: null,
  snapN: 0,
  leanB: 0,
  leanFB: 0,
  gaze: null,
  eyeCand: null,
  eyeHold: 0,
  eyeShift: { y: 0, p: 0 },
  dOut: null,
  dTimeout: false,
  dAhead: false,
  dLeast: 0,
  dStays: null,
};
export const HT_CFG = {
  mode: 'direct',
  dead: 0.045,
  jitK: 1.5,
  exp: 1.5,
  mirA: 0.24,
  trig: 0.35,
  holdMs: 120,
  fastV: 1.4,
  fast: 0.3,
  fastGap: 0.02,
  pitchMin: -0.26,
  lostFrac: 0.3,
  lostV: 0.5,
  rearm: 0.5,
  snapYaw: 1.4,
  snapYawR: 1.9,
  inMs: 190,
  holdViewMs: 700,
  outMs: 260,
  lean: 0.06,
  leanF: 0.03,
  contMax: 1.08,
  cueTrain: true,
};
export const htMode = () => (SIM.opt && SIM.opt.htMode) || HT_CFG.mode;

function htEuro(minCut, beta, dCut) {
  let x = null;
  let dx = 0;
  let t = 0;
  const alpha = (cut, dt) => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
  return {
    reset() {
      x = null;
      dx = 0;
    },
    step(v, now) {
      if (x === null) {
        x = v;
        t = now;
        return v;
      }
      const dt = Math.max(1e-3, (now - t) / 1000);
      t = now;
      const d = (v - x) / dt;
      dx += (d - dx) * alpha(dCut, dt);
      x += (v - x) * alpha(minCut + beta * Math.abs(dx), dt);
      return x;
    },
    get v() {
      return x;
    },
  };
}
export function htFilters() {
  return { yaw: htEuro(1.5, 2.2, 1.4), pitch: htEuro(1.2, 1.2, 1.2), x: htEuro(0.9, 2.0, 1), w: htEuro(0.9, 2.0, 1) };
}

let htGen = 0;
export async function htStart(video, onStatus) {
  const say = (s) => {
    HT.status = s;
    if (onStatus) onStatus(s);
  };
  if (HT.starting || HT.on) return;
  const gen = ++htGen;
  HT.starting = true;
  HT.err = '';
  let stage = 'cam';
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      stage = 'unsupported';
      throw new Error('Kein Kamerazugriff in diesem Browser');
    }
    say('Kamera wird gestartet …');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' },
      audio: false,
    });
    if (gen !== htGen) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }
    HT.stream = stream;
    video.srcObject = HT.stream;
    await video.play();
    if (gen !== htGen) {
      for (const t of stream.getTracks()) t.stop();
      if (HT.stream === stream) HT.stream = null;
      return;
    }
    HT.video = video;
    stage = 'model';
    say('Erkennungsmodell wird geladen …');
    if (!HT.fl) {
      const vision = await import(HT_CDN + '/vision_bundle.mjs');
      const files = await vision.FilesetResolver.forVisionTasks(HT_CDN + '/wasm');
      const opts = (d) => ({
        baseOptions: { modelAssetPath: HT_MODEL, delegate: d },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFacialTransformationMatrixes: true,
        outputFaceBlendshapes: true,
      });
      let fl;
      try {
        fl = await vision.FaceLandmarker.createFromOptions(files, opts('GPU'));
      } catch (e) {
        fl = await vision.FaceLandmarker.createFromOptions(files, opts('CPU'));
      }
      HT.fl = fl;
    }
    if (gen !== htGen) {
      for (const t of stream.getTracks()) t.stop();
      if (HT.stream === stream) HT.stream = null;
      return;
    }
    HT.on = true;
    HT.zero = null;
    HT.f = htFilters();
    HT.lastVidT = -1;
    HT.seen = performance.now();
    HT.starting = false;
    say('aktiv');
    busEmit('htStart', 'granted');
  } catch (e) {
    if (gen !== htGen) return;
    const n = e && e.name;
    const err =
      stage === 'unsupported'
        ? 'unsupported'
        : stage === 'model'
          ? 'model'
          : n === 'NotAllowedError' || n === 'SecurityError'
            ? 'denied'
            : n === 'NotFoundError' || n === 'OverconstrainedError'
              ? 'nocam'
              : n === 'NotReadableError' || n === 'AbortError'
                ? 'busy'
                : 'cam';
    htStop();
    HT.err = err;
    HT.starting = false;
    busEmit('htStart', err === 'denied' ? 'denied' : 'error');
    say('Fehler: ' + (e && e.message ? e.message : e));
  }
}
export function htStop() {
  htGen++;
  HT.starting = false;
  HT.on = false;
  HT.face = false;
  HT.box = null;
  HT.lm = null;
  HT.dsh = null;
  HT.dOut = null;
  HT.dLock = 0;
  HT.dTimeout = false;
  HT.dAhead = false;
  HT.dStays = null;
  HT.dHold = 0;
  HT.dCen = 0;
  HT.rel = null;
  HT.gaze = null;
  HT.eyeCand = null;
  HT.eyeHold = 0;
  HT.eyeShift = { y: 0, p: 0 };
  HT.jaw = 0;
  HT.jit = 0;
  HT.jitP = 0;
  HT.leanB = 0;
  HT.leanFB = 0;
  HT.leanX = 0;
  HT.leanF = 0;
  HT.snap = null;
  HT.snapPending = null;
  HT.lastVidT = -1;
  if (HT.stream) {
    for (const t of HT.stream.getTracks()) t.stop();
    HT.stream = null;
  }
  if (HT.video) HT.video.srcObject = null;
  HT.status = 'off';
}
export function htCalibrate() {
  const f = HT.f;
  const r = HT.raw;
  if (f && f.yaw.v !== null) HT.zero = { src: HT.src, yaw: f.yaw.v, pitch: f.pitch.v, x: f.x.v, w: f.w.v };
  else if (r) HT.zero = Object.assign({ src: HT.src }, r);
  HT.rest = true;
  HT.dsh = null;
  HT.dOut = null;
  HT.dLock = 0;
  HT.dTimeout = false;
  HT.dAhead = false;
  HT.dStays = null;
  HT.dHold = 0;
  HT.dCen = 0;
  HT.gaze = null;
  HT.eyeCand = null;
  HT.eyeHold = 0;
  HT.eyeShift = { y: 0, p: 0 };
  HT.jaw = 0;
  HT.jit = 0;
  HT.jitP = 0;
  HT.leanB = 0;
  HT.leanFB = 0;
  HT.leanX = 0;
  HT.leanF = 0;
  HT.acc = null;
  HT.wc = null;
}

function htPose(res) {
  const lm = res && res.faceLandmarks && res.faceLandmarks[0];
  if (!lm) return null;
  const mx = res.facialTransformationMatrixes && res.facialTransformationMatrixes[0];
  const d = mx && (mx.data || mx);
  if (d && d.length === 16) {
    const cm = Math.abs(d[14]) > Math.abs(d[11]);
    const at = (r, c) => (cm ? d[c * 4 + r] : d[r * 4 + c]);
    const fx = at(0, 2);
    const fy = at(1, 2);
    const fz = at(2, 2);
    const tx = at(0, 3);
    const tz = at(2, 3);
    return {
      yaw: Math.atan2(fx, fz),
      pitch: Math.atan2(fy, Math.hypot(fx, fz)),
      x: tx / 100,
      w: 50 / Math.max(10, Math.abs(tz)),
      src: 'matrix',
    };
  }
  const nose = lm[1];
  const a = lm[234];
  const b = lm[454];
  const top = lm[10];
  const bridge = lm[168] || { x: (lm[33].x + lm[263].x) / 2, y: (lm[33].y + lm[263].y) / 2 };
  const midX = (a.x + b.x) / 2;
  const halfW = Math.max(1e-3, Math.abs(b.x - a.x) / 2);
  const eyeY = (lm[33].y + lm[263].y) / 2;
  const upperH = Math.max(1e-3, Math.abs(eyeY - top.y));
  const yaw = Math.asin(clamp((nose.x - midX) / halfW, -1, 1));
  const ex = (lm[33].x + lm[263].x) / 2 - Math.sin(yaw) * halfW * 0.55;
  return {
    yaw,
    pitch: Math.asin(clamp((bridge.y - nose.y) / (upperH * 1.45) + 0.35, -1, 1)),
    x: ex * 0.55,
    w: halfW * 4,
    src: 'landmarks',
  };
}

export const HT_TGT = {
  mirror: [-0.72, 0.2],
  mirL: [0.7, -0.2],
  mirR: [-1.07, -0.13],
  shL: [1.85, 0],
  shR: [-1.85, 0],
};
export const SHORT_LOOK = {
  yaw: (105 * Math.PI) / 180,
  seconds: 0.56,
  slowest: 7 / 3.6,
  drivesOff: 9 / 3.6,
  onwards: 4,
  longest: 8,
};
const drivingForwards = () => P.gear !== 'R' && P.sv > SHORT_LOOK.slowest;
const rollsSlowly = () => P.gear !== 'R' && P.sv < SHORT_LOOK.slowest;
export const newLook = () => ({ lookShort: drivingForwards(), lookShown: 0, lookLasts: 0, lookSlow: false });
export function viewMayStay(look, dt) {
  if (rollsSlowly()) {
    look.lookSlow = true;
    look.lookShown = 0;
  } else if (drivingForwards()) {
    look.lookLasts += dt;
    if (!look.lookSlow || P.sv > SHORT_LOOK.drivesOff) look.lookShown += dt;
  }
  if (look.lookShown > SHORT_LOOK.seconds) look.lookSlow = false;
  return look.lookShown <= SHORT_LOOK.seconds && look.lookLasts <= SHORT_LOOK.longest;
}
export const viewWasAhead = (look) => look.lookLasts > SHORT_LOOK.seconds;
const HT_DIR = {
  enter: 23.5,
  fast: 27,
  holdMs: 80,
  exit: 17,
  again: 21,
  calmS: 0.15,
  turnsBack: 0.2,
  arm: 10,
  view: 120,
  viewL: 120,
  viewR: 126,
  inMs: 115,
  outMs: 185,
  lostMs: 2400,
  lostEnter: 0.72,
  knL: [
    [12, 40],
    [16, 52],
    [21, 61],
  ],
  knR: [
    [11, 41],
    [16, 56],
    [21, 61],
  ],
};
function eyeCandidate(baseYaw) {
  const g = HT.gaze;
  if (!g) return null;
  if (baseYaw <= -0.15 && baseYaw >= -0.74 && g.h < -0.28 && g.v > 0.28) return 'mirror';
  if (baseYaw >= 0.32 && g.h > 0.3 && g.v < 0.14) return 'mirrorL';
  if (baseYaw <= -0.72 && g.h < -0.3 && g.v < 0.14) return 'mirrorR';
  return null;
}
function eyeAssist(ya, baseYaw, dt) {
  const g = HT.gaze;
  if (!g) {
    HT.eyeHold = 0;
    return { dy: 0, dp: 0 };
  }
  const inner = g.v > 0.28 && g.h < -0.16 && ya <= 0.1;
  const side = !inner && Math.abs(g.h) > 0.3 && g.v < 0.14;
  if (!inner && !side) {
    HT.eyeHold = 0;
    return { dy: 0, dp: 0 };
  }
  HT.eyeHold = (HT.eyeHold || 0) + dt;
  if (HT.eyeHold < 0.11) return { dy: 0, dp: 0 };
  if (inner) {
    const k = clamp((g.v - 0.28) / 0.42, 0, 1) * clamp((-g.h - 0.16) / 0.38, 0.35, 1);
    const dy = clamp(-0.14 * k, -0.14, 0);
    const dp = clamp(0.11 * k, 0, 0.11);
    return { dy: baseYaw < -0.68 ? dy * 0.3 : dy, dp };
  }
  const s = Math.sign(g.h);
  const k = clamp((Math.abs(g.h) - 0.3) / 0.4, 0, 1);
  return { dy: clamp(s * 0.12 * k, -0.12, 0.12), dp: -0.035 * k };
}
function htDirCurve(aDeg, kn, dz) {
  if (aDeg <= dz) return 0;
  if (aDeg < kn[0][0]) return kn[0][1] * Math.pow((aDeg - dz) / (kn[0][0] - dz), 1.5);
  for (let i = 1; i < kn.length; i++)
    if (aDeg < kn[i][0]) {
      const A = kn[i - 1];
      const B = kn[i];
      const u = (aDeg - A[0]) / (B[0] - A[0]);
      return A[1] + (B[1] - A[1]) * u;
    }
  return kn[kn.length - 1][1];
}
const HT_REST = {
  leave: 8,
  back: 4.5,
  aheadS: 0.2,
  near: 2.2,
  asideS: 8,
  recentreS: 5,
  glide: 15,
  keepUp: 8,
  leanX: 0.05,
  leanF: 0.09,
};
function htResting(ya, pa) {
  const g = (SIM.opt.htGain || 4) / 4;
  const turn = Math.hypot(ya * g, pa);
  const outward = turn ? (ya * g * HT.rel.vy * g + pa * HT.rel.vp) / turn : 0;
  const soon = (turn + HT_REST.aheadS * Math.max(0, outward)) * 57.3;
  return soon < (HT.rest ? HT_REST.leave : HT_REST.back);
}
function htRecentre(s, dt) {
  const z = HT.zero;
  const near = Math.hypot(s.yaw - z.yaw, s.pitch - z.pitch) * 57.3 < HT_REST.near;
  HT.asideS = HT.rest && !near ? HT.asideS + dt : 0;
  if (!HT.auto || !HT.rest || !(near || HT.asideS > HT_REST.asideS)) return;
  const k = dt / HT_REST.recentreS;
  z.yaw += (s.yaw - z.yaw) * k;
  z.pitch += (s.pitch - z.pitch) * k;
  z.x += (s.x - z.x) * k * 0.5;
  z.w += (s.w - z.w) * k * 0.5;
}
const htLean = (v, dead) => Math.sign(v) * Math.max(0, Math.abs(v) - dead);
const lookTarget = (S) =>
  S.lookShort ? S.side * SHORT_LOOK.yaw : (S.side * (S.side > 0 ? HT_DIR.viewL : HT_DIR.viewR)) / 57.3;
function lookBegins(side, now) {
  HT.dOut = null;
  HT.dAhead = false;
  HT.dStays = null;
  HT.dsh = { side, since: now, t0: now, below: 0, calm: 0, from: HT.yaw || 0, ...newLook() };
}
function viewGoesAhead(S, now) {
  HT.dOut = { from: HT.yaw || 0, t0: now, ms: HT_DIR.outMs };
  HT.dLock = S.side;
  HT.dTimeout = true;
  HT.dAhead = true;
  HT.dLeast = Infinity;
  HT.dStays = S;
  S.calm = 0;
  HT.dsh = null;
  HT.dHold = 0;
}
const headTurnsBack = (S) => !!HT.rel && (S.side * HT.rel.vy * (SIM.opt.htGain || 4)) / 4 < -HT_DIR.turnsBack;
function headStays(side, aDeg, dt, now) {
  const S = HT.dStays;
  if (!S || HT.dsh) return;
  S.below = side === S.side && aDeg >= HT_DIR.exit ? 0 : S.below + 1;
  S.calm = side === S.side && aDeg >= HT_DIR.again && !headTurnsBack(S) ? S.calm + dt : 0;
  if (S.below >= 2 || now - S.since > SHORT_LOOK.longest * 1000) HT.dStays = null;
  else if (S.calm >= HT_DIR.calmS && rollsSlowly()) viewComesAgain(S, now);
}
function viewComesAgain(S, now) {
  S.from = HT.yaw || 0;
  S.t0 = now;
  HT.dsh = S;
  HT.dOut = null;
  HT.dAhead = false;
}
function viewStaysAhead(aDeg) {
  if (!HT.dAhead) return false;
  HT.dLeast = Math.min(HT.dLeast, aDeg);
  const looksAgain = !HT.dTimeout && aDeg > HT.dLeast + SHORT_LOOK.onwards;
  if (HT.rest || looksAgain) HT.dAhead = false;
  return HT.dAhead;
}
function comingBack(now) {
  const out = HT.dOut;
  if (!out) return 0;
  const u = clamp((now - out.t0) / out.ms, 0, 1);
  if (u >= 1) HT.dOut = null;
  return out.from * (1 - u * u * (3 - 2 * u));
}
function htDirect(ya, pa, dt, now) {
  const D = HT_DIR;
  const g = (SIM.opt.htGain || 4) / 4;
  const side = Math.sign(ya) || 1;
  const aDeg = Math.abs(ya) * g * 57.3;
  const dz = Math.min(6, Math.max(HT.deadzone, HT_CFG.jitK * HT.jit) * 57.3 * g);
  HT.dCen = aDeg < D.arm ? (HT.dCen || 0) + 1 : 0;
  if (HT.dCen >= 2) {
    HT.dLock = 0;
    HT.dTimeout = false;
  }
  headStays(side, aDeg, dt, now);
  let S = HT.dsh;
  if (S) {
    const over = !viewMayStay(S, dt) || now - S.since > SHORT_LOOK.longest * 1000;
    S.below = side === S.side && aDeg >= D.exit ? 0 : S.below + 1;
    if (S.below >= 2 || over) {
      viewGoesAhead(S, now);
      if (!over) Object.assign(HT, { dTimeout: false, dAhead: false, dStays: null });
      S = null;
    }
  }
  const free = !HT.dTimeout && (!HT.dLock || HT.dLock === side);
  const up = pa >= HT_CFG.pitchMin;
  if (!S) {
    HT.dHold = free && up && aDeg >= D.enter ? (HT.dHold || 0) + dt * 1000 : 0;
    if (free && up && (HT.dHold >= D.holdMs || aDeg >= D.fast)) {
      lookBegins(side, now);
      S = HT.dsh;
    }
  }
  const jawPad = clamp(((HT.jaw || 0) - 0.12) * 0.08, 0, 0.02) * clamp((0.15 - Math.abs(pa)) / 0.06, 0, 1);
  const dzP = Math.max(0.06, 1.8 * (HT.jitP || 0)) + jawPad;
  const rawPitch = clamp(Math.sign(pa) * Math.max(0, Math.abs(pa) - dzP) * 1.5, -0.5, 0.6);
  const es = HT.eyeShift || (HT.eyeShift = { y: 0, p: 0 });
  const eyeK = 1 - Math.exp(-dt / 0.09);
  if (S) {
    HT.eyeCand = null;
    es.y += (0 - es.y) * eyeK;
    es.p += (0 - es.p) * eyeK;
    const target = lookTarget(S);
    const u = clamp((now - S.t0) / D.inMs, 0, 1);
    const ease = u * u * (3 - 2 * u);
    return { yaw: S.from + (target - S.from) * ease, pitch: 0 };
  }
  const ahead = viewStaysAhead(aDeg);
  if (!free || ahead) {
    HT.eyeCand = null;
    es.y += (0 - es.y) * eyeK;
    es.p += (0 - es.p) * eyeK;
    return { yaw: comingBack(now), pitch: rawPitch };
  }
  const baseYaw = (side * htDirCurve(aDeg, ya > 0 ? D.knL : D.knR, dz)) / 57.3;
  const cand = HT.dOut ? null : eyeCandidate(baseYaw);
  HT.eyeCand = cand;
  if (cand) HT.rest = false;
  const assist = HT.dOut || HT.rest ? { dy: 0, dp: 0 } : eyeAssist(ya, baseYaw, dt);
  const kYaw = 1 - Math.exp(-dt / (Math.abs(assist.dy) > Math.abs(es.y) ? 0.12 : 0.17));
  const kPitch = 1 - Math.exp(-dt / (Math.abs(assist.dp) > Math.abs(es.p) ? 0.12 : 0.17));
  es.y += (assist.dy - es.y) * kYaw;
  es.p += (assist.dp - es.p) * kPitch;
  const outYaw = HT.rest ? 0 : clamp(baseYaw + es.y, -1.09, 1.09);
  const outPitch = HT.rest ? 0 : clamp(rawPitch + es.p, -0.5, 0.6);
  const out = HT.dOut;
  if (out) {
    const u = clamp((now - out.t0) / out.ms, 0, 1);
    const ease = u * u * (3 - 2 * u);
    if (u >= 1) HT.dOut = null;
    return { yaw: out.from + (outYaw - out.from) * ease, pitch: outPitch };
  }
  if (!HT.face) return { yaw: outYaw, pitch: outPitch };
  const most = dt * (HT_REST.glide / 57.3 + HT_REST.keepUp * Math.hypot(HT.rel.vy * g, HT.rel.vp));
  return {
    yaw: HT.yaw + clamp(outYaw - HT.yaw, -most, most),
    pitch: HT.pitch + clamp(outPitch - HT.pitch, -most, most),
  };
}

function htDead() {
  return Math.max(HT_CFG.dead, HT_CFG.jitK * HT.jit);
}
function htTrig(side) {
  return HT_CFG.trig;
}
function htCurve(a, T) {
  const C = HT_CFG;
  const dz = htDead();
  const am = Math.max(dz + 0.05, (C.mirA * T) / C.trig);
  if (a <= dz) return 0;
  if (a <= am) return 1.07 * Math.pow((a - dz) / (am - dz), C.exp);
  return 1.07 + ((a - am) / Math.max(0.02, T - am)) * 0.18;
}
function htFast(T) {
  const C = HT_CFG;
  return Math.max((C.fast * T) / C.trig, Math.max(htDead() + 0.05, (C.mirA * T) / C.trig) + C.fastGap);
}
function htSnapFire(dir, now) {
  HT.snap = { dir, t0: now, start: now };
  HT.armed = false;
  HT.trigT = 0;
  HT.snapN++;
  HT.snapPending = dir > 0 ? 'shL' : 'shR';
}
export function htSnapView(now) {
  const s = HT.snap;
  if (!s) return null;
  const C = HT_CFG;
  const t = now - s.t0;
  const e = (u) => u * u * (3 - 2 * u);
  let u;
  if (t < 0) u = 0;
  else if (t < C.inMs) u = e(t / C.inMs);
  else if (t < C.inMs + C.holdViewMs) u = 1;
  else if (t < C.inMs + C.holdViewMs + C.outMs) u = 1 - e((t - C.inMs - C.holdViewMs) / C.outMs);
  else {
    HT.snap = null;
    return null;
  }
  return { yaw: s.dir * (s.dir > 0 ? C.snapYaw : C.snapYawR) * u, pitch: 0, u, dir: s.dir };
}
function htSnapKeep(ya, now) {
  const s = HT.snap;
  const C = HT_CFG;
  if (!s) return;
  const held = C.inMs + C.holdViewMs - 20;
  if (s.dir * ya >= C.rearm * htTrig(s.dir) && now - s.t0 > held && now - s.start < 4000) s.t0 = now - held;
}
function htSnapStep(ya, pa, vy, dt, now) {
  const g = (SIM.opt.htGain || 4) / 4;
  const side = Math.sign(ya) || 1;
  const a = Math.abs(ya) * g;
  const T = htTrig(side);
  const vOut = side * vy * g;
  HT.vPk = vOut < -0.2 || a < htDead() || side !== HT.vSide ? Math.max(0, vOut) : Math.max(HT.vPk || 0, vOut);
  HT.vSide = side;
  const rawA = HT.raw && HT.zero ? Math.abs(HT.raw.yaw - HT.zero.yaw) * g : a;
  HT.cen = rawA < HT_CFG.rearm * T && a < 0.8 * T ? (HT.cen || 0) + 1 : 0;
  if (!HT.armed) {
    if (HT.cen >= 2) HT.armed = true;
    else {
      HT.trigT = 0;
      return;
    }
  }
  if (pa < HT_CFG.pitchMin) {
    HT.trigT = 0;
    return;
  }
  HT.trigT = a >= T ? HT.trigT + dt * 1000 : 0;
  const ar = HT.raw && HT.zero ? side * (HT.raw.yaw - HT.zero.yaw) * g : a;
  if (HT.trigT >= HT_CFG.holdMs || (Math.max(a, ar) >= htFast(T) && HT.vPk >= HT_CFG.fastV)) htSnapFire(side, now);
}
function htSnapMap(ya, pa) {
  const g = (SIM.opt.htGain || 4) / 4;
  const side = Math.sign(ya);
  const a = Math.abs(ya) * g;
  const yaw = HT.armed ? side * Math.min(HT_CFG.contMax, htCurve(a, htTrig(side || 1))) : 0;
  return { yaw, pitch: clamp(Math.sign(pa) * Math.max(0, Math.abs(pa) - 0.05) * 1.4, -0.5, 0.6) };
}

function htGaze(res) {
  const b = res && res.faceBlendshapes && res.faceBlendshapes[0];
  if (!b || !b.categories) return null;
  const c = {};
  for (const q of b.categories) c[q.categoryName] = q.score;
  if (c.eyeLookOutLeft === undefined) return null;
  return {
    h: (c.eyeLookOutLeft + c.eyeLookInRight - c.eyeLookInLeft - c.eyeLookOutRight) / 2,
    v: (c.eyeLookUpLeft + c.eyeLookUpRight - c.eyeLookDownLeft - c.eyeLookDownRight) / 2,
    blink: Math.max(c.eyeBlinkLeft || 0, c.eyeBlinkRight || 0),
    jaw: c.jawOpen || 0,
  };
}
const HT_REC = { f: [], max: 6000 };
function htRecPush(now, raw, res) {
  const r = HT_REC.f;
  const g = htGaze(res);
  const q = (v) => Math.round(v * 1e4) / 1e4;
  const z = HT.zero;
  r.push(
    raw
      ? [
          Math.round(now),
          q(raw.yaw),
          q(raw.pitch),
          q(raw.x),
          q(raw.w),
          raw.src === 'matrix' ? 1 : 0,
          g ? q(g.h) : null,
          g ? q(g.v) : null,
          g ? q(g.blink) : null,
          z ? q(z.yaw) : null,
          z ? q(z.pitch) : null,
        ]
      : [Math.round(now)],
  );
  if (r.length > HT_REC.max) r.splice(0, r.length - HT_REC.max);
}
export function htRecSave() {
  const o = SIM.opt;
  const data = {
    v: 1,
    date: new Date().toISOString(),
    ua: navigator.userAgent,
    opt: { htGain: o.htGain, htMode: o.htMode },
    cfg: HT_CFG,
    cols: ['t', 'yaw', 'pitch', 'x', 'w', 'matrix', 'gazeH', 'gazeV', 'blink', 'zeroYaw', 'zeroPitch'],
    frames: HT_REC.f,
    looks: P.lookLog || [],
  };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = 'fahrsim-kopfdaten-' + data.date.slice(0, 19).replace(/[:T]/g, '-') + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  return HT_REC.f.length;
}
function htPlausible(raw, now) {
  const A = HT.acc;
  const z = HT.zero ? HT.zero.yaw : 0;
  if (!A) {
    HT.acc = { yaw: raw.yaw, t: now };
    return true;
  }
  const gap = Math.max(0, (now - A.t) / 1000 - 0.034);
  const jump = Math.abs(raw.yaw - A.yaw);
  const flip = (A.yaw - z) * (raw.yaw - z) < 0 && Math.abs(A.yaw - z) > 0.35 && Math.abs(raw.yaw - z) > 0.17;
  if (!(jump > 0.6 + 3 * gap || flip)) {
    HT.acc = { yaw: raw.yaw, t: now };
    HT.wc = null;
    return true;
  }
  if (HT.wc && Math.abs(raw.yaw - HT.wc.yaw) < 0.12) {
    if (now - HT.wc.t > 400) {
      HT.acc = { yaw: raw.yaw, t: now };
      HT.wc = null;
      return true;
    }
  } else HT.wc = { yaw: raw.yaw, t: now };
  return false;
}
export function htTick() {
  const was = HT.face;
  htTickRun();
  if (HT.face !== was) busEmit('htFace', !!HT.face);
}
function htTickRun() {
  if (!HT.on || !HT.video || HT.video.readyState < 2) return;
  const now = performance.now();
  const vidT = HT.video.currentTime;
  if (vidT > 0 && vidT === HT.lastVidT) {
    if (now - HT.seen > 450) HT.face = false;
    return;
  }
  if (now - HT.last < (vidT > 0 ? 30 : 16)) return;
  if (vidT > 0) HT.lastVidT = vidT;
  const dt = HT.last ? Math.min(0.2, (now - HT.last) / 1000) : 0.03;
  HT.last = now;
  let res;
  try {
    res = HT.fl.detectForVideo(HT.video, now);
  } catch (e) {
    return;
  }
  let raw = htPose(res);
  htRecPush(now, raw, res);
  if (raw && !htPlausible(raw, now)) ((raw = null), (res = null));
  if (!raw) {
    const r = HT.rel;
    const lost = now - HT.seen;
    if (htMode() !== 'direct') {
      if (HT.armed && HT.face && r && lost < 450) {
        const g = (SIM.opt.htGain || 4) / 4;
        const side = Math.sign(r.ya) || 1;
        const rr = HT.raw && HT.zero ? side * (HT.raw.yaw - HT.zero.yaw) : 0;
        const a = Math.max(side * r.ya, rr) * g;
        if (a >= HT_CFG.lostFrac * htTrig(side) && side * r.vy * g >= HT_CFG.lostV && r.pa >= HT_CFG.pitchMin)
          htSnapFire(side, now);
      }
      if (HT.snap) {
        if (r && lost < 4000) htSnapKeep((r.ya * (SIM.opt.htGain || 4)) / 4, now);
        HT.face = true;
        return;
      }
      if (
        r &&
        lost < 4000 &&
        (Math.abs(r.ya) * (SIM.opt.htGain || 4)) / 4 >= HT_CFG.lostFrac * htTrig(Math.sign(r.ya) || 1)
      ) {
        HT.face = true;
        HT.yaw *= 0.7;
        HT.pitch *= 0.7;
        return;
      }
    } else {
      if (!HT.dsh && !HT.dTimeout && HT.face && r && lost < 450) {
        const side = Math.sign(r.ya) || 1;
        const aDeg = ((Math.abs(r.ya) * (SIM.opt.htGain || 4)) / 4) * 57.3;
        if (
          (!HT.dLock || HT.dLock === side) &&
          aDeg >= HT_DIR.lostEnter * HT_DIR.enter &&
          side * r.vy > 0.1 &&
          r.pa >= HT_CFG.pitchMin
        )
          lookBegins(side, now);
      }
      const S = HT.dStays;
      if (S && !HT.dsh && lost < HT_DIR.lostMs && rollsSlowly() && !headTurnsBack(S)) viewComesAgain(S, now);
      if (HT.dsh) {
        if (lost < HT_DIR.lostMs && viewMayStay(HT.dsh, dt)) {
          HT.yaw += (lookTarget(HT.dsh) - HT.yaw) * 0.45;
          HT.pitch *= 0.6;
          HT.face = true;
          return;
        }
        viewGoesAhead(HT.dsh, now);
      }
      if (HT.dAhead) HT.yaw = comingBack(now);
      if (lost >= HT_DIR.lostMs) HT.dStays = null;
    }
    if (now - HT.seen > 450) {
      HT.face = false;
      HT.box = null;
      HT.lm = null;
      HT.eyeCand = null;
      if (!(r && Math.abs(r.ya) > 0.3 && lost < 4500)) HT.rel = null;
      HT.trigT = 0;
      if (lost > 1500) {
        HT.gaze = null;
        HT.eyeHold = 0;
        HT.eyeShift = { y: 0, p: 0 };
        HT.leanB = 0;
        HT.leanFB = 0;
        HT.leanX = 0;
        HT.leanF = 0;
      }
      if (HT.f) for (const k in HT.f) HT.f[k].reset();
    }
    return;
  }
  if (!HT.f || HT.src !== raw.src) {
    HT.f = htFilters();
    HT.src = raw.src;
    if (HT.zero && HT.zero.src && HT.zero.src !== raw.src) HT.zero = null;
  }
  HT.seen = now;
  HT.raw = raw;
  {
    const lm = res.faceLandmarks[0];
    HT.lm = lm;
    const a = lm[234];
    const b = lm[454];
    const t = lm[10];
    const c = lm[152];
    if (a && b && t && c) {
      const x0 = Math.min(a.x, b.x, t.x, c.x);
      const x1 = Math.max(a.x, b.x, t.x, c.x);
      const y0 = Math.min(t.y, c.y);
      const y1 = Math.max(t.y, c.y);
      HT.box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
  }
  const f = HT.f;
  const s = {
    yaw: f.yaw.step(raw.yaw, now),
    pitch: f.pitch.step(raw.pitch, now),
    x: f.x.step(raw.x, now),
    w: f.w.step(raw.w, now),
  };
  if (!HT.zero) {
    HT.zero = Object.assign({ src: raw.src }, s);
    HT.rest = true;
  }
  const z = HT.zero;
  const gRaw = htGaze(res);
  if (gRaw) {
    HT.jaw += (gRaw.jaw - (HT.jaw || 0)) * 0.35;
    if (gRaw.blink < 0.45) {
      const prevG = HT.gaze || { h: 0, v: 0 };
      HT.gaze = {
        h: prevG.h + (gRaw.h - prevG.h) * 0.32,
        v: prevG.v + (gRaw.v - prevG.v) * 0.32,
      };
    } else if (HT.gaze) {
      HT.gaze = { h: HT.gaze.h * 0.7, v: HT.gaze.v * 0.7 };
    }
  }
  const ya = s.yaw - z.yaw;
  const pa = s.pitch - z.pitch;
  {
    const o = HT.rel;
    const v = o ? (ya - o.ya) / dt : 0;
    const vp = o ? (pa - o.pa) / dt : 0;
    HT.rel = { ya, pa, vy: o ? o.vy + (v - o.vy) * 0.5 : 0, vp: o ? o.vp + (vp - o.vp) * 0.5 : 0, t: now };
  }
  HT.rest = htResting(ya, pa);
  if (Math.abs(HT.rel.vy) < 0.4) HT.jit += (Math.min(0.1, Math.abs(raw.yaw - s.yaw)) - HT.jit) * 0.03;
  if (Math.abs(HT.rel.vp) < 0.4) HT.jitP += (Math.min(0.1, Math.abs(raw.pitch - s.pitch)) - (HT.jitP || 0)) * 0.03;
  htRecentre(s, dt);
  const snapMode = htMode() !== 'direct';
  if (snapMode) {
    htSnapStep(ya, pa, HT.rel.vy, dt, now);
    htSnapKeep((Math.sign(ya) * Math.abs(ya) * (SIM.opt.htGain || 4)) / 4, now);
    HT.dsh = null;
    HT.dOut = null;
    HT.dLock = 0;
    HT.dTimeout = false;
    HT.dHold = 0;
    HT.dCen = 0;
    HT.eyeCand = null;
    HT.eyeHold = 0;
    HT.eyeShift = { y: 0, p: 0 };
  } else HT.snap = null;
  const m = snapMode ? htSnapMap(ya, pa) : htDirect(ya, pa, dt, now);
  if (snapMode) {
    HT.yaw += (m.yaw - HT.yaw) * 0.6;
    HT.pitch += (m.pitch - HT.pitch) * 0.6;
  } else {
    HT.yaw = m.yaw;
    HT.pitch = m.pitch;
  }
  const leanK = 1 - Math.exp(-dt / 0.1);
  const rawLeanX = (s.x - z.x) * 0.9;
  const rawLeanF = (s.w / z.w - 1) * 0.9;
  HT.leanB += (clamp(htLean(rawLeanX, HT_REST.leanX), -0.2, 0.2) - HT.leanB) * leanK;
  HT.leanFB += (clamp(htLean(rawLeanF, HT_REST.leanF), -0.1, 0.25) - HT.leanFB) * leanK;
  HT.leanX = HT.leanB;
  HT.leanF = HT.leanFB;
  HT.face = true;
}
