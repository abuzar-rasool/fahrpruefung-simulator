import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { P } from '../../js/sim/player.js';
import { driveStep, jumpToSpot, startSimDrive } from '../../js/sim/drive.js';
import { placeOnRoad, resumePoint, stepsLeft } from '../../js/app/lost-picture.js';
import { town } from '../helpers/game.js';

const SECONDS = 240;

function placesOfADrive() {
  startSimDrive('demo');
  const places = [];
  for (let i = 0; i < SECONDS * 60 && EX.phase === 'drive' && !EX.crash && AP.on; i++) {
    if (i % 60 === 0 && EX.plan.length && !EX.plan[0].ab && !EX.task && P.lastEdge)
      places.push({ onJunction: !!P.jx, x: P.x, z: P.z, place: placeOnRoad(), left: stepsLeft(EX.plan, MAP.route) });
    driveStep(1 / 60, {}, null);
  }
  return places;
}

test('a drive that goes on after lost graphics stands before the junction the examiner speaks about', () => {
  town(7);
  const places = placesOfADrive();
  assert.ok(places.filter((p) => p.onJunction).length > 5);
  for (const { onJunction, x, z, place, left } of places) {
    startSimDrive('train', true);
    assert.equal(jumpToSpot(place), true);
    const [next] = MAP.route.slice(-left);
    const where = JSON.stringify({ onJunction, place, next });
    assert.equal(P.apNode?.id, next.node, where);
    assert.ok(
      P.apNode.connMap[P.e.id].some((c) => c.out.id === next.out && !c.closed),
      where,
    );
    if (onJunction) assert.ok(Math.hypot(P.x - x, P.z - z) < 60, where);
  }
});

test('after lost graphics a lesson starts again, and a place of a topic goes on where the car stood', () => {
  town(7);
  startSimDrive('free', true);
  SIM.lesson = { id: 'pull-out' };
  const lesson = resumePoint();
  SIM.lesson = { id: 'topic', place: {} };
  const place = resumePoint();
  SIM.lesson = null;
  assert.equal(lesson.lesson, 'pull-out');
  assert.equal(place.lesson, '');
  assert.ok(place.place);
});
