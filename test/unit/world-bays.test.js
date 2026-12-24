import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { boxBay, rowMiddle } from '../../js/core/bays.js';
import { decodeCell, runSlice } from '../../js/core/world-cells.js';
import { workerDetail } from '../../js/render/world-detail.js';
import { streamDrive } from '../../js/sim/world-drive.js';
import { bakeWorld, cellText } from '../../tools/split_world.js';
import { gridTown, twoCentres } from '../helpers/world.js';

const quiet = ({ role }) => [role.gb, ...role.sites.flatMap(({ A, B, S }) => [A, B, S])].filter((id) => id != null);
const rows = () => MAP.edgeList.filter((e) => e.bay?.boxes);

test('the bays of all tests stand in one map and never on a street for another exercise', () => {
  const { tests } = bakeWorld(twoCentres(), { testCount: 4 });
  assert.equal(tests.length, 8);
  const boxes = rows();
  assert.ok(boxes.length >= 6);
  assert.ok(boxes.length <= 3 * 6 + tests.length);
  for (const t of tests) {
    assert.equal(t.role.boxes, undefined);
    for (const { task, out } of t.route) if (task === 'box') assert.ok(MAP.edges[out].bay.boxes);
    if (t.route.at(-1).task === 'last') assert.ok(MAP.edges[t.role.park].bay.gap);
    for (const id of quiet(t)) assert.ok(!MAP.edges[id].bay?.boxes && !MAP.edges[id].bay?.gap);
  }
});

test('the bays from the file of the city reach the cells, the painted street and the exercise list', async () => {
  bakeWorld(gridTown());
  const [e] = rows();
  const bay = boxBay((e.bay.s0 + e.bay.s1) / 2, e.bay.side, 90);
  const { x, z } = rowMiddle(e, (bay.s0 + bay.s1) / 2, bay.side);
  const { world, records } = bakeWorld(gridTown(), { bays: { id: 'copy', rows: [[x, z, 90, 1]] } });
  assert.deepEqual(
    rows().map((q) => q.id),
    [e.id],
  );
  const files = new Map(world.keys.map((k) => [k, cellText(records, k)]));
  const same = (found) => {
    assert.equal(found.side, bay.side);
    assert.equal(found.s0, bay.s0);
    assert.equal(found.boxes, bay.boxes);
  };
  let seen = 0;
  for (const [key, text] of files) {
    const { edges } = runSlice(decodeCell(key, text), () => true).value;
    const loaded = edges.find((q) => q.id === e.id);
    if (!loaded) continue;
    same(loaded.bay);
    for (const road of workerDetail(key, text, world.revision).roads.filter((r) => r.bay?.boxes)) {
      same(road.bay);
      seen++;
    }
  }
  assert.ok(seen);
  const drive = streamDrive(world, (key) => files.get(key));
  drive.jump();
  while (!drive.ready(drive.centre)) {
    drive.work(() => true);
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.deepEqual(MAP.role.boxes, [e.id]);
});
