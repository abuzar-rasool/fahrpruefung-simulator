export const SQUARE = 256;

export const lineOf = (v) => Math.floor(v / SQUARE);
export const keyOf = (i, j) => i + ',' + j;
export const squareAt = (x, z) => keyOf(lineOf(x), lineOf(z));
export const placeOf = (key) => key.split(',').map(Number);

export function rectDistance(i, j, x, z) {
  const x0 = i * SQUARE;
  const z0 = j * SQUARE;
  const dx = Math.max(x0 - x, 0, x - x0 - SQUARE);
  const dz = Math.max(z0 - z, 0, z - z0 - SQUARE);
  return Math.hypot(dx, dz);
}

export function distanceTo(key, { x, z }) {
  const [i, j] = placeOf(key);
  return rectDistance(i, j, x, z);
}

export function squaresIn([x0, z0, x1, z1]) {
  const keys = [];
  for (let i = lineOf(x0); i <= lineOf(x1); i++) for (let j = lineOf(z0); j <= lineOf(z1); j++) keys.push(keyOf(i, j));
  return keys;
}

export function squaresAround({ x, z }, reach) {
  return squaresIn([x - reach, z - reach, x + reach, z + reach])
    .map((key) => ({ key, d: distanceTo(key, { x, z }) }))
    .filter(({ d }) => d <= reach);
}

export function squareIndex(items) {
  const index = new Map();
  for (const item of items)
    for (const key of squaresIn(item.box)) {
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(item);
    }
  return index;
}

const touch = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

export function touching(index, box) {
  const found = new Set();
  for (const key of squaresIn(box)) for (const item of index.get(key) || []) if (touch(item.box, box)) found.add(item);
  return found;
}
