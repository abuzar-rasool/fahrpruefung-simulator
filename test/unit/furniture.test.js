import test from 'node:test';
import assert from 'node:assert/strict';
import { furnitureModels } from '../../js/render/furniture.js';

test('street furniture is grounded and ready for one instanced draw per type', () => {
  const models = furnitureModels();
  for (const [id, g] of Object.entries(models)) {
    assert.ok(Math.abs(g.boundingBox.min.y) < 0.005, id);
    assert.ok(g.index.count / 3 < 5500, id);
    assert.ok(
      g.index.array.every((i) => i < g.attributes.position.count),
      id,
    );
    for (const a of Object.values(g.attributes)) {
      assert.ok(a.array.every(Number.isFinite), id);
      assert.equal(a.count, g.attributes.position.count);
    }
    assert.equal(g.groups.length, 0);
    g.dispose();
  }
});
