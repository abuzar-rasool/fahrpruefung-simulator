import test from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../../js/data/cities.js';
import { checkDrives } from '../../tools/city_check.js';
import { packDir } from '../../tools/city_sources.js';

for (const { id } of CITIES)
  test(`short demo drives in ${id} end without a crash, a serious fault or a jam`, () => {
    assert.deepEqual(checkDrives(packDir(id), { minutes: 3 }).problems, []);
  });
