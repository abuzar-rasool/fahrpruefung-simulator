import test from 'node:test';
import assert from 'node:assert/strict';
import { stillPicture } from '../../js/render/still.js';

const drawn = (state, adjusting = false, seconds = 1) => {
  const picture = stillPicture();
  picture.due('drive', 0);
  let n = 0;
  for (let i = 1; i <= seconds * 60; i++) if (picture.due(state, i * (1000 / 60), adjusting)) n++;
  return n;
};

test('a standing picture is drawn at once and then only about five times a second', () => {
  const picture = stillPicture();
  assert.equal(picture.due('drive', 0), true);
  assert.equal(picture.due('pause', 16), true, 'the pause shows the place where the car stopped');
  assert.equal(picture.due('pause', 32), false);
  for (const state of ['pause', 'tip', 'crash']) assert.ok(drawn(state) >= 4 && drawn(state) <= 6, state);
});

test('the result page and a lost picture are not drawn, moving pictures always are', () => {
  assert.equal(drawn('report'), 0);
  assert.equal(drawn('lost'), 0);
  for (const state of ['drive', 'menu', 'onboard', 'look']) assert.equal(drawn(state), 60, state);
});

test('seat and view settings and a new window size show at once in the pause', () => {
  assert.equal(drawn('pause', true), 60);
  const picture = stillPicture();
  picture.due('pause', 1000);
  assert.equal(picture.due('pause', 1016), false);
  picture.redraw();
  assert.equal(picture.due('pause', 1032), true);
});
