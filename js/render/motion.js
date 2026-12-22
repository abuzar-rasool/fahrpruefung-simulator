import { DT, SIM } from '../core/state.js';
import { CAR } from '../sim/player.js';

export const frameLead = () => Math.max(0, Math.min(DT, SIM.acc));

export function leadPose(car, lead) {
  const speed = car.sv ?? car.v;
  const turn = (car.yawRate || 0) * lead;
  const middle = car.h + turn / 2;
  const h = car.h + turn;
  return {
    x: car.x + Math.cos(middle) * speed * lead + (Math.cos(h) - Math.cos(car.h)) * CAR.cRear,
    z: car.z + Math.sin(middle) * speed * lead + (Math.sin(h) - Math.sin(car.h)) * CAR.cRear,
    h,
  };
}
