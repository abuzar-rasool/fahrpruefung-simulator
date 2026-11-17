// Deterministic test of DIRECT head-tracking mode (the default): js/headtrack.js htDirect + lookStep() in js/player.js,
// with a virtual head in a VM. Covers the user reports: shoulder view by itself, view stuck, jumpy.   node test/headtrack/direct.js
const fs = require('fs'), vm = require('vm');
const F = require('path').join(__dirname, '..', '..');
let now = 0; const events = [];
const win = { dispatchEvent: (e) => events.push(e.detail) };
const ctx = { console, Math, JSON, performance: { now: () => now }, navigator: {}, document: {}, window: win, CustomEvent: function (n, o) { this.detail = o.detail; }, SIM: { opt: { htGain: 4, htCal: null, htMode: 'direct' } }, THREE: {}, MG: {} };
vm.createContext(ctx);
const load = (name, tail) => vm.runInContext(fs.readFileSync(F + '/js/' + name + '.js', 'utf8') + (tail || ''), ctx, { filename: require('url').pathToFileURL(F + '/js/' + name + '.js').href });
load('core/util');
load('input/headtrack', '\n;this.HT = HT; this.HT_CFG = HT_CFG;');
load('sim/player', ';this.P=P;this.lookStep=lookStep;inputLoadMap(null);');
const HT = ctx.HT, P = ctx.P, SIM = ctx.SIM;
Object.assign(P, { lookYaw: 0, lookPitch: 0, lookT: {}, lookPrev: null, lookHold: 0, padLook: null });
let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
// head: yaw (+ = driver's left), pitch; noise = uniform +-noise per detection; lose = face not found beyond these yaws
const head = { yaw: 0, pitch: 0, noise: 0.012, loseL: 9, loseR: -9, eyeH: 0, eyeV: 0, blink: 0 };
function detect() {
  if (head.yaw > head.loseL || head.yaw < head.loseR) return { faceLandmarks: [] };
  const n = () => (rnd() - 0.5) * 2 * head.noise, y = head.yaw + n(), p = head.pitch + n();
  const cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(p), sp = Math.sin(p);
  const rot = ([x, yy, z]) => { const y1 = yy * cp + z * sp, z1 = -yy * sp + z * cp; return [x * cy + z1 * sy, y1, -x * sy + z1 * cy]; };
  const lm = []; for (let i = 0; i < 478; i++) lm.push({ x: 0.5, y: 0.5, z: 0 });
  lm[234] = { x: 0.38, y: 0.5 }; lm[454] = { x: 0.62, y: 0.5 }; lm[10] = { x: 0.5, y: 0.3 }; lm[152] = { x: 0.5, y: 0.72 };
  // eyes: h > 0 = eyes to the camera's right (whatever that means for the model; the setup calibrates the sign)
  const en = () => (rnd() - 0.5) * 0.1, h = head.eyeH + en(), v = head.eyeV + en();
  const cat = { eyeLookOutLeft: Math.max(0, h), eyeLookInRight: Math.max(0, h), eyeLookInLeft: Math.max(0, -h), eyeLookOutRight: Math.max(0, -h), eyeLookUpLeft: Math.max(0, v), eyeLookUpRight: Math.max(0, v), eyeLookDownLeft: Math.max(0, -v), eyeLookDownRight: Math.max(0, -v), eyeBlinkLeft: head.blink, eyeBlinkRight: head.blink };
  return { faceLandmarks: [lm], facialTransformationMatrixes: [{ data: [...rot([1, 0, 0]), 0, ...rot([0, 1, 0]), 0, ...rot([0, 0, 1]), 0, 0, 0, -60, 1] }], faceBlendshapes: [{ categories: Object.entries(cat).map(([categoryName, score]) => ({ categoryName, score })) }] };
}
HT.on = true; HT.video = { readyState: 4 }; HT.fl = { detectForVideo: detect }; HT.f = ctx.htFilters();
const res = []; const check = (name, ok, info) => { res.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + name + '  ' + (typeof info === 'string' ? info : JSON.stringify(info))); };
// one frame: detection (throttled to 30 ms inside), then the view (like main.js)
const looks = [];
function run(sec, fn) { const t0 = now; let maxY = -9, minY = 9; while (now < t0 + sec * 1000) { now += 16.7; if (fn) fn((now - t0) / 1000); ctx.htTick(); const out = ctx.lookStep(1 / 60, HT); for (const k of out) looks.push({ k, t: now }); maxY = Math.max(maxY, P.lookYaw); minY = Math.min(minY, P.lookYaw); } return { maxY, minY }; }
const ease = (a, b, T) => (t) => a + (b - a) * Math.min(1, 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, t / T)));
const D = Math.PI / 180;
function reset() { head.yaw = 0; head.pitch = 0; head.noise = 0.012; head.loseL = 9; head.loseR = -9; head.eyeH = 0; head.eyeV = 0; head.blink = 0; run(2.5); ctx.htCalibrate(); HT.armed = true; HT.snap = null; run(0.5); events.length = 0; looks.length = 0; }
const sh = () => events.filter((e) => e.kind === 'shoulder');
HT.auto = false;
const mir = () => events.filter((e) => e.kind === 'mirror');
const absMax = (r) => Math.max(Math.abs(r.maxY), Math.abs(r.minY));
for (const side of [1, -1]) {
  const nm = side > 0 ? 'LEFT' : 'RIGHT', want = side > 0 ? 'shL' : 'shR', other = side > 0 ? 'shR' : 'shL';
  const lose = (deg) => { if (side > 0) head.loseL = deg * D; else head.loseR = -deg * D; };
  // 1. mirror glance where the camera loses the face at 13 deg (old code: view jumped to a shoulder check for up to 4 s)
  reset(); lose(13); run(0.35, (t) => { head.yaw = ease(0, side * 16 * D, 0.3)(t); }); const r1 = run(0.6); run(0.4, (t) => { head.yaw = ease(side * 16 * D, 0, 0.3)(t); }); run(1);
  check(nm + ' mirror glance 16 deg, face lost at 13 deg -> no shoulder view', sh().length === 0 && absMax(r1) < 1.2, { ev: sh().map((e) => e.look), max: +absMax(r1).toFixed(2) });
  // 2. looking at a side road: head held at 20 deg for 3 s -> calm side view, no shoulder check
  reset(); run(0.6, (t) => { head.yaw = ease(0, side * 20 * D, 0.5)(t); }); const r2 = run(3); run(0.6, (t) => { head.yaw = ease(side * 20 * D, 0, 0.5)(t); }); run(1);
  check(nm + ' side-road look 20 deg held 3 s -> no shoulder check, view 50..62 deg', sh().length === 0 && absMax(r2) < 1.1 && absMax(r2) > 0.85, { ev: sh().map((e) => e.look), max: +absMax(r2).toFixed(2) });
  // 3. jitter at the edge: head wobbles 19..23 deg (+-2 deg) for 3 s -> no shoulder check, the view never jumps
  reset(); head.noise = 1 * D; run(0.6, (t) => { head.yaw = ease(0, side * 21 * D, 0.5)(t); }); let jump = 0, prev = P.lookYaw;
  run(3, (t) => { head.yaw = side * (21 + 2 * Math.sin(t * 9)) * D; jump = Math.max(jump, Math.abs(P.lookYaw - prev)); prev = P.lookYaw; }); run(0.6, (t) => { head.yaw = ease(side * 21 * D, 0, 0.5)(t); }); run(1);
  check(nm + ' wobble 19..23 deg with noise -> no shoulder check, no big jumps (< 0.06 rad per frame)', sh().length === 0 && jump < 0.06, { ev: sh().map((e) => e.look), jump: +jump.toFixed(3) });
  // 4. a real shoulder check: 28 deg held 0.6 s -> counted; view back after the head comes back
  reset(); run(0.3, (t) => { head.yaw = ease(0, side * 28 * D, 0.25)(t); }); const r4 = run(0.6); run(0.35, (t) => { head.yaw = ease(side * 28 * D, 0, 0.3)(t); }); run(0.6);
  check(nm + ' shoulder check 28 deg held 0.6 s -> one check, view far round, back after', sh().length === 1 && sh()[0].look === want && absMax(r4) > 2 && Math.abs(P.lookYaw) < 0.1, { ev: sh().map((e) => e.look), max: +absMax(r4).toFixed(2), end: +P.lookYaw.toFixed(2) });
  // 5. a quick shoulder check: 26 deg for 0.3 s
  reset(); run(0.2, (t) => { head.yaw = ease(0, side * 26 * D, 0.15)(t); }); run(0.3); run(0.25, (t) => { head.yaw = ease(side * 26 * D, 0, 0.2)(t); }); run(0.8);
  check(nm + ' quick check 26 deg for 0.3 s -> counted', sh().length === 1 && sh()[0].look === want, sh().map((e) => e.look));
  // 6. held check with the head wobbling 20..26 deg -> exactly one check, view stays in it (hysteresis)
  reset(); run(0.3, (t) => { head.yaw = ease(0, side * 26 * D, 0.25)(t); }); let minIn = 9;
  run(2, (t) => { head.yaw = side * (23 + 3 * Math.sin(t * 8)) * D; if (t > 0.4) minIn = Math.min(minIn, side * P.lookYaw); }); run(0.4, (t) => { head.yaw = ease(side * 23 * D, 0, 0.3)(t); }); run(0.8);
  check(nm + ' held check, head wobbles 20..26 deg -> one check, view stays round (> 2 rad)', sh().length === 1 && minIn > 2, { ev: sh().map((e) => e.look), minIn: +minIn.toFixed(2) });
  // 7. after a check, a wrong-side reading that lasts (no pass through the centre) -> never a check to the other side
  reset(); run(0.3, (t) => { head.yaw = ease(0, side * 28 * D, 0.25)(t); }); run(0.4); const r7 = run(0.8, () => { head.yaw = -side * 27 * D; }); run(0.5, () => { head.yaw = side * 5 * D; }); run(0.6, () => { head.yaw = 0; });
  check(nm + ' check, then a lasting wrong-side reading -> no check to the other side, view not on the other side', !sh().some((e) => e.look === other) && (side > 0 ? r7.minY : -r7.maxY) > -0.3, { ev: sh().map((e) => e.look), other: +(side > 0 ? r7.minY : -r7.maxY).toFixed(2) });
  // 8. face lost during a check: held 1 s; lost for 5 s -> back to straight ahead after 2.5 s
  reset(); run(0.3, (t) => { head.yaw = ease(0, side * 28 * D, 0.25)(t); }); run(0.3); lose(30); head.yaw = side * 60 * D; const r8a = run(1.0); const yawAt1 = P.lookYaw; run(2.2); const yawAt35 = P.lookYaw;
  head.loseL = 9; head.loseR = -9; run(0.6, (t) => { head.yaw = ease(side * 20 * D, 0, 0.4)(t); }); run(0.8);
  check(nm + ' face lost in a check: held at 1 s, back ahead by 3.5 s', Math.abs(yawAt1) > 2 && Math.abs(yawAt35) < 0.5 && sh().filter((e) => e.look === want).length === 1, { at1: +yawAt1.toFixed(2), at35: +yawAt35.toFixed(2), ev: sh().map((e) => e.look) });
}
// 9. looking both ways at a junction through the centre: both checks count
{ reset(); run(0.3, (t) => { head.yaw = ease(0, 28 * D, 0.25)(t); }); run(0.4); run(0.6, (t) => { head.yaw = ease(28 * D, -28 * D, 0.5)(t); }); run(0.4); run(0.4, (t) => { head.yaw = ease(-28 * D, 0, 0.3)(t); }); run(0.8);
  check('left then right through the centre -> both checks', sh().map((e) => e.look).join(',') === 'shL,shR', sh().map((e) => e.look)); }
// 10. mirrors still work
{ reset(); run(0.6, (t) => { head.yaw = ease(0, 14 * D, 0.4)(t); }); run(0.6); const a = P.lookAt; run(0.8, (t) => { head.yaw = ease(14 * D, 0, 0.4)(t); });
  check('14 deg left -> left mirror', a === 'mirrorL' && sh().length === 0, { at: a }); }
{ reset(); run(0.8, (t) => { head.yaw = ease(0, -17 * D, 0.6)(t); }); run(0.5); const a = P.lookAt; run(0.8, (t) => { head.yaw = ease(-17 * D, 0, 0.5)(t); });
  check('17 deg right -> right door mirror', a === 'mirrorR' && sh().length === 0, { at: a }); }
{ reset(); run(0.6, (t) => { head.yaw = ease(0, -10 * D, 0.4)(t); head.pitch = ease(0, 6 * D, 0.4)(t); }); run(0.6); const a = P.lookAt; run(0.8, (t) => { head.yaw = ease(-10 * D, 0, 0.4)(t); head.pitch = 0; });
  check('10 deg right, slightly up -> interior mirror', a === 'mirror' && sh().length === 0, { at: a }); }
// 11. 5 minutes of normal driving with +-5 deg noise, glances at the speedometer and 8 deg side looks: no shoulder check
{ reset(); head.noise = 5 * D; run(1); events.length = 0; let glance = 0, gl = 0;
  run(300, (t) => { head.yaw = 4 * D * Math.sin(t * 0.37) + 1.5 * D * Math.sin(t * 2.1); head.pitch = 2 * D * Math.sin(t * 0.8);
    if (t > glance) { glance = t + 6 + rnd() * 8; gl = rnd() < 0.5 ? 1 : 2; } const u = glance - t; if (u > 5.2) { const k = Math.sin((6 - Math.min(6, Math.max(5.2, u))) / 0.8 * Math.PI); if (gl === 1) head.pitch -= 20 * D * k; else head.yaw += 8 * D * k; } });
  check('5 min normal head movement, +-5 deg noise -> 0 shoulder checks', sh().length === 0, { shoulder: sh().length, mirrors: mir().length }); }
console.log(res.filter(Boolean).length + '/' + res.length + ' passed (direct)');
process.exitCode = res.every(Boolean) ? 0 : 1;
