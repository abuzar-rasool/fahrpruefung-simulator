import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { SIGN_ATLAS_MAX, signAtlas } from '../../js/render/sign-atlas.js';
import { checkSigns, findings, signNames } from '../../tools/city_check.js';
import { useTown } from '../helpers/district.js';

const invented = (faces, plates) => [
  ...Array.from({ length: faces }, (_, i) => 'face' + i),
  ...Array.from({ length: plates }, (_, i) => 'sn:Straße ' + i),
];

function fits(names) {
  const { cells, width, height } = signAtlas(names);
  assert.ok(width <= SIGN_ATLAS_MAX && height <= SIGN_ATLAS_MAX, `${width} x ${height}`);
  assert.equal(cells.size, names.length);
  const taken = new Set();
  for (const [x, y, w, h] of cells.values()) {
    assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height);
    for (let i = Math.floor(x / 128); i < (x + w) / 128; i++)
      for (let j = Math.floor(y / 64); j < (y + h) / 64; j++) {
        const key = i + ',' + j;
        assert.ok(!taken.has(key), 'two signs share a place');
        taken.add(key);
      }
  }
  return [width, height];
}

test('the signs of every city fit into one picture that all graphics cards take', () => {
  for (const { id } of CITIES) {
    useTown(id);
    const [width] = fits(signNames(MAP));
    if (id === 'offenbach') assert.equal(width, 2048);
  }
});

test('a city with many street names gets a wider picture, a smaller one keeps its size', () => {
  assert.deepEqual(fits(invented(40, 20)), [2048, 2048]);
  assert.deepEqual(fits(invented(93, 785)), [2048, 6272]);
  assert.deepEqual(fits(invented(99, 1359)), [4096, 4544]);
  assert.deepEqual(fits(invented(100, 6000)), [8192, 7040]);
});

test('a map in cells needs a picture for one view, not for the whole map', () => {
  useTown('frankfurt');
  const all = signNames(MAP);
  const view = signNames(MAP, 1000);
  assert.ok(view.length > 0 && view.length < all.length);
  assert.ok(view.every((name) => all.includes(name)));
});

test('the check reports the size and refuses a city whose signs do not fit', () => {
  const good = findings();
  checkSigns(invented(99, 1359), good);
  assert.match(good.notes[0], /1359 of them street names, need a picture of 4096 x 4544/);
  const bad = findings();
  checkSigns(invented(100, 12000), bad);
  assert.match(bad.problems[0], /stay black/);
});
