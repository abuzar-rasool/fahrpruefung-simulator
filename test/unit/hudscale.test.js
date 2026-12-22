import test from 'node:test';
import assert from 'node:assert/strict';
import { HUD_SCALE_MAX, HUD_SCALE_MIN, hudScale } from '../../js/ui/hudscale.js';

test('the drive display has its base size at 1280 by 720', () => {
  assert.equal(hudScale(1280, 720), 1);
});

test('the drive display grows with the screen so it keeps its share of the picture', () => {
  assert.equal(hudScale(1440, 900), 1.08);
  assert.equal(hudScale(1920, 1080), 1.32);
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

test('the fault card ends above the rear-view mirror on common screens', () => {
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
  const cardUnits = 10 + 70;
  for (const [width, height, glassTop] of glassTopAtCards)
    assert.ok(cardUnits * hudScale(width, height) < glassTop - 4, width + 'x' + height);
});

test('a wide but low window is sized by its height, a tall narrow one by its width', () => {
  assert.equal(hudScale(3440, 1080), hudScale(1920, 1080));
  assert.equal(hudScale(1920, 3000), hudScale(1920, 1080));
});

test('the text never gets smaller than its base size and stops growing on huge windows', () => {
  assert.equal(hudScale(320, 200), HUD_SCALE_MIN);
  assert.equal(HUD_SCALE_MIN, 1);
  assert.equal(hudScale(10000, 6000), HUD_SCALE_MAX);
});

test('the phone and small tablet layout keeps its own fixed scale', () => {
  assert.equal(hudScale(844, 390, true), 1);
  assert.equal(hudScale(1180, 820, true), 1);
  assert.equal(hudScale(1920, 1080, true), hudScale(1920, 1080));
});
