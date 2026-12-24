import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../../js/core/util.js';
import { LEAF_SCALE, leafSpots } from '../../js/render/atlas.js';
import { propsLoad } from '../../js/render/props.js';
import '../helpers/models.js';

const PICTURES = { linde: 0, birke: 1, kastanie: 2, saeule: 0 };
const LEAF_IN_PICTURE = [0.15, 0.065, 0.3];
const REAL_LEAF = { linde: 0.11, birke: 0.055, kastanie: 0.36, saeule: 0.08 };

function metresPerPicture({ index, attributes: { position, uv } }) {
  const found = [];
  for (let t = 0; t < index.count; t += 3)
    for (const [a, b] of [
      [0, 1],
      [1, 2],
    ]) {
      const [i, j] = [index.getX(t + a), index.getX(t + b)];
      const share = Math.hypot((uv.getX(i) - uv.getX(j)) * 4, (uv.getY(i) - uv.getY(j)) * 2);
      const at = (k) => [position.getX(k), position.getY(k), position.getZ(k)];
      if (share > 0.3) found.push(Math.hypot(...at(i).map((v, k) => v - at(j)[k])) / share);
    }
  return found.sort((a, b) => a - b)[found.length >> 1];
}

test('a leaf on a street tree is as large as a real leaf', () => {
  const geo = propsLoad();
  for (const [name, picture] of Object.entries(PICTURES)) {
    const leaf = metresPerPicture(geo[name + '0_leaf']) * LEAF_IN_PICTURE[picture] * LEAF_SCALE[picture];
    const real = REAL_LEAF[name];
    assert.ok(leaf > real * 0.7 && leaf < real * 1.4, `${name}: ${leaf.toFixed(2)} m, real ${real} m`);
  }
});

test('the small copies fill a leaf picture and stay inside it', () => {
  for (const scale of LEAF_SCALE) {
    const spots = leafSpots(scale, mulberry32(3));
    const half = scale / 2;
    assert.ok(spots.every(({ x, y }) => Math.min(x, y, 1 - x, 1 - y) >= half));
    let filled = 0;
    for (let i = 0; i < 400; i++) {
      const [x, y] = [((i % 20) + 0.5) / 20, (Math.floor(i / 20) + 0.5) / 20];
      if (spots.some((s) => Math.hypot(s.x - x, s.y - y) < half)) filled++;
    }
    assert.ok(filled > 0.65 * 400, `${filled / 4} % filled`);
  }
});
