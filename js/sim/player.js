'use strict';
// The player's car: controls, driving physics, cockpit, driver's-eye camera and mirrors.

// Compact automatic, roughly VW Golf sized. Origin of the car model is the rear axle.
const CAR = { L: 2.63, len: 4.3, wid: 1.8, cRear: 1.3, maxSteer: 0.61, ratio: 14.5, eye: [1.28, 1.24, -0.37] };
const WHEEL_MAX = CAR.maxSteer * CAR.ratio; // steering wheel angle at full lock (about 1.4 turns each way)

const ACTIONS = [
  ['gas', 'Gas', 'Accelerate', ['ArrowUp', 'KeyW']], ['brake', 'Bremse', 'Brake', ['ArrowDown', 'KeyS']],
  ['left', 'Links lenken', 'Steer left', ['ArrowLeft', 'KeyA']], ['right', 'Rechts lenken', 'Steer right', ['ArrowRight', 'KeyD']],
  ['indL', 'Blinker links', 'Indicator left', ['KeyQ']], ['indR', 'Blinker rechts', 'Indicator right', ['KeyE']],
  ['shL', 'Schulterblick links', 'Shoulder check left', ['KeyZ']], ['shR', 'Schulterblick rechts', 'Shoulder check right', ['KeyX']],
  ['mirror', 'Spiegelblick', 'Mirror check', ['KeyM']], ['gear', 'Gang D / N / R', 'Gear D / N / R', ['KeyR']],
  ['clutch', 'Kupplung (Schaltgetriebe)', 'Clutch (manual)', ['KeyC']], ['gearUp', 'Gang hoch', 'Shift up', ['KeyF']], ['gearDn', 'Gang runter', 'Shift down', ['KeyV']],
  ['hand', 'Handbremse', 'Handbrake', ['Space']], ['lights', 'Abblendlicht', 'Headlights', ['KeyL']], ['wiper', 'Scheibenwischer', 'Wipers', ['KeyJ']],
  ['lim', 'Geschwindigkeitsbegrenzer', 'Speed limiter', ['KeyB']], ['horn', 'Hupe', 'Horn', ['KeyH']], ['recenter', 'Kopf-Tracking zentrieren', 'Re-centre head tracking', ['KeyK']],
];
// Gamepad and wheel buttons arrive as virtual key codes ('Pad:gas' ...) so held actions work like keys
const INPUT = { held: new Set(), map: {}, mouseX: 0, pressed: [], pad: null };
// saved: the user's key bindings from storage; anything that is not a list of key codes falls back to the default
function inputLoadMap(saved) {
  for (const a of ACTIONS) {
    const own = saved && Array.isArray(saved[a[0]]) ? saved[a[0]].filter((c) => typeof c === 'string' && /^[A-Za-z0-9]{1,24}$/.test(c)) : null;
    INPUT.map[a[0]] = (own && own.length ? own : a[3]).concat(['Pad:' + a[0]]);
  }
}
const down = (act) => INPUT.map[act].some((c) => INPUT.held.has(c));

// P is the object the traffic and examiner logic see. x/z is the centre of the car.
const P = { len: CAR.len, wid: CAR.wid, isPlayer: true, navEv: [] };
function playerReset(x, z, h, v) {
  Object.assign(P, { x, z, h, v: v || 0, sv: v || 0, wheel: 0, throttle: 0, brakeIn: 0, gear: 'D', hand: !v, ind: 0, yawRate: 0, waitT: 0, jx: null, lastEdge: null, e: null, loc: null, apNode: null, apConn: null, conn: null, jn: null, horn: false, indArm: false, rpm: 850, gearNo: 1, shiftT: 0, limiter: 0, acc: 0, thrEff: 0, steerT: 0, lookYaw: P.lookYaw || 0, lookPitch: P.lookPitch || 0, lookT: {},
    clutch: 0, clEng: 1, mg: v ? (v < 9 ? 2 : v < 15 ? 3 : v < 21 ? 4 : v < 28 ? 5 : 6) : 0, stalled: false, stallN: 0, restartT: 0, abs: false, brakeDec: 0, lights: !!P.lights, wiper: !!P.wiper, grind: 0 });
  P.navEv.length = 0;
}

function playerAction(act) {
  if (act === 'indL') P.ind = P.ind === -1 ? 0 : -1;
  else if (act === 'indR') P.ind = P.ind === 1 ? 0 : 1;
  else if (act === 'hand') P.hand = !P.hand;
  else if (act === 'lights') P.lights = !P.lights;
  else if (act === 'wiper') P.wiper = !P.wiper;
  else if (act === 'gear') {
    if (P.manual) { if (P.clutch > 0.7) P.mg = P.mg === 0 ? 1 : 0; else P.gearDenied = 1.2; }
    else if (Math.abs(P.sv) < 0.4) P.gear = P.gear === 'D' ? 'N' : P.gear === 'N' ? 'R' : 'D'; else P.gearDenied = 1.2;
  } else if (act === 'gearUp' || act === 'gearDn') {
    const up = act === 'gearUp';
    if (P.manual) {
      // A gear only goes in with the clutch pressed; reverse only at a standstill
      if (P.clutch < 0.7) { P.gearDenied = 1.2; P.grind = 0.35; return; }
      const to = clamp(P.mg + (up ? 1 : -1), -1, 6);
      if ((to === -1 && Math.abs(P.sv) > 0.5) || (P.mg === -1 && up && P.sv < -0.5)) { P.gearDenied = 1.2; return; }
      P.mg = to;
    } else {
      const order = ['R', 'N', 'D'], i = order.indexOf(P.gear), to = order[clamp(i + (up ? 1 : -1), 0, 2)];
      if (to !== 'N' && P.gear !== to && Math.abs(P.sv) > 0.4) { P.gearDenied = 1.2; return; }
      P.gear = to;
    }
  } else if (act === 'lim') P.limiter = P.limiter ? 0 : Math.max(30, Math.round(kmh(Math.abs(P.sv)) / 10) * 10);
  if (act === 'indL' || act === 'indR') P.indArm = false;
}

// Seven-speed automatic: which gear the box would be in, and the engine speed that goes with it.
const GEAR_TOP = [0, 13, 23, 34, 46, 58, 70, 84]; // m/s at 6500 rpm in gears 1-7
function gearboxStep(dt) {
  const sp = Math.abs(P.sv); let g = P.gearNo || 1;
  if (P.gear !== 'D') { P.gearNo = 1; P.rpm += ((P.gear === 'R' ? 850 + sp / 11 * 5600 : 850 + P.throttle * 2200) - P.rpm) * Math.min(1, dt * 8); return; }
  const up = 1900 + P.throttle * 3300, dn = 1150 + P.throttle * 1500, rpmOf = (k) => sp / GEAR_TOP[k] * 6500;
  P.shiftT = Math.max(0, (P.shiftT || 0) - dt);
  if (!P.shiftT) { if (g < 7 && rpmOf(g) > up) { g++; P.shiftT = 0.45; } else if (g > 1 && rpmOf(g) < dn) { g--; P.shiftT = 0.35; } }
  P.gearNo = g;
  // Below about 1100 rpm the converter slips, so the engine never drops to a stall
  const tgt = Math.max(820 + P.throttle * (sp < 4 ? 1300 : 300), rpmOf(g));
  P.rpm += (tgt - P.rpm) * Math.min(1, dt * (P.shiftT ? 5 : 12));
}

// Six-speed manual with a clutch you have to feed in. Engine and car are two masses joined by
// the clutch: below the bite point nothing is passed on, around it the clutch slips, fully up
// it locks. Let it up too fast without gas and the engine is dragged under 450 rpm and stalls.
const MAN_TOP = [0, 12.5, 22, 33, 44, 55, 66], MAN_REV = 11; // m/s at 6500 rpm
function manualStep(dt, thr) {
  const g = P.mg, top = g < 0 ? MAN_REV : MAN_TOP[g] || 1, eng = clamp((0.68 - P.clutch) / 0.4, 0, 1);
  P.clEng = eng; P.gear = g < 0 ? 'R' : g === 0 ? 'N' : String(g); P.gearNo = Math.max(1, g);
  if (P.stalled) {
    P.rpm = Math.max(0, P.rpm - 3000 * dt);
    // Clutch fully down for a moment restarts the engine (as a start button with clutch interlock)
    P.restartT = P.clutch > 0.85 ? P.restartT + dt : 0; if (P.restartT > 0.6) { P.stalled = false; P.rpm = 1000; P.restartT = 0; }
    return 0;
  }
  const dirG = g < 0 ? -1 : 1, wheelRpm = g ? P.sv * dirG / top * 6500 : 0;
  const tq = (r) => 0.62 + 0.38 * Math.sin(clamp(r / 6800, 0, 1) * Math.PI);
  const idle = clamp((880 - P.rpm) / 220, 0, 1) * 0.38, fric = 0.06 + P.rpm / 6500 * 0.34;
  const Te = (P.rpm > 6600 ? 0 : thr * tq(P.rpm)) + idle - fric;
  const cap = eng * 1.5, gk = 3.4 * MAN_TOP[1] / top;
  let a = 0;
  if (!g || eng < 0.01) P.rpm += Te * 9000 * dt;
  else if (eng > 0.97 && Math.abs(P.rpm - wheelRpm) < 160 && Math.abs(Te) < cap) { P.rpm = wheelRpm; a = Te * gk * dirG; }
  else { const Tc = clamp((P.rpm - wheelRpm) * 0.004, -cap, cap); P.rpm += (Te - Tc) * 9000 * dt; a = Tc * gk * dirG; }
  P.rpm = clamp(P.rpm, 0, 6900);
  if (g && eng > 0.3 && P.rpm < 450) { P.stalled = true; P.stallN++; a = 0; }
  return a;
}

// Gamepads and wheels. A pad with the standard layout uses stick and triggers; anything else is
// treated as a wheel with pedals (Logitech G29/G920/G923, Thrustmaster ...): the rim angle is
// passed through 1:1 and pedal axes are found from their resting position or the learnt map.
function padRead() {
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter((g) => g && g.connected && g.axes.length >= 1) : [];
  const pad = pads.find((g) => g.mapping !== 'standard' && g.axes.length >= 3) || pads.find((g) => g.axes.length >= 2) || null;
  if (!pad) { INPUT.pad = null; return null; }
  const st = INPUT.pad && INPUT.pad.id === pad.id ? INPUT.pad : (INPUT.pad = { id: pad.id, rest: pad.axes.slice(), was: {}, wheel: pad.mapping !== 'standard' && pad.axes.length >= 3 });
  const out = { steer: null, gas: null, brake: null, clutch: null, wheel: st.wheel, look: null };
  const map = (SIM.opt && SIM.opt.padMap && SIM.opt.padMap.id === pad.id) ? SIM.opt.padMap : null;
  const pedal = (i) => (i == null || i >= pad.axes.length ? null : clamp(Math.abs(pad.axes[i] - (map && map.rest ? map.rest[i] : st.rest[i])) / (Math.abs(map && map.rest ? map.rest[i] : st.rest[i]) > 0.5 ? 2 : 1), 0, 1));
  const btn = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
  const H = INPUT.held, hold = (act, on) => (on ? H.add('Pad:' + act) : H.delete('Pad:' + act));
  if (st.wheel) {
    out.steer = pad.axes[0];
    const cand = []; for (let i = 1; i < pad.axes.length; i++) if (Math.abs(st.rest[i]) > 0.85) cand.push(i);
    const gi = map ? map.gas : cand[0], bi = map ? map.brake : cand[1], ci = map ? map.clutch : cand[2];
    out.gas = pedal(gi); out.brake = pedal(bi); out.clutch = pedal(ci);
    // Paddles: gears with the manual box, indicators with the automatic
    const pr = [[4, P.manual ? 'gearUp' : 'indR'], [5, P.manual ? 'gearDn' : 'indL'], [0, 'hand'], [1, 'mirror'], [2, 'lights'], [3, 'gear'], [6, 'shR'], [7, 'shL'], [8, 'lim'], [10, 'horn']];
    for (const [i, act] of pr) {
      const b = btn(i);
      if (['mirror', 'shL', 'shR', 'horn'].includes(act)) hold(act, b); else if (b && !st.was[i]) playerAction(act);
      st.was[i] = b;
    }
  } else {
    const rt = pad.buttons[7] ? pad.buttons[7].value : 0, lt = pad.buttons[6] ? pad.buttons[6].value : 0;
    if (rt > 0.03) out.gas = rt; if (lt > 0.03) out.brake = lt;
    if (Math.abs(pad.axes[0]) > 0.06) out.steer = Math.sign(pad.axes[0]) * Math.pow((Math.abs(pad.axes[0]) - 0.06) / 0.94, 1.7);
    out.look = pad.axes.length >= 4 && Math.abs(pad.axes[2]) > 0.15 ? -pad.axes[2] * 1.9 : null;
    for (const [i, act] of [[4, 'indL'], [5, 'indR'], [0, 'hand'], [3, 'gear'], [2, 'lim'], [12, 'gearUp'], [13, 'gearDn'], [9, 'lights']]) { const b = btn(i); if (b && !st.was[i]) playerAction(act); st.was[i] = b; }
    hold('mirror', btn(1)); hold('shL', btn(14)); hold('shR', btn(15)); hold('clutch', btn(10)); hold('horn', btn(11));
  }
  out.pad = pad; return out;
}
function padRumble(strong, weak, ms) {
  const pad = INPUT.pad && navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.id === INPUT.pad.id) : null;
  if (!pad || !pad.vibrationActuator || performance.now() - (INPUT.rumbleT || 0) < ms) return;
  INPUT.rumbleT = performance.now(); try { pad.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }); } catch (e) { /* not supported */ }
}

function playerStep(dt, opt) {
  // ----- pedals -----
  P.manual = opt.trans === 'manual';
  if (!P.manual && /^[0-6]$/.test(P.gear)) P.gear = 'D';
  if (P.manual && /^[DP]$/.test(P.gear)) { P.mg = 0; P.gear = 'N'; }
  const kick = INPUT.held.has('ShiftLeft') || INPUT.held.has('ShiftRight');
  const pad = padRead();
  let gasKey = down('gas'), brkKey = down('brake'), steerIn = (down('right') ? 1 : 0) - (down('left') ? 1 : 0), analog = null, direct = null;
  const gasA = pad && pad.gas != null && pad.gas > 0.02 ? pad.gas : null, brkA = pad && pad.brake != null && pad.brake > 0.02 ? pad.brake : null;
  if (pad && pad.steer != null) { if (pad.wheel) direct = pad.steer * (opt.wheelDeg || 900) / 2 * Math.PI / 180; else analog = pad.steer; }
  P.padLook = pad ? pad.look : null;
  // A key is on or off, a pedal is not. The foot goes down progressively while the key is held:
  // quickly to a light touch, then more slowly, so short presses give fine control.
  if (gasA != null) P.throttle += clamp(gasA - P.throttle, -6 * dt, 6 * dt);
  else if (gasKey) { const top = kick ? 1 : 0.82; P.throttle += (P.throttle < 0.3 ? 1.5 : 0.55) * dt; if (kick) P.throttle += 2.5 * dt; P.throttle = Math.min(top, P.throttle); }
  else P.throttle = Math.max(0, P.throttle - 3.2 * dt);
  // Brake pedal: a tap is a light touch, holding pushes through to full braking in about 0.6 s
  if (brkA != null) P.brakeIn += clamp(brkA - P.brakeIn, -8 * dt, 8 * dt);
  else if (brkKey) { P.brakeT = (P.brakeT || 0) + dt; P.brakeIn = Math.min(1, P.brakeIn + (P.brakeIn < 0.4 ? 1.6 : 1.5) * dt * (kick ? 4 : 1)); }
  else { P.brakeT = 0; P.brakeIn = Math.max(0, P.brakeIn - 5 * dt); }
  // Clutch: the key pushes the pedal down quickly; let go and it comes up steadily, slowest
  // around the bite point so the car can be started smoothly from the keyboard
  const clA = pad && pad.clutch != null ? pad.clutch : null;
  if (clA != null && (clA > 0.02 || !down('clutch'))) P.clutch += clamp(clA - P.clutch, -8 * dt, 8 * dt);
  else if (down('clutch')) P.clutch = Math.min(1, P.clutch + 7 * dt);
  else P.clutch = Math.max(0, P.clutch - (P.clutch > 0.62 ? 2.2 : P.clutch > 0.25 ? 0.75 : 2.5) * dt);
  if (!P.manual) P.clutch = 0;
  P.horn = down('horn');
  if (P.gearDenied > 0) P.gearDenied -= dt; if (P.grind > 0) P.grind -= dt;
  // Speed limiter, as fitted to most current cars: the engine will not push past the set speed
  let thr = P.throttle;
  // The manual limiter wins; otherwise the speed-limit assist follows the limit of the road
  const limK = P.limiter || opt.isa || 0; let overLim = 0; P.limEff = limK;
  if (limK && !kick) { const over = Math.abs(P.sv) - ms(limK - 1); if (over > -1.2) thr *= clamp(-over / 1.2, 0, 1); overLim = P.manual ? 0 : clamp(over * 0.9, 0, 1.3); }
  P.thrEff = thr;

  // ----- steering wheel -----
  const sp = Math.abs(P.sv);
  if (opt.mouse) { const mx = INPUT.mouseX, dz = 0.03; analog = Math.abs(mx) < dz ? 0 : Math.sign(mx) * Math.pow(Math.min(1, (Math.abs(mx) - dz) / (1 - dz)), 1.5); }
  if (direct != null) { P.wheel = clamp(direct * (opt.sens || 1), -WHEEL_MAX, WHEEL_MAX); P.steerT = 0; }
  else if (analog != null) {
    const tgt = analog * (opt.sens || 1) * Math.min(WHEEL_MAX, CAR.ratio * Math.atan(CAR.L * 7 / Math.max(sp * sp, 1)) * 1.3);
    P.wheel += clamp(tgt - P.wheel, -11 * dt, 11 * dt); P.steerT = 0;
  } else {
    // Keyboard. Hands start a turn gently and wind on faster the longer the key is held; the
    // wheel turns more slowly and less far at speed. Let go and the tyres pull it back to
    // centre, harder the faster the car is going. At a standstill it stays where it was left.
    const lim = Math.min(WHEEL_MAX, CAR.ratio * Math.atan(CAR.L * 4.6 / Math.max(sp * sp, 1)));
    if (steerIn) {
      P.steerT = P.steerDir === steerIn ? (P.steerT || 0) + dt : 0; P.steerDir = steerIn;
      const ramp = 0.3 + 0.7 * Math.min(1, P.steerT / 0.4), against = P.wheel * steerIn < -0.04;
      const rate = (0.6 + 5.6 / (1 + (sp / 8) * (sp / 8))) * ramp * (opt.sens || 1);
      P.wheel += steerIn * (against ? Math.max(rate, 2.4 + sp * 0.12) : rate) * dt;
      if (Math.abs(P.wheel) > lim) P.wheel -= Math.sign(P.wheel) * Math.min(Math.abs(P.wheel) - lim, 9 * dt);
    } else {
      P.steerT = 0; P.steerDir = 0;
      const k = clamp(sp * 0.5, 0, 5.5), back = (Math.abs(P.wheel) * k + Math.min(sp, 3) * 0.25) * dt;
      P.wheel = Math.abs(P.wheel) <= back ? 0 : P.wheel - Math.sign(P.wheel) * back;
    }
  }
  P.wheel = clamp(P.wheel, -WHEEL_MAX, WHEEL_MAX);
  // Indicator cancels itself after the wheel has been turned and comes back
  if (P.ind) { if (P.wheel * P.ind > 1.1) P.indArm = true; else if (P.indArm && P.wheel * P.ind < 0.25) { P.ind = 0; P.indArm = false; } }

  // ----- longitudinal -----
  const grip = opt.wet ? 6.6 : 9.6;
  let a = 0;
  if (P.manual) a = manualStep(dt, thr);
  else {
    const fwd = P.gear === 'D' ? 1 : P.gear === 'R' ? -1 : 0;
    if (fwd) {
      const eng = Math.min(3.4, 60 / Math.max(sp, 1)) * thr * (fwd < 0 ? (sp > 5 ? 0 : 0.55) : 1) * (P.shiftT > 0.2 ? 0.35 : 1);
      // Torque converter creep: the car rolls at walking pace with no foot on either pedal
      const creep = thr < 0.02 && sp < 2.2 ? 1.3 * (1 - sp / 2.2) : 0;
      a = fwd * (eng + creep);
    }
  }
  // Brakes: progressive pedal, ABS holds the tyres just below the grip limit (felt as a pulse)
  const want = (0.3 * P.brakeIn + 0.7 * P.brakeIn * P.brakeIn) * 10.2;
  P.abs = want > grip * 0.97 && sp > 1.5;
  P.brakeDec = P.abs ? grip * (0.93 + 0.05 * Math.sin(TR.time * 75)) : want;
  if (P.abs) padRumble(0.25, 0.6, 90);
  // Engine braking with the automatic: lower gears hold back more
  const engBrake = !P.manual && thr < 0.02 && P.gear === 'D' && sp > 2.5 ? 0.18 + 0.5 / P.gearNo + 0.006 * sp : 0;
  const res = (0.00029 * sp * sp + 0.11 + engBrake + (opt.offroad ? 2.5 : 0) + overLim + P.brakeDec + (P.hand ? 6 : 0)) * dt;
  if (opt.offroad && sp > 2) padRumble(0.5, 0.3, 120);
  let v = P.sv + a * dt; v = Math.abs(v) <= res ? 0 : v - Math.sign(v) * res;
  P.acc = (v - P.sv) / dt; P.sv = v; P.v = Math.abs(v);
  if (!P.manual) gearboxStep(dt);

  // ----- kinematic bicycle model with a grip limit -----
  let yaw = v / CAR.L * Math.tan(P.wheel / CAR.ratio);
  const latMax = opt.wet ? 6.2 : 8.5, lat = Math.abs(v * yaw); if (lat > latMax) yaw *= latMax / lat;
  const rx = P.x - Math.cos(P.h) * CAR.cRear, rz = P.z - Math.sin(P.h) * CAR.cRear;
  P.h = wrapPi(P.h + yaw * dt); P.yawRate = yaw;
  P.x = rx + Math.cos(P.h) * (CAR.cRear + v * dt) - 0; P.z = rz + Math.sin(P.h) * (CAR.cRear + v * dt);
}

// Where the driver is looking. Returns events for the examiner via exLook.
// Directions (lookYaw, lookPitch) of the three mirrors from the driver's eye; left is positive yaw.
const LOOK_AT = { mirror: [-0.72, 0.2], mirL: [0.7, -0.2], mirR: [-1.07, -0.13] };
function lookStep(dt, ht) {
  let ty = 0, tp = 0, fast = 12;
  const htOn = !!(ht && ht.on && ht.face);
  // Snap-Look (headtrack.js): a running animated shoulder check overrides the head curve; its start counts at once
  const sv = htOn && typeof htSnapView === 'function' ? htSnapView(performance.now()) : null;
  const snapNow = htOn && ht.snapPending ? ht.snapPending : null; if (ht && ht.snapPending) ht.snapPending = null;
  if (htOn) { ty = sv ? sv.yaw : ht.yaw; tp = sv ? sv.pitch : ht.pitch; fast = sv ? 30 : 18; }
  if (ht && ht.on && typeof HT_CFG !== 'undefined') { const u = sv ? sv.u * Math.sign(sv.yaw) : 0; ht.leanX = (ht.leanB || 0) + u * HT_CFG.lean; ht.leanF = (ht.leanFB || 0) + Math.abs(u) * HT_CFG.leanF; }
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
    const ev = { kind: k[0] === 's' ? 'shoulder' : 'mirror', side: k === 'shL' || k === 'mirrorL' ? 'L' : k === 'shR' || k === 'mirrorR' ? 'R' : 'I', look: k, src, t: tNow, simT: typeof EX !== 'undefined' && EX ? EX.t : null };
    (P.lookLog || (P.lookLog = [])).push(ev); if (P.lookLog.length > 60) P.lookLog.shift();
    try { window.dispatchEvent(new CustomEvent('fahrsim:look', { detail: ev })); } catch (e) { /* no window (tests) */ }
  }
  if (P.lookAt) { P.lookEvLast = P.lookAt; P.lookEvT = tNow; }
  P.lookEvPrev = P.lookAt;
  return out;
}

// ---------- cockpit ----------
function buildCockpit(car, renderer) {
  const g = new THREE.Group(); car.add(g);
  const M = (c) => new THREE.MeshLambertMaterial({ color: c });
  const dark = M(0x1d1f22), darker = M(0x121315), paint = M(0x2c4d78), liner = M(0x2b2d31), seat = M(0x26282c);
  const box = (m, sx, sy, sz, x, y, z, rz) => { const o = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); o.position.set(x, y, z); if (rz) o.rotation.z = rz; g.add(o); return o; };
  const beam = (m, a, b, t) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), o = new THREE.Mesh(new THREE.BoxGeometry(t, va.distanceTo(vb), t), m);
    o.position.copy(va).add(vb).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize()); g.add(o);
  };
  const model = MG.cockpit, part = (n) => (model ? model.getObjectByName(n) : null);
  if (!model) {
  box(paint, 1.3, 0.05, 1.72, 2.86, 0.84, 0, -0.08);                      // bonnet
  box(dark, 0.62, 0.3, 1.7, 2.0, 0.8, 0); box(darker, 0.5, 0.04, 1.7, 2.06, 0.965, 0); // dashboard
  box(darker, 0.2, 0.1, 0.44, 1.86, 0.98, -0.37);                      // instrument hood
  box(dark, 0.3, 0.2, 0.26, 1.72, 0.72, 0.0);                            // centre console
  for (const s of [-1, 1]) {
    beam(dark, [2.22, 0.95, s * 0.8], [1.56, 1.5, s * 0.67], 0.075);    // A pillar
    beam(dark, [0.92, 0.97, s * 0.85], [0.88, 1.49, s * 0.72], 0.1);    // B pillar
    beam(dark, [-0.42, 0.97, s * 0.84], [-0.08, 1.49, s * 0.68], 0.16); // C pillar
    box(dark, 3.0, 0.62, 0.07, 0.75, 0.66, s * 0.87);                   // doors below the window line
    box(dark, 2.3, 0.05, 0.06, 0.6, 1.49, s * 0.7);                     // roof rail
  }
  box(liner, 2.55, 0.03, 1.42, 0.4, 1.515, 0); box(dark, 0.1, 0.07, 1.36, 1.6, 1.48, 0); box(dark, 0.12, 0.07, 1.34, -0.1, 1.49, 0);
  box(dark, 0.5, 0.62, 1.66, -0.62, 0.66, 0);                           // parcel shelf / boot
  box(seat, 0.13, 0.62, 0.48, 0.97, 0.93, 0.37); box(seat, 0.1, 0.2, 0.26, 0.95, 1.36, 0.37); box(seat, 0.14, 0.52, 1.36, -0.14, 0.9, 0);
  box(dark, 2.9, 0.06, 1.7, 0.75, 0.36, 0);
  }
  // Steering wheel: the tilted column, then the wheel turning about its own axis (local z)
  const tilt = new THREE.Group(); tilt.position.set(1.7, 0.93, -0.37); tilt.rotation.z = -0.5; g.add(tilt);
  const yawG = new THREE.Group(); yawG.rotation.y = -Math.PI / 2; tilt.add(yawG);
  const spin = new THREE.Group(); yawG.add(spin);
  let hands = null, stalk = null, hbrake = null, body = null;
  if (model) {
    // Interior modelled and lit in Blender (tools/cockpit.py). Colours of untextured glTF materials are
    // already linear; main.js converts every plain colour once more, so undo that in advance here.
    model.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (!m.map && !m.vertexColors && !m.userData.lin) { m.color.convertLinearToSRGB(); m.userData.lin = true; } });
    g.add(model);
    // Wheel-frame parts keep their own node transforms (a mesh quantizer may have put offsets there)
    const w = part('Wheel'); if (w) spin.add(w);
    const col = part('Column'); if (col) yawG.add(col);
    const hm = part('Hands'); if (hm) { hands = new THREE.Group(); yawG.add(hands); hands.add(hm); }
    stalk = part('IndPivot'); if (stalk) yawG.add(stalk);
    hbrake = part('HbPivot'); body = part('Body');
  } else {
  const rim = M(0x0c0c0d);
  spin.add(new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.017, 10, 40), rim));
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 20), dark); hub.rotation.x = Math.PI / 2; spin.add(hub);
  for (const a of [0, Math.PI, -Math.PI / 2]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.018), dark); s.position.set(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0); s.rotation.z = a; spin.add(s); }
  const mk = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.02, 0.036), M(0xb8b8b8)); mk.position.set(0, 0.18, 0); spin.add(mk);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 10), darker); col.rotation.x = Math.PI / 2; col.position.z = -0.15; yawG.add(col);
  }

  // Mirrors: each one is a small camera looking backwards, drawn on glass of the right shape facing the
  // driver, in a housing. Door mirror glass: flat top, rounded outer end, bottom rising towards the car.
  const eye = new THREE.Vector3(...CAR.eye), mirrors = [];
  const outline = (w, h, kind, outer) => {
    const s = new THREE.Shape(), q = (x, y) => new THREE.Vector2(x * w / 2 * outer, y * h / 2);
    if (kind === 'door') {
      const pts = [q(-1, 0.86), q(-0.2, 0.97), q(0.62, 1), q(0.93, 0.78), q(1, 0.2), q(0.93, -0.5), q(0.68, -0.92), q(0.1, -1), q(-0.62, -0.8), q(-0.96, -0.45), q(-1, 0.2)];
      s.moveTo(pts[0].x, pts[0].y); s.splineThru(pts.slice(1).concat([pts[0]]));
    } else {
      const r = h * 0.48, x0 = w / 2 - r;
      s.moveTo(-x0, h / 2); s.lineTo(x0, h / 2); s.quadraticCurveTo(w / 2, h / 2, w / 2, 0); s.quadraticCurveTo(w / 2, -h / 2, x0 - r * 0.4, -h / 2 * 0.96);
      s.lineTo(-x0 + r * 0.4, -h / 2 * 0.96); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2, 0); s.quadraticCurveTo(-w / 2, h / 2, -x0, h / 2);
    }
    return s;
  };
  const shapeGeo = (shape, flip) => {
    const geo = new THREE.ShapeGeometry(shape, 24); geo.computeBoundingBox(); const b = geo.boundingBox, uv = geo.attributes.uv, pos = geo.attributes.position;
    for (let i = 0; i < uv.count; i++) { const u = (pos.getX(i) - b.min.x) / (b.max.x - b.min.x); uv.setXY(i, flip ? 1 - u : u, (pos.getY(i) - b.min.y) / (b.max.y - b.min.y)); }
    return geo;
  };
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x121315, roughness: 0.55 }), capMat = new THREE.MeshStandardMaterial({ color: 0x2c4d78, roughness: 0.32, metalness: 0.35 });
  const mirror = (w, h, at, yaw, fov, rw, rh, kind, outer) => {
    const rt = new THREE.WebGLRenderTarget(rw, rh, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cam = new THREE.PerspectiveCamera(fov, w / h, 0.3, 420);
    cam.position.copy(at); cam.rotation.order = 'YXZ'; cam.rotation.y = Math.PI / 2 + yaw; cam.rotation.x = -0.03; car.add(cam);
    // Glass sits in front of its housing along the line of sight to the driver
    const dir = eye.clone().sub(at).normalize(), mm = new THREE.ShaderMaterial({ uniforms: { map: { value: rt.texture }, blur: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // out of the line of sight a mirror is only a soft, dull patch (peripheral vision); it clears when looked at
      fragmentShader: 'uniform sampler2D map; uniform float blur; varying vec2 vUv; void main(){ vec3 c = texture2D(map, vUv, blur * 4.2).rgb; c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * 0.8 + 0.03, blur * 0.55) * 0.87; gl_FragColor = vec4(pow(c, vec3(0.4545)), 1.0); }' });
    mm.userData.rt = true;
    const pl = new THREE.Mesh(shapeGeo(outline(w, h, kind, outer), true), mm); pl.position.copy(at).addScaledVector(dir, 0.006); g.add(pl); pl.lookAt(eye);
    const hs = new THREE.Group(); hs.position.copy(at); g.add(hs); hs.lookAt(eye);
    const rim = 0.006, deep = kind === 'door' ? 0.07 : 0.026, bt = deep * 0.4;
    const ring = new THREE.ExtrudeGeometry(outline(w + rim * 2, h + rim * 2, kind, outer), { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 20 });
    ring.translate(0, 0, -0.014); hs.add(new THREE.Mesh(ring, housingMat));
    const shell = new THREE.ExtrudeGeometry(outline(w + rim * 2, h + rim * 2, kind, outer), { depth: deep, bevelEnabled: true, bevelThickness: bt, bevelSize: 0.005, bevelSegments: 4, curveSegments: 20 });
    shell.translate(0, 0, -deep - bt - 0.006); hs.add(new THREE.Mesh(shell, kind === 'door' ? capMat : housingMat));
    if (kind !== 'door') {
      // What the inside mirror also shows: the edges of the rear window and the rear headrests
      const oc = document.createElement('canvas'); oc.width = 512; oc.height = 132; const x = oc.getContext('2d'), W = 512, H = 132;
      x.filter = 'blur(3px)'; x.fillStyle = '#7d7a74';
      x.beginPath(); x.moveTo(0, 0); x.lineTo(W, 0); x.lineTo(W, H); x.lineTo(W - 34, H); x.quadraticCurveTo(W - 44, 30, W - 70, 14); x.lineTo(70, 14); x.quadraticCurveTo(44, 30, 34, H); x.lineTo(0, H); x.closePath(); x.fill();
      x.fillStyle = '#2b2c2f'; x.fillRect(0, H - 16, W, 16);
      for (const cx of [W * 0.2, W * 0.8]) { x.beginPath(); x.ellipse(cx, H + 6, 58, 40, 0, Math.PI, 0); x.fill(); }
      const ot = new THREE.CanvasTexture(oc), ov = new THREE.Mesh(pl.geometry, new THREE.MeshBasicMaterial({ map: ot, transparent: true, depthWrite: false }));
      ov.position.z = 0.0006; pl.add(ov);
    }
    mirrors.push({ rt, cam, pl, hs, at, yaw, mm, key: ['mirror', 'mirrorL', 'mirrorR'][mirrors.length] });
  };
  const anchor = (n, d) => { const o = part(n); return o ? o.position.clone() : new THREE.Vector3(...d); };
  mirror(0.25, 0.064, anchor('MirrorI', [1.83, 1.43, 0]), 0, 12.5, 512, 128, 'inside', 1);
  mirror(0.185, 0.115, anchor('MirrorL', [2.0, 1.03, -0.99]), -0.16, 15, 512, 256, 'door', -1);
  mirror(0.185, 0.115, anchor('MirrorR', [2.0, 1.03, 0.99]), 0.16, 15, 512, 256, 'door', 1);
  if (!model) { box(dark, 0.05, 0.05, 0.1, 2.02, 1.0, -0.92); box(dark, 0.05, 0.05, 0.1, 2.02, 1.0, 0.92); box(dark, 0.03, 0.06, 0.03, 1.8, 1.49, 0); }
  // Instrument cluster and the centre screen, both drawn on canvases
  const dc = document.createElement('canvas'); dc.width = 1024; dc.height = 384; const dtex = new THREE.CanvasTexture(dc);
  dtex.anisotropy = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  const sc = document.createElement('canvas'); sc.width = 1024; sc.height = 592; const stex = new THREE.CanvasTexture(sc); stex.anisotropy = dtex.anisotropy;
  const clusterM = new THREE.MeshBasicMaterial({ map: dtex }), screenM = new THREE.MeshBasicMaterial({ map: stex });
  const cl = part('ClusterScreen'), cs = part('CenterScreen');
  if (cl) { cl.material = clusterM; dtex.flipY = false; } else { const dpl = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.135), clusterM); dpl.position.set(1.735, 0.99, -0.37); g.add(dpl); dpl.lookAt(eye); }
  if (cs) { cs.material = screenM; stex.flipY = false; }
  g.traverse((o) => o.layers.set(1));
  // The car's own flanks and wheels: only there to be seen in the door mirrors
  if (body) body.traverse((o) => o.layers.set(0));
  // Moving parts, updated every frame just before drawing
  let last = performance.now(), stalkA = 0, hbA = 0, handA = 0;
  const scene = car.parent, prev = scene && scene.onBeforeRender;
  const tick = () => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); if (dt <= 0) return; last = now;
    // Hands turn with the wheel for about a quarter turn, then let go and take a new grip (hand over hand)
    if (hands) hands.visible = !(typeof SIM !== 'undefined' && SIM.opt && SIM.opt.hands === false);
    if (hands) { const span = 0.9, w = -(P.wheel || 0), t = w - Math.round(w / span) * span; handA += (t - handA) * Math.min(1, dt * 16); hands.rotation.z = handA; hands.updateMatrixWorld(true); }
    // sharpens smoothly as the gaze approaches: clear from d = 0.75 inwards, fully soft beyond 1.5
    for (const m of mirrors) { const d = P.lookAt === m.key ? 0 : P.lookD ? P.lookD[m.key] : 9, u = clamp((d - 0.75) / 0.75, 0, 1), on = u * u * (3 - 2 * u); m.mm.uniforms.blur.value += (on - m.mm.uniforms.blur.value) * Math.min(1, dt * 12); }
    if (stalk) { stalkA += ((P.ind > 0 ? -0.15 : P.ind < 0 ? 0.15 : 0) - stalkA) * Math.min(1, dt * 18); stalk.rotation.z = stalkA; stalk.updateMatrixWorld(true); }
    if (hbrake) { hbA += ((P.hand ? 0.3 : 0) - hbA) * Math.min(1, dt * 14); hbrake.rotation.z = hbA; hbrake.updateMatrixWorld(true); }
  };
  if (scene) scene.onBeforeRender = function () { if (prev) prev.apply(this, arguments); tick(); };
  return { group: g, spin, mirrors, dash: { ctx: dc.getContext('2d'), tex: dtex, sctx: sc.getContext('2d'), stex, bg: null, t: 0 } };
}

// Instrument cluster: two round dials with tell-tales and a centre display, like a current compact.
function dashDraw(dash, blink) {
  const W = 1024, H = 384, g = dash.ctx, A0 = Math.PI * 0.75, SW = Math.PI * 1.5, R = 150, CY = 196, CL = 196, CR = W - 196;
  const ang = (f) => A0 + clamp(f, 0, 1) * SW;
  if (!dash.bg) {
    // Static faces drawn once
    const c = document.createElement('canvas'); c.width = W; c.height = H; const b = c.getContext('2d'); dash.bg = c;
    const grd = b.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, '#0b0d10'); grd.addColorStop(1, '#040506'); b.fillStyle = grd; b.fillRect(0, 0, W, H);
    b.textAlign = 'center'; b.textBaseline = 'middle';
    const face = (cx, max, major, minor, label, red, unit) => {
      const rg = b.createRadialGradient(cx, CY, 20, cx, CY, R + 14); rg.addColorStop(0, '#15191e'); rg.addColorStop(0.85, '#0c0e11'); rg.addColorStop(1, '#050607');
      b.fillStyle = rg; b.beginPath(); b.arc(cx, CY, R + 14, 0, TAU); b.fill();
      b.lineWidth = 2; b.strokeStyle = '#2c333b'; b.beginPath(); b.arc(cx, CY, R + 12, 0, TAU); b.stroke();
      b.lineWidth = 3; b.strokeStyle = '#59636e'; b.beginPath(); b.arc(cx, CY, R, A0, A0 + SW); b.stroke();
      if (red) { b.lineWidth = 7; b.strokeStyle = '#c0182a'; b.beginPath(); b.arc(cx, CY, R - 4, ang(red / max), A0 + SW); b.stroke(); }
      for (let v = 0; v <= max + 1e-6; v += minor) {
        const a = ang(v / max), big = Math.abs(v / major - Math.round(v / major)) < 1e-6, r1 = big ? R - 20 : R - 10;
        b.strokeStyle = red && v >= red ? '#ff4050' : big ? '#e8ecf0' : '#8c96a0'; b.lineWidth = big ? 4 : 2;
        b.beginPath(); b.moveTo(cx + Math.cos(a) * R, CY + Math.sin(a) * R); b.lineTo(cx + Math.cos(a) * r1, CY + Math.sin(a) * r1); b.stroke();
        if (big) { b.fillStyle = red && v >= red ? '#ff5060' : '#e8ecf0'; b.font = '600 26px Arial'; b.fillText(String(label(v)), cx + Math.cos(a) * (R - 44), CY + Math.sin(a) * (R - 44)); }
      }
      b.fillStyle = '#8c96a0'; b.font = '15px Arial'; b.fillText(unit, cx, CY + 58);
    };
    face(CL, 7000, 1000, 250, (v) => v / 1000, 6000, '1/min x1000');
    face(CR, 240, 20, 10, (v) => (v % 40 === 0 ? v : ''), 0, 'km/h');
    // small fuel and coolant scales inside the dials
    for (const [cx, s1, s2] of [[CL, 'C', 'H'], [CR, 'E', 'F']]) {
      b.lineWidth = 3; b.strokeStyle = '#3a434c'; b.beginPath(); b.arc(cx, CY + 100, 46, Math.PI * 1.2, Math.PI * 1.8); b.stroke();
      b.fillStyle = '#6c7680'; b.font = '13px Arial'; b.fillText(s1, cx - 44, CY + 70); b.fillText(s2, cx + 44, CY + 70);
    }
    b.fillStyle = '#6c7680'; b.font = '15px Arial'; b.fillText('⛽', CR, CY + 82); b.fillText('🌡', CL, CY + 82);
    b.strokeStyle = '#1c2228'; b.lineWidth = 2; b.strokeRect(372, 60, 280, 270);
  }
  g.drawImage(dash.bg, 0, 0); g.textAlign = 'center'; g.textBaseline = 'middle';
  const needle = (cx, f) => {
    const a = ang(f); g.save(); g.shadowColor = 'rgba(255,70,40,0.9)'; g.shadowBlur = 12; g.strokeStyle = '#ff4a26'; g.lineCap = 'round';
    g.lineWidth = 6; g.beginPath(); g.moveTo(cx - Math.cos(a) * 18, CY - Math.sin(a) * 18); g.lineTo(cx + Math.cos(a) * (R - 6), CY + Math.sin(a) * (R - 6)); g.stroke(); g.restore();
    g.fillStyle = '#1d2228'; g.beginPath(); g.arc(cx, CY, 17, 0, TAU); g.fill(); g.strokeStyle = '#3d4650'; g.lineWidth = 2; g.stroke();
  };
  const small = (cx, f, warn) => { const a = Math.PI * 1.2 + clamp(f, 0, 1) * Math.PI * 0.6; g.strokeStyle = warn ? '#ff4050' : '#e8ecf0'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx + Math.cos(a) * 34, CY + 100 + Math.sin(a) * 34); g.lineTo(cx + Math.cos(a) * 50, CY + 100 + Math.sin(a) * 50); g.stroke(); };
  const spd = kmh(P.v || 0);
  needle(CL, (P.rpm || 850) / 7000); needle(CR, spd / 240);
  small(CL, Math.min(0.5, 0.15 + (TR.time || 0) / 400)); small(CR, 0.72);
  // centre display
  g.fillStyle = '#f4f6f8'; g.font = 'bold 92px Arial'; g.fillText(String(Math.round(spd)), W / 2, 160);
  g.font = '20px Arial'; g.fillStyle = '#8c96a0'; g.fillText('km/h', W / 2, 214);
  const gear = P.gear === 'D' ? 'D' + (P.gearNo || 1) : P.gear;
  g.font = 'bold 34px Arial'; g.fillStyle = P.gear === 'R' ? '#ffffff' : '#2fd0ff'; g.fillText(gear, W / 2, 270);
  g.font = '18px Arial'; g.fillStyle = '#6c7680';
  for (const [i, s] of ['P', 'R', 'N', 'D'].entries()) { g.fillStyle = s === P.gear || (s === 'P' && P.hand && P.v < 0.1 && P.gear === 'N') ? '#e8ecf0' : '#4a535c'; g.fillText(s, W / 2 - 54 + i * 36, 306); }
  const d = new Date(); g.fillStyle = '#9aa4ae'; g.font = '19px Arial'; g.fillText(String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + '    12 °C', W / 2, 82);
  // Driver aids only when training with help (SIM.help): the real exam car shows no recognised limit and no ISA;
  // a limiter the driver set by hand (LIM) stays, as in any car
  const aids = typeof SIM === 'undefined' || SIM.help !== false;
  // speed limiter / limit assist, with the usual gauge-and-arrow symbol
  if (P.limEff && (aids || P.limiter)) {
    const x = W / 2 - 66, y = 352; g.strokeStyle = '#3ecf73'; g.lineWidth = 3; g.beginPath(); g.arc(x, y + 4, 13, Math.PI, 0); g.stroke();
    g.beginPath(); g.moveTo(x, y + 4); g.lineTo(x + 8, y - 6); g.stroke();
    g.fillStyle = '#3ecf73'; g.font = 'bold 22px Arial'; g.textAlign = 'left'; g.fillText((P.limiter ? 'LIM ' : 'ISA ') + P.limEff, x + 22, y + 2); g.textAlign = 'center';
  }
  // recognised speed limit sign
  const lim = aids && typeof EX !== 'undefined' && isFinite(EX.limitNow) ? EX.limitNow : 0;
  if (lim) { const x = W / 2 + 112, y = 128; g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 27, 0, TAU); g.fill(); g.strokeStyle = '#d0202f'; g.lineWidth = 6; g.beginPath(); g.arc(x, y, 24, 0, TAU); g.stroke(); g.fillStyle = '#111'; g.font = 'bold 22px Arial'; g.fillText(String(lim), x, y + 1); }
  // tell-tales: indicators, parking brake, seat belt (fastened, so off)
  const arrow = (x, dir, on) => {
    g.fillStyle = on ? '#29e05a' : '#16301e'; if (on) { g.shadowColor = '#29e05a'; g.shadowBlur = 16; }
    g.beginPath(); g.moveTo(x + dir * 26, 34); g.lineTo(x, 14); g.lineTo(x, 24); g.lineTo(x - dir * 18, 24); g.lineTo(x - dir * 18, 44); g.lineTo(x, 44); g.lineTo(x, 54); g.closePath(); g.fill(); g.shadowBlur = 0;
  };
  arrow(W / 2 - 150, -1, P.ind < 0 && blink); arrow(W / 2 + 150, 1, P.ind > 0 && blink);
  if (P.hand) {
    const x = W / 2 + 60, y = 34; g.strokeStyle = '#ff2a2a'; g.lineWidth = 3.5; g.beginPath(); g.arc(x, y, 17, 0, TAU); g.stroke();
    for (const s of [-1, 1]) { g.beginPath(); g.arc(x, y, 23, s > 0 ? -0.9 : Math.PI - 0.9 + 0.0, s > 0 ? 0.9 : Math.PI + 0.9); g.stroke(); }
    g.fillStyle = '#ff2a2a'; g.font = 'bold 20px Arial'; g.fillText('P', x, y + 1);
  }
  if (P.gearDenied > 0) { g.fillStyle = '#ffb020'; g.font = 'bold 19px Arial'; g.fillText('Erst anhalten', W / 2, 352); }
  dash.tex.needsUpdate = true;
  // centre screen (clock, radio, climate), refreshed every couple of seconds
  if (dash.sctx && (!dash.t || performance.now() - dash.t > 2000)) { dash.t = performance.now(); screenDraw(dash.sctx); dash.stex.needsUpdate = true; }
}

function screenDraw(s) {
  const W = 1024, H = 592, d = new Date(), hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const bg = s.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#0d1420'); bg.addColorStop(1, '#151b26'); s.fillStyle = bg; s.fillRect(0, 0, W, H);
  s.textBaseline = 'middle';
  const card = (x, y, w, h) => { s.fillStyle = '#1b2431'; s.beginPath(); const r = 22; s.moveTo(x + r, y); s.arcTo(x + w, y, x + w, y + h, r); s.arcTo(x + w, y + h, x, y + h, r); s.arcTo(x, y + h, x, y, r); s.arcTo(x, y, x + w, y, r); s.fill(); };
  // clock
  card(28, 76, 470, 250); s.fillStyle = '#f2f5f8'; s.textAlign = 'center'; s.font = '200 128px Arial'; s.fillText(hm, 263, 186);
  s.font = '26px Arial'; s.fillStyle = '#8f9aa8'; s.fillText(d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }), 263, 282);
  // radio
  card(526, 76, 470, 250); s.fillStyle = '#2f80ed'; s.fillRect(556, 106, 120, 120); s.fillStyle = '#fff'; s.font = 'bold 44px Arial'; s.fillText('FM', 616, 168);
  s.textAlign = 'left'; s.fillStyle = '#f2f5f8'; s.font = 'bold 38px Arial'; s.fillText('Radio', 704, 136); s.font = '28px Arial'; s.fillStyle = '#8f9aa8'; s.fillText('98,5 MHz', 704, 186);
  s.fillStyle = '#2b3646'; s.fillRect(556, 264, 410, 8); s.fillStyle = '#2f80ed'; s.fillRect(556, 264, 150, 8);
  // climate
  card(28, 350, 968, 140); s.textAlign = 'center';
  for (const [x, t] of [[190, '21,0°'], [834, '21,0°']]) { s.fillStyle = '#f2f5f8'; s.font = '300 64px Arial'; s.fillText(t, x, 420); }
  s.font = '26px Arial'; s.fillStyle = '#8f9aa8'; s.fillText('AUTO', 512, 398); s.fillStyle = '#5cc8ff'; s.fillText('A/C', 512, 442);
  // status bar and shortcut row
  s.fillStyle = '#0a0d12'; s.fillRect(0, 0, W, 56); s.fillRect(0, H - 80, W, 80);
  s.fillStyle = '#e8ecf0'; s.font = '26px Arial'; s.textAlign = 'left'; s.fillText(hm, 24, 30); s.textAlign = 'right'; s.fillText('12 °C', W - 24, 30);
  s.textAlign = 'center'; s.font = '22px Arial';
  ['Start', 'Radio', 'Telefon', 'Fahrzeug', 'Klima'].forEach((t, i) => { const x = 102 + i * 205; s.fillStyle = i === 0 ? '#2f80ed' : '#222b37'; s.fillRect(x - 90, H - 66, 180, 52); s.fillStyle = '#e8ecf0'; s.fillText(t, x, H - 39); });
}
