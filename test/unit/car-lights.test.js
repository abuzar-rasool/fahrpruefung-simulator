import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LEVEL, heightAt } from '../../js/core/levels.js';
import { MAP } from '../../js/core/map.js';
import { DT, SIM } from '../../js/core/state.js';
import { Poly } from '../../js/core/util.js';
import { ownHeadlights, trafficLights } from '../../js/render/env.js';
import { roadProfiles } from '../../js/render/road-height.js';
import { standOnRoad } from '../../js/render/view.js';
import { CAR, P, playerReset } from '../../js/sim/player.js';
import { TR } from '../../js/sim/traffic.js';

const LENGTH = 600;
const TOP = 300;
const RAMP = 200;
const attribute = (size) => new THREE.Float32BufferAttribute(new Float32Array(8 * size), size);

function roadOn(t, level) {
  const kept = [MAP, P, TR].map((owner) => [owner, { ...owner }]);
  const acc = SIM.acc;
  t.after(() => {
    SIM.acc = acc;
    for (const [owner, values] of kept) {
      for (const key of Object.keys(owner)) if (!(key in values)) delete owner[key];
      Object.assign(owner, values);
    }
  });
  const road = (id, from, to, levels) => {
    const [na, nb] = [from, to].map(([x, z]) => ({ x, z, arms: [] }));
    const poly = new Poly([na, nb].map(({ x, z }) => ({ x, z })));
    const edge = { id, na, nb, poly, len: poly.len, hw: 4, sw: 2, trimA: 0, trimB: 0, levels };
    na.arms.push({ e: edge, end: 0 });
    nb.arms.push({ e: edge, end: 1 });
    return edge;
  };
  const e = road('q1', [0, 0], [LENGTH, 0], level ? [[TOP - 50, TOP + 50, level]] : []);
  const crossing = road('q2', [TOP, -LENGTH], [TOP, LENGTH], []);
  Object.assign(MAP, { info: { city: true }, world: null, edgeList: [e, crossing] });
  playerReset(TOP, 0, 0, 0);
  SIM.acc = 0;
  return { e, crossing, height: (x) => heightAt(roadProfiles(MAP).get(e) ?? { levels: [] }, x) };
}

function lightsOf(car, cameraX) {
  Object.assign(TR, { veh: [car], ab: [], time: DT });
  Object.assign(P, { x: cameraX, z: 0 });
  const glow = { pos: attribute(3), col: attribute(3), size: attribute(1) };
  const beams = [new THREE.Vector4()];
  const aims = [new THREE.Vector3()];
  const { ns, gi } = trafficLights({ x: cameraX, z: 0 }, true, glow, beams, aims, 0);
  assert.equal(gi, 2);
  return { heights: [0, 1].map((i) => glow.pos.getY(i)), beam: ns ? beams[0] : null, aim: aims[0] };
}

const carAt = (e, x, more = {}) => ({ type: 'car', e, x, z: 0, h: 0, v: 0, len: 4.3, wid: 1.8, ...more });
const near = (value, wanted, text) => assert.ok(Math.abs(value - wanted) < 0.02, `${text}: ${value}, not ${wanted}`);

for (const [place, level] of [
  ['on a bridge', 1],
  ['in an underpass', -1],
  ['on a flat road', 0],
])
  test(`${place} the lights of all cars are at the height of the road`, (t) => {
    const { e, height } = roadOn(t, level);
    const road = height(TOP);
    assert.equal(road, level * LEVEL.height);
    const front = lightsOf(carAt(e, TOP), TOP + 20);
    for (const y of front.heights) near(y, road + 0.68, 'headlight');
    near(front.beam.y, road + 0.68, 'beam');
    near(front.aim.z, 0, 'slope of the beam');
    for (const brake of [false, true])
      for (const y of lightsOf(carAt(e, TOP, { brake }), TOP - 20).heights) near(y, road + 0.9, 'tail light');

    Object.assign(P, { x: TOP, z: 0, h: 0, e, loc: { e, dist: 0 }, jx: null });
    const beams = [new THREE.Vector4(), new THREE.Vector4()];
    const aims = [new THREE.Vector3(), new THREE.Vector3()];
    assert.equal(ownHeadlights(standOnRoad(0), true, beams, aims), 2);
    for (const { y } of beams) near(y, road + 0.66, 'own headlight');
  });

test('a car on the street below a bridge keeps its lights below the bridge', (t) => {
  const { crossing } = roadOn(t, 1);
  const { heights, beam } = lightsOf(carAt(crossing, TOP), TOP + 20);
  for (const y of [...heights, beam.y]) near(y, 0.68, 'headlight');
});

test('on a ramp the headlights point along the road, uphill and downhill', (t) => {
  const { e, height } = roadOn(t, 1);
  const x = TOP - 50 - RAMP / 3;
  const slope = (height(x + 1) - height(x - 1)) / 2;
  assert.ok(slope > 0.04);
  for (const [h, side] of [
    [0, 1],
    [Math.PI, -1],
  ]) {
    const { heights, beam, aim } = lightsOf(carAt(e, x, { h }), x + side * 20);
    near(aim.z, side * slope, 'slope of the beam');
    for (const y of [...heights, beam.y]) near(y, height(x + side * 2.2) + 0.68, 'headlight');

    Object.assign(P, { x: x + side * CAR.cRear, z: 0, h, e, loc: { e, dist: 0 }, jx: null });
    const beams = [new THREE.Vector4(), new THREE.Vector4()];
    const aims = [new THREE.Vector3(), new THREE.Vector3()];
    ownHeadlights(standOnRoad(0), true, beams, aims);
    near(aims[0].z, side * slope, 'slope of the own beam');
    near(beams[0].y, height(x + side * 3.5) + 0.66, 'own headlight');
  }
});
