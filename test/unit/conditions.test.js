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

test('settings saved before random conditions existed switch to random once; later choices stay', () => {
  Object.assign(SIM.opt, { time: 'tag', weather: 'klar', dens: '1', condV: undefined });
  conditionsDefaultOnce({ time: 'tag', weather: 'klar', dens: '1' });
  assert.deepEqual([SIM.opt.time, SIM.opt.weather, SIM.opt.dens, SIM.opt.condV], ['zufall', 'zufall', 'zufall', 1]);
  Object.assign(SIM.opt, { time: 'nacht' });
  conditionsDefaultOnce({ time: 'nacht', condV: 1 });
  assert.equal(SIM.opt.time, 'nacht');
});
