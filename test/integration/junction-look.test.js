import test from 'node:test';
import assert from 'node:assert/strict';
import { useTown } from '../helpers/district.js';
import {
  CITY_IDS,
  HABIT_NAMES,
  INPUTS,
  carefulDriver,
  junctionSamples,
  mindsSigns,
  passJunction,
} from '../helpers/junction-look.js';

const inputs = Object.values(INPUTS);

for (const id of CITY_IDS)
  test(`${id}: in traffic a careful driver gets no hint at any kind of junction, whatever they look with`, () => {
    useTown(id, 1);
    const kinds = new Map(junctionSamples(1).flatMap((sample) => (sample.sides.length ? [[sample.kind, sample]] : [])));
    let asked = 0;
    [...kinds.values()].forEach(({ key, conn }, k) => {
      const habit = HABIT_NAMES[k % HABIT_NAMES.length];
      const eyes = mindsSigns(() => carefulDriver(k + 1, habit));
      const run = passJunction(conn, { eyes, input: inputs[k % inputs.length] });
      if (run.pass) asked++;
      assert.deepEqual(run.pass?.missed ?? [], [], `${key} ${conn.id} ${habit}`);
    });
    assert.ok(asked >= kinds.size - 1, `${asked} of ${kinds.size} junctions asked for a look`);
  });
