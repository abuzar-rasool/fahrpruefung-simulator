import { busEmit } from '../core/events.js';
import { PLAYER_FIELDS, withFields } from '../core/fields.js';
import { clamp, smooth01, wrapPi } from '../core/util.js';
import { newRide, newTyres } from './suspension.js';
import { TR, parkAround } from './traffic.js';

export const CAR = { L: 2.63, len: 4.3, wid: 1.8, cRear: 1.3, maxSteer: 0.61, ratio: 14.5, eye: [1.28, 1.24, -0.37] };
export const WHEEL_MAX = CAR.maxSteer * CAR.ratio;
const IND_ARM = Math.PI / 2;
const IND_TURNED = (20 * Math.PI) / 180;
const UNDERSTEER = 0.0028;
const yawDelay = (speed) => 0.035 + Math.min(speed, 22) * 0.004;
const KEY_STEER = { lateral: 4, rate: 12, calmSpeed: 6.4, rampTime: 0.26, unwind: 4, counter: 4.5 };
const KEY_AGILE = { from: 4.2, full: 7.2, fades: 17, gone: 27, start: 0.7, unwind: 4, counter: 3 };
const KEY_COUNTER = { from: 3.33, within: 0.8, nearLock: 7, nearLockWithin: 2 };
const awayFromWalkingPace = (sp) => smooth01((sp - KEY_AGILE.from) / (KEY_AGILE.full - KEY_AGILE.from));
const agileAt = (sp) =>
  awayFromWalkingPace(sp) * (1 - smooth01((sp - KEY_AGILE.fades) / (KEY_AGILE.gone - KEY_AGILE.fades)));
const REVERSE_TOP = { key: 2.2, pedal: 5.5 };
const STICK = { lateral: 5.5, fastLateral: 4, fastSpeed: 25 };
const GUARD = { lateral: 1.5, settleTime: 0.8 };
const STABILISER = { minSpeed: 4, maxError: 0.1, settleTime: 1, lateral: 0.6 };
const SPEED_HELP = { holdTime: 1.4, fadeTime: 0.6, minSpeed: 7 };
const cruiseThrottle = (v) => Math.min(0.4, (0.00029 * v * v + 0.11) / Math.min(3.4, 60 / Math.max(v, 1)));
const wheelForCurvature = (curvature, sp, load = 1) =>
  CAR.ratio * Math.atan((CAR.L + UNDERSTEER * load * sp * sp) * curvature);
const wheelForLateral = (lateral, sp, load = 1) =>
  Math.min(WHEEL_MAX, wheelForCurvature(lateral / Math.max(sp * sp, 1), sp, load));
const stickLateral = (sp) =>
  Math.min(
    STICK.lateral,
    (STICK.fastLateral * (CAR.L + UNDERSTEER * STICK.fastSpeed * STICK.fastSpeed)) / (CAR.L + UNDERSTEER * sp * sp),
  );

function wheelThatHoldsTheLaneHeading(laneHeading) {
  if (laneHeading == null || P.sv < STABILISER.minSpeed) return 0;
  const error = wrapPi(laneHeading - P.h);
  if (Math.abs(error) > STABILISER.maxError) return 0;
  const limit = wheelForLateral(STABILISER.lateral, P.sv);
  return clamp(wheelForCurvature(error / (P.sv * STABILISER.settleTime), P.sv), -limit, limit);
}

function wheelThatLeavesTheKerb(guard) {
  const error = wrapPi(guard.heading - P.h);
  const limit = wheelForLateral(GUARD.lateral, P.sv);
  return clamp(wheelForCurvature(error / (P.sv * GUARD.settleTime), P.sv), -limit, limit);
}

function wheelReturnRate(turned, sp, keepLock) {
  const moving = keepLock ? 0 : clamp((sp - 0.15) / 0.85, 0, 1);
  const k = clamp(sp * (keepLock ? 0.35 : 0.5), 0, 5.5);
  const share = 0.7 * moving + (keepLock ? 1 : 0.3) * clamp((sp - 1.2) / 2.3, 0, 1);
  const unwind = KEY_STEER.unwind + (keepLock ? 0 : KEY_AGILE.unwind * agileAt(sp));
  return Math.abs(turned) * k + Math.min(sp, 3) * 0.25 + unwind * share;
}

function oppositeKeyRate(plain, sp, sens) {
  const calm = plain / Math.min(1, sens);
  const turned = Math.abs(P.wheel);
  const quick = wheelReturnRate(turned, sp, false) + KEY_AGILE.counter * agileAt(sp);
  const nearLock = Math.max(0, turned - KEY_COUNTER.nearLock) / KEY_COUNTER.nearLockWithin;
  const share = smooth01((sp - KEY_COUNTER.from) / KEY_COUNTER.within + nearLock);
  return calm + Math.max(0, quick - calm) * share;
}

export const P = withFields(PLAYER_FIELDS, { len: CAR.len, wid: CAR.wid, isPlayer: true, navEv: [] });
export function playerReset(x, z, h, v) {
  busEmit('carPlaced');
  Object.assign(P, {
    x,
    z,
    h,
    v: v || 0,
    sv: v || 0,
    wheel: 0,
    throttle: 0,
    gasOffT: 99,
    brakeIn: 0,
    brakeRelT: 99,
    autoHold: false,
    holdGear: 'D',
    cruise: false,
    cruiseV: 0,
    gear: 'D',
    hand: !v,
    ind: 0,
    yawRate: 0,
    steeringCurvature: 0,
    kerbLoad: 0,
    steerCoolT: 1,
    laneLocked: false,
    waitT: 0,
    heldAt: -99,
    level: 0,
    jx: null,
    leftJx: null,
    lastEdge: null,
    e: null,
    ln: 0,
    loc: null,
    apNode: null,
    apConn: null,
    conn: null,
    jn: null,
    horn: false,
    indArm: false,
    indTurn: 0,
    rpm: 850,
    gearNo: 1,
    shiftT: 0,
    shiftDuration: 0,
    driveForce: 0,
    acc: 0,
    thrEff: 0,
    steerT: 0,
    steerAhead: 0,
    steerDir: 0,
    lookYaw: P.lookYaw || 0,
    lookPitch: P.lookPitch || 0,
    lookT: {},
    lookKey: null,
    lookKeyT: 0,
    lookBack: false,
    lookHeld: null,
    lookShown: 0,
    lookLasts: 0,
    lookSlow: false,
    lookShort: false,
    lookAgain: false,
    steadyT: 0,
    steadyLeft: 0,
    clutch: 0,
    clEng: 1,
    mg: v ? (v < 9 ? 2 : v < 15 ? 3 : v < 21 ? 4 : v < 28 ? 5 : 6) : 0,
    stalled: false,
    stallN: 0,
    restartT: 0,
    abs: false,
    brakeDec: 0,
    pitch: 0,
    roll: 0,
    heave: 0,
    ride: newRide(),
    tyres: newTyres(),
    tireLoad: 0,
    lights: !!P.lights,
    wiper: !!P.wiper,
    grind: 0,
    demo: false,
    haz: false,
    backKey: false,
    newPress: false,
    brakeHeld: false,
    stoodT: 0,
  });
  P.navEv.length = 0;
  parkAround(P);
}

export function playerAction(act) {
  if (act === 'gear' || act === 'gearUp' || act === 'gearDn') P.backKey = false;
  if (act === 'indL') P.ind = P.ind === -1 ? 0 : -1;
  else if (act === 'indR') P.ind = P.ind === 1 ? 0 : 1;
  else if (act === 'hazard') P.haz = !P.haz;
  else if (act === 'hand') P.hand = !P.hand;
  else if (act === 'lights') P.lights = !P.lights;
  else if (act === 'wiper') P.wiper = !P.wiper;
  else if (act === 'cruise') {
    if (P.manual || P.gear !== 'D' || P.hand) P.cruise = false;
    else {
      P.cruise = !P.cruise;
      if (P.cruise) P.cruiseV = Math.max(P.v, 10 / 3.6);
    }
  } else if (act === 'gear') {
    if (P.manual) {
      if (P.clutch > 0.7) P.mg = P.mg === 0 ? 1 : 0;
      else P.gearDenied = 1.2;
    } else if (Math.abs(P.sv) < 0.4) P.gear = P.gear === 'D' ? 'N' : P.gear === 'N' ? 'R' : 'D';
    else P.gearDenied = 1.2;
  } else if (act === 'gearUp' || act === 'gearDn') {
    const up = act === 'gearUp';
    if (P.manual) {
      if (P.clutch < 0.7) {
        P.gearDenied = 1.2;
        P.grind = 0.35;
        return;
      }
      const to = clamp(P.mg + (up ? 1 : -1), -1, 6);
      if ((to === -1 && Math.abs(P.sv) > 0.5) || (P.mg === -1 && up && P.sv < -0.5)) {
        P.gearDenied = 1.2;
        return;
      }
      P.mg = to;
    } else {
      const order = ['R', 'N', 'D'];
      const i = order.indexOf(P.gear);
      const to = order[clamp(i + (up ? 1 : -1), 0, 2)];
      if (to !== 'N' && P.gear !== to && Math.abs(P.sv) > 0.4) {
        P.gearDenied = 1.2;
        return;
      }
      P.gear = to;
    }
  }
  if (act === 'indL' || act === 'indR') {
    P.indArm = false;
    P.indTurn = 0;
  }
}

const GEAR_TOP = [0, 13, 23, 34, 46, 58, 70, 84];
export function gearboxStep(dt) {
  const sp = Math.abs(P.sv);
  let g = P.gearNo || 1;
  if (P.gear !== 'D') {
    P.shiftT = 0;
    P.gearNo = 1;
    P.rpm += ((P.gear === 'R' ? 850 + (sp / 11) * 5600 : 850 + P.throttle * 2200) - P.rpm) * Math.min(1, dt * 8);
    return;
  }
  const up = 1900 + P.throttle * 3300;
  const dn = 1150 + P.throttle * 1500;
  const rpmOf = (k) => (sp / GEAR_TOP[k]) * 6500;
  P.shiftT = Math.max(0, (P.shiftT || 0) - dt);
  if (!P.shiftT) {
    if (g < 7 && rpmOf(g) > up) {
      g++;
      P.shiftT = P.shiftDuration = 0.45;
    } else if (g > 1 && rpmOf(g) < dn) {
      g--;
      P.shiftT = P.shiftDuration = 0.35;
    }
  }
  P.gearNo = g;
  const tgt = Math.max(820 + P.throttle * (sp < 4 ? 1300 : 300), rpmOf(g));
  P.rpm += (tgt - P.rpm) * Math.min(1, dt * (P.shiftT ? 5 : 12));
}

const MAN_TOP = [0, 12.5, 22, 33, 44, 55, 66];
const MAN_REV = 11;
function manualStep(dt, thr) {
  const g = P.mg;
  const top = g < 0 ? MAN_REV : MAN_TOP[g] || 1;
  const eng = clamp((0.68 - P.clutch) / 0.4, 0, 1);
  P.clEng = eng;
  P.gear = g < 0 ? 'R' : g === 0 ? 'N' : String(g);
  P.gearNo = Math.max(1, g);
  if (P.stalled) {
    P.rpm = Math.max(0, P.rpm - 3000 * dt);
    P.restartT = P.clutch > 0.85 ? P.restartT + dt : 0;
    if (P.restartT > 0.6) {
      P.stalled = false;
      P.rpm = 1000;
      P.restartT = 0;
    }
    return 0;
  }
  const dirG = g < 0 ? -1 : 1;
  const wheelRpm = g ? ((P.sv * dirG) / top) * 6500 : 0;
  const tq = (r) => 0.62 + 0.38 * Math.sin(clamp(r / 6800, 0, 1) * Math.PI);
  const idle = clamp((880 - P.rpm) / 220, 0, 1) * 0.38;
  const fric = 0.06 + (P.rpm / 6500) * 0.34;
  const Te = (P.rpm > 6600 ? 0 : thr * tq(P.rpm)) + idle - fric;
  const cap = eng * 1.5;
  const gk = (3.4 * MAN_TOP[1]) / top;
  let a = 0;
  if (!g || eng < 0.01) P.rpm += Te * 9000 * dt;
  else if (eng > 0.97 && Math.abs(P.rpm - wheelRpm) < 160 && Math.abs(Te) < cap) {
    P.rpm = wheelRpm;
    a = Te * gk * dirG;
  } else {
    const Tc = clamp((P.rpm - wheelRpm) * 0.004, -cap, cap);
    P.rpm += (Te - Tc) * 9000 * dt;
    a = Tc * gk * dirG;
  }
  P.rpm = clamp(P.rpm, 0, 6900);
  if (g && eng > 0.3 && P.rpm < 450) {
    P.stalled = true;
    P.stallN++;
    a = 0;
  }
  return a;
}

const rollingDrag = (sp) => 0.00029 * sp * sp + 0.11;
const coastingDrag = (sp, gear) => (0.18 + 0.5 / gear + 0.006 * sp) * clamp((sp - 2) / 1.5, 0, 1);
const enginePull = (sp) => Math.min(3.4, 60 / Math.max(sp, 1));

function holdThrottle(sp) {
  const drag = rollingDrag(sp);
  const pull = enginePull(sp);
  const base = drag / pull;
  if (base >= 0.18) return clamp(base, 0, 0.69);
  const coast = coastingDrag(sp, P.gearNo || 1);
  return clamp((drag + coast) / (pull + coast / 0.18), 0, 0.18);
}

function keyboardThrottle(limit, sp) {
  if (!(limit > 0 && Number.isFinite(limit))) return 0.69;
  const normal = clamp(0.32 + limit * 0.008, 0.38, 0.72);
  const gentle = clamp((rollingDrag(sp) + 0.28) / enginePull(sp), 0.18, 0.69);
  const approach = smooth01((limit / 3.6 - sp) / clamp(limit / 14, 1.2, 2.8));
  return gentle + (normal - gentle) * approach;
}

function automaticForce(dt, sp, thr, gentle) {
  const dir = P.gear === 'D' ? 1 : P.gear === 'R' ? -1 : 0;
  if (!dir || P.hand || P.autoHold || P.brakeIn > 0.16) return (P.driveForce = 0);
  const phase = P.shiftT && P.shiftDuration ? (Math.PI * P.shiftT) / P.shiftDuration : 0;
  const transfer = 1 - 0.58 * Math.sin(phase) ** 2;
  const reverseTop = gentle ? REVERSE_TOP.key : REVERSE_TOP.pedal;
  const reverse = dir < 0 ? 0.55 * clamp((reverseTop - sp) / 1.2, 0, 1) : 1;
  const pull = enginePull(sp) * thr * transfer * reverse;
  const creepTop = dir < 0 ? 1.45 : 2.0;
  const creepBase = dir < 0 ? 1.1 : 1.3;
  const release = clamp((P.brakeRelT ?? 99) / 0.18, 0, 1);
  const creep = creepBase * Math.max(0, 1 - sp / creepTop) * (1 - thr) * Math.max(0, 1 - P.brakeIn / 0.16) * release;
  const target = dir * (pull + creep);
  const rising = Math.abs(target) > Math.abs(P.driveForce);
  const rate = P.brakeIn > 0 ? 50 : rising ? (gentle ? 4.8 : 14) : 19;
  P.driveForce += clamp(target - P.driveForce, -rate * dt, rate * dt);
  return P.driveForce;
}

export const isPressed = (pedal) => pedal > 0.02;

export function playerStep(dt, opt, ctl) {
  P.manual = opt.trans === 'manual';
  if (!P.manual && /^[0-6]$/.test(P.gear)) P.gear = 'D';
  if (P.manual && /^[DP]$/.test(P.gear)) {
    P.mg = 0;
    P.gear = 'N';
  }
  const kick = ctl.kick;
  const pad = ctl.pad;
  const gasKey = ctl.gas && !ctl.brake;
  const brkKey = ctl.brake;
  const steerIn = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
  let analog = null;
  let direct = null;
  const brkA = isPressed(pad?.brake) ? pad.brake : null;
  const gasA = !brkKey && !brkA && isPressed(pad?.gas) ? pad.gas : null;
  const padActive = !!(pad && (pad.steer != null || pad.gas != null || pad.brake != null));
  if (pad && pad.steer != null) {
    if (pad.wheel) direct = (((pad.steer * (opt.wheelDeg || 900)) / 2) * Math.PI) / 180;
    else analog = pad.steer;
  }
  P.padLook = pad ? pad.look : null;
  if (
    !P.manual &&
    P.hand &&
    !opt.inTask &&
    (P.gear === 'D' || P.gear === 'R') &&
    (gasKey || gasA > 0.15) &&
    !brkKey &&
    brkA == null
  )
    P.hand = false;
  const holdAllowed = !P.manual && !P.hand && !opt.inTask && P.gear === 'D';
  if (P.manual || P.hand || opt.inTask || P.gear !== 'D' || brkKey || brkA != null || opt.emergencyStop)
    P.cruise = false;
  if (!holdAllowed || P.gear !== P.holdGear || gasKey || gasA != null) P.autoHold = false;
  else if (brkKey && brkA == null && Math.abs(P.sv) < 0.08) {
    P.autoHold = true;
    P.holdGear = P.gear;
  }
  if (brkKey || brkA != null) P.brakeRelT = 0;
  else P.brakeRelT = Math.min(99, (P.brakeRelT ?? 99) + dt);
  const gentle = !P.manual && !kick && gasA == null;
  if (gasA != null) P.throttle += clamp(gasA - P.throttle, -6 * dt, 6 * dt);
  else if (gasKey && !brkA) {
    const kerbBoost = opt.kerb > 0 && !P.manual && Math.abs(P.sv) < 1.5 ? Math.min(0.32, opt.kerb * 0.14) : 0;
    let target = kick
      ? 1
      : P.manual
        ? 0.82
        : Math.min(1, keyboardThrottle(P.gear === 'D' ? opt.speedLimit : null, Math.abs(P.sv)) + kerbBoost);
    if (gentle && opt.turnLoad > 0 && !padActive && !opt.kerb && P.gear === 'D')
      target += ((opt.turnDrag > 0 ? 0 : 0.055) - target) * smooth01((opt.turnLoad - 1.1) / 2.2);
    const rate = gentle ? (P.throttle < 0.22 ? 0.78 : 0.72) : (P.throttle < 0.3 ? 1.5 : 0.55) + (kick ? 2.5 : 0);
    P.throttle += clamp(target - P.throttle, -2.2 * dt, rate * dt);
  } else if (P.cruise && !brkKey && brkA == null) {
    const spNow = Math.abs(P.sv);
    const targetV = opt.speedLimit > 0 && Number.isFinite(opt.speedLimit) ? opt.speedLimit / 3.6 : P.cruiseV || spNow;
    const gap = targetV - spNow;
    let target =
      gap <= 0 ? holdThrottle(spNow) * (1 - smooth01(-gap / 0.35)) : Math.min(0.69, holdThrottle(spNow) + gap * 0.22);
    if (opt.turnLoad > 0 && !opt.kerb)
      target += ((opt.turnDrag > 0 ? 0 : 0.055) - target) * smooth01((opt.turnLoad - 1.1) / 2.2);
    P.throttle += clamp(target - P.throttle, -2.2 * dt, 0.72 * dt);
  } else if (opt.speedHelp && !brkKey && !P.manual && P.gear === 'D' && Math.abs(P.sv) > SPEED_HELP.minSpeed) {
    P.gasOffT = (P.gasOffT || 0) + dt;
    const holdWeight = 1 - smooth01((P.gasOffT - SPEED_HELP.holdTime) / SPEED_HELP.fadeTime);
    const hold = holdWeight > 0 ? Math.min(P.throttle, cruiseThrottle(Math.abs(P.sv)) * holdWeight) : 0;
    P.throttle = Math.max(hold, P.throttle - 3.2 * dt);
  } else P.throttle = Math.max(0, P.throttle - 3.2 * dt);
  if (gasKey || gasA != null) P.gasOffT = 0;
  if (brkA != null) P.brakeIn += clamp(brkA - P.brakeIn, -8 * dt, 8 * dt);
  else if (brkKey) {
    const stamp = kick || opt.emergencyStop;
    const rate = stamp ? 7 : P.brakeIn < 0.42 ? 3.1 : P.brakeIn < 0.65 ? 0.85 : 0.65;
    const easing = Math.sqrt(1.1 ** 2 + 2 * 6 * Math.abs(P.sv));
    const softStop = stamp ? 1 : Math.min(0.84, (Math.sqrt(0.09 + (2.8 * easing) / 10.2) - 0.3) / 1.4);
    P.brakeIn = Math.min(1, P.brakeIn + rate * dt);
    if (P.brakeIn > softStop) P.brakeIn = Math.max(softStop, P.brakeIn - 4 * dt);
  } else {
    P.brakeIn = Math.max(0, P.brakeIn - 7 * dt);
  }
  const clA = pad && pad.clutch != null ? pad.clutch : null;
  if (clA != null && (isPressed(clA) || !ctl.clutch)) P.clutch += clamp(clA - P.clutch, -8 * dt, 8 * dt);
  else if (ctl.clutch) P.clutch = Math.min(1, P.clutch + 7 * dt);
  else P.clutch = Math.max(0, P.clutch - (P.clutch > 0.62 ? 2.2 : P.clutch > 0.25 ? 0.75 : 2.5) * dt);
  if (!P.manual) P.clutch = 0;
  P.horn = ctl.horn;
  if (P.gearDenied > 0) P.gearDenied -= dt;
  if (P.grind > 0) P.grind -= dt;
  const thr = P.throttle * (1 - clamp(P.brakeIn / 0.35, 0, 1));
  P.thrEff = thr;

  const sp = Math.abs(P.sv);
  const load = clamp(1 + 0.3 * P.thrEff - 0.25 * Math.min(1, (P.brakeDec || 0) / 6), 0.7, 1.3);
  if (opt.mouse) {
    const mx = ctl.mouseX || 0;
    const dz = 0.03;
    analog = Math.abs(mx) < dz ? 0 : Math.sign(mx) * Math.pow(Math.min(1, (Math.abs(mx) - dz) / (1 - dz)), 1.5);
  }
  if (direct != null) {
    P.wheel = clamp(direct * (opt.sens || 1), -WHEEL_MAX, WHEEL_MAX);
    P.steerT = P.steerAhead = 0;
  } else if (analog != null) {
    const tgt = clamp(analog * (opt.sens || 1), -1, 1) * wheelForLateral(stickLateral(sp), sp, load);
    P.wheel += clamp(tgt - P.wheel, -11 * dt, 11 * dt);
    P.steerT = P.steerAhead = 0;
  } else {
    const lim = wheelForLateral(KEY_STEER.lateral, sp, load);
    const keepLock = P.gear === 'R' || !!opt.inTask;
    if (steerIn) {
      if (P.steerDir !== steerIn) P.steerT = P.steerAhead = 0;
      else P.steerT = (P.steerT || 0) + dt;
      P.steerDir = steerIn;
      P.steerCoolT = 0;
      const calm = (opt.speedHelp && sp > 5 ? 0.26 : 0.36) + 0.14 * (1 - smooth01((sp - 3) / 3));
      const start = keepLock ? calm : calm + (KEY_AGILE.start - calm) * agileAt(sp);
      const ramp = start + (1 - start) * Math.min(1, P.steerT / KEY_STEER.rampTime);
      const sens = opt.sens || 1;
      const rate = (0.6 + KEY_STEER.rate / (1 + (sp / KEY_STEER.calmSpeed) ** 2)) * ramp * sens;
      const plain = Math.max(rate, (KEY_STEER.counter + sp * 0.25) * sens);
      if (P.wheel * steerIn < -0.04) {
        const counter = keepLock ? plain : oppositeKeyRate(plain, sp, sens);
        P.steerAhead += (counter - plain) * (1 - awayFromWalkingPace(sp)) * dt;
        const beyond = counter * dt - Math.abs(P.wheel);
        if (beyond < 0) P.wheel += steerIn * counter * dt;
        else {
          P.wheel = P.steerAhead > 0 ? 0 : steerIn * Math.min(rate * dt, beyond);
          if (P.steerAhead <= 0) P.steerT = 0;
        }
      } else if (P.steerAhead > 0) {
        P.steerAhead -= plain * dt;
        P.wheel = 0;
        if (P.steerAhead <= 0) P.steerT = 0;
      } else {
        P.wheel += steerIn * Math.min(rate * dt, Math.max(0, lim - Math.abs(P.wheel)));
        if (Math.abs(P.wheel) > lim) P.wheel -= Math.sign(P.wheel) * Math.min(Math.abs(P.wheel) - lim, 9 * dt);
      }
    } else {
      P.steerT = 0;
      P.steerDir = 0;
      P.steerCoolT = Math.min(10, (P.steerCoolT || 0) + dt);
      const rest = opt.kerbGuard
        ? wheelThatLeavesTheKerb(opt.kerbGuard)
        : opt.laneCurvature != null
          ? clamp(wheelForCurvature(opt.laneCurvature, sp, load), -lim, lim)
          : wheelThatHoldsTheLaneHeading(opt.laneHeading);
      const off = P.wheel - rest;
      const back = opt.wheelStays ? 0 : wheelReturnRate(off, sp, keepLock) * dt;
      P.wheel = Math.abs(off) <= back ? rest : P.wheel - Math.sign(off) * back;
    }
  }
  P.wheel = clamp(P.wheel, -WHEEL_MAX, WHEEL_MAX);
  if (P.ind) {
    if (P.wheel * P.ind >= IND_ARM && (steerIn || direct != null || analog != null || opt.laneCurvature == null))
      P.indArm = true;
    else if (P.indArm && P.wheel * P.ind < 0.25) {
      P.indArm = false;
      if (P.indTurn >= IND_TURNED) P.ind = 0;
    }
  }

  const grip = opt.offroad ? (opt.wet ? 3.8 : 5.2) : opt.wet ? 6.6 : 9.6;
  const roadWheel = P.wheel / CAR.ratio;
  const curvature = Math.tan(roadWheel) / (CAR.L + UNDERSTEER * load * sp * sp);
  const lateralDemand = clamp(sp * sp * curvature, -grip, grip);
  const a = P.manual ? manualStep(dt, thr) : automaticForce(dt, sp, brkKey ? 0 : thr, gentle && gasKey);
  const want = (0.3 * P.brakeIn + 0.7 * P.brakeIn * P.brakeIn) * 10.2;
  const engineDrag = !P.manual && P.gear === 'D' ? coastingDrag(sp, P.gearNo) * Math.max(0, 1 - thr / 0.18) : 0;
  const direction = Math.sign(P.sv || a);
  const serviceBrake = Math.min(want, grip);
  const tireForce = a - direction * (serviceBrake + engineDrag + (P.hand ? 5 : 0));
  const demand = Math.hypot(tireForce, lateralDemand);
  const traction = Math.min(1, grip / Math.max(demand, 0.001));
  P.abs = sp > 1.5 && want > 0.1 && Math.hypot(want, lateralDemand) > grip;
  const absPulse = P.abs ? 0.96 + 0.035 * Math.sin(TR.time * 75) : 1;
  P.brakeDec = serviceBrake * traction * absPulse;
  P.tireLoad = sp > 1 ? demand / grip : 0;
  P.kerbLoad = opt.kerb || 0;
  if (P.abs && ctl.rumble) ctl.rumble(0.25, 0.6, 90);
  const holdForce = P.autoHold ? 4 : 0;
  const turnDrag = !P.manual && !kick && P.gear === 'D' ? opt.turnDrag || 0 : 0;
  const resistance = rollingDrag(sp) + (opt.offroad ? 1.5 : 0) + (opt.kerb || 0) + holdForce + turnDrag;
  const res = (resistance + (engineDrag + (P.hand ? 5 : 0)) * traction + P.brakeDec) * dt;
  if (opt.offroad && sp > 2 && ctl.rumble) ctl.rumble(0.5, 0.3, 120);
  let v = P.sv + a * traction * dt;
  v = Math.abs(v) <= res ? 0 : v - Math.sign(v) * res;
  if (v === 0 && brkKey && brkA == null && holdAllowed) {
    P.autoHold = true;
    P.holdGear = P.gear;
  }
  const travel = (P.sv + v) * 0.5 * dt;
  P.acc = (v - P.sv) / dt;
  P.sv = v;
  P.v = Math.abs(v);
  if (!P.manual) gearboxStep(dt);

  P.steeringCurvature = sp < 0.1 ? curvature : (lateralDemand * traction) / (sp * sp);
  const yawTarget = (Math.sign(v) * lateralDemand * traction) / Math.max(sp, 0.001) + (opt.kerbDeflect || 0);
  const response = 1 - Math.exp(-dt / yawDelay(sp));
  P.yawRate = v ? P.yawRate + (yawTarget - P.yawRate) * response : 0;
  const availableYaw = Math.sqrt(Math.max(0, grip * grip - (tireForce * traction) ** 2)) / Math.max(sp, 0.001);
  P.yawRate = clamp(P.yawRate, -availableYaw, availableYaw);
  const turn = P.yawRate * dt;
  const middle = P.h + turn / 2;
  const rx = P.x - Math.cos(P.h) * CAR.cRear;
  const rz = P.z - Math.sin(P.h) * CAR.cRear;
  P.h = wrapPi(P.h + turn);
  P.indTurn = P.ind ? Math.max(0, P.indTurn + turn * P.ind * Math.sign(v)) : 0;
  P.x = rx + Math.cos(middle) * travel + Math.cos(P.h) * CAR.cRear;
  P.z = rz + Math.sin(middle) * travel + Math.sin(P.h) * CAR.cRear;
}
