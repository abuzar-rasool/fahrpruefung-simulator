import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { LESSON_BY_ID } from '../../js/data/lessons.js';
import { driveScreen, hasLivePicture } from '../../js/render/drive-screen.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { P } from '../../js/sim/player.js';
import { roamFromStart } from '../../js/sim/roam.js';
import { discoverSpots } from '../../js/sim/spots.js';
import { lessonSpotFor } from '../../js/ui/lesson-run.js';
import { realTown } from '../helpers/real-town.js';

function drive(mode, spot = null, lesson = null) {
  Object.assign(SIM, { mode, help: mode !== 'exam', state: 'drive', lesson });
  startSimDrive(mode, true, spot);
  P.gear = 'D';
}

function linesOnScreen() {
  const lines = [];
  let line = [];
  const drawn = {
    canvas: { width: 1024, height: 592 },
    measureText: (text) => ({ width: text.length * 30 }),
    beginPath: () => (line = []),
    lineTo: (x, y) => line.push([x, y]),
    stroke: () => line.length && lines.push(JSON.stringify(line)),
  };
  driveScreen(new Proxy(drawn, { get: (o, key) => (key in o ? o[key] : () => {}) }));
  return lines;
}

test('with an examiner the car shows no map, but in practice still the picture for reversing', () => {
  realTown('offenbach');
  const practice = discoverSpots(MAP, START)[0];
  const lesson = LESSON_BY_ID['pull-out'];
  const drives = {
    'mock test': ['exam'],
    'practice drive': ['train'],
    demonstration: ['demo'],
    'practice spot': ['free', practice],
    lesson: ['free', lessonSpotFor(lesson, MAP, START), lesson],
  };
  for (const [name, start] of Object.entries(drives)) {
    drive(...start);
    assert.equal(hasLivePicture(), false, name);
    P.gear = 'R';
    assert.equal(hasLivePicture(), name !== 'mock test', name + ', reversing');
  }
});

test('the first drive shows no map either', () => {
  realTown('offenbach');
  const lesson = LESSON_BY_ID['first-drive'];
  drive('free', lessonSpotFor(lesson, MAP, START), lesson);
  assert.equal(hasLivePicture(), false);
  SIM.lesson = null;
});

test('free roam shows the map, and no second line marks the street you are on', () => {
  realTown('offenbach');
  drive('free', roamFromStart(MAP, START));
  assert.equal(hasLivePicture(), true);
  const lines = linesOnScreen();
  assert.ok(lines.length > 5, 'the streets are drawn');
  assert.equal(new Set(lines).size, lines.length);
});
