'use strict';
// Application entry: starts a drive, runs the fixed-step simulation loop and draws each frame.
// Layers: core (map, rules) -> sim (car, traffic, examiner) -> render / ui / audio read the sim state.

function playerPose(x, z, h, v) { const keep = { ind: P.ind, gear: P.gear }; playerReset(x, z, h, v); if (v) { P.ind = 0; P.gear = 'D'; P.hand = false; } else Object.assign(P, { gear: keep.gear || 'D' }); }
function clearAround(x, z, r) { TR.veh = TR.veh.filter((w) => hyp(w.x - x, w.z - z) > r); TR.ab = TR.ab.filter((w) => w.dir < 0 || hyp(w.x - x, w.z - z) > r); TR.peds = TR.peds.filter((w) => hyp(w.x - x, w.z - z) > r); }
function startDrive(mode) {
  if (!newTownGate(mode)) return;   // a new town for each drive reloads the page (ui/seedui.js)
  busEmit('beforeDrive', mode);
  SIM.mode = mode; SIM.help = mode !== 'exam'; $('drive').classList.toggle('real', !SIM.help); setRng(Math.random); buildMap(); TR.density = +SIM.opt.dens;
  const e = MAP.edges[START.edge], c = e.poly.at(START.s), off = e.hw + 1.15;
  P.lookYaw = 0; P.lookPitch = 0; playerReset(c.x - c.dz * off, c.z + c.dx * off, Math.atan2(c.dz, c.dx), 0);
  trafficInit(P); exInit(mode === 'free' ? 'free' : 'exam', P); AP.on = false; if (mode === 'demo') { apStart(); P.hand = false; }
  EX.onSay = showInstr; EX.onFault = toast; EX.onFinish = () => { setTimeout(() => showReport(), 1800); };
  $('toasts').innerHTML = ''; $('chip').hidden = true; SIM.exList = []; SIM.lastFault = null; SIM.praiseT = -1e9; for (const id of ['menu', 'pause', 'crash', 'report', 'tip']) $(id).hidden = true; $('drive').hidden = false;
  SIM.state = 'drive'; SIM.acc = 0; obDriveStart(); audioInit(); if (audio && audio.ctx.state === 'suspended') audio.ctx.resume();
  updatePlayerNav(P); P.navEv.length = 0;
  if (mode === 'demo') showInstr('Vorführfahrt: Achte auf Blinker, Spiegel und Schulterblick.', 'Demonstration: watch the indicators, mirror and shoulder checks.', '▶');
  else if (mode === 'train') showInstr('Übungsfahrt auf der Prüfungsstrecke, mit Hilfen. Bitte fahren Sie los.', 'Practice drive on the test route, with help. Pull out when you are ready.', '›');
  else showInstr(mode === 'free' ? 'Freies Fahren. Bitte fahren Sie los, ich sage die Richtung an.' : 'Wir beginnen mit der Prüfungsfahrt. Bitte fahren Sie los.', mode === 'free' ? 'Free practice. Pull out when ready, I will give directions.' : 'We are starting the test drive. Please pull out when you are ready.', '›');
  busEmit('driveStart', mode);
}
function recover() {
  let done = false;
  if (EX.ab.zone != null || (P.x > AB.accel[0] && P.x < AB.decel[1] && P.z < AB.zOuterE + 3 && P.z > AB.zMedE - 3)) { playerPose(P.x - 15, AB.laneE[0], 0, ms(90)); clearAround(P.x, P.z, 110); done = true; }
  else {
    const e = (P.loc && P.loc.dist < 25 ? P.loc.e : null) || P.lastEdge;
    if (e) { const ln = e.lane[e.oneway ? 0 : P.dir || 0] || e.lane[0], s = clamp(ln.project(P.x, P.z).s - 10, 2, ln.len - 2), q = ln.at(s); playerPose(q.x, q.z, Math.atan2(q.dz, q.dx), 0); P.hand = false; clearAround(q.x, q.z, 28); done = true; }
  }
  if (!done) { const e = MAP.edges[START.edge], c = e.lane[0].at(20); playerPose(c.x, c.z, Math.atan2(c.dz, c.dx), 0); P.hand = false; clearAround(c.x, c.z, 28); }
  EX.crash = null; EX.ab.zone = null; EX.timers = {}; $('crash').hidden = true; SIM.state = 'drive'; updatePlayerNav(P); P.navEv.length = 0;
}
function step(dt) {
  if (AP.on) { apStep(dt, P); P.sv = AP.rev ? -P.v : P.v; if (AP.wheel != null) P.wheel += (AP.wheel - P.wheel) * 0.25; else P.wheel += (clamp(P.yawRate / Math.max(P.v, 2) * CAR.L * CAR.ratio, -WHEEL_MAX, WHEEL_MAX) - P.wheel) * 0.2; const t = EX.t; P.apLook = t - EX.look.shL < 0.05 ? 'shL' : t - EX.look.shR < 0.05 ? 'shR' : t - EX.look.mirror < 0.05 ? 'mirror' : null; }
  else { P.apLook = null; SIM.offroad = !!(P.loc && !P.jx && EX.ab.zone == null && P.loc.dist > P.loc.e.hw + 0.4 && !EX.inBay); playerStep(dt, { mouse: SIM.opt.steer === 'mouse', offroad: SIM.offroad, sens: SIM.opt.steerSens, isa: SIM.opt.isa && SIM.help ? (isFinite(EX.limitNow) ? EX.limitNow : 130) : 0, trans: SIM.opt.trans, wet: !!(SIM.env && SIM.env.wet), wheelDeg: SIM.opt.wheelDeg }, readControls()); }
  P.waitT = P.v < 0.3 ? P.waitT + dt : 0;
  const looks = lookStep(dt, HT); if (!AP.on) for (const k of looks) exLook(k);
  updatePlayerNav(P); trafficStep(dt); exStep(dt);
  // Comfort indicator: switches off by itself once an Autobahn lane change is complete
  if (EX.ab.zone != null && P.ind && !AP.on) { if (EX.t - EX.ab.lcT > 1.5 && EX.t - EX.ab.lcT < 1.7 && Math.abs(P.v * Math.sin(P.h)) < 0.3) P.ind = 0; }
  if (EX.teleport) { const T = EX.teleport; EX.teleport = null; playerPose(T.x, T.z, T.h, T.v); clearAround(T.x, T.z, T.clear || 30); updatePlayerNav(P); P.navEv.length = 0; EX.timers = {}; }
  if (EX.crash && SIM.state === 'drive') {
    if (AP.on) AP.on = false;
    sfx('crash'); SIM.state = 'crash'; $('crashDe').textContent = EX.crash.de; $('crashEn').textContent = EX.crash.en; $('crash').hidden = false;
  }
  busEmit('step', dt);
}
function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.min(0.1, (now - SIM.last) / 1000 || 0); SIM.last = now;
  htTick();
  if (SIM.state === 'onboard') obFrame(real);
  if (SIM.state === 'drive') {
    SIM.acc += real * SIM.speed; let n = 0; const cap = 4 * SIM.speed;
    while (SIM.acc >= DT && n < cap) { step(DT); SIM.acc -= DT; n++; if (SIM.state !== 'drive') break; }
    if (n >= cap) SIM.acc = 0;
    hudUpdate(); obHud();
  }
  audioUpdate(real); render();
}

// Start-up, in a fixed order: settings and controls, the town and the car, the menus, then the 3D view and the loop
function boot() {
  loadOpt(); bindOptions(); renderKeys(); bindInput(); MAP.seed = seedFromSearch(location.search); buildMap();
  const e = MAP.edges[START.edge], c = e.poly.at(START.s), off = e.hw + 1.15;
  playerReset(c.x - c.dz * off, c.z + c.dx * off, Math.atan2(c.dz, c.dx), 0); P.lookYaw = 0; P.lookPitch = 0;
  trafficInit(P); exInit('exam', P);
  loadModels(() => {
  init3D(); camApply(); loadKeyLayout(); seedUiInit();
  requestAnimationFrame(frame);
  });
  // Test hook: run the simulation faster than real time without drawing
  window.SIMDBG = { ff(sec) { const n = Math.round(sec / DT); for (let i = 0; i < n && SIM.state === 'drive'; i++) step(DT); return { t: EX.t, state: SIM.state, x: P.x, z: P.z, v: kmh(P.v), faults: EX.faults.map((f) => f.code + ':' + f.sev) }; } };
}
window.addEventListener('DOMContentLoaded', boot);
