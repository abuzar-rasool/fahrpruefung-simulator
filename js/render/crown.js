import { addAll } from '../core/util.js';
import { wallSeed } from './lod2mesh.js';

export const CROWNS = [
  { low: 2.6, top: 17, radius: 8.2 },
  { low: 2.4, top: 17.2, radius: 6.9 },
  { low: 2, top: 15, radius: 5.1 },
  { low: 2.2, top: 16.8, radius: 5.7 },
  { low: 0.9, top: 14.4, radius: 8.6 },
  { low: 1, top: 14.8, radius: 8.8 },
  { low: 2.6, top: 11.5, radius: 4.6 },
  { low: 0.5, top: 15.7, radius: 4.2 },
  { low: 0.4, top: 18.2, radius: 4.3 },
];

export const NEAR_TREES = [
  'plane-tree',
  'european-beech',
  'silver-birch',
  'silver-birch',
  'horse-chestnut',
  'european-beech',
];

export const usualWidth = (x, z) => 0.76 + 0.28 * wallSeed({ x: Math.fround(x), z: Math.fround(z) }, 2, 4);

const FOOT = 0.32;
const TIP = 0.05;
const SIDES = 7;
const SHADE = 0.45;

function eggShare(height) {
  const h = Math.min(1, Math.max(0, height));
  const column = 0.55 + 0.45 * Math.sin(Math.PI * h);
  const egg = 0.3 + 0.95 * Math.sin(Math.PI * h ** 0.68) ** 0.8;
  return egg / column;
}

export function eggCrown(positions, top) {
  const foot = top * FOOT;
  for (let i = 0; i < positions.length; i += 3) {
    const h = (positions[i + 1] - foot) / (top - foot);
    if (h <= 0) continue;
    const x = positions[i];
    const z = positions[i + 2];
    const turn = Math.atan2(z, x);
    const uneven = 1 + 0.11 * Math.sin(turn * 2 + h * 5) + 0.07 * Math.sin(turn * 3 - h * 9);
    const near = Math.min(1, h / 0.12);
    const share = 1 + (eggShare(h) * uneven - 1) * near;
    positions[i] = x * share;
    positions[i + 2] = z * share;
  }
  return positions;
}

export function leafyHeart(wood, leaf) {
  const heart = (i) => wood.colour[i * 3 + 1] > wood.colour[i * 3] * 1.05;
  const height = (i) => wood.position[i * 3 + 1];
  const moved = new Map();
  const index = [];
  const rest = [];
  for (let t = 0; t < wood.index.length; t += 3) {
    const face = [0, 1, 2].map((k) => wood.index[t + k]);
    if (!heart(face[0])) addAll(rest, face);
    else if (face.some((i) => Math.abs(height(i) - height(face[0])) > 0.05))
      for (const i of face) {
        if (!moved.has(i)) moved.set(i, moved.size);
        index.push(leaf.position.length / 3 + moved.get(i));
      }
  }
  if (!moved.size) return null;
  const card = Array.from({ length: 4 }, (_, i) => [leaf.uv[i * 2], leaf.uv[i * 2 + 1]]);
  const [left, low, right, high] = [Math.min, Math.max].flatMap((end) =>
    [0, 1].map((k) => end(...card.map((c) => c[k]))),
  );
  const old = [...moved.keys()];
  const rings = [...new Set(old.map((i) => Math.round(height(i) * 10)))].sort((a, b) => a - b);
  const ring = (i) => rings.indexOf(Math.round(height(i) * 10));
  const side = (i) => Math.round(wood.uv[i * 2] * SIDES);
  const slim = (i) => (ring(i) ? 1 : TIP);
  return {
    wood: rest,
    index: [...leaf.index, ...index],
    position: [
      ...leaf.position,
      ...old.flatMap((i) => [wood.position[i * 3] * slim(i), height(i), wood.position[i * 3 + 2] * slim(i)]),
    ],
    uv: [...leaf.uv, ...old.flatMap((i) => [side(i) % 2 ? right : left, ring(i) % 2 ? high : low])],
    colour: [...leaf.colour, ...old.flatMap(() => [SHADE, SHADE, SHADE])],
  };
}
