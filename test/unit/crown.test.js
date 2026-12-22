import test from 'node:test';
import assert from 'node:assert/strict';
import { eggCrown } from '../../js/render/crown.js';
import { propsLoad } from '../../js/render/props.js';

const radiusNear = (positions, y, band) => {
  let r = 0;
  for (let i = 0; i < positions.length; i += 3)
    if (Math.abs(positions[i + 1] - y) < band) r = Math.max(r, Math.hypot(positions[i], positions[i + 2]));
  return r;
};

test('a column becomes an egg: wide below the middle, narrow at the top, the trunk stays', () => {
  const column = [];
  for (let y = 0; y <= 10; y += 0.25)
    for (let a = 0; a < 6.28; a += 0.2) column.push(Math.cos(a) * 2, y, Math.sin(a) * 2);
  const egg = eggCrown(Float32Array.from(column), 10);
  assert.ok(Math.abs(radiusNear(egg, 2, 0.1) - 2) < 1e-6);
  assert.ok(radiusNear(egg, 5.5, 0.1) > 1.5 * radiusNear(egg, 9.75, 0.1));
  assert.equal(egg.length, column.length);
});

test('the street tree of the game is no longer as wide at the top as in the middle', () => {
  const { position } = propsLoad().saeule0_leaf.attributes;
  const top = Math.max(...position.array.filter((_, i) => i % 3 === 1));
  assert.ok(radiusNear(position.array, top * 0.62, 0.7) > 1.35 * radiusNear(position.array, top * 0.95, 0.5));
});
