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
  const key = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
  const hidden = roadHidden();
  if (hidden && !P.steadyT) Object.assign(P, { steadyKey: key, steadyOver: false });
  P.steadyT = hidden ? P.steadyT + dt : 0;
  P.steadyLeft = hidden ? STEADY.after : Math.max(0, P.steadyLeft - dt);
  if (!key) P.steadyKey = 0;
  else if (key !== P.steadyKey) P.steadyOver = true;
  if (!P.steadyLeft || P.steadyT > STEADY.longest) P.steadyOver = true;
  return !!ctl.keySteer && !P.steadyOver && turning() && mayStay();
}
