import test from 'node:test';
import assert from 'node:assert/strict';
import { hourStrike, nearestMoving, townSoundSites } from '../../js/audio/city.js';
import { MAP } from '../../js/core/map.js';
import { town } from '../helpers/game.js';

test('church bells count the local dashboard hour, including noon and midnight', () => {
  for (const hour of [0, 1, 12, 15, 23]) {
    const start = new Date(2026, 0, 14, hour).getTime();
    const strikes = [];
    for (let second = -1; second < 61; second++) {
      const now = start + second * 1000;
      if (hourStrike(now) !== null) {
        strikes.push(second);
        assert.equal(hourStrike(now), hourStrike(now + 999));
      }
    }
    assert.deepEqual(
      strikes,
      Array.from({ length: hour % 12 || 12 }, (_, i) => i * 2),
    );
  }
});

test('town sounds are birds on quiet roads and one church, with no voices at shops or the school', () => {
  for (const seed of [1, 2, 3, 4]) {
    town(seed);
    const sites = townSoundSites(MAP);
    assert.deepEqual(Object.keys(sites).sort(), ['birds', 'church']);
    assert.ok(sites.birds.length > 1);
    assert.equal(sites.church.length, 1);
  }
});

test('one-shot sounds are panned to the side they come from, relative to where the driver looks', async () => {
  const { stereoSide } = await import('../../js/audio/hearing.js');
  const driver = { x: 0, z: 0, h: 0, lookYaw: 0 };
  assert.ok(stereoSide(0, 10, driver) > 0.8);
  assert.ok(stereoSide(0, -10, driver) < -0.8);
  assert.ok(Math.abs(stereoSide(10, 0, driver)) < 0.01);
  assert.ok(stereoSide(0, 10, { ...driver, lookYaw: Math.PI }) < -0.8);
});

test('the nearest tram that moves is the one you hear', () => {
  const here = { x: 0, z: 0 };
  const far = { x: 40, z: 0, v: 5 };
  const near = { x: 10, z: 0, v: 5 };
  assert.equal(nearestMoving([far, near, { x: 2, z: 0, v: 0 }], here), near);
  assert.equal(nearestMoving([{ x: 2, z: 0, v: 0 }], here), null);
  assert.equal(nearestMoving(undefined, here), null);
});
