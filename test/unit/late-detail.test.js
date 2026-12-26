import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CHANGES_FROM, inDetail, nobodyLooked } from '../../js/render/late-detail.js';
import { STREET } from '../../js/render/street-parts.js';

const NEAR = 10 ** 2;
const AWAY = (CHANGES_FROM + 5) ** 2;

beforeEach(() => {
  STREET.state.whole = false;
  nobodyLooked();
});

test('somebody near the car at the start keeps the simple body until they are far away', () => {
  const walker = {};
  assert.equal(inDetail(walker, NEAR), false);
  STREET.state.whole = true;
  assert.equal(inDetail(walker, NEAR), false, 'nothing changes close to the car');
  assert.equal(inDetail(walker, AWAY), true);
  assert.equal(inDetail(walker, NEAR), true, 'and stays detailed');
});

test('who comes after everything is loaded is detailed at once', () => {
  STREET.state.whole = true;
  assert.equal(inDetail({}, NEAR), true);
});

test('things of one list change one by one', () => {
  const benches = new Float32Array(16);
  inDetail(benches, NEAR, 0);
  STREET.state.whole = true;
  assert.deepEqual([inDetail(benches, NEAR, 0), inDetail(benches, NEAR, 8)], [false, true]);
});

test('behind the menu everything is detailed when the picture opens', () => {
  const tree = {};
  inDetail(tree, NEAR);
  STREET.state.whole = true;
  nobodyLooked();
  assert.equal(inDetail(tree, NEAR), true);
});
