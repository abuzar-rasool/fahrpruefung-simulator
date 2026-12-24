import * as cockpitNodes from '../../js/render/gpu-cockpit.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { CAR, P, playerReset, playerStep } from '../../js/sim/player.js';
import { EX } from '../../js/sim/examiner.js';
import { SIM } from '../../js/core/state.js';
import { TYRE } from '../../js/sim/kerb.js';
import { INTRO, closeIntro } from '../../js/sim/intro-run.js';
import {
  makeIntroLine,
  makeLaneGuide,
  makeReverseGuide,
  reverseTyrePaths,
  tyrePaths,
} from '../../js/render/lane-guide.js';
import { town } from '../helpers/game.js';
import { startIntro } from '../helpers/intro-learner.js';

function paths(k, opts = {}) {
  const points = [];
  tyrePaths({ x: 0, z: 0, h: 0, gear: 'D', v: 0, sv: 0, steeringCurvature: k, ...opts }, (i, x, z, dx, dz) => {
    points.push([-TYRE.side, TYRE.side].map((d) => ({ x: x - dz * d, z: z + dx * d })));
  });
  return points;
}

test('tyre paths start at the front axle and follow the car, independent of lane and navigation', () => {
  const straight = paths(0);
  assert.deepEqual(
    straight[0].map((p) => p.z),
    [-0.8, 0.8],
  );
  assert.equal(straight[0][0].x, CAR.L - CAR.cRear);
  assert.equal(straight.at(-1)[0].z, -0.8);
  assert.ok(paths(0, { h: Math.PI / 2 }).at(-1)[0].z > 10);
  assert.deepEqual(paths(0, { gear: 'R' }), []);
  assert.deepEqual(paths(0, { sv: -1 }), []);
});

test('both tyres trace concentric arcs around the rear axle turning centre at full lock', () => {
  for (const sign of [-1, 1]) {
    const k = (sign * Math.tan(CAR.maxSteer)) / CAR.L;
    const points = paths(k);
    assert.ok(points.at(-1)[0].z * sign > 2);
    for (const pair of points)
      for (const [i, p] of pair.entries()) {
        const radius = Math.hypot(CAR.L, 1 / k - (i ? 1 : -1) * TYRE.side);
        assert.ok(Math.abs(Math.hypot(p.x + CAR.cRear, p.z - 1 / k) - radius) < 1e-8);
      }
  }
});

test('steering while stationary bends the preview and grip limits the curvature at speed', () => {
  playerReset(0, 0, 0, 0);
  playerStep(1 / 60, {}, { right: true });
  assert.ok(P.steeringCurvature > 0);
  playerReset(0, 0, 0, 25);
  P.wheel = 5;
  playerStep(1 / 60, { wet: true }, { right: true });
  assert.ok(P.steeringCurvature > 0 && P.steeringCurvature <= 6.6 / 625);
});

test('both tracks extend beyond the bonnet at rest and when turning gently at city speeds', () => {
  for (const k of [0, -0.035, 0.035]) {
    const stopped = paths(k);
    const moving = paths(k, { v: 10, sv: 10 });
    for (const tyre of [0, 1]) {
      assert.ok(stopped.at(-1)[tyre].x > 15);
      assert.ok(moving.at(-1)[tyre].x > stopped.at(-1)[tyre].x);
    }
  }
});

test('practice has just the tyre overlay, hidden by G or reverse', () => {
  playerReset(0, 0, 0, 0);
  const scene = new Scene();
  const update = makeLaneGuide(scene);
  SIM.help = true;
  SIM.opt.laneGuide = true;
  SIM.mode = 'free';
  update(true);
  assert.equal(scene.children.length, 1);
  const mesh = scene.getObjectByName('practiceTyres');
  assert.equal(mesh.visible, true);
  SIM.opt.laneGuide = false;
  update(true);
  assert.equal(mesh.visible, false);
  SIM.opt.laneGuide = true;
  P.gear = 'R';
  update(true);
  assert.equal(mesh.visible, false);
  P.gear = 'D';
});

test('exam paths default on independently of practice and leave all other assistance off', () => {
  playerReset(0, 0, 0, 0);
  SIM.mode = 'exam';
  SIM.help = false;
  SIM.opt.laneGuide = false;
  const scene = new Scene();
  const update = makeLaneGuide(scene);
  const mesh = scene.getObjectByName('practiceTyres');
  assert.equal(SIM.opt.examTyrePaths, true);
  update(true);
  assert.equal(mesh.visible, true);
  SIM.opt.examTyrePaths = false;
  update(true);
  assert.equal(mesh.visible, false);
  SIM.opt.examTyrePaths = true;
  update(true);
  assert.equal(mesh.visible, true);
  assert.equal(SIM.help, false);
  assert.equal(SIM.opt.laneGuide, false);
  update(false);
  assert.equal(mesh.visible, false);
  P.gear = 'R';
  update(true);
  assert.equal(mesh.visible, false);
  P.gear = 'D';
  SIM.mode = 'free';
  SIM.help = true;
  update(true);
  assert.equal(mesh.visible, false);
});

test('straight paths dim at speed and become clearer as the driver turns', () => {
  playerReset(0, 0, 0, 0);
  SIM.mode = 'free';
  SIM.help = true;
  SIM.opt.laneGuide = true;
  const scene = new Scene();
  const update = makeLaneGuide(scene);
  const opacity = scene.getObjectByName('practiceTyres').material.uniforms.opacity;
  update(true);
  const stopped = opacity.value;
  playerReset(0, 0, 0, 25);
  update(true);
  assert.ok(opacity.value > 0 && opacity.value < stopped);
  playerReset(0, 0, 0, 5);
  P.steeringCurvature = -0.07;
  update(true);
  assert.ok(opacity.value > stopped && opacity.value < 0.7);
});

test('tyre path damps tiny jitter and converges smoothly on key press without snapping', () => {
  const previous = EX.t;
  try {
    playerReset(0, 0, 0, 10);
    SIM.mode = 'free';
    SIM.help = true;
    SIM.opt.laneGuide = true;
    const scene = new Scene();
    const update = makeLaneGuide(scene);
    const pos = scene.getObjectByName('practiceTyres').geometry.attributes.position;
    const centre = () => (pos.getZ(pos.count - 2) + pos.getZ(pos.count - 1)) / 2;
    EX.t = 0;
    update(true);
    for (let i = 1; i <= 60; i++) {
      P.steeringCurvature = i % 2 ? -0.006 : 0.006;
      EX.t = i / 60;
      update(true);
      assert.ok(Math.abs(centre()) < 0.3);
    }
    P.steerDir = -1;
    P.steeringCurvature = -0.006;
    EX.t += 1 / 60;
    update(true);
    const firstFrame = centre();
    assert.ok(firstFrame < 0 && firstFrame > -1.0, 'smoothly starts turning instead of jumping on key press');
    for (let i = 0; i < 15; i++) {
      EX.t += 1 / 60;
      update(true);
    }
    assert.ok(centre() < -1.8, 'converges quickly to the chosen steering arc');
    update(false);
    P.steerDir = 0;
    P.steeringCurvature = 0;
    update(true);
    assert.equal(centre(), 0);
  } finally {
    EX.t = previous;
  }
});

test('WebGPU draws the same steering-dependent tyre geometry as WebGL', () => {
  playerReset(0, 0, 0, 0);
  playerStep(1 / 60, {}, { right: true });
  const scene = new Scene();
  const nativeScene = new Scene();
  const previous = { mode: SIM.mode, help: SIM.help, guide: SIM.opt.laneGuide };
  try {
    SIM.mode = 'free';
    SIM.help = true;
    SIM.opt.laneGuide = true;
    makeLaneGuide(scene)(true);
    const update = makeLaneGuide(nativeScene, { backend: { isWebGPUBackend: true }, cockpitNodes });
    update(true);
    const overlay = nativeScene.getObjectByName('practiceTyres');
    assert.equal(overlay.material.isNodeMaterial, true);
    assert.equal(overlay.material.depthWrite, false);
    assert.equal(overlay.material.transparent, true);
    assert.equal(overlay.visible, true);
    assert.deepEqual(overlay.geometry.attributes.position.array, scene.children[0].geometry.attributes.position.array);
    update(false);
    assert.equal(overlay.visible, false);
  } finally {
    SIM.mode = previous.mode;
    SIM.help = previous.help;
    SIM.opt.laneGuide = previous.guide;
  }
});

test('tyre paths warm to caution colour near a kerb and stay calm when clear', () => {
  const prevGap = EX.kerbGap;
  try {
    playerReset(0, 0, 0, 6);
    SIM.mode = 'free';
    SIM.help = true;
    SIM.opt.laneGuide = true;
    EX.t = 0;
    const scene = new Scene();
    const update = makeLaneGuide(scene);
    const caution = scene.getObjectByName('practiceTyres').material.uniforms.caution;
    EX.kerbGap = 0.8;
    update(true);
    assert.equal(caution.value, 0);
    EX.kerbGap = 0.1;
    for (let i = 1; i <= 30; i++) {
      EX.t = i / 60;
      update(true);
    }
    assert.ok(caution.value > 0.7, `caution ${caution.value.toFixed(2)}`);
    SIM.mode = 'exam';
    SIM.help = false;
    SIM.opt.examTyrePaths = true;
    for (let i = 31; i <= 90; i++) {
      EX.t = i / 60;
      update(true);
    }
    assert.ok(caution.value < 0.05, `exam caution stayed ${caution.value.toFixed(2)}`);
  } finally {
    EX.kerbGap = prevGap;
    SIM.mode = 'free';
    SIM.help = true;
  }
});

test('reverse tyre guide projects behind the rear axle in reverse on layer 0 and hides in forward gear', () => {
  const pts = [];
  reverseTyrePaths({ x: 0, z: 0, h: 0, gear: 'R', v: 0, sv: 0, steeringCurvature: 0.12 }, (i, x, z) =>
    pts.push({ x, z }),
  );
  assert.ok(pts.length > 10);
  assert.equal(pts[0].x, -CAR.cRear);
  assert.ok(pts.at(-1).x < -CAR.cRear - 3);
  assert.ok(pts.at(-1).z > 0.3, 'turning right in reverse curves the rear to the right');
  const scene = new Scene();
  const update = makeReverseGuide(scene);
  const mesh = scene.getObjectByName('reverseTyres');
  assert.equal(mesh.layers.mask, 1);
  playerReset(0, 0, 0, 0);
  SIM.mode = 'free';
  SIM.help = true;
  SIM.opt.laneGuide = true;
  P.gear = 'D';
  update(true);
  assert.equal(mesh.visible, false);
  P.gear = 'R';
  update(true);
  assert.equal(mesh.visible, true);
  P.gear = 'D';
});

test('the intro shows only its glowing line, and the tyre paths are back with the next drive', () => {
  town(3);
  const I = startIntro();
  SIM.help = true;
  SIM.opt.laneGuide = true;
  const scene = new Scene();
  const update = [makeIntroLine(scene), makeLaneGuide(scene)];
  const shown = () => scene.children.filter((mesh) => mesh.visible).map((mesh) => mesh.name);
  const guides = {};
  for (const task of ['indL', 'mirror', 'shL', 'gas', 'offL', 'left', 'right', 'lane', 'stop', 'indR', 'shR', 'turn']) {
    I.task = task;
    for (let k = 0; k < 120; k++) {
      EX.t += 1 / 60;
      for (const draw of update) draw(true);
    }
    guides[task] = shown().join();
  }
  assert.deepEqual([guides.lane, guides.stop, guides.turn], ['introLine', 'introLine', 'introLine']);
  assert.ok(!Object.values(guides).join().includes('practiceTyres'), JSON.stringify(guides));
  closeIntro();
  for (const draw of update) draw(true);
  assert.deepEqual(shown(), ['practiceTyres']);
});

test('the glowing line of the intro lies on the road ahead when there is a line to follow, on both renderers', () => {
  town(3);
  const I = startIntro();
  const flat = new Scene();
  const native = new Scene();
  const update = [makeIntroLine(flat), makeIntroLine(native, { backend: { isWebGPUBackend: true }, cockpitNodes })];
  const line = flat.getObjectByName('introLine');
  const show = (seconds) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      EX.t += 1 / 60;
      for (const draw of update) draw(true);
    }
  };
  show(1);
  assert.equal(line.visible, false, 'nothing to follow while the player learns the pedal');
  I.task = 'lane';
  show(1.5);
  assert.equal(line.visible, true);
  const { array, count } = line.geometry.attributes.position;
  for (let i = 0; i < count; i += 2) {
    const x = (array[3 * i] + array[3 * i + 3]) / 2;
    const z = (array[3 * i + 2] + array[3 * i + 5]) / 2;
    const off = Math.min(...I.points.map((q) => Math.hypot(q.x - x, q.z - z)));
    assert.ok(off < 0.3, `${off.toFixed(2)} m beside the line`);
  }
  assert.deepEqual(native.getObjectByName('introLine').geometry.attributes.position.array, array);
  closeIntro();
  update[0](true);
  assert.equal(INTRO.now, null);
  assert.equal(line.visible, false);
});
