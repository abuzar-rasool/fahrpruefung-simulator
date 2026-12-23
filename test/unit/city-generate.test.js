import test from 'node:test';
import assert from 'node:assert/strict';
import { matchPhotos, shopBoxes } from '../../tools/shop_references.js';
import { generate } from '../../tools/generate_city.js';

const geo = [0, 0, 0, 0];
const shops = [[0, 0, 1, 'Cafe']];
const photo = (id, x, z, heading) => ({
  id,
  geometry: { coordinates: [x / 111320, -z / 110540] },
  compass_angle: heading,
});
test('photo candidates respect camera angle, sign direction, distance and independent viewpoints', () => {
  const images = [
    photo(1, 0, 20, 0),
    photo(2, 0, 21, 0),
    photo(3, 0, -20, 180),
    photo(4, 0, 35, 180),
    photo(5, 0, 60, 0),
    photo(6, 0, 32, 0),
  ];
  const signs = [{ name: 'Cafe', x: 0, z: 0, nx: 0, nz: 1 }];
  const matches = matchPhotos(shops, geo, images, signs);
  assert.deepEqual(
    matches[0].candidates.map((p) => p.id),
    ['1', '6'],
  );
  assert.deepEqual(matches, matchPhotos(shops, geo, images.reverse(), signs));
  assert.equal(matches[0].candidates[0].camera[2], -1.5708);
});
test('a sign cannot be assigned twice and a missing camera stays unmatched', () => {
  const refs = matchPhotos([...shops, [2, 0, 1, 'Cafe']], geo, [], [{ name: 'Cafe', x: 0, z: 0, nx: 0, nz: 1 }]);
  assert.deepEqual(
    refs.map((s) => s.sign),
    [[0, 0], null],
  );
  assert.deepEqual(refs[0].candidates, []);
});
test('dense shopping areas receive a second smaller sample with overlapping borders', () => {
  const rows = Array.from({ length: 10 }, (_, i) => [i, 0, 1, 'Cafe']);
  assert.equal(shopBoxes(shops, geo).length, 1);
  assert.equal(shopBoxes(rows, geo).length, 2);
  assert.deepEqual(shopBoxes(rows, geo), shopBoxes(rows.reverse(), geo));
});
test('new districts cannot escape preview storage or override full-city inputs', async () => {
  await assert.rejects(generate('../test'), /city id/);
  await assert.rejects(generate('offenbach', { center: '0,0' }), /another id/);
  await assert.rejects(generate('unknown'), /No record/);
});
