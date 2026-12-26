import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP, START, buildMap, realTown, setCityGraph } from '../../js/core/map.js';
import { useFitTable } from '../../js/core/kerbs.js';
import { LONGEST, ROAD_LAYERS, cutLong, facingUp, roadBuilder, sampleGeometry } from '../../js/render/road-tiles.js';
import { plateBuilder } from '../../js/render/sign-tiles.js';
import { RAIL } from '../../js/render/road-geom.js';
import { roadWorks } from '../../js/render/road-works.js';
import { distanceTo, squareAt, squaresIn, SQUARE } from '../../js/render/squares.js';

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
      cutLong(batch);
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

function triangles(geometry) {
  const flat = corners(geometry);
  return Array.from({ length: flat.length / 9 }, (_, t) =>
    [0, 3, 6].map((k) => ({ x: flat[t * 9 + k], z: flat[t * 9 + k + 2] })),
  );
}
const areaOf = ([a, b, c]) => Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / 2;

test('a straight Autobahn of 2.6 km lies whole under the car, because no road part reaches far out of its square', () => {
  const M = city('offenbach');
  const long = M.edgeList.find((e) => {
    const { p } = e.core;
    return e.kind === 'motorway' && p.some((q, i) => i && Math.hypot(q.x - p[i - 1].x, q.z - p[i - 1].z) > 2500);
  });
  assert.ok(long, 'the map has such a street');
  const tiles = roadBuilder(worksOf(M));
  const keys = new Set();
  for (let s = 0; s <= long.len; s += 50) {
    const { x, z } = long.poly.at(s);
    for (const [i, j] of [
      [0, 0],
      [20, 20],
      [-20, -20],
    ])
      keys.add(squareAt(x + i, z + j));
  }
  let parts = 0;
  for (const key of keys)
    for (const [name, geometry] of Object.entries(finish(tiles.build(key))))
      for (const triangle of triangles(geometry)) {
        parts++;
        for (const corner of triangle)
          assert.ok(distanceTo(key, corner) < LONGEST, `${name} of ${key} reaches ${corner.x}, ${corner.z}`);
      }
  assert.ok(parts > 1000);
});

test('cutting a long road part changes neither its area nor its height, texture and wear', () => {
  const strip = { pos: [], uv: [], idx: [0, 1, 2, 0, 2, 3], wear: [1, 0.5, 0.5, 1], n: 4 };
  for (const [x, y, z] of [
    [0, 0, 0],
    [0, 0, 7],
    [1945, 10, 7],
    [1945, 10, 0],
  ]) {
    strip.pos.push(x, y, z);
    strip.uv.push(x, z);
  }
  cutLong(strip);
  let area = 0;
  for (let t = 0; t < strip.idx.length; t += 3) {
    const triangle = strip.idx.slice(t, t + 3).map((v) => ({ x: strip.pos[v * 3], z: strip.pos[v * 3 + 2] }));
    area += areaOf(triangle);
    for (const [a, b] of [
      [0, 1],
      [1, 2],
      [2, 0],
    ])
      assert.ok(Math.hypot(triangle[a].x - triangle[b].x, triangle[a].z - triangle[b].z) <= LONGEST);
  }
  assert.ok(Math.abs(area - 1945 * 7) < 1e-6);
  assert.equal(strip.pos.length, strip.n * 3);
  for (let v = 0; v < strip.n; v++) {
    const [x, y, z] = strip.pos.slice(v * 3, v * 3 + 3);
    assert.ok(Math.abs(y - x / 194.5) < 1e-9);
    assert.deepEqual([strip.uv[v * 2], strip.uv[v * 2 + 1]], [x, z]);
    assert.ok(Math.abs(strip.wear[v] - (1 - z / 14)) < 1e-9);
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

test('rain wets the lines like the road they lie on, so they do not stay bright as if they were dry', () => {
  const wet = Object.keys(ROAD_LAYERS).filter((name) => ROAD_LAYERS[name].wet);
  assert.deepEqual(wet, ['asph', 'zone', 'ab', 'cobbles', 'paving', 'bay', 'red', 'white', 'steel']);
  for (const file of ['world.js', 'stream.js']) {
    const code = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'js', 'render', file), 'utf8');
    assert.match(code, /\bwet\b[^;]*userData\.envWet = 1/, file);
  }
});

test('a tram rail is dark steel with a groove, so nobody takes it for a white line', () => {
  const ASPHALT = 0x45;
  const WHITE = 0xe3;
  const GAUGE = 1.435;
  const shades = RAIL.across.map(({ width, colour }) => [
    width,
    Math.max(...colour.match(/\w\w/g).map((v) => parseInt(v, 16))),
  ]);
  const wide = shades.reduce((sum, [width]) => sum + width, 0);
  assert.ok(Math.abs(wide - (RAIL.outer - RAIL.inner)) < 1e-9);
  assert.ok(shades.reduce((sum, [width, shade]) => sum + width * shade, 0) / wide < ASPHALT, 'dark from far away');
  assert.ok(Math.max(...shades.map(([, shade]) => shade)) < WHITE / 2, 'no part is near to white');
  const groove = shades.findIndex(([, shade]) => shade < 0x18);
  const before = shades.slice(0, groove).reduce((sum, [width]) => sum + width, 0);
  assert.ok(Math.abs(RAIL.outer - before - GAUGE / 2) < 1e-9, 'the groove lies inside the gauge');
  const works = worksOf(city('frankfurt-rebstock'));
  const builder = roadBuilder(works);
  let seen = 0;
  for (const key of builder.keys()) {
    const { steel } = finish(builder.build(key));
    if (!steel) continue;
    const across = [...steel.attributes.uv.array].filter((_, i) => i % 2 === 0);
    seen += across.length;
    assert.ok(across.includes(0) && across.includes(1), key + ': the rail shows its whole width');
  }
  assert.ok(seen > 100);
});

test('a point belongs to one square, a box to every square it touches', () => {
  assert.deepEqual([squareAt(0, 0), squareAt(-0.1, 255.9), squareAt(256, -256)], ['0,0', '-1,0', '1,-1']);
  assert.deepEqual(squaresIn([-1, 10, 1, 300]), ['-1,0', '-1,1', '0,0', '0,1']);
});
