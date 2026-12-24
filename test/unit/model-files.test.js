import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../helpers/models.js';
import { modelFile, modelNames, readGlb } from '../../js/render/model-files.js';
import { propsLoad } from '../../js/render/props.js';
import { TRAFFIC_META } from '../../js/data/traffic_meta.js';

const sources = fs
  .readdirSync(new URL('../../tools/glb/', import.meta.url))
  .map((file) => file.replace('.glb', ''))
  .sort();

test('the pack holds every model from tools/glb', () => {
  assert.deepEqual(modelNames().sort(), sources);
  for (const name of ['bus', 'van', 'digger']) assert.ok(TRAFFIC_META[name] && modelFile('traffic_' + name));
});

test('a packed model has the same size and the same triangles as its source', () => {
  for (const name of sources) {
    const raw = fs.readFileSync(new URL(`../../tools/glb/${name}.glb`, import.meta.url));
    const before = readGlb(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)).json;
    const after = readGlb(modelFile(name)).json;
    const shape = ({ meshes, accessors }) =>
      meshes.map((mesh) => [
        mesh.name,
        mesh.primitives.map(({ attributes, indices }) => [
          accessors[indices].count,
          ...[...accessors[attributes.POSITION].min, ...accessors[attributes.POSITION].max].map((v) => +v.toFixed(3)),
        ]),
      ]);
    const [a, b] = [shape(after).sort(), shape(before).sort()];
    assert.equal(JSON.stringify(a.map(([mesh]) => mesh)), JSON.stringify(b.map(([mesh]) => mesh)), name);
    a.flat(3).forEach((value, i) => {
      if (typeof value === 'number') assert.ok(Math.abs(value - b.flat(3)[i]) < 0.002, `${name}: ${value}`);
    });
  }
});

test('a missing model stops the start instead of leaving out trees and lamps', () => {
  assert.throws(() => modelFile('props_unknown'), /not loaded/);
  assert.ok(Object.keys(propsLoad()).length > 50);
});
