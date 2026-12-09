import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { mulberry32 } from '../../js/core/util.js';
import { discGrid } from '../../js/render/placement.js';

test.after(() => {
  MAP.town = null;
});

test('the building lookup that keeps trees and houses apart finds the same buildings as a search through all of them', () => {
  const r = mulberry32(5);
  const grid = discGrid();
  const all = [];
  for (let i = 0; i < 400; i++) {
    const o = { x: r() * 600 - 300, z: r() * 600 - 300, r: r() < 0.1 ? 20 + r() * 60 : 2 + r() * 8 };
    grid.push(o);
    all.push(o);
  }
  for (let i = 0; i < 3000; i++) {
    const x = r() * 700 - 350;
    const z = r() * 700 - 350;
    const pad = [0, 2.5, 9][i % 3];
    const k = [0.6, 1, 1][i % 3];
    const near = (o) => Math.hypot(o.x - x, o.z - z) < o.r * k + pad;
    assert.equal(grid.some(x, z, pad, near), all.some(near), `${x.toFixed(1)},${z.toFixed(1)} pad ${pad}`);
  }
});
