import test from 'node:test';
import assert from 'node:assert/strict';
import { PLACES, arrivals, calmly, drivesOn, late, meeting } from '../helpers/meetings.js';
import { useSceneTown } from '../helpers/scene-town.js';

const SLOWS_DOWN = 3;
const LIFTS_THE_FOOT = 9;
const HARD = -4;
const LEAST_BRAKING = 1 / 5;

const { light, priorityRoad, rightBeforeLeft, fromTheSide, fromTheRight, intoOurStreet, intoOurQuietStreet, narrow } =
  PLACES;

function meetings(place, learners) {
  useSceneTown();
  return learners.flatMap((learner) =>
    arrivals(place, 3).map((metres) => ({
      ...meeting(place, learner, metres),
      name: `learner ${learner.kmh} km/h, other car ${metres} m away`,
    })),
  );
}

const slowed = (all, most = SLOWS_DOWN) => all.filter(({ lost }) => lost > most);

for (const [who, place, learners, most] of [
  ['an oncoming car at a light, when the learner stops 4 m past the line', light, calmly({ pastLine: 4 })],
  ['an oncoming car at a light, when the learner brakes late', light, late({ pastLine: 3 })],
  [
    'an oncoming car on a priority road, when the learner stops 4 m past the line',
    priorityRoad,
    calmly({ pastLine: 4 }),
  ],
  ['an oncoming car on a priority road, when the learner brakes late', priorityRoad, late({ pastLine: 3 })],
  ['an oncoming car at right before left, when the learner stops far inside', rightBeforeLeft, calmly({ pastLine: 4 })],
  ['an oncoming car at right before left, when the learner brakes late', rightBeforeLeft, late({ pastLine: 3 })],
  [
    'a car that turns into our street, when the learner brakes late for the line',
    intoOurStreet,
    late({ pastLine: 0.5 }),
    LIFTS_THE_FOOT,
  ],
  [
    'a car that turns into our quiet street, when the learner brakes late',
    intoOurQuietStreet,
    late({ pastLine: -0.3 }),
    LIFTS_THE_FOOT,
  ],
  ['an oncoming car, when the learner waits 8 m before parked cars', narrow, calmly({ beforeCars: 8 })],
  [
    'an oncoming car, when the learner waits right behind parked cars',
    narrow,
    calmly({ beforeCars: 1, besideKerb: true }),
  ],
])
  test(`drives on: ${who}`, () => {
    const all = meetings(place, learners);
    assert.deepEqual(
      slowed(all, most).map(({ name, from, lowest }) => `${name}: ${from.toFixed(0)} to ${lowest.toFixed(0)} km/h`),
      [],
    );
    assert.deepEqual(
      all.filter(({ passed, blamed }) => !passed || blamed.length).map(({ name, blamed }) => `${name} ${blamed}`),
      [],
    );
  });

for (const [where, place] of [
  ['at a light', light],
  ['on a priority road', priorityRoad],
  ['at right before left', rightBeforeLeft],
  ['from the side', fromTheSide],
  ['from the right', fromTheRight],
  ['that turns into our street', intoOurStreet],
])
  for (const [what, learners] of [
    ['drives into its way', [...drivesOn(15), ...drivesOn(25)]],
    ['stops too late, with the front in its way', calmly({ room: -0.3 })],
  ])
    test(`still brakes hard: a car ${where}, when the learner ${what}`, () => {
      const all = meetings(place, learners);
      const braked = slowed(all).filter(({ hardest }) => hardest < HARD);
      assert.ok(braked.length >= all.length * LEAST_BRAKING, `${braked.length} of ${all.length}`);
      assert.ok(all.filter(({ crash }) => crash).length <= all.length / 10, 'it hits the learner');
    });

test('still brakes: an oncoming car, when the learner drives past parked cars although it comes', () => {
  const all = meetings(narrow, [...drivesOn(15), ...drivesOn(25)]);
  assert.ok(slowed(all).length >= all.length / 2, `${slowed(all).length} of ${all.length}`);
});
