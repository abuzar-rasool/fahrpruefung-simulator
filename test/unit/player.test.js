'use strict';
// Car physics and controls (js/player.js playerStep): the car must feel like a real compact car with automatic gearbox.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('../helpers/sim');

const DT = 1 / 60;
// A car on an open flat plane; keys are the default key codes (W gas, S brake, A/D steer)
function car() {
  const sim = loadScripts(['util', 'map', 'traffic', 'player']);
  sim.run(`inputLoadMap(null); playerReset(0, 0, 0, 0); P.hand = false; P.gear = 'D';`);
  const keys = (codes) => sim.run(`INPUT.held = new Set(${JSON.stringify(codes)})`);
  const drive = (seconds, opt = {}) => sim.run(`for (let i = 0; i < ${Math.round(seconds / DT)}; i++) playerStep(${DT}, ${JSON.stringify({ trans: 'auto', isa: 0, ...opt })})`);
  const kmh = () => sim.run('P.v * 3.6');
  return { sim, keys, drive, kmh };
}

test('full throttle: 0 to 50 km/h in a realistic time for a compact car (4 to 10 s)', () => {
  const c = car(); c.keys(['KeyW']);
  let t = 0; while (c.kmh() < 50 && t < 30) { c.drive(0.1); t += 0.1; }
  assert.ok(t >= 4 && t <= 10, `took ${t.toFixed(1)} s`);
});

test('full brake from 50 km/h stops in 10 to 25 m (dry road)', () => {
  const c = car(); c.sim.run('P.v = 50 / 3.6; P.sv = P.v;'); const x0 = c.sim.run('P.x');
  c.keys(['KeyS', 'ShiftLeft']); let n = 0; while (c.kmh() > 0.1 && n++ < 600) c.drive(DT);
  const d = c.sim.run('P.x') - x0;
  assert.ok(d >= 10 && d <= 25, `stopped after ${d.toFixed(1)} m`);
});

test('steering right at speed turns the car to the right (heading increases), left to the left', () => {
  for (const [key, sign] of [['KeyD', 1], ['KeyA', -1]]) {
    const c = car(); c.sim.run('P.v = 30 / 3.6; P.sv = P.v;'); c.keys(['KeyW', key]); c.drive(1.5);
    const h = c.sim.run('P.h');
    assert.ok(sign * h > 0.1, `${key}: heading ${h.toFixed(2)}`);
  }
});

test('automatic gearbox: with no pedal pressed the car creeps forward at walking pace', () => {
  const c = car(); c.keys([]); c.drive(8);
  assert.ok(c.kmh() > 3 && c.kmh() < 10, `creep ${c.kmh().toFixed(1)} km/h`);
});

test('the handbrake holds the car', () => {
  const c = car(); c.sim.run('P.hand = true'); c.keys([]); c.drive(4);
  assert.ok(c.kmh() < 0.5, `moved at ${c.kmh().toFixed(1)} km/h`);
});

test('reverse gear drives the car backwards', () => {
  const c = car(); c.sim.run(`P.gear = 'R'`); c.keys(['KeyW']); c.drive(2);
  assert.ok(c.sim.run('P.x') < -0.5, 'did not move backwards');
});
