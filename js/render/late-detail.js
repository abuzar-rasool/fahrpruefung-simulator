import { STREET } from './street-parts.js';

export const CHANGES_FROM = 50;
let plain = new WeakMap();

export const nobodyLooked = () => {
  plain = new WeakMap();
};

export function inDetail(thing, distanceSquared, part = 0) {
  const seen = plain.get(thing);
  if (!STREET.state.whole) {
    if (seen) seen.add(part);
    else plain.set(thing, new Set([part]));
    return false;
  }
  if (!seen?.has(part)) return true;
  if (distanceSquared < CHANGES_FROM ** 2) return false;
  seen.delete(part);
  return true;
}
