import { shopModel, shopPortal } from '../../js/render/shop-model.js';
import { GeoB } from '../../js/render/lod2mesh.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { matchShops } from '../../js/core/shop-match.js';
import { shopLabel } from '../../tools/city_shops.js';
import { commercialBays, commercialFronts, storefrontBays } from '../../js/render/fronts.js';

test('a shop belongs to its own building even when the point and the building centre lie in different tiles', () => {
  const part = (x) => {
    const ring = [
      [-50, -50],
      [50, -50],
      [50, 50],
      [-50, 50],
    ];
    const walls = ring.map(([a, b], i) => {
      const [c, d] = ring[(i + 1) % 4];
      return [a, -3, b, c, -3, d, c, 60, d, a, 60, b];
    });
    return ['r', [x, 0, 5, 5], walls];
  };
  const shop = { x: 256.8, z: 0, k: 0, name: 'Brötchen' };
  const names = matchShops([shop, { ...shop }, { ...shop, x: 280 }], [part(263), part(252)]);
  assert.deepEqual(names, { '252,0': [[256.8, 0, 0, 'Brötchen']] });
});

test('street signs skip vacant and upstairs shops and keep the original spelling', () => {
  assert.equal(shopLabel({ shop: 'vacant', name: 'Old shop' }), '');
  assert.equal(shopLabel({ level: '1', name: 'Office' }), '');
  assert.equal(shopLabel({ indoor: 'room', name: 'Inside the mall' }), '');
  assert.equal(shopLabel({ location: 'underground', name: 'Metro' }), '');
  assert.equal(shopLabel({ shop: 'no', name: 'Converted' }), '');
  assert.equal(shopLabel({ level: '0;1', name: ' Café  42 ' }), 'Café 42');
});

const hall = [
  'c',
  [0, 0, 25, 15, 0],
  [
    [-250, -3, 150, 250, -3, 150, 250, 70, 150, -250, 70, 150],
    [250, -3, 150, 250, -3, -150, 250, 70, -150, 250, 70, 150],
    [250, -3, -150, -250, -3, -150, -250, 70, -150, 250, 70, -150],
    [-250, -3, -150, -250, -3, 150, -250, 70, 150, -250, 70, -150],
  ],
];

test('commercial halls admit perimeter shops without attaching interior tenants or industrial signs', () => {
  const shops = [
    { x: 0, z: 0, k: 1, name: 'Indoor' },
    { x: 0, z: 12, k: 1, name: 'Street' },
    { x: 0, z: -13, k: 2, name: 'Rear' },
  ];
  assert.deepEqual(matchShops(shops, [['i', hall[1], hall[2]]]), {});
  const dir = matchShops(shops, [hall]);
  assert.deepEqual(dir['0,0'], [
    [0, -13, 2, 'Rear'],
    [0, 12, 1, 'Street'],
  ]);
  assert.equal(commercialFronts(hall, {}), null);
  const front = { ...commercialFronts(hall, dir).fronts[0], mx: 0, mz: 15 };
  assert.equal(front.nz, 1);
  assert.deepEqual(
    storefrontBays([front], dir['0,0'])
      .get(front)
      .map((s) => s.name),
    ['Street'],
  );
});

test('hall shopfronts stay by mapped positions, within the wall and separated when locations cluster', () => {
  const f = { mx: 10, mz: 0, ux: 1, uz: 0, nx: 0, nz: 1, L: 50, top: 10 };
  const faces = commercialBays(f, [{ along: -24 }, { along: -22 }, { along: 23 }]);
  assert.deepEqual(
    faces.map((q) => q.mx),
    [-12.5, -7.5, 32.5],
  );
  for (const q of faces) {
    assert.ok(q.L <= 12 && q.mx + q.L / 2 <= 35 && q.mx - q.L / 2 >= -15);
    assert.ok(q.mz > 0.04);
  }
});

test('businesses on a corner occupy separate bays ordered along their closest street face', () => {
  const a = { mx: 0, mz: 5, L: 12, top: 8, ux: 1, uz: 0, nx: 0, nz: 1 };
  const b = { mx: 6, mz: 0, L: 10, top: 8, ux: 0, uz: 1, nx: 1, nz: 0 };
  const groups = storefrontBays(
    [a, b],
    [
      [3, 4, 0, 'B'],
      [-3, 4, 5, 'A'],
      [5, 0, 2, 'C'],
      [7, 40, 1, 'Remote'],
    ],
  );
  assert.deepEqual(
    groups.get(a).map((s) => s.name),
    ['A', 'B'],
  );
  assert.deepEqual(
    groups.get(b).map((s) => s.name),
    ['C'],
  );
});

test('shop entrances have distinct geometry and stay inside their own bay', () => {
  const models = new Set();
  for (const name of ['Fielmann', 'KFC', 'REWE', 'Schwanen Apotheke am Markt', 'dm']) {
    const geo = new GeoB();
    const point = (u, d, y) => [u, y, d];
    shopPortal(geo, point, shopModel(name, -1), 0, 4, 3.04, 1.2);
    models.add(JSON.stringify(geo.pos));
    for (let i = 0; i < geo.pos.length; i += 3) {
      assert.ok(Math.abs(geo.pos[i]) <= 2);
      assert.ok(geo.pos[i + 2] <= 1.2);
    }
  }
  assert.equal(models.size, 5);
});
