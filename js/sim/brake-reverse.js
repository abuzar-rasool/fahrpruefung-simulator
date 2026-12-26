import { SIM } from '../core/state.js';
import { EX } from './examiner.js';
import { P } from './player.js';
import { TR } from './traffic.js';

const BACK = { still: 0.08, stood: 0.4, hold: 0.7, turnsRound: 0.3 };
const WAITING = { queue: 8, junction: 8, light: 30, crossing: 12 };
const BEHIND = { metres: 8, seconds: 3, spare: 0.5 };

export function hasToWait() {
  if (EX.lead && EX.leadGap < WAITING.queue) return true;
  const n = P.jx ? P.jx.node : P.apNode;
  return !!n && n.type !== 'pass' && (!!P.jx || P.apDist < (n.type === 'light' ? WAITING.light : WAITING.junction));
}

function crossingAhead() {
  if (P.jx || !P.e) return false;
  const ahead = (at) => at != null && (P.dir === 0 ? at - P.es : P.es - at);
  return [P.e.zebra, P.e.rail].some((at) => ahead(at) > 0 && ahead(at) < WAITING.crossing + P.len / 2);
}

function somebodyBehind() {
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  const close = (gap, w) => gap < BEHIND.metres + (w.v || 0) * BEHIND.seconds;
  return [TR.veh, TR.ab, TR.trams, TR.peds, TR.bus ? [TR.bus] : []].flat().some((w) => {
    if (w.lead === P && close(w.leadGap, w)) return true;
    const x = w.x - P.x;
    const z = w.z - P.z;
    const back = -(x * ch + z * sh);
    const side = Math.abs(z * ch - x * sh);
    const beside = side - (P.wid + (w.wid || 0.6)) / 2;
    return back > 0 && beside < BEHIND.spare && close(back - (P.len + (w.len || 0.6)) / 2, w);
  });
}

const BRAKE_TASKS = ['gb', 'halt'];
export const brakeGoesBack = () =>
  P.brakeReverses &&
  P.gear !== 'R' &&
  !P.hand &&
  !BRAKE_TASKS.includes(EX.task?.type) &&
  !hasToWait() &&
  !crossingAhead() &&
  !somebodyBehind();
const pedalsForBack = (ctl) => ({ ...ctl, gas: ctl.brake && !ctl.gas, brake: ctl.gas || !ctl.brake });

export function brakeReverse(dt, ctl) {
  const pressed = ctl.brake && !P.brakeHeld;
  P.brakeHeld = !!ctl.brake;
  P.brakeReverses = !!ctl.brakeReverses && SIM.opt.trans !== 'manual' && ctl.pad?.brake == null;
  if (P.gear !== 'R' || !P.brakeReverses) P.backKey = false;
  if (P.backKey) {
    if (!ctl.gas || ctl.brake || Math.abs(P.sv) > BACK.turnsRound) return pedalsForBack(ctl);
    Object.assign(P, { gear: 'D', backKey: false });
    return ctl;
  }
  P.stoodT = Math.abs(P.sv) < BACK.still ? P.stoodT + dt : 0;
  const starts = pressed && P.stoodT > BACK.stood;
  const goesOn = ctl.brake && !ctl.gas && !pressed && P.backHold > 0 && P.stoodT > 0;
  P.backHold = (starts || goesOn) && brakeGoesBack() ? P.backHold + dt : 0;
  if (P.backHold < BACK.hold) return ctl;
  Object.assign(P, { gear: 'R', backKey: true, backHold: 0 });
  return pedalsForBack(ctl);
}
