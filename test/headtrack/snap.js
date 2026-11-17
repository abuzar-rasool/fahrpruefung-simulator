// Deterministic test of Snap-Look, eye glance and the look event: js/headtrack.js + lookStep() in js/player.js,
// driven by a virtual head (matrix + blendshapes) in a VM.   node test/headtrack/snap.js
const fs = require('fs'), vm = require('vm');
const F = require('path').join(__dirname, '..', '..');
let now = 0; const events = [];
const win = { dispatchEvent: (e) => events.push(e.detail) };
const ctx = { console, Math, JSON, performance: { now: () => now }, navigator: {}, document: {}, window: win, CustomEvent: function (n, o) { this.detail = o.detail; }, SIM: { opt: { htGain: 4, htCal: null, htMode: 'snap' } }, THREE: {}, MG: {} };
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

// one wild frame (a face almost in profile can give a crazy pose for a frame): no shoulder check, the view stays calm
{ reset(); const r1 = run(0.5); run(0.034, () => { head.yaw = 60 * D; }); head.yaw = 0; const r2 = run(1.0);
  check('one wild 60 deg frame -> no snap, view calm', sh().length === 0 && Math.max(Math.abs(r2.maxY), Math.abs(r2.minY)) < 0.3, { ev: sh().map((e) => e.look), max: +Math.max(Math.abs(r2.maxY), Math.abs(r2.minY)).toFixed(2) }); }
// extreme turn where the face model loses track: near profile it gives wrong angles, even on the wrong side, for
// several frames, then loses the face, then finds it again on the way back. No swing to the other side, one check only.
for (const side of [1, -1]) {
  reset(); const nm = side > 0 ? 'LEFT' : 'RIGHT';
  run(0.5, (t) => { head.yaw = ease(0, side * 65 * D, 0.45)(t); });
  run(0.25, () => { head.yaw = -side * 30 * D; });            // wrong side, 250 ms
  run(0.15, () => { head.yaw = side * 25 * D; });             // jumps back, too small
  head.loseL = side > 0 ? 40 * D : 9; head.loseR = side < 0 ? -40 * D : -9; head.yaw = side * 70 * D; run(0.8);   // face lost
  head.loseL = 9; head.loseR = -9; run(0.15, () => { head.yaw = -side * 20 * D; });   // a wrong reading on finding it again
  run(0.6, (t) => { head.yaw = ease(side * 45 * D, 0, 0.5)(t); }); const r = run(1.2);
  check(nm + ' extreme turn with wrong-side readings -> one check to the right side only, view calm after', sh().length === 1 && sh()[0].look === (side > 0 ? 'shL' : 'shR') && Math.abs(P.lookYaw) < 0.1, { ev: sh().map((e) => e.look), end: +P.lookYaw.toFixed(2) });
}
// left check, then a right check at once (looking both ways at a junction): both count
{ reset(); run(0.25, (t) => { head.yaw = ease(0, 22 * D, 0.2)(t); }); run(0.3, (t) => { head.yaw = ease(22 * D, -22 * D, 0.3)(t); }); run(0.4); run(0.6, (t) => { head.yaw = ease(-22 * D, 0, 0.3)(t); }); run(1.5);
  check('left then right at once -> both shoulder checks', sh().map((e) => e.look).join(',') === 'shL,shR', sh().map((e) => e.look)); }
for (const side of [1, -1]) {
  const nm = side > 0 ? 'LEFT' : 'RIGHT', want = side > 0 ? 'shL' : 'shR';
  // 1. quick flick: 18 deg in 0.2 s (90 deg/s), back at once
  reset(); const t0 = now;
  const r = run(0.25, (t) => { head.yaw = ease(0, side * 18 * D, 0.2)(t); });
  const tFire = events.length ? events[0].t - t0 : null;
  run(0.25, (t) => { head.yaw = ease(side * 18 * D, 0, 0.2)(t); }); const r2 = run(1.0);
  const ext = side > 0 ? Math.max(r.maxY, r2.maxY) : Math.min(r.minY, r2.minY);
  check(nm + ' flick 18 deg at 90 deg/s -> one snap shoulder check, event at once', sh().length === 1 && sh()[0].look === want && sh()[0].src === 'snap' && tFire !== null && tFire < 300, { ev: sh().map((e) => e.look + '/' + e.src), tFire });
  check(nm + ' flick: view turns to about 80 deg and comes back by itself', Math.abs(ext) > 1.3 && Math.abs(P.lookYaw) < 0.08, { ext: +ext.toFixed(2), end: +P.lookYaw.toFixed(3) });
  check(nm + ' flick: examiner input (lookStep out) has the shoulder check', looks.some((l) => l.k === want));
  // 2. slow drift to 13 deg over 4 s, held 3 s
  reset(); run(4, (t) => { head.yaw = ease(0, side * 13 * D, 4)(t); }); const r3 = run(3);
  check(nm + ' slow drift to 13 deg -> no shoulder check, view stays short of it', sh().length === 0 && Math.max(Math.abs(r3.maxY), Math.abs(r3.minY)) < 1.2, { ev: events.map((e) => e.look), maxView: +Math.max(Math.abs(r3.maxY), Math.abs(r3.minY)).toFixed(2) });
  // 3. slow deliberate turn to 23 deg, held -> hold trigger (20 deg for 120 ms)
  reset(); run(1.5, (t) => { head.yaw = ease(0, side * 23 * D, 1.5)(t); }); run(0.6);
  check(nm + ' slow turn to 23 deg held -> snap by the hold trigger', sh().length === 1 && sh()[0].look === want, sh().map((e) => e.look));
  run(1.2); check(nm + ' head still turned: the view stays in the shoulder check, no second snap', Math.abs(P.lookYaw) > 1.3 && sh().length === 1, { yaw: +P.lookYaw.toFixed(2) });
  run(1.0, (t) => { head.yaw = ease(side * 23 * D, 0, 0.4)(t); });
  check(nm + ' head back: the view comes back by itself', Math.abs(P.lookYaw) < 0.1, { yaw: +P.lookYaw.toFixed(2) });
  // a head that stays turned for long: the view goes back after 4 s at most
  reset(); run(1.5, (t) => { head.yaw = ease(0, side * 23 * D, 1.5)(t); }); run(4.6);
  check(nm + ' head held turned for 5 s: view back after 4 s at most', Math.abs(P.lookYaw) < 1.2, { yaw: +P.lookYaw.toFixed(2) });
  run(1.0, (t) => { head.yaw = ease(side * 23 * D, 0, 0.4)(t); });
  // 4. flick with +-5 deg noise per detection
  reset(); head.noise = 5 * D; run(1.0); events.length = 0;
  run(0.3, (t) => { head.yaw = ease(0, side * 19 * D, 0.2)(t); }); run(0.3, (t) => { head.yaw = ease(side * 19 * D, 0, 0.25)(t); }); run(1.0);
  check(nm + ' flick 19 deg with +-5 deg noise -> exactly one snap to the right side', sh().length === 1 && sh()[0].look === want, sh().map((e) => e.look));
  // 5. face lost at the end of the flick (camera loses the face at 11 deg)
  reset(); if (side > 0) head.loseL = 11 * D; else head.loseR = -11 * D;
  run(0.35, (t) => { head.yaw = ease(0, side * 30 * D, 0.3)(t); }); run(0.4); run(0.3, (t) => { head.yaw = ease(side * 30 * D, 0, 0.25)(t); }); run(1);
  check(nm + ' face lost at 11 deg during a fast turn -> snap', sh().length === 1 && sh()[0].look === want, sh().map((e) => e.look + '/' + e.src));
  // 6. looking down at the keyboard while turned 22 deg -> no snap
  reset(); run(1.0, (t) => { head.pitch = ease(0, -22 * D, 0.5)(t); head.yaw = ease(0, side * 22 * D, 1)(t); }); run(0.8); run(1, (t) => { head.pitch = ease(-22 * D, 0, 0.5)(t); head.yaw = ease(side * 22 * D, 0, 0.5)(t); });
  check(nm + ' turn while looking down (pitch -22 deg) -> no snap', sh().length === 0, events.map((e) => e.look));
}
// 7. mirrors with the amplified curve
{ reset(); run(0.6, (t) => { head.yaw = ease(0, 14 * D, 0.4)(t); }); run(0.6); const a = P.lookAt; run(0.8, (t) => { head.yaw = ease(14 * D, 0, 0.4)(t); });
  check('14 deg left (held, research: 12-15 deg) -> left door mirror, no shoulder check', a === 'mirrorL' && sh().length === 0, { at: a, ev: events.map((e) => e.look) }); }
{ reset(); run(0.6, (t) => { head.yaw = ease(0, -10 * D, 0.4)(t); head.pitch = ease(0, 6 * D, 0.4)(t); }); run(0.6); const a = P.lookAt; run(0.8, (t) => { head.yaw = ease(-10 * D, 0, 0.4)(t); head.pitch = 0; });
  check('10 deg right, slightly up -> interior mirror', a === 'mirror' && sh().length === 0, { at: a, ev: events.map((e) => e.look) }); }
{ reset(); run(0.8, (t) => { head.yaw = ease(0, -18 * D, 0.6)(t); }); run(0.5); const a = P.lookAt; run(0.8, (t) => { head.yaw = ease(-18 * D, 0, 0.5)(t); });
  check('18 deg right, slow -> right door mirror, no shoulder check', a === 'mirrorR' && sh().length === 0, { at: a, ev: events.map((e) => e.look) }); }
{ reset(); run(1, (t) => { head.yaw = ease(0, 2 * D, 0.5)(t); });
  check('2 deg turn: inside the dead zone, view does not move', Math.abs(P.lookYaw) < 0.02, { yaw: +P.lookYaw.toFixed(3) }); run(0.5, () => { head.yaw = 0; }); }
// 8. false triggers: 5 minutes of normal driving head movement with +-5 deg noise
{ reset(); head.noise = 5 * D; run(1); events.length = 0; looks.length = 0; let ph = 0, glance = 0, gl = 0;
  run(300, (t) => {
    // slow sway +-4 deg, small nods, now and then a look at the speedometer (down 20 deg) or a little sideways look (8 deg)
    ph = t; head.yaw = 4 * D * Math.sin(t * 0.37) + 1.5 * D * Math.sin(t * 2.1);
    head.pitch = 2 * D * Math.sin(t * 0.8);
    if (t > glance) { glance = t + 6 + rnd() * 8; gl = rnd() < 0.5 ? 1 : 2; }
    const u = glance - t; if (u > 5.2) { const k = Math.sin((6 - Math.min(6, Math.max(5.2, u))) / 0.8 * Math.PI); if (gl === 1) head.pitch -= 20 * D * k; else head.yaw += 8 * D * k * (rnd() < 0.5 ? 1 : -1) * 0 + 8 * D * k; }
  });
  check('5 min of normal head movement with +-5 deg noise: 0 false shoulder checks', sh().length === 0, { shoulder: sh().length, mirrors: events.filter((e) => e.kind === 'mirror').length }); }
// 9. eye glance (mode snapEye): calibrated zones; eyes plus a small head turn
{ SIM.opt.htMode = 'snapEye'; SIM.opt.htEye = { c: [0, 0], mirror: [-0.35, 0.3], mirrorL: [0.45, -0.05], mirrorR: [-0.5, -0.05] };
  const tryEye = (name, h, v, yawDeg, want, blink) => {
    reset(); run(0.4, (t) => { head.eyeH = ease(0, h, 0.2)(t); head.eyeV = ease(0, v, 0.2)(t); head.yaw = ease(0, yawDeg * D, 0.3)(t); head.blink = blink || 0; });
    run(0.5); const seen = events.filter((e) => e.kind === 'mirror').map((e) => e.look + '/' + e.src);
    run(0.6, (t) => { head.eyeH = ease(h, 0, 0.2)(t); head.eyeV = ease(v, 0, 0.2)(t); head.yaw = ease(yawDeg * D, 0, 0.3)(t); head.blink = 0; });
    check('eye glance: ' + name, want ? seen.length === 1 && seen[0].startsWith(want) : seen.length === 0, seen);
  };
  tryEye('to the left mirror zone + 7 deg head left -> left mirror', 0.45, -0.05, 7, 'mirrorL/eye');
  tryEye('to the right mirror zone + 7 deg head right -> right mirror', -0.5, -0.05, -7, 'mirrorR/eye');
  tryEye('to the interior mirror zone + 4 deg head right -> interior mirror', -0.35, 0.3, -4, 'mirror/eye');
  tryEye('left mirror zone but head turned right -> nothing', 0.45, -0.05, -7, null);
  tryEye('left mirror zone without head turn -> nothing', 0.45, -0.05, 0, null);
  tryEye('eyes closed (blink 0.8) -> nothing', 0.45, -0.05, 7, null, 0.8);
  SIM.opt.htEye = { c: [0, 0], mirror: [0.02, 0.03], mirrorL: [0.05, 0], mirrorR: [-0.04, 0] };
  tryEye('weak calibration (zones too close) switches eye mode off', 0.05, 0, 5, null);
  SIM.opt.htMode = 'snap'; SIM.opt.htEye = null; }
// 10. direct mode still works (continuous; shoulder check by turning far)
{ SIM.opt.htMode = 'direct'; reset(); run(0.8, (t) => { head.yaw = ease(0, 0.45, 0.35)(t); }); const a = P.lookAt; run(0.8, (t) => { head.yaw = ease(0.45, 0, 0.35)(t); });
  check('direct mode: 26 deg turn -> left shoulder check through the continuous curve', a === 'shL' && sh().length >= 1 && sh()[0].src === 'head', { at: a, ev: sh().map((e) => e.src) }); SIM.opt.htMode = 'snap'; }
// 11. event payload
{ reset(); run(0.3, (t) => { head.yaw = ease(0, 18 * D, 0.2)(t); }); const e = events[0];
  check('event payload: kind, side, look, src, t', e && e.kind === 'shoulder' && e.side === 'L' && e.look === 'shL' && e.src === 'snap' && typeof e.t === 'number', e); }
// 12. the default continuous mode ('direct', as in the first version)
{ SIM.opt.htMode = 'direct';
  const at = (deg, sec) => { reset(); let got = null; run(sec || 1.0, (t) => { head.yaw = ease(0, deg * D, 0.5)(t); if (P.lookAt && !got) got = P.lookAt; }); const y = P.lookYaw; run(0.8, (t) => { head.yaw = ease(deg * D, 0, 0.4)(t); }); run(0.8); return { got, y, end: P.lookYaw, ev: sh().map((e) => e.look) }; };
  let r = at(0, 2); check('direct: still head -> view still', Math.abs(r.y) < 0.02, r);
  r = at(15); check('direct: 15 deg left -> left mirror', r.got === 'mirrorL', r);
  r = at(26); check('direct: 26 deg left -> left shoulder check, view back after', r.ev.includes('shL') && Math.abs(r.end) < 0.1, r);
  r = at(-27); check('direct: 27 deg right -> right shoulder check (view past the passenger seat)', r.ev.includes('shR') && r.y < -1.8 && Math.abs(r.end) < 0.1, r);
  for (const side of [1, -1]) {
    reset(); const nm = side > 0 ? 'LEFT' : 'RIGHT'; let minS = 9, maxS = -9;
    const watch = () => { minS = Math.min(minS, side * P.lookYaw); };
    run(0.5, (t) => { head.yaw = ease(0, side * 40 * D, 0.45)(t); }); run(0.3);
    const mark = () => { maxS = Math.max(maxS, -side * P.lookYaw); };
    run(0.2, () => { head.yaw = -side * 30 * D; mark(); }); run(0.05, () => { head.yaw = side * 42 * D; mark(); }); run(0.3, mark);
    head.loseL = side > 0 ? 45 * D : 9; head.loseR = side < 0 ? -45 * D : -9; head.yaw = side * 70 * D; run(0.8, () => { watch(); mark(); });
    head.loseL = 9; head.loseR = -9; run(0.6, (t) => { head.yaw = ease(side * 45 * D, 0, 0.5)(t); mark(); }); run(1.0);
    check('direct: ' + nm + ' extreme turn, wrong-side frames and face loss -> never swings to the other side, holds the check while lost', maxS < 0.3 && minS > 1.2 && !sh().some((e) => e.look === (side > 0 ? 'shR' : 'shL')), { otherSideView: +maxS.toFixed(2), whileLost: +minS.toFixed(2), ev: sh().map((e) => e.look) });
  }
  SIM.opt.htMode = 'snap'; }
console.log(res.filter(Boolean).length + '/' + res.length + ' passed (snap)');
process.exitCode = res.every(Boolean) ? 0 : 1;
