import test from 'node:test';
import assert from 'node:assert/strict';
import { Frustum, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { MAP } from '../../js/core/map.js';
import { DT } from '../../js/core/state.js';
import { trafficPose } from '../../js/render/motion.js';
import { trafficVisibility } from '../../js/render/visibility.js';
import { parkBus } from '../../js/sim/local-traffic.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, mkVeh, navInfo, placeOnLane, setPose, stepVeh, trafficInit, trafficStep } from '../../js/sim/traffic.js';
import { realTown } from '../helpers/real-town.js';

realTown('offenbach');

const TALL = { car: 1.6, bus: 3.2 };
const FAR = 9999;
const DISTANCE = 60;
const corner = new Vector3();

function emptyStreets() {
  playerReset(FAR, FAR, 0, 0);
  trafficInit(P);
  Object.assign(TR, { veh: [], peds: [], parked: [], ab: [], player: null, bus: null, time: 0 });
}

function leavingCar() {
  const v = mkVeh('car');
  Object.assign(v, { aggr: false, v0f: 0.75, pull: { t: 3, wait: 2.4, go: true, usual: 0.9 } });
  placeOnLane(v, MAP.edges.q30, 0, 20);
  v.lo = -2.2;
  setPose(v);
  TR.veh.push(v);
  return {
    v,
    step() {
      navInfo(v);
      stepVeh(v, DT);
    },
  };
}

function leavingBus() {
  const v = parkBus(TR, MAP.edges.q58);
  v.st = 'go';
  return { v, step: () => trafficStep(DT) };
}

function fastCar() {
  const v = mkVeh('car');
  placeOnLane(v, MAP.edges.q1763, 0, 5);
  v.v = 40;
  setPose(v);
  return {
    v,
    step() {
      v.s += v.v * DT;
      setPose(v);
    },
  };
}

function drawnCorners(v, pose) {
  const c = Math.cos(pose.h);
  const s = Math.sin(pose.h);
  return [-1, 1].flatMap((a) =>
    [-1, 1].flatMap((b) =>
      [0, TALL[v.type]].map((y) => [
        pose.x + (c * a * v.len - s * b * v.wid) / 2,
        y,
        pose.z + (s * a * v.len + c * b * v.wid) / 2,
      ]),
    ),
  );
}

function cameraFrom(v, side, off) {
  const camera = new PerspectiveCamera(50, 1.6, 0.1, 900);
  camera.position.set(v.x + Math.cos(side) * DISTANCE, 1.3, v.z + Math.sin(side) * DISTANCE);
  camera.lookAt(v.x, 1.3, v.z);
  camera.rotateY(off);
  camera.updateMatrixWorld();
  return camera;
}
const frustumOf = (camera) =>
  new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    camera.coordinateSystem,
  );

for (const [name, leave] of [
  ['a car leaving a parking space', leavingCar],
  ['a bus leaving its stop', leavingBus],
  ['a very fast car in a bend', fastCar],
])
  test(`${name} is drawn as soon as any part of it is in the picture or in a mirror`, () => {
    emptyStreets();
    const { v, step } = leave();
    const elsewhere = new PerspectiveCamera(50, 1.6, 0.1, 900);
    elsewhere.position.set(FAR, 0, FAR);
    elsewhere.updateMatrixWorld();
    const seen = trafficVisibility();
    let atTheEdge = 0;
    let hidden = 0;
    for (let i = 0; i < 90; i++) {
      TR.time += DT;
      step();
      for (const lead of [0, DT]) {
        const corners = drawnCorners(v, trafficPose(v, TR.time, lead));
        for (let side = 0; side < 6; side++)
          for (let off = -0.8; off <= 0.8; off += 0.02) {
            const camera = cameraFrom(v, side, off);
            const view = frustumOf(camera);
            const inside = corners.filter((at) => view.containsPoint(corner.fromArray(at))).length;
            const inPicture = seen(camera)(v, 0, DISTANCE ** 2);
            if (inside && inside < corners.length) atTheEdge++;
            if (!inside && !inPicture) hidden++;
            if (inside) {
              assert.ok(inPicture, `picture ${i}, ${inside} corners in view`);
              assert.ok(seen(elsewhere, [{ cam: camera }])(v, 0, DISTANCE ** 2), `mirror ${i}`);
            }
          }
      }
    }
    assert.ok(atTheEdge > 100 && hidden > 100, `${atTheEdge} at the edge, ${hidden} out of view`);
  });
