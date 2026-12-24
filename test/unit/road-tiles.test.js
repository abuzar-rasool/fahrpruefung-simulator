import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP, START, buildMap, realTown, setCityGraph } from '../../js/core/map.js';
import { useFitTable } from '../../js/core/kerbs.js';
import { ROAD_LAYERS, facingUp, roadBuilder, sampleGeometry } from '../../js/render/road-tiles.js';
import { plateBuilder } from '../../js/render/sign-tiles.js';
import { roadWorks } from '../../js/render/road-works.js';
import { squareAt, squaresIn, SQUARE } from '../../js/render/squares.js';

const TOWNS = path.join(import.meta.dirname, '..', '..', 'public', 'towns');
const read = (town, file) => JSON.parse(fs.readFileSync(path.join(TOWNS, town, 'v1', file), 'utf8'));

function city(town) {
  setCityGraph(read(town, 'graph.json'));
  if (fs.existsSync(path.join(TOWNS, town, 'v1', 'fits.json'))) useFitTable(read(town, 'fits.json'));
  Object.assign(MAP, { town, city: true, cityOnly: false, seed: 7, built: false });
  return buildMap();
}
test.after(() => {
  useFitTable(null);
  Object.assign(MAP, { town: undefined, city: false, built: false });
});
const worksOf = (M) => roadWorks(M, { painted: !!realTown().markings, tram: realTown().tram ?? [] });

function wholeCity(M) {
  const works = worksOf(M);
  const later = { node: [], kerb: [] };
  for (const part of works.parts) works.lay(part, (job) => later[job.when].push(job));
  for (const job of [...later.node, ...later.kerb]) works.finish(job);
  const tiles = new Map();
  for (const set of [works.batches.B, works.batches.K])
    for (const [name, batch] of Object.entries(set)) {
      if (ROAD_LAYERS[name].flat) facingUp(batch);
      const pos = Float32Array.from(batch.pos);
      for (let t = 0; t < batch.idx.length; t += 3) {
        const corners = batch.idx.slice(t, t + 3).map((v) => [...pos.subarray(v * 3, v * 3 + 3)]);
        const middle = (axis) => (corners[0][axis] + corners[1][axis] + corners[2][axis]) / 3;
        const key = squareAt(middle(0), middle(2));
        if (!tiles.has(key)) tiles.set(key, {});
        (tiles.get(key)[name] ??= []).push(...corners.flat());
      }
    }
  return tiles;
}

function finish(steps) {
  for (;;) {
    const { done, value } = steps.next();
    if (done) return Object.fromEntries(value.map(({ name, geometry }) => [name, geometry]));
  }
}
function corners({ index, attributes }) {
  const { array } = attributes.position;
  return [...index.array].flatMap((v) => [...array.subarray(v * 3, v * 3 + 3)]);
}
const plain = (made) => Object.fromEntries(Object.entries(made).map(([name, g]) => [name, corners(g)]));
const sorted = (o) => Object.fromEntries(Object.entries(o || {}).sort(([a], [b]) => (a < b ? -1 : 1)));

test('all tiles of a town together are exactly the road built in one piece, without gap or overlap', () => {
  for (const town of ['frankfurt-rebstock', 'frankfurt-kalbach']) {
    const M = city(town);
    const whole = wholeCity(M);
    const tiles = roadBuilder(worksOf(M));
    for (const key of whole.keys()) assert.ok(tiles.has(key), `${town}: tile ${key} is missing`);
    for (const key of [...tiles.keys()].reverse())
      assert.deepEqual(sorted(plain(finish(tiles.build(key)))), sorted(whole.get(key)), `${town}: tile ${key}`);
  }
});

test('a tile of Offenbach looks the same whether its neighbours were built before or not', () => {
  const M = city('offenbach');
  const whole = wholeCity(M);
  const tiles = roadBuilder(worksOf(M));
  const start = M.edges[START.edge].poly.at(START.s);
  const autobahn = M.edgeList.filter((e) => e.kind === 'ramp').map((e) => e.poly.at(e.len / 2));
  const keys = new Set([squareAt(start.x, start.z), squareAt(start.x + SQUARE, start.z)]);
  for (const p of autobahn.slice(0, 40)) keys.add(squareAt(p.x, p.z));
  assert.ok(keys.size > 4);
  for (const key of keys) {
    const once = plain(finish(tiles.build(key)));
    const again = plain(finish(tiles.build(key)));
    tiles.forget();
    const alone = plain(finish(tiles.build(key)));
    assert.deepEqual(sorted(once), sorted(whole.get(key)), key);
    assert.deepEqual(again, once, key);
    assert.deepEqual(alone, once, key);
  }
});

test('the sample of a layer has the vertex format of its tiles, so no program is missing while driving', () => {
  const M = city('frankfurt-rebstock');
  const works = worksOf(M);
  const signs = plateBuilder([{ box: [0, 0, 1, 1], lay: (front, back) => [front, back].forEach(plate) }]);
  const format = (g) =>
    Object.entries(g.attributes).map(([n, a]) => [n, a.array.constructor.name, a.itemSize, a.normalized]);
  const seen = new Set();
  const made = [roadBuilder(works), signs].flatMap((builder) => [...builder.keys()].map((key) => builder.build(key)));
  for (const steps of made)
    for (const [name, geometry] of Object.entries(finish(steps))) {
      assert.ok(works.kinds.has(name) || ROAD_LAYERS[name].sign, name);
      if (seen.has(name)) continue;
      seen.add(name);
      assert.deepEqual(format(geometry), format(sampleGeometry(name)), name);
    }
  assert.ok(seen.has('front') && seen.has('back') && seen.has('asph') && seen.has('kerbV'));
});

function plate(batch) {
  batch.quad(batch.v(0, 1, 0, 0, 0), batch.v(1, 1, 0, 1, 0), batch.v(1, 2, 0, 1, 1), batch.v(0, 2, 0, 0, 1));
}

test('a point belongs to one square, a box to every square it touches', () => {
  assert.deepEqual([squareAt(0, 0), squareAt(-0.1, 255.9), squareAt(256, -256)], ['0,0', '-1,0', '1,-1']);
  assert.deepEqual(squaresIn([-1, 10, 1, 300]), ['-1,0', '-1,1', '0,0', '0,1']);
});
