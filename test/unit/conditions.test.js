import test from 'node:test';
import assert from 'node:assert/strict';
import { SIM } from '../../js/core/state.js';
import { conditionFor, conditionsDefaultOnce, rollConditions } from '../../js/core/conditions.js';

test('a fixed choice is used as it is; random resolves to a real value', () => {
  Object.assign(SIM.opt, { time: 'nacht', weather: 'zufall', dens: '1.5' });
  assert.equal(conditionFor('time'), 'nacht');
  assert.ok(['klar', 'bewoelkt', 'regen', 'nebel'].includes(conditionFor('weather')));
  assert.deepEqual(rollConditions(), { time: 'nacht', weather: 'klar', dens: '1.5' });
});

test('a random time of day is always day or evening, like a real test; night and dusk only when chosen', () => {
  Object.assign(SIM.opt, { time: 'zufall' });
  const seen = new Set();
  const realRandom = Math.random;
  const realWindow = globalThis.window;
  globalThis.window = {};
  try {
    for (let i = 0; i < 400; i++) {
      Math.random = () => i / 400;
      seen.add(conditionFor('time'));
    }
  } finally {
    Math.random = realRandom;
    globalThis.window = realWindow;
  }
  assert.deepEqual([...seen].sort(), ['abend', 'tag']);
  for (const time of ['daemmerung', 'nacht']) {
    Object.assign(SIM.opt, { time });
    assert.equal(conditionFor('time'), time);
  }
});

test('settings saved before random conditions existed switch to random once; later choices stay', () => {
  Object.assign(SIM.opt, { time: 'tag', weather: 'klar', dens: '1', condV: undefined });
  conditionsDefaultOnce({ time: 'tag', weather: 'klar', dens: '1' });
  assert.deepEqual([SIM.opt.time, SIM.opt.weather, SIM.opt.dens, SIM.opt.condV], ['zufall', 'zufall', 'zufall', 1]);
  Object.assign(SIM.opt, { time: 'nacht' });
  conditionsDefaultOnce({ time: 'nacht', condV: 1 });
  assert.equal(SIM.opt.time, 'nacht');
});

test('random traffic is never light; light traffic only when chosen', () => {
  const seen = new Set();
  const realRandom = Math.random;
  const realWindow = globalThis.window;
  globalThis.window = {};
  try {
    SIM.opt.dens = 'zufall';
    for (let i = 0; i < 400; i++) {
      Math.random = () => i / 400;
      seen.add(conditionFor('dens'));
    }
  } finally {
    Math.random = realRandom;
    globalThis.window = realWindow;
  }
  assert.deepEqual([...seen].sort(), ['1', '1.5']);
  SIM.opt.dens = '0.6';
  assert.equal(conditionFor('dens'), '0.6');
  SIM.opt.dens = 'zufall';
});
