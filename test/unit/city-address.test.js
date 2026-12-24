import test from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../../js/data/cities.js';
import { MAP, buildMap, pinTown } from '../../js/core/map.js';
import { useTown } from '../helpers/district.js';

const short = (id, seed) => `?town=${id}&city=1&seed=${seed}`;

for (const { id } of CITIES.filter((city) => city.profile === 'exam'))
  test(`the short address of ${id} gives a mock test with a route`, () => {
    for (const seed of [1, 2]) {
      useTown(id, seed);
      pinTown(short(id, seed), {});
      MAP.built = false;
      buildMap();
      assert.ok(MAP.route.length > 20, `seed ${seed}: ${MAP.route.length} steps`);
      assert.ok(MAP.info.testAvailable);
      const { route } = MAP;
      buildMap();
      assert.equal(MAP.route, route, 'the finished map is kept');
    }
  });
