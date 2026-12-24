import { clamp } from '../core/util.js';

const LOUDEST = 14;
const LEAST = 0.05;
const GLASS_FROM = 6;
const MATERIALS = { wall: 'wall', post: 'metal', barrier: 'metal' };

export function crashSounds({ what, own, speed, change }) {
  const loud = (value) => clamp(value / LOUDEST, LEAST, 1);
  const list = [[loud(speed), MATERIALS[what] ?? 'car']];
  if (own && change > GLASS_FROM) list.push([loud(change), 'glass']);
  return list;
}
