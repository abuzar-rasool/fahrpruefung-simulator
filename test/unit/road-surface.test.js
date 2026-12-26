import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP, buildMap, setCityGraph } from '../../js/core/map.js';
import { STONES, stonesAt } from '../../js/core/paving.js';
import { decodeCell, prepareView, runSlice } from '../../js/core/world-cells.js';
import { worldKey } from '../../js/core/world-format.js';
import { CITIES } from '../../js/data/cities.js';
import { LONGEST, roadBuilder } from '../../js/render/road-tiles.js';
import { roadWorks } from '../../js/render/road-works.js';
import { squaresIn } from '../../js/render/squares.js';
import { workerDetail } from '../../js/render/world-detail.js';
import { roadsForSquare } from '../../js/render/world-squares.js';
import { BUMPS } from '../../js/sim/bumps.js';
import { P, playerReset } from '../../js/sim/player.js';
import { SURFACES, rideStep } from '../../js/sim/road-feel.js';
import { bakeWorld, cellText } from '../../tools/split_world.js';
import { gridTown } from '../helpers/world.js';

const ASPHALT = ['asph', 'zone', 'ab', 'bay'];
const read = (id) =>
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, `../../public/towns/${id}/v1/graph.json`), 'utf8'));
function build(id, graph) {
  setCityGraph(graph);
  Object.assign(MAP, { town: id, city: true, cityOnly: false, seed: 7, built: false });
  return buildMap();
}
test.after(() => Object.assign(MAP, { town: undefined, city: false, built: false }));

const straight = (e) => {
  const [a, b] = [e.poly.at(e.trimA), e.poly.at(e.len - e.trimB)];
  return e.core.len > 45 && Math.hypot(a.x - b.x, a.z - b.z) > e.core.len * 0.999;
};
const quiet = (e) =>
  straight(e) && !e.short && !e.lot && !e.levels && [e.na, e.nb].every(({ type }) => !/round|portal|dead/.test(type));

function tyresOn(e, s) {
  const q = e.poly.at(s);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 5);
  P.loc = { e, s, dist: 0 };
  P.jx = null;
  rideStep(1 / 60, P, 0);
  return [...new Set(P.tyres.map((tyre) => tyre.surface))];
}

function drawnUnder(M, x, z) {
  const tiles = roadBuilder(roadWorks(M));
  const found = new Set();
  for (const key of squaresIn([x - LONGEST, z - LONGEST, x + LONGEST, z + LONGEST])) {
    const steps = tiles.build(key);
    let step = steps.next();
    while (!step.done) step = steps.next();
    for (const { name, geometry } of step.value) {
      if (!STONES.includes(name) && !ASPHALT.includes(name)) continue;
      const { index, attributes } = geometry;
      const at = (i) => [attributes.position.getX(index.array[i]), attributes.position.getZ(index.array[i])];
      for (let i = 0; i < index.count; i += 3) {
        const c = [at(i), at(i + 1), at(i + 2)];
        const sides = c.map(([ax, az], k) => {
          const [bx, bz] = c[(k + 1) % 3];
          return Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax));
        });
        if (sides.every((v) => v > 0) || sides.every((v) => v < 0)) found.add(name);
      }
    }
  }
  return [...found];
}

for (const { id } of CITIES)
  test(`${id}: a street with stones is felt and drawn as stones, and all others stay asphalt`, () => {
    const graph = read(id);
    delete graph.surfaces;
    const streets = build(id, graph).edgeList.filter((e) => quiet(e) && graph.edges[Number(e.id.slice(1))]);
    assert.ok(streets.length > 5);
    assert.ok(streets.every((e) => !e.surface));
    const marked = Object.fromEntries(STONES.map((name, k) => [name, [Number(streets[k * 3].id.slice(1))]]));
    const M = build(id, { ...graph, surfaces: marked });
    for (const [name, [i]] of Object.entries(marked)) {
      const e = M.edges['q' + i];
      assert.equal(e.surface, name);
      const middle = e.poly.at(e.len / 2 + 0.3);
      assert.deepEqual(tyresOn(e, e.len / 2), [name]);
      const at = { x: middle.x - middle.dz * 0.4, z: middle.z + middle.dx * 0.4 };
      assert.deepEqual(drawnUnder(M, at.x, at.z), [name]);
    }
    assert.equal(M.edgeList.filter((e) => e.surface).length, STONES.length);
  });

test('every surface in the map of a city has a feeling, and its streets exist', () => {
  for (const { id } of CITIES) {
    const { surfaces = {}, bumps = [], edges } = read(id);
    const all = Object.values(surfaces).flat();
    for (const name of Object.keys(surfaces)) assert.ok(name in SURFACES, `${id}: ${name}`);
    assert.equal(new Set(all).size, all.length, `${id}: a street has two surfaces`);
    for (const i of [...all, ...bumps.map(([i]) => i)]) assert.ok(edges[i], `${id}: street ${i}`);
  }
});

test('a junction is laid like most of its streets, for the picture and for the tyres', () => {
  const arms = (...names) => ({ arms: names.map((surface) => ({ e: { surface } })) });
  assert.equal(stonesAt(arms('cobbles', 'cobbles', undefined)), 'cobbles');
  assert.equal(stonesAt(arms('cobbles', undefined, undefined)), null);
  assert.equal(stonesAt(arms('paving', undefined)), null);
  assert.equal(stonesAt(arms('cobbles', 'cobbles', 'paving')), 'cobbles');
  assert.equal(stonesAt(arms('poor', 'poor')), null);
});

test('at an asphalt junction the tyres leave the cobbles, at a cobbled one they stay on them', () => {
  const graph = read(CITIES[0].id);
  const M = build(CITIES[0].id, { ...graph, surfaces: {} });
  const e = M.edgeList.find((q) => quiet(q) && q.nb.arms.length > 2 && q.trimB > 6);
  const inside = e.len - e.trimB / 2;
  e.surface = 'cobbles';
  assert.deepEqual(tyresOn(e, inside), ['asphalt']);
  for (const a of e.nb.arms) a.e.surface = 'cobbles';
  assert.deepEqual(tyresOn(e, inside), ['cobbles']);
});

test('a speed bump that the car feels is also seen: raised stones across the road, the lines on top', () => {
  const { id } = CITIES[0];
  const graph = read(id);
  const e = build(id, { ...graph, surfaces: {} }).edgeList.find((q) => quiet(q) && !q.oneway);
  const i = Number(e.id.slice(1));
  const { x, z } = e.poly.at(e.len / 2);
  const M = build(id, { ...graph, surfaces: {}, bumps: [[i, 'table', x, z]] });
  const street = M.edges[e.id];
  const { s } = street.bumps[0];
  assert.ok(Math.abs(s - e.len / 2) < 1);
  const works = roadWorks(M);
  assert.ok(works.kinds.has('paving'));
  works.parts.forEach((part) => works.lay(part));
  const { pos } = works.batches.B.paving;
  const heights = pos.filter((_, k) => k % 3 === 1);
  assert.ok(Math.max(...heights) > BUMPS.table.height && Math.min(...heights) < 0.01);
  for (let k = 0; k < pos.length; k += 3) {
    const { dist, s: at } = street.poly.project(pos[k], pos[k + 2]);
    assert.ok(dist < street.hw && Math.abs(at - s) <= BUMPS.table.length / 2 + 0.01);
  }
});

test('a map in cells shows the same cobbles, cobbled junctions and speed bumps as the whole town', () => {
  const graph = gridTown();
  const at = (a, b) => graph.edges.findIndex(([p, q]) => p === a && q === b);
  const cobbled = graph.edges.flatMap(([a, b], i) => (a === 22 || b === 22 ? [i] : []));
  const [bumpy, paved] = [at(21, 22), at(12, 13)];
  Object.assign(graph, { surfaces: { cobbles: cobbled, paving: [paved] }, bumps: [[bumpy, 'table', 470, 270]] });
  const { world, records } = bakeWorld(graph);
  const finish = (job) => runSlice(job, () => true).value;
  const texts = new Map(world.keys.map((k) => [k, cellText(records, k)]));
  const M = finish(
    prepareView(world, null, new Map([...texts].map(([k, text]) => [k, finish(decodeCell(k, text))]))),
  )();
  M.info = world.info;
  assert.equal(stonesAt(M.nodes.Q22), 'cobbles');
  const whole = roadBuilder(roadWorks(MAP));
  const seen = new Set();
  for (const key of ['1,0', '1,1', '2,0', '2,1']) {
    const layers = (tiles) =>
      finish(tiles.build(key)).map(({ name, geometry: g }) => [
        name,
        g.index.array,
        ...Object.values(g.attributes).map((a) => a.array),
      ]);
    const made = layers(roadsForSquare(M, key));
    assert.deepEqual(made, layers(whole), key);
    for (const [name] of made) seen.add(name);
  }
  for (const name of STONES) assert.ok(seen.has(name), name);
  const far = workerDetail(worldKey(470, 270), texts.get(worldKey(470, 270))).roads;
  assert.equal(far.find((r) => r.i === bumpy).stones, 'cobbles');
});
