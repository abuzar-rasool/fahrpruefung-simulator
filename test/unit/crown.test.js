import test from 'node:test';
import assert from 'node:assert/strict';
import { eggCrown } from '../../js/render/crown.js';
import { propsLoad } from '../../js/render/props.js';
import '../helpers/models.js';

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

test('the inside of a crown is leaves that close around the trunk, for no more triangles than before', () => {
  const geo = propsLoad();
  const used = ({ index, attributes }, name, test) =>
    [...new Set(index.array)].filter((i) => test(attributes[name].getX(i), attributes[name].getY(i)));
  for (const name of ['linde0', 'linde1', 'kastanie0', 'kastanie1', 'saeule0']) {
    for (const part of ['_wood', '_wood1'])
      assert.deepEqual(
        used(geo[name + part], 'color', (r, g) => g > r * 1.05),
        [],
        'no dark block is left in ' + name + part,
      );
    const leaf = geo[name + '_leaf'];
    const { position, uv, normal, color } = leaf.attributes;
    assert.ok([uv, normal, color].every((a) => a.count === position.count));
    assert.equal(leaf.index.count, ((position.count - 56) / 4) * 6 + 84 * 3);
    assert.ok(Math.max(...leaf.index.array) < position.count);
    const heart = Array.from({ length: 56 }, (_, k) => position.count - 56 + k);
    const low = Math.min(...heart.map((i) => position.getY(i)));
    const foot = heart.filter((i) => position.getY(i) < low + 0.05);
    assert.equal(foot.length, 8);
    assert.ok(foot.every((i) => Math.hypot(position.getX(i), position.getZ(i)) < 0.16));
  }
  assert.ok(used(geo.birke0_wood, 'color', () => true).length > 100);
});
