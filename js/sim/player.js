// The player's car: state (P), driving physics and the gearbox. No input devices and no drawing here:
// playerStep() gets a controls snapshot (input/controls.js readControls) and the driving options.
import { clamp, kmh, ms, wrapPi } from '../core/util.js';
import { TR } from './traffic.js';

// Compact automatic, roughly VW Golf sized. Origin of the car model is the rear axle.
export const CAR = { L: 2.63, len: 4.3, wid: 1.8, cRear: 1.3, maxSteer: 0.61, ratio: 14.5, eye: [1.28, 1.24, -0.37] };
export const WHEEL_MAX = CAR.maxSteer * CAR.ratio; // steering wheel angle at full lock (about 1.4 turns each way)

// P is the object the traffic and examiner logic see. x/z is the centre of the car.
export const P = { len: CAR.len, wid: CAR.wid, isPlayer: true, navEv: [] };
export function playerReset(x, z, h, v) {
  Object.assign(P, { x, z, h, v: v || 0, sv: v || 0, wheel: 0, throttle: 0, brakeIn: 0, gear: 'D', hand: !v, ind: 0, yawRate: 0, waitT: 0, jx: null, lastEdge: null, e: null, loc: null, apNode: null, apConn: null, conn: null, jn: null, horn: false, indArm: false, rpm: 850, gearNo: 1, shiftT: 0, limiter: 0, acc: 0, thrEff: 0, steerT: 0, lookYaw: P.lookYaw || 0, lookPitch: P.lookPitch || 0, lookT: {},
    clutch: 0, clEng: 1, mg: v ? (v < 9 ? 2 : v < 15 ? 3 : v < 21 ? 4 : v < 28 ? 5 : 6) : 0, stalled: false, stallN: 0, restartT: 0, abs: false, brakeDec: 0, lights: !!P.lights, wiper: !!P.wiper, grind: 0 });
  P.navEv.length = 0;
}

export function playerAction(act) {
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
export const GEAR_TOP = [0, 13, 23, 34, 46, 58, 70, 84]; // m/s at 6500 rpm in gears 1-7
export function gearboxStep(dt) {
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
export const MAN_TOP = [0, 12.5, 22, 33, 44, 55, 66], MAN_REV = 11; // m/s at 6500 rpm
export function manualStep(dt, thr) {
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

export function playerStep(dt, opt, ctl) {
  // ----- pedals -----
  P.manual = opt.trans === 'manual';
  if (!P.manual && /^[0-6]$/.test(P.gear)) P.gear = 'D';
  if (P.manual && /^[DP]$/.test(P.gear)) { P.mg = 0; P.gear = 'N'; }
  const kick = ctl.kick, pad = ctl.pad;
  const gasKey = ctl.gas, brkKey = ctl.brake, steerIn = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
  let analog = null, direct = null;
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
  if (clA != null && (clA > 0.02 || !ctl.clutch)) P.clutch += clamp(clA - P.clutch, -8 * dt, 8 * dt);
  else if (ctl.clutch) P.clutch = Math.min(1, P.clutch + 7 * dt);
  else P.clutch = Math.max(0, P.clutch - (P.clutch > 0.62 ? 2.2 : P.clutch > 0.25 ? 0.75 : 2.5) * dt);
  if (!P.manual) P.clutch = 0;
  P.horn = ctl.horn;
  if (P.gearDenied > 0) P.gearDenied -= dt; if (P.grind > 0) P.grind -= dt;
  // Speed limiter, as fitted to most current cars: the engine will not push past the set speed
  let thr = P.throttle;
  // The manual limiter wins; otherwise the speed-limit assist follows the limit of the road
  const limK = P.limiter || opt.isa || 0; let overLim = 0; P.limEff = limK;
  if (limK && !kick) { const over = Math.abs(P.sv) - ms(limK - 1); if (over > -1.2) thr *= clamp(-over / 1.2, 0, 1); overLim = P.manual ? 0 : clamp(over * 0.9, 0, 1.3); }
  P.thrEff = thr;

  // ----- steering wheel -----
  const sp = Math.abs(P.sv);
  if (opt.mouse) { const mx = ctl.mouseX || 0, dz = 0.03; analog = Math.abs(mx) < dz ? 0 : Math.sign(mx) * Math.pow(Math.min(1, (Math.abs(mx) - dz) / (1 - dz)), 1.5); }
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
  if (P.abs && ctl.rumble) ctl.rumble(0.25, 0.6, 90);
  // Engine braking with the automatic: lower gears hold back more
  const engBrake = !P.manual && thr < 0.02 && P.gear === 'D' && sp > 2.5 ? 0.18 + 0.5 / P.gearNo + 0.006 * sp : 0;
  const res = (0.00029 * sp * sp + 0.11 + engBrake + (opt.offroad ? 2.5 : 0) + overLim + P.brakeDec + (P.hand ? 6 : 0)) * dt;
  if (opt.offroad && sp > 2 && ctl.rumble) ctl.rumble(0.5, 0.3, 120);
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

