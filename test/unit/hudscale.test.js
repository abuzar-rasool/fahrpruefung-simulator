import test from 'node:test';
import assert from 'node:assert/strict';
import { HUD_SCALE_MAX, HUD_SCALE_MIN, feedRoom, hudScale } from '../../js/ui/hudscale.js';

test('the drive display keeps its laptop size at 1366 by 768', () => {
  assert.equal(hudScale(1366, 768), 0.9);
});

test('the drive display grows with the screen so it keeps its share of the picture', () => {
  assert.equal(hudScale(1920, 1080), 1.18);
  assert.equal(hudScale(2560, 1440), 1.5);
  assert.equal(hudScale(2560, 1600), 1.5);
  assert.ok(hudScale(3840, 2160) > 2);
});

test('a bigger screen never gets a smaller drive display', () => {
  let last = 0;
  for (let width = 1024; width <= 5120; width += 32) {
    const scale = hudScale(width, (width * 9) / 16);
    assert.ok(scale >= last, String(width));
    last = scale;
  }
});

test('the counter and one fault card end above the rear-view mirror on common screens', () => {
  const glassTopAtCards = [
    [1280, 720, 94],
    [1280, 800, 90],
    [1366, 768, 100],
    [1440, 900, 101],
    [1512, 982, 116],
    [1536, 864, 112],
    [1680, 1050, 117],
    [1728, 1117, 130],
    [1920, 1080, 139],
    [1920, 1200, 134],
    [2560, 1440, 184],
    [2560, 1600, 177],
    [3840, 2160, 275],
  ];
  const stackUnits = 12 + 36 + 6 + 46;
  for (const [width, height, glassTop] of glassTopAtCards)
    assert.ok(stackUnits * hudScale(width, height) < glassTop - 4, width + 'x' + height);
});

test('a wide but low window is sized by its height, a tall narrow one by its width', () => {
  assert.equal(hudScale(3440, 768), hudScale(1366, 768));
  assert.equal(hudScale(1366, 2000), hudScale(1366, 768));
});

test('the scale stays inside its limits on tiny and huge windows', () => {
  assert.equal(hudScale(320, 200), HUD_SCALE_MIN);
  assert.equal(hudScale(10000, 6000), HUD_SCALE_MAX);
});

test('the phone layout keeps its own fixed scale', () => {
  assert.equal(hudScale(844, 390, true), 0.9);
  assert.equal(hudScale(1180, 820, true), 0.9);
  assert.equal(hudScale(1920, 1080, true), hudScale(1920, 1080));
});

test('fault cards get the room between the examiner card and the screen edge', () => {
  assert.equal(feedRoom(1366, 330, true, 0.9), 489);
  assert.ok(feedRoom(1366, 526, true, 0.9) < feedRoom(1366, 330, true, 0.9));
  assert.equal(feedRoom(1000, 600, false, 0.9), 968);
  assert.equal(feedRoom(300, 900, true, 1), 0);
});
