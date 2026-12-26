import { SIM } from '../core/state.js';
import { EX } from './examiner.js';
import { P } from './player.js';

const BACK = { still: 0.08, stood: 0.4, hold: 0.7, turnsRound: 0.3 };
const WAITING = { queue: 8, junction: 8 };

export function hasToWait() {
  if (EX.lead && EX.leadGap < WAITING.queue) return true;
  const n = P.jx ? P.jx.node : P.apNode;
  return !!n && n.type !== 'pass' && (!!P.jx || P.apDist < WAITING.junction);
}

const BRAKE_TASKS = ['gb', 'halt'];
export const brakeGoesBack = () =>
  P.brakeReverses && P.gear !== 'R' && !P.hand && !BRAKE_TASKS.includes(EX.task?.type) && !hasToWait();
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
  const starts = pressed && P.stoodT > BACK.stood && brakeGoesBack();
  const goesOn = ctl.brake && !ctl.gas && !pressed && P.backHold > 0 && P.stoodT > 0;
  P.backHold = starts || goesOn ? P.backHold + dt : 0;
  if (P.backHold < BACK.hold) return ctl;
  Object.assign(P, { gear: 'R', backKey: true, backHold: 0 });
  return pedalsForBack(ctl);
}
