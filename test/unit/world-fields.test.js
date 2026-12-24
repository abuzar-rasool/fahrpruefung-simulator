import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CITIES } from '../../js/data/cities.js';
import { startFrom } from '../../js/core/starts.js';
import { decodeCell, prepareView, runSlice } from '../../js/core/world-cells.js';
import { workerDetail } from '../../js/render/world-detail.js';
import { CELL_FIELDS, metadata, bakePack, cellText } from '../../tools/split_world.js';
import { gridTown } from '../helpers/world.js';

test('fields stay in the manifest unless the cells carry them', () => {
  for (const city of CITIES) {
    const graph = JSON.parse(
      readFileSync(
        new URL('../../public/towns/' + city.id + '/v' + city.version + '/graph.json', import.meta.url),
        'utf8',
      ),
    );
    const info = metadata(graph);
    for (const [name, value] of Object.entries(graph))
      if (!CELL_FIELDS[name]) assert.deepEqual(info[name], value, name);
  }
  assert.deepEqual(metadata({ future: { value: 1 } }), { future: { value: 1 } });
  assert.deepEqual(metadata({}), {});
});

test('joined pack keeps test centres, crossings, road surfaces, limits, landmarks and house fronts', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'world-fields-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name, value) => writeFileSync(join(dir, name), JSON.stringify(value));
  const graph = gridTown();
  const road = graph.edges.findIndex(([a, b]) => a === 21 && b === 22);
  Object.assign(graph, {
    limits: {
      fields: ['edge', 'permille', 'dir', 'into', 'from', 'mapped'],
      names: ['', 'City'],
      rows: [[road, 500, 0, 1, 0, 1]],
    },
    landmarks: [['Museum', 'museum', 500, 270, 1]],
    testArea: 8000,
    advisory: [[road, 100, 9000, 3]],
    signalCrossings: [[526, 270]],
    surfaces: { cobblestone: [road] },
    bumps: [[road, 'table', 505, 270]],
    starts: [
      { id: 'east', at: [525, 270], exits: { 7: [510, 50, 2], 8: [530, 50, 1] } },
      { id: 'west', at: [100, 125], exits: { 9: [170, 20] } },
    ],
  });
  file('graph.json', graph);
  file('index.json', { fronts: { file: 'house-data.json' } });
  const fronts = { '505,270': { openCanopy: true }, '520,270': { rows: 2 } };
  file('house-data.json', { version: 1, attribution: 'source', fronts });
  const { world, records } = bakePack(join(dir, 'graph.json'));
  const manifest = JSON.parse(JSON.stringify(world));
  const finish = (job) => runSlice(job, () => true).value;
  const files = new Map(world.keys.map((k) => [k, cellText(records, k)]));
  const view = finish(
    prepareView(manifest, null, new Map([...files].map(([k, text]) => [k, finish(decodeCell(k, text))]))),
  )();
  for (const k of ['limits', 'landmarks', 'testArea', 'starts']) assert.deepEqual(view.world.graph[k], graph[k]);
  for (const start of graph.starts) assert.deepEqual(startFrom(view.world.graph, start.id).exits, start.exits);
  const e = view.edges['q' + road];
  assert.equal(e.surface, 'cobblestone');
  assert.deepEqual(e.advisory, [{ start: 0.01, end: 0.9, sides: 3 }]);
  assert.deepEqual(e.bumps, [{ kind: 'table', x: 505, z: 270, s: e.poly.project(505, 270).s }]);
  assert.deepEqual(view.nodes.Q22.crossings, [e.id]);
  assert.deepEqual(manifest.fronts, { file: 'house-data.json', version: 1, attribution: 'source' });
  for (const [i, at] of Object.keys(fronts).entries()) {
    const key = i + ',0';
    assert.deepEqual(workerDetail(key, files.get(key), manifest.revision).frontages, { [at]: fronts[at] });
  }
});
