import test from 'node:test';
import assert from 'node:assert/strict';
import { Poly, mulberry32 } from '../../js/core/util.js';
import { hashFixed, hashMix } from '../../js/core/kerbs.js';

const random = mulberry32(5);
const between = (a, b) => a + random() * (b - a);

function winding(points) {
  let [x, z, heading] = [between(-9000, 9000), between(-9000, 9000), between(0, 6)];
  return Array.from({ length: points }, () => {
    heading += between(-0.4, 0.4);
    const step = between(0.2, 12);
    x += Math.cos(heading) * step;
    z += Math.sin(heading) * step;
    return { x, z };
  });
}

test('the search that skips far parts of a road finds exactly the same place', () => {
  for (const points of [2, 3, 8, 9, 10, 17, 60, 300]) {
    const line = new Poly(winding(points));
    const boxes = line.boxes();
    for (let k = 0; k < 400; k++) {
      const at = line.p[Math.floor(random() * line.p.length)];
      const x = at.x + between(-60, 60);
      const z = at.z + between(-60, 60);
      const whole = line.project(x, z);
      assert.deepEqual(line.project(x, z, boxes), whole);
      const most = between(0, 60);
      const limited = line.project(x, z, boxes, most);
      if (whole.dist < most) assert.deepEqual(limited, whole);
      else assert.ok(limited.dist >= most - 1e-9, `${limited.dist} is nearer than ${most}`);
    }
  }
});

test('a number gives the same corner key as its text with four decimals', () => {
  const special = [
    0,
    -0,
    0.00005,
    -0.00001,
    0.12345,
    1.00005,
    9.99995,
    -99.99996,
    1234.56785,
    1e13,
    1e22,
    NaN,
    Infinity,
  ];
  const numbers = [...special, ...Array.from({ length: 20000 }, () => between(-20000, 20000) * random() ** 4)];
  for (const v of numbers) assert.equal(hashFixed(77, v), hashMix(77, v.toFixed(4)), String(v));
});
