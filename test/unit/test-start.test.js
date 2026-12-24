import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { CITIES } from '../../js/data/cities.js';
import { PLACES } from '../../js/data/places.js';
import { driveScreen } from '../../js/render/drive-screen.js';
import * as cockpitNodes from '../../js/render/gpu-cockpit.js';
import { makeTestMark } from '../../js/render/test-mark.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { testStartHere, testStarts } from '../../js/sim/place-spots.js';
import { P, playerReset } from '../../js/sim/player.js';
import { roamSpot } from '../../js/sim/roam.js';
import { realTown } from '../helpers/real-town.js';

const LABELS = { de: 'Probeprüfung beginnt hier', en: 'Mock test starts here' };

function roamAt({ x, z, dx, dz }, back = 0) {
  SIM.mode = 'free';
  startSimDrive('free', true, roamSpot(MAP, x, z));
  playerReset(x - dx * back, z - dz * back, Math.atan2(dz, dx), 0);
  P.waitT = 5;
}

function screenTexts() {
  const texts = [];
  const drawn = {
    canvas: { width: 1024, height: 592 },
    measureText: (text) => ({ width: text.length * 25 }),
    fillText: (text) => texts.push(text),
  };
  driveScreen(new Proxy(drawn, { get: (o, key) => (key in o ? o[key] : () => {}) }));
  return texts;
}

for (const { id: pack } of CITIES)
  test(`${pack} marks each of its test centres where the mock test begins, and only in free roam`, () => {
    realTown(pack);
    const centres = PLACES.filter((place) => place.pack === pack && place.testCentre);
    const starts = testStarts();
    assert.deepEqual(
      starts.map(({ place }) => place.id),
      centres.map(({ id }) => id),
    );
    const scene = new Scene();
    const update = makeTestMark(scene);
    const mark = scene.getObjectByName('testMark');
    for (const start of starts) {
      startSimDrive('exam', true);
      assert.ok(Math.hypot(P.x - start.x, P.z - start.z) < 0.01, 'the examiner waits at the mark');
      SIM.mode = 'exam';
      P.waitT = 5;
      update(true);
      assert.deepEqual([testStartHere(), mark.visible, screenTexts().includes('T')], [null, false, false]);

      roamAt(start);
      assert.equal(testStartHere().place, start.place);
      assert.equal(testStartHere().arrived, false, 'the drive began here');
      EX.dist = 500;
      assert.equal(testStartHere().arrived, true);
      update(true);
      assert.equal(mark.visible, true);
      const { array, count } = mark.geometry.attributes.position;
      const middle = (k) => array.reduce((sum, value, i) => (i % 3 === k ? sum + value : sum), 0) / count;
      assert.ok(Math.hypot(middle(0) - start.x, middle(2) - start.z) < 1, 'the light lies at the start');
      assert.ok(screenTexts().includes('T'));
      assert.ok(!screenTexts().includes(LABELS.de), 'the line below the wheel says it already');

      P.v = 3;
      assert.equal(testStartHere(), null, 'never while driving');
      P.v = 0;
      P.waitT = 0.3;
      assert.equal(testStartHere(), null, 'not while the car only just stopped');
      P.waitT = 5;
      for (const [key, value] of Object.entries({ crash: {}, phase: 'done', roam: false })) {
        const before = EX[key];
        EX[key] = value;
        assert.equal(testStartHere(), null, key);
        EX[key] = before;
      }
      SIM.lesson = { id: 'lights' };
      update(true);
      assert.deepEqual([testStartHere(), mark.visible], [null, false], 'not in an exercise');
      SIM.lesson = null;

      roamAt(start, 30);
      assert.equal(testStartHere(), null);
      for (const lang of ['en', 'de']) {
        SIM.opt.lang = lang;
        assert.ok(screenTexts().includes(LABELS[lang]));
      }
      roamAt(start, 150);
      update(true);
      assert.equal(mark.visible, false, 'nothing to see from far away');
    }
  });

test('both picture engines draw the same light', () => {
  const pack = PLACES.find(({ testCentre }) => testCentre).pack;
  realTown(pack);
  const [start] = testStarts();
  roamAt(start, 10);
  const scenes = [new Scene(), new Scene()];
  makeTestMark(scenes[0])(true);
  makeTestMark(scenes[1], { backend: { isWebGPUBackend: true }, cockpitNodes })(true);
  const [flat, native] = scenes.map((scene) => scene.getObjectByName('testMark'));
  assert.deepEqual(flat.geometry.attributes.position.array, native.geometry.attributes.position.array);
  assert.equal(native.visible, true);
});
