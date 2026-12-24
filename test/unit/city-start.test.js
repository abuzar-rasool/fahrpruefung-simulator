import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CITIES } from '../../js/data/cities.js';
import { closuresOf } from '../../js/core/closures.js';
import { MAP, START, wholeCity } from '../../js/core/map.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { bakePack } from '../../tools/split_world.js';
import { useTown } from '../helpers/district.js';
import { closeCity } from '../helpers/exam-drive.js';

after(closeCity);

const graphPath = (town) =>
  fileURLToPath(new URL(`../../public/towns/${town.id}/v${town.version}/graph.json`, import.meta.url));
const graphOf = (town) => JSON.parse(readFileSync(graphPath(town), 'utf8'));
const tested = CITIES.filter((c) => c.mockTest);
const checkTraps = (traps, route, name) => {
  assert.ok(traps.length >= 1, name + ' has no sign trap');
  for (const trap of traps)
    assert.ok(
      route.some((st) => st.node === trap.node),
      name + ' has a sign trap off the route',
    );
  assert.ok(
    route.some((st) => st.task),
    name + ' has no task',
  );
};

for (const town of tested)
  test('a mock test in ' + town.id + ' has a sign trap and a task, and its seed always gives the same one', () => {
    for (const seed of [1, 2]) {
      const drive = (first) => {
        useTown(town.id, seed);
        if (first) startSimDrive(first, true);
        startSimDrive('exam', true);
        assert.equal(MAP.seed, seed);
        assert.equal(MAP.info.testAvailable, true);
        checkTraps(Object.values(closuresOf(MAP).traps), EX.plan, `${town.id} seed ${seed}`);
        const first_ = EX.plan[0];
        assert.ok(MAP.nodes[first_.node].connMap[START.edge].some((c) => !c.bike && c.out.id === first_.out));
        return structuredClone(EX.plan);
      };
      const plan = drive();
      assert.deepEqual(drive('free'), plan);
      assert.deepEqual(drive('exam'), plan);
    }
  });

test('every ready test of a map in cells has a sign trap and a task', () => {
  const towns = tested.filter((town) => graphOf(town).areas?.length);
  assert.ok(towns.length);
  for (const town of towns) {
    const { tests, world } = bakePack(graphPath(town), 1, null, 3);
    assert.equal(Object.values(world.tests)[0], 3);
    for (const t of tests) checkTraps(t.traps, t.route, `${town.id} test ${t.number}`);
  }
});

test('every city that opens whole is small enough, and a large area names the way to open it', () => {
  for (const town of CITIES) wholeCity(graphOf(town));
  assert.throws(
    () => wholeCity({ id: 'big-area', edges: Array(20000) }),
    /big-area has 20000 streets.*split_world\.js.*world=/,
  );
});
