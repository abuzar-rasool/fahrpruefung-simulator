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
  still: 0,
  src: '',
  f: null,
  auto: true,
  deadzone: 0.03,
  err: '',
  starting: false,
  box: null,
  rel: null,
  ext: 0,
  prov: false,
  jit: 0,
  snap: null,
  armed: true,
  trigT: 0,
  snapPending: null,
  snapN: 0,
  leanB: 0,
  leanFB: 0,
  gaze: null,
  eyeZone: null,
};
export const HT_CFG = {
  mode: 'direct',
  dead: 0.045,
  jitK: 1.5,
  exp: 1.5,
  mirA: 0.24,
  trig: 0.35,
  holdMs: 120,
  trigMin: 0.12,
  trigFrac: 0.7,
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
  eye: { head: 0.1, headI: 0.05, blink: 0.5, sep: 0.12, k: 0.35, hyst: 1.3 },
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
  return { yaw: htEuro(1.2, 0.9, 1), pitch: htEuro(1.0, 0.7, 1), x: htEuro(0.8, 2.0, 1), w: htEuro(0.8, 2.0, 1) };
}

export async function htStart(video, onStatus) {
  const say = (s) => {
    HT.status = s;
    if (onStatus) onStatus(s);
  };
  if (HT.starting || HT.on) return;
  HT.starting = true;
  HT.err = '';
  let stage = 'cam';
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      stage = 'unsupported';
      throw new Error('Kein Kamerazugriff in diesem Browser');
    }
    say('Kamera wird gestartet …');
    HT.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: 'user' },
      audio: false,
    });
    video.srcObject = HT.stream;
    await video.play();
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
      try {
        HT.fl = await vision.FaceLandmarker.createFromOptions(files, opts('GPU'));
      } catch (e) {
        HT.fl = await vision.FaceLandmarker.createFromOptions(files, opts('CPU'));
      }
    }
    HT.on = true;
    HT.zero = null;
    HT.f = htFilters();
    HT.seen = performance.now();
    HT.starting = false;
    say('aktiv');
    busEmit('htStart', 'granted');
  } catch (e) {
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
  HT.on = false;
  HT.face = false;
  HT.box = null;
  HT.ext = 0;
  HT.dsh = null;
  HT.dLock = 0;
  HT.dHold = 0;
  HT.rel = null;
  HT.snap = null;
  HT.snapPending = null;
  HT.gaze = null;
  HT.eyeZone = null;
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
  if (f && f.yaw.v !== null) HT.zero = { yaw: f.yaw.v, pitch: f.pitch.v, x: f.x.v, w: f.w.v };
  else if (r) HT.zero = Object.assign({}, r);
  HT.hist = [];
  HT.med = null;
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
  const chin = lm[152];
  const midX = (a.x + b.x) / 2;
  const halfW = Math.max(1e-3, Math.abs(b.x - a.x) / 2);
  const midY = (top.y + chin.y) / 2;
  const halfH = Math.max(1e-3, Math.abs(chin.y - top.y) / 2);
  const yaw = Math.asin(clamp((nose.x - midX) / halfW, -1, 1));
  const ex = (lm[33].x + lm[263].x) / 2 - Math.sin(yaw) * halfW * 0.55;
  return { yaw, pitch: Math.asin(clamp((midY - nose.y) / halfH, -1, 1)), x: ex * 0.55, w: halfW * 4, src: 'landmarks' };
}

const HT_FRAC = { mirror: 0.4, mirL: 0.45, mirR: 0.68, shL: 1, shR: 1 };
export const HT_TGT = {
  mirror: [-0.72, 0.2],
  mirL: [0.7, -0.2],
  mirR: [-1.07, -0.13],
  shL: [1.85, 0],
  shR: [-1.85, 0],
};
let htKc = null;
let htKcFor = null;
function htKnots(cal) {
  if (htKcFor === cal) return htKc;
  htKcFor = cal;
  htKc = null;
  if (!cal || !cal.pts) return null;
  const side = (keys, amax) => {
    const out = [[0, 0, 0, 0]];
    let prev = 0;
    for (const k of keys) {
      const t = HT_TGT[k];
      const v = Math.abs(t[0]);
      const p = cal.pts[k];
      let a = p && isFinite(p.y) ? Math.abs(p.y) : amax * HT_FRAC[k];
      a = Math.max(a, prev + 0.03, 0.07);
      out.push([a, v, p && isFinite(p.p) ? p.p : 0, t[1]]);
      prev = a;
    }
    return out;
  };
  htKc = { l: side(['mirL', 'shL'], cal.l || 0.42), r: side(['mirror', 'mirR', 'shR'], cal.r || 0.42) };
  return htKc;
}
const HT_DIRL = [
  [12, 40],
  [16, 52],
  [20, 62],
  [26, 132],
];
const HT_DIRR = [
  [14, 58],
  [17, 64],
  [20, 68],
  [26, 132],
];
const HT_DIR = {
  enter: 23,
  fast: 29,
  holdMs: 150,
  exit: 17,
  arm: 10,
  view: 132,
  maxMs: 8000,
  lostMs: 2500,
  lostEnter: 0.85,
  knL: [
    [12, 40],
    [16, 52],
    [21, 62],
  ],
  knR: [
    [14, 58],
    [21, 62],
  ],
};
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
function htDirect(ya, pa, dt, now) {
  const D = HT_DIR;
  const g = (SIM.opt.htGain || 4) / 4;
  const side = Math.sign(ya) || 1;
  const aDeg = Math.abs(ya) * g * 57.3;
  const dz = Math.max(HT.deadzone, HT_CFG.jitK * HT.jit) * 57.3;
  HT.dCen = aDeg < D.arm ? (HT.dCen || 0) + 1 : 0;
  if (HT.dCen >= 2) HT.dLock = 0;
  let S = HT.dsh;
  if (S) {
    S.below = side === S.side && aDeg >= D.exit ? 0 : S.below + 1;
    if (S.below >= 2 || now - S.t0 > D.maxMs) {
      HT.dLock = S.side;
      HT.dsh = S = null;
      HT.dHold = 0;
    }
  }
  const free = !HT.dLock || HT.dLock === side;
  const up = pa >= HT_CFG.pitchMin;
  if (!S) {
    HT.dHold = free && up && aDeg >= D.enter ? (HT.dHold || 0) + dt * 1000 : 0;
    if (free && up && (HT.dHold >= D.holdMs || aDeg >= D.fast)) HT.dsh = S = { side, t0: now, below: 0 };
  }
  const pitch = clamp(Math.sign(pa) * Math.max(0, Math.abs(pa) - 0.05) * 1.4, -0.5, 0.6);
  if (S) return { yaw: (S.side * D.view) / 57.3, pitch: 0 };
  if (!free) return { yaw: 0, pitch };
  return { yaw: (side * htDirCurve(aDeg, ya > 0 ? D.knL : D.knR, dz)) / 57.3, pitch };
}
function htMap(ya, pa) {
  const cal = null;
  const g = HT.prov ? 1 : (SIM.opt.htGain || 4) / 4;
  const K = htKnots(cal);
  if (K) {
    const k = ya > 0 ? K.l : K.r;
    const a = Math.abs(ya) * g;
    const dz = Math.min(Math.max(HT.deadzone, HT_CFG.jitK * HT.jit), k[1][0] * 0.6);
    let i = 1;
    while (i < k.length - 1 && a > k[i][0]) i++;
    const A = k[i - 1];
    const B = k[i];
    const u = i === 1 ? Math.max(0, (a - dz) / (B[0] - dz)) : (a - A[0]) / (B[0] - A[0]);
    const uc = Math.min(1, u);
    const uy = i === 1 ? Math.pow(u, 1.3) : Math.min(u, 2.5);
    const yaw = Math.sign(ya) * Math.min(2.3, A[1] + (B[1] - A[1]) * uy);
    const dp = pa - (A[2] + (B[2] - A[2]) * uc);
    const pt = A[3] + (B[3] - A[3]) * uc;
    return { yaw, pitch: clamp(pt + Math.sign(dp) * Math.max(0, Math.abs(dp) - 0.05) * 1.4, -0.5, 0.6) };
  }
  const kn = ya > 0 ? HT_DIRL : HT_DIRR;
  const a = Math.abs(ya) * g * 57.3;
  const dz = Math.max(HT.deadzone, HT_CFG.jitK * HT.jit) * 57.3;
  let yawD = kn[kn.length - 1][1];
  if (a <= dz) yawD = 0;
  else if (a < kn[0][0]) yawD = kn[0][1] * Math.pow((a - dz) / (kn[0][0] - dz), 1.5);
  else
    for (let i = 1; i < kn.length; i++)
      if (a < kn[i][0]) {
        const A = kn[i - 1];
        const B = kn[i];
        const u = (a - A[0]) / (B[0] - A[0]);
        yawD = A[1] + (B[1] - A[1]) * (i === kn.length - 1 ? u * u * (3 - 2 * u) : u);
        break;
      }
  const yaw = clamp((Math.sign(ya) * yawD) / 57.3, -2.3, 2.3);
  const pitch = clamp(Math.sign(pa) * Math.max(0, Math.abs(pa) - 0.05) * 1.4, -0.5, 0.6);
  return { yaw, pitch };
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
  };
}
function htEyeOk(E) {
  if (!E || !E.c) return false;
  const S = HT_CFG.eye.sep;
  const d = (k) => (E[k] ? Math.hypot(E[k][0] - E.c[0], E[k][1] - E.c[1]) : 0);
  return (
    d('mirror') >= S &&
    d('mirrorL') >= S &&
    d('mirrorR') >= S &&
    Math.sign(E.mirrorL[0] - E.c[0]) !== Math.sign(E.mirrorR[0] - E.c[0])
  );
}
function htEyeZone(ya) {
  const E = SIM.opt.htEye;
  const G = HT.gaze;
  const C = HT_CFG.eye;
  if (htMode() !== 'snapEye' || !htEyeOk(E) || !G || G.blink > C.blink) return null;
  let best = null;
  let bd = 1;
  for (const k of ['mirror', 'mirrorL', 'mirrorR']) {
    const zx = E[k][0] - E.c[0];
    const zy = E[k][1] - E.c[1];
    const r = Math.max(C.sep * 0.6, Math.hypot(zx, zy) * 0.55);
    const d = Math.hypot(G.h - E.c[0] - zx, G.v - E.c[1] - zy) / r / (k === HT.eyeZone ? C.hyst : 1);
    const head = k === 'mirrorL' ? ya >= C.head : k === 'mirrorR' ? ya <= -C.head : ya <= -C.headI;
    if (head && d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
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
  if (now - HT.last < 30) return;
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
    if (htMode() !== 'direct' && !HT.prov) {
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
    } else if (HT.prov) {
      if (!HT.ext && HT.face && r && lost < 450) {
        const cal = HT.prov ? null : SIM.opt.htCal;
        const K = htKnots(cal);
        const k = K ? (r.ya > 0 ? K.l : K.r) : null;
        const sh = k ? k[k.length - 1][0] : Math.max(0.12, cal ? (r.ya > 0 ? cal.l : cal.r) : 0.42);
        const a = (Math.abs(r.ya) * (SIM.opt.htGain || 4)) / 4;
        const out = Math.sign(r.ya) * r.vy;
        if (a > 0.45 * sh && (out > 0.15 || a > 0.65 * sh)) HT.ext = Math.sign(r.ya);
      }
    } else {
      if (!HT.dsh && HT.face && r && lost < 450) {
        const side = Math.sign(r.ya) || 1;
        const aDeg = ((Math.abs(r.ya) * (SIM.opt.htGain || 4)) / 4) * 57.3;
        if (
          (!HT.dLock || HT.dLock === side) &&
          aDeg >= HT_DIR.lostEnter * HT_DIR.enter &&
          side * r.vy > 0.15 &&
          r.pa >= HT_CFG.pitchMin
        )
          HT.dsh = { side, t0: now, below: 0 };
      }
      if (HT.dsh) {
        if (lost < HT_DIR.lostMs) {
          HT.yaw += ((HT.dsh.side * HT_DIR.view) / 57.3 - HT.yaw) * 0.4;
          HT.pitch *= 0.6;
          HT.face = true;
          return;
        }
        HT.dLock = HT.dsh.side;
        HT.dsh = null;
      }
    }
    if (HT.ext) {
      if (lost < 4000) {
        HT.yaw += (HT.ext * 1.85 - HT.yaw) * 0.4;
        HT.pitch *= 0.6;
        HT.face = true;
        return;
      }
      HT.ext = 0;
    }
    if (now - HT.seen > 450) {
      HT.face = false;
      HT.box = null;
      HT.rel = null;
      HT.gaze = null;
      HT.eyeZone = null;
      HT.trigT = 0;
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
  HT.ext = 0;
  {
    const lm = res.faceLandmarks[0];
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
  {
    const gz = htGaze(res);
    const o = HT.gaze;
    const k = HT_CFG.eye.k;
    HT.gaze = gz ? (o ? { h: o.h + (gz.h - o.h) * k, v: o.v + (gz.v - o.v) * k, blink: gz.blink } : gz) : null;
  }
  if (!HT.zero) {
    HT.zero = Object.assign({ src: raw.src }, s);
    HT.hist = [];
    HT.med = null;
  }
  const z = HT.zero;
  const ya = s.yaw - z.yaw;
  const pa = s.pitch - z.pitch;
  {
    const o = HT.rel;
    const v = o ? (ya - o.ya) / dt : 0;
    HT.rel = { ya, pa, vy: o ? o.vy + (v - o.vy) * 0.5 : 0, t: now };
  }
  const K = htKnots(HT.prov ? null : SIM.opt.htCal);
  const nz = K ? clamp(Math.min(K.l[1][0], K.r[1][0]) * 0.5, 0.035, 0.1) : 0.1;
  const near = Math.abs(ya) < nz && Math.abs(pa) < 0.1;
  const quiet = Math.abs(ya - (HT.pya || 0)) < 0.01 && Math.abs(pa - (HT.ppa || 0)) < 0.01;
  HT.still = near && quiet ? HT.still + dt : 0;
  HT.stillAny = quiet ? (HT.stillAny || 0) + dt : 0;
  HT.pya = ya;
  HT.ppa = pa;
  if (Math.abs(HT.rel.vy) < 0.4) HT.jit += (Math.min(0.1, Math.abs(raw.yaw - s.yaw)) - HT.jit) * 0.03;
  if (HT.auto && HT.still > 1.2) {
    const k = Math.min(1, dt * 0.25);
    z.yaw += ya * k;
    z.pitch += pa * k;
    z.x += (s.x - z.x) * k * 0.5;
    z.w += (s.w - z.w) * k * 0.5;
  }
  if (HT.auto) {
    const H = HT.hist || (HT.hist = []);
    if (Math.abs(HT.rel.vy) < 0.35 && (!H.length || now - H[H.length - 1][0] > 100)) H.push([now, s.yaw, s.pitch]);
    while (H.length && now - H[0][0] > 20000) H.shift();
    if (H.length >= 25 && now - (HT.medT || 0) > 400) {
      HT.medT = now;
      const med = (k) => {
        const v = H.map((q) => q[k]).sort((p, q) => p - q);
        return v[v.length >> 1];
      };
      HT.med = { yaw: med(1), pitch: med(2) };
    }
    const M = HT.med;
    if (M) {
      const dy = M.yaw - z.yaw;
      const dp = M.pitch - z.pitch;
      const k = Math.min(1, dt * (Math.abs(dy) > 0.2 ? 1.5 : 0.25));
      if (Math.abs(dy) > 0.05) z.yaw += dy * k;
      if (Math.abs(dp) > 0.05) z.pitch += dp * k;
    }
  }
  const snapMode = htMode() !== 'direct' && !HT.prov;
  if (snapMode) {
    htSnapStep(ya, pa, HT.rel.vy, dt, now);
    htSnapKeep((Math.sign(ya) * Math.abs(ya) * (SIM.opt.htGain || 4)) / 4, now);
    HT.eyeZone = htEyeZone(ya);
  } else {
    HT.snap = null;
    HT.eyeZone = null;
  }
  if (snapMode || HT.prov) {
    HT.dsh = null;
    HT.dLock = 0;
  }
  const m = snapMode ? htSnapMap(ya, pa) : HT.prov ? htMap(ya, pa) : htDirect(ya, pa, dt, now);
  HT.yaw += (m.yaw - HT.yaw) * 0.6;
  HT.pitch += (m.pitch - HT.pitch) * 0.6;
  HT.leanB += (clamp((s.x - z.x) * 0.9, -0.2, 0.2) - HT.leanB) * 0.5;
  HT.leanFB += (clamp((s.w / z.w - 1) * 0.9, -0.1, 0.25) - HT.leanFB) * 0.5;
  HT.leanX = HT.leanB;
  HT.leanF = HT.leanFB;
  HT.face = true;
}
