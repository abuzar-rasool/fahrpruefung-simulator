import test from 'node:test';
import assert from 'node:assert/strict';
import { landmarksIn, skylineOf } from '../../tools/build_skyline.js';
import { withKnownTowers } from '../../tools/known_towers.js';

test('a known tower takes the place of the solid block in the official data', () => {
  const map = (lat, lon) => ({ x: (lon - 13.40941) * 67000, z: (52.52082 - lat) * 111000 });
  const block = (x, height) => ({ rec: ['c', [x, 0, 18, 18, 0], [[-180, -3, 0, -180, height * 10, 0]], []] });
  const house = block(2, 14);
  const [kept, tower, ...others] = withKnownTowers([block(0, 229), house], map, (x, z) => Math.hypot(x, z) < 500);
  assert.equal(kept, house);
  assert.equal(others.length, 0);
  const tops = tower.rec[2].flatMap((ring) => ring.filter((_, i) => i % 3 === 1));
  assert.equal(Math.max(...tops), 3680);
  assert.deepEqual(
    withKnownTowers([house], map, () => false),
    [house],
  );
});

test('the skyline shows a known tower with its sphere', () => {
  const rows = landmarksIn((lat) => lat > 52.52);
  assert.equal(rows.length, 3);
  assert.equal(skylineOf([[52.52082, 13.40941, 368, 10, 10, 0, 0]], rows).length, 3);
});
