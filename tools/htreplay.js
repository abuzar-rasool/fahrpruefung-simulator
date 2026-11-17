// Real-world head-tracking test: plays a recorded file (pause screen with ?debug, "Kopfdaten speichern")
// back through js/input/headtrack.js and lookStep() in js/sim/player.js, and prints every look the examiner would get.
//   node tools/htreplay.js <fahrsim-kopfdaten-....json> [--gain 4] [--mode snap|direct] [--trace]
// With --trace it also prints the head yaw / view yaw every 0.25 s. Same code as the page, no browser needed.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2), file = args.find((a) => !a.startsWith('--')), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
if (!file) { console.log('usage: node tools/htreplay.js <recording.json> [--gain 4] [--mode snap|direct] [--trace]'); process.exit(1); }
const rec = JSON.parse(fs.readFileSync(file, 'utf8')), F = rec.frames;
let now = 0; const events = [];
const ctx = { console, Math, JSON, performance: { now: () => now }, navigator: {}, document: {}, window: { dispatchEvent: (e) => events.push(e.detail) },
  CustomEvent: function (n, o) { this.detail = o.detail; }, SIM: { opt: { htGain: +opt('gain', (rec.opt && rec.opt.htGain) || 4), htCal: null, htMode: opt('mode', (rec.opt && rec.opt.htMode) || 'snap') } }, THREE: {}, MG: {} };
vm.createContext(ctx);
for (const f of ['core/util', 'input/headtrack']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', f + '.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/sim/player.js'), 'utf8') + ';this.P=P;this.lookStep=lookStep;this.HT=HT;inputLoadMap(null);', ctx);
const HT = ctx.HT, P = ctx.P;
Object.assign(P, { lookYaw: 0, lookPitch: 0, lookT: {}, lookPrev: null, lookHold: 0, padLook: null });
// One recorded frame -> a detection result with the same pose (htPose reads it back exactly)
let fi = 0;
const lm = []; for (let i = 0; i < 478; i++) lm.push({ x: 0.5, y: 0.5, z: 0 });
lm[234] = { x: 0.38, y: 0.5 }; lm[454] = { x: 0.62, y: 0.5 }; lm[10] = { x: 0.5, y: 0.3 }; lm[152] = { x: 0.5, y: 0.72 };
HT.fl = { detectForVideo() {
  const r = F[fi]; if (!r || r.length < 5) return { faceLandmarks: [] };
  const [, yaw, pitch, x, w, , gh, gv, bl] = r, cp = Math.cos(pitch);
  const d = [1, 0, 0, 0, 0, 1, 0, 0, Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp, 0, x * 100, 0, -50 / Math.max(0.05, w), 1];
  const out = { faceLandmarks: [lm], facialTransformationMatrixes: [{ data: d }] };
  if (gh != null) { const c = { eyeLookOutLeft: gh, eyeLookInRight: gh, eyeLookInLeft: 0, eyeLookOutRight: 0, eyeLookUpLeft: gv, eyeLookUpRight: gv, eyeLookDownLeft: 0, eyeLookDownRight: 0, eyeBlinkLeft: bl, eyeBlinkRight: bl }; out.faceBlendshapes = [{ categories: Object.entries(c).map(([categoryName, score]) => ({ categoryName, score })) }]; }
  return out;
} };
HT.on = true; HT.video = { readyState: 4 }; HT.f = ctx.htFilters();
{ const r = F.find((q) => q.length > 10 && q[9] != null); if (r) { HT.zero = { yaw: r[9], pitch: r[10], x: r[3], w: r[4], src: 'matrix' }; } }   // start where the page was
const t0 = F[0][0], deg = (r) => (r * 57.3).toFixed(0).padStart(4);
let nextTrace = 0, lostRun = 0;
console.log('recording: ' + F.length + ' frames, ' + ((F[F.length - 1][0] - t0) / 1000).toFixed(1) + ' s, ' + F.filter((r) => r.length < 5).length + ' without a face; gain ' + ctx.SIM.opt.htGain + ', mode ' + ctx.SIM.opt.htMode);
for (fi = 0; fi < F.length; fi++) {
  const tEnd = F[fi][0] - t0 + 1000, step = fi + 1 < F.length ? Math.max(1, F[fi + 1][0] - F[fi][0]) : 33;
  // the page runs at 60 fps and detects every >= 30 ms: give htTick the recorded time, then frames until the next one
  now = tEnd; HT.last = 0; ctx.htTick();
  for (let t = 0; t < step; t += 16.7) { now = tEnd + t; ctx.lookStep(1 / 60, HT); }
  if (args.includes('--trace') && now >= nextTrace) {
    nextTrace = now + 250; const r = F[fi];
    console.log(((now - 1000) / 1000).toFixed(2).padStart(7) + 's  head ' + (r.length < 5 ? ' --- ' : deg(r[1] - (HT.zero ? HT.zero.yaw : 0)) + '°') + '  view ' + deg(P.lookYaw) + '°  ' + (P.lookAt || ''));
  }
}
const ev = events.map((e) => ((e.t - 1000) / 1000).toFixed(2) + 's ' + e.look + '/' + e.src);
console.log('looks (' + events.length + '): ' + (ev.join(', ') || 'none'));
const n = (k) => events.filter((e) => e.look === k).length;
console.log('summary: shoulder L ' + n('shL') + ', R ' + n('shR') + ' | mirrors interior ' + n('mirror') + ', left ' + n('mirrorL') + ', right ' + n('mirrorR'));
if (rec.looks && rec.looks.length) console.log('the page saw (' + rec.looks.length + '): ' + rec.looks.map((e) => e.look + '/' + e.src).join(', '));
