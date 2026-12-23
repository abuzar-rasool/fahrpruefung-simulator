import test from 'node:test';
import assert from 'node:assert/strict';
import { driveScreen } from '../../js/render/drive-screen.js';
import { closeIntro } from '../../js/sim/intro-run.js';
import { P } from '../../js/sim/player.js';
import { town } from '../helpers/game.js';
import { startIntro } from '../helpers/intro-learner.js';

const WAY = '#27b7fe';

function wayOnScreen() {
  const lines = [];
  let line = [];
  const drawn = {
    canvas: { width: 1024, height: 592 },
    measureText: (text) => ({ width: text.length * 30 }),
    beginPath: () => (line = []),
    lineTo: (x, y) => line.push({ x, y }),
    stroke: () => lines.push({ color: screen.strokeStyle, line }),
  };
  const screen = new Proxy(drawn, { get: (o, key) => (key in o ? o[key] : () => {}) });
  driveScreen(screen);
  return lines.findLast(({ color }) => color === WAY).line;
}

test('in the intro the screen in the car shows the way with its left turn, otherwise the street you are on', () => {
  town(3);
  const I = startIntro();
  const way = wayOnScreen();
  const atCar = way.reduce((a, b) => (Math.hypot(b.x, b.y) < Math.hypot(a.x, a.y) ? b : a));
  assert.ok(Math.hypot(atCar.x, atCar.y) < 5, 'the way starts at the car');
  const mouth = way[Math.round(I.mouth * 2)];
  assert.ok(Math.abs(mouth.x) < 30 && mouth.y < -300, 'first straight on: ' + JSON.stringify(mouth));
  assert.ok(way.at(-1).x < mouth.x - 90, 'then left: ' + JSON.stringify(way.at(-1)));
  closeIntro();
  assert.equal(wayOnScreen().length, P.e.poly.p.length);
});
