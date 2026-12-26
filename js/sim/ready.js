import { AP } from './autopilot.js';
import { EX } from './examiner.js';
import { P, isPressed } from './player.js';

const READY = { waits: false };

export function waitIfRolling() {
  READY.waits = P.v > 0;
}

export const waitsForPlayer = () => READY.waits && !AP.on && EX.t > 0;

export function readyStep({ gas, brake, left, right, pad }) {
  if (gas || brake || left || right || isPressed(pad?.gas) || isPressed(pad?.brake)) READY.waits = false;
}
