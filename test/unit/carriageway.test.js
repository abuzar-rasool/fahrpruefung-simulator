import test from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_AUTOBAHN, CW, makeCarriageway, polyFrame, straightFrame } from '../../js/core/carriageway.js';
import { Poly } from '../../js/core/util.js';

test('the generated Autobahn keeps its old numbers: lanes, edges, acceleration and exit lanes', () => {
  assert.deepEqual(CW.laneE, [-692.375, -696.125]);
  assert.deepEqual(CW.laneW, [-707.625, -703.875]);
  assert.deepEqual(
    [CW.s0, CW.s1, CW.dMed, CW.dAux, CW.dEdgeE, CW.dLaneSep, CW.dMedE, CW.dOuterE],
    [-700, 3700, -700, -688.75, -690.5, -694.25, -698, -687.6],
  );
  assert.deepEqual([CW.accel, CW.decel, CW.taper], [[630, 880], [2200, 2400], 40]);
  assert.equal(CW.limitAt(1000), Infinity);
});

test('a straight carriageway frame gives back the world coordinates bit for bit', () => {
  const F = straightFrame();
  for (const [x, z, h] of [
    [631.123456789, -692.375000001, 0.1],
    [-0, -0, -0],
    [3699.999, -703.2, Math.PI],
  ]) {
    assert.ok(Object.is(F.local(x, z).s, x) && Object.is(F.local(x, z).d, z));
    assert.ok(Object.is(F.world(x, z).x, x) && Object.is(F.world(x, z).z, z));
    assert.ok(Object.is(F.worldHeading(x, h), h) && Object.is(F.localHeading(x, h), h));
  }
});

test('a carriageway along a bent line maps a lane point to the world and back', () => {
  const line = new Poly([
    { x: 0, z: 0 },
    { x: 400, z: 0 },
    { x: 800, z: 120 },
  ]);
  const cw = makeCarriageway(COUNTRY_AUTOBAHN, polyFrame(line, COUNTRY_AUTOBAHN.dMed));
  for (const s of [50, 370, 600]) {
    const q = cw.world(s, cw.laneE[0]);
    const back = cw.local(q.x, q.z);
    assert.ok(Math.abs(back.s - s) < 1e-6 && Math.abs(back.d - cw.laneE[0]) < 1e-6, `s ${s}`);
    assert.ok(Math.abs(cw.localHeading(s, cw.worldHeading(s, 0.2)) - 0.2) < 1e-12);
  }
  assert.ok(cw.world(600, cw.laneE[0]).z > 60);
});
