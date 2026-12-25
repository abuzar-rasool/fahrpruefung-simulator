import { SIM } from '../core/state.js';
import { EX } from './examiner.js';
import { P } from './player.js';

const STEADY = { slowest: 4 / 3.6, after: 0.35, longest: 1.5, bend: 0.02 };
const HIDES = { shoulder: 1.1, small: 0.5, edge: 0.75, ahead: 6 };

function roadHidden() {
  const view = P.lookYaw;
  if (Math.abs(view) > HIDES.shoulder || P.lookKey === 'shL' || P.lookKey === 'shR') return true;
  const wayAside = (P.steeringCurvature * HIDES.ahead) / 2;
  return view * wayAside > 0 && Math.abs(view) > HIDES.small && Math.abs(view + wayAside) > HIDES.edge;
}

const turning = () => !!P.jx || Math.abs(P.steeringCurvature) > STEADY.bend;
const mayStay = () => P.sv > STEADY.slowest && P.gear !== 'R' && !EX.task && !EX.inBay && SIM.opt.steer !== 'mouse';

export function wheelStays(ctl, dt) {
  const hidden = roadHidden();
  P.steadyT = hidden ? P.steadyT + dt : 0;
  if (P.steadyT > STEADY.longest) P.steadyLeft = 0;
  else if (hidden && !P.lookAgain) P.steadyLeft = STEADY.after;
  else P.steadyLeft = Math.max(0, P.steadyLeft - dt);
  return !!ctl.keySteer && !ctl.left && !ctl.right && P.steadyLeft > 0 && turning() && mayStay();
}
