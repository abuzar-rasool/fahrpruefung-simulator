import { CITIES } from '../../js/data/cities.js';
import { cityDetails } from '../../js/render/city-details.js';
import { workerDetail } from '../../js/render/world-detail.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { decodeCell, prepareView, runSlice } from '../../js/core/world-cells.js';
import { worldKey, namePlate } from '../../js/core/world-format.js';
import { decodeCover, decodeCoverSteps, encodeCover, greenCell } from '../../js/core/cover.js';
import { roadBuilder } from '../../js/render/road-tiles.js';
import { roadWorks } from '../../js/render/road-works.js';
import { worldCover } from '../../js/render/ground-cover.js';
import { mapRoads, roadIndex } from '../../js/render/stream-mesh.js';
import { plateAt } from '../../js/render/world.js';
import { NAME_BACK } from '../../js/render/sign-tiles.js';
import { squareAt } from '../../js/render/squares.js';
import { RIVER } from '../../js/render/river.js';
import { signQuad, worldSquares } from '../../js/render/world-squares.js';
import { bakeWorld, cellText } from '../../tools/split_world.js';
import { gridTown } from '../helpers/world.js';

const finish = (job) => runSlice(job, () => true).value;
const buffers = ({ name, geometry: g }) => [name, g.index.array, ...Object.values(g.attributes).map((a) => a.array)];

test('render squares and worker inputs agree with the unsplit town at a cell boundary', () => {
  const { world, records, details, props } = bakeWorld(gridTown());
  const cells = new Map(world.keys.map((k) => [k, finish(decodeCell(k, cellText(records, k)))]));
  const M = finish(prepareView(world, null, cells))();
  M.info = world.info;
  const full = roadBuilder(roadWorks(MAP));
  const { roads, nodes } = mapRoads(MAP);
  const index = roadIndex(roads, nodes);
  M.world.props.signs = M.world.props.signs.filter((q) => !namePlate(q.type));
  const uv = new Map(world.kinds.map((t) => [t, [0, 0, 1, 1]]));
  const squares = worldSquares(M, { uv, plateAt });
  const neighbour = M.world.cells.get('1,0');
  M.world.cells.delete('1,0');
  assert.equal(squares.has('1,1'), false);
  M.world.cells.set('1,0', neighbour);
  assert.ok(squares.has('1,1'));
  for (const key of ['1,1', '2,1']) {
    const made = finish(squares.build(key));
    const surface = made.filter((l) => !['front', 'back', 'signPoles'].includes(l.name));
    assert.deepEqual(surface.map(buffers), finish(full.build(key)).map(buffers));
    assert.ok(made.some((l) => l.name === 'front'));
    assert.deepEqual(
      made.find((l) => l.poles)?.poles,
      props.poles.filter((p) => p.lamp == null && squareAt(p.x, p.z) === key),
    );
    const [i, j] = key.split(',').map(Number);
    const owner = worldKey(i * 256, j * 256);
    const local = workerDetail(owner, cellText(records, owner));
    assert.deepEqual(local.roads, details.get(owner).roads);
    assert.deepEqual(local.nodes, details.get(owner).nodes);
    assert.deepEqual(local.lamps, details.get(owner).lamps);
    const tile = roadIndex(local.roads, local.nodes).get(key);
    assert.deepEqual(
      [...tile.roads].map((r) => local.roads[r]),
      [...index.get(key).roads].map((r) => roads[r]),
    );
    for (const n of local.nodes)
      for (const arm of n.arms) {
        const road = local.roads[arm.r];
        const p = road.pts.at(arm.end ? -1 : 0);
        assert.equal(p.x, n.x);
        assert.equal(p.z, n.z);
      }
  }
});

test('the far view knows the walls and ramps of an underpass from the cells alone', () => {
  const graph = gridTown();
  graph.edges.push([11, 30, 'town', 0, 50, 1, []]);
  graph.ways = [{ c: 'secondary', tunnel: 'yes', p: [265, 270, 330, 270] }];
  const { world, records, details } = bakeWorld(graph);
  let walls = 0;
  for (const key of world.keys) {
    if (!details.has(key)) continue;
    const { roads } = workerDetail(key, cellText(records, key));
    assert.deepEqual(roads, details.get(key).roads, key);
    for (const road of roads) for (const { open } of road.sections || []) walls += open?.length || 0;
  }
  assert.ok(walls > 0);
});

test('a bridge at street level is as long in the cells as on the whole map, and stops before a junction', () => {
  const graph = gridTown();
  graph.ways = [
    { c: 'secondary', bridge: 'yes', p: [80, 270, 150, 270] },
    { c: 'secondary', bridge: 'yes', p: [388, 270, 394, 270] },
  ];
  const { world, records, details } = bakeWorld(graph);
  const spans = [];
  const inJunction = new Set();
  for (const key of world.keys) {
    if (!details.has(key)) continue;
    const { roads } = workerDetail(key, cellText(records, key));
    assert.deepEqual(roads, details.get(key).roads, key);
    for (const road of roads) {
      if (MAP.edgeList[road.i].levels && !road.flat) inJunction.add(road.i);
      for (const [a] of road.flat || []) spans.push(a - road.trimA);
    }
  }
  assert.ok(spans.length > 0 && spans.includes(0), String(spans));
  assert.ok(inJunction.size > 0, 'a bridge that lies in a junction has no railing');
});

test('the piers of a bridge on the cell map go on below the street, down into the water', () => {
  const graph = gridTown();
  graph.edges.push([11, 30, 'town', 0, 50, 1, []]);
  graph.ways = [{ c: 'secondary', bridge: 'yes', p: [250, 144, 380, 396] }];
  const { world, records } = bakeWorld(graph);
  const cells = new Map(world.keys.map((k) => [k, finish(decodeCell(k, cellText(records, k)))]));
  const M = finish(prepareView(world, null, cells))();
  M.info = world.info;
  M.world.props.signs = [];
  const squares = worldSquares(M, { uv: new Map(), plateAt });
  const made = ['0,0', '0,1', '1,0', '1,1'].flatMap((key) => finish(squares.build(key)));
  const feet = made.filter((mesh) => mesh.boxes && mesh.order).flatMap((mesh) => mesh.boxes);
  assert.ok(feet.length > 0);
  for (const [, y, , , , height] of feet) assert.ok(y + height / 2 <= 0 && y - height / 2 < RIVER.deep);
});

test('world ground rows align across negative and non-integral cover boundaries', () => {
  const cover = decodeCover(
    encodeCover({
      x0: -102,
      z0: -101,
      cell: 2.5,
      w: 500,
      h: 300,
      green: Uint8Array.from({ length: 150000 }, (_, i) => (i % 7 === 0 ? 1 : 0)),
      trees: [[5130, 3010, 3, 7, 8]],
    }),
  );
  const { world, records, details } = bakeWorld(gridTown(), { cover });
  const cells = new Map(world.keys.map((k) => [k, finish(decodeCell(k, cellText(records, k)))]));
  const texture = worldCover(world.cover, () => ({ cells }));
  const out = new Uint8Array(450);
  for (const j of [40, 41, 244, 245]) {
    texture.cover.fillRow(out, 0, 10, j, 450);
    assert.deepEqual(
      out,
      Uint8Array.from(out, (_, k) => greenCell(cover, k + 10, j) * 255),
    );
  }
  assert.deepEqual(details.get('1,0').trees, [5130, 3010, 3, 7, 8]);
});

test('plate vertices keep the upper elevation separate from the far z coordinate', () => {
  const front = [];
  const batch = { v: (x, y, z) => front.push([x, y, z]), quad: () => {} };
  const q = signQuad({ x: 546, z: -70, height: 2.5, baseY: 3, hh: 0.25, w: 1.5, h: 0 });
  plateAt(q, 0, 0, 1, 1).lay(batch, batch);
  assert.deepEqual(front.slice(0, 4), [
    [546, 5.25, -70.75],
    [546, 5.25, -69.25],
    [546, 5.75, -69.25],
    [546, 5.75, -70.75],
  ]);
});

test('a square brings the street names it shows, and their backs come from the picture that all signs share', () => {
  const before = globalThis.document;
  try {
    const draws = [];
    globalThis.document = {
      createElement: () => ({ getContext: () => ({ drawImage: (image) => draws.push(image), fillRect() {} }) }),
    };
    const M = {
      info: { city: true },
      edgeList: [],
      nodeList: [],
      world: {
        graph: {},
        manifest: { keys: ['0,0'] },
        reach: new Map(),
        profiles: new Map(),
        trams: { lines: [] },
        cells: new Map(),
        props: { signs: [{ type: 'sn:Weg', x: 200, z: 110, h: 0, height: 2, baseY: 0, hh: 0.3, w: 1.75 }] },
      },
    };
    const images = { 'sn:Weg': { width: 256 } };
    const art = (type) => ({ canvas: images[type], ratio: 0.4 });
    const blank = [0.25, 0.5, 0.375, 0.625];
    const squares = worldSquares(M, { art, plateAt, uv: new Map([[NAME_BACK, blank]]) });
    const made = finish(squares.build('0,0'));
    const back = made.find(({ name }) => name === 'back');
    const front = made.find(({ name }) => name === 'front');
    assert.equal(made.length, 2);
    assert.deepEqual(draws, [images['sn:Weg']]);
    assert.ok(front.material.map.image);
    assert.equal(back.material, undefined);
    const { array } = back.geometry.attributes.uv;
    assert.deepEqual([Math.min(...array), Math.max(...array)], [0.25, 0.625]);
    assert.deepEqual(finish(squares.build('1,0')), []);
  } finally {
    if (before === undefined) delete globalThis.document;
    else globalThis.document = before;
  }
});

test('pack data overrides optional scenery in the city registry', () => {
  const graph = { places: [{ x: 1, z: 2 }] };
  const index = { frontages: {}, forecourtTrees: [[200, -500]] };
  for (const city of CITIES) {
    const details = cityDetails(city);
    if (city.scenery) {
      assert.ok(details.places.length);
      assert.ok(Object.keys(details.frontages).length);
      assert.ok(details.forecourtTrees.length);
    }
    assert.deepEqual(cityDetails({ id: city.id, ...graph }, index), { ...graph, ...index });
  }
});

test('dense ground cover and tree data yield before a cell is complete', () => {
  const bytes = encodeCover({
    cell: 2,
    x0: -64,
    z0: 128,
    w: 256,
    h: 256,
    green: Uint8Array.from({ length: 65536 }, (_, k) => k % 2),
    trees: Array.from({ length: 1024 }, (_, i) => [i, -i, 2, 10, 5]),
  });
  const job = decodeCoverSteps(bytes);
  let slices = 0;
  let part;
  do {
    part = job.next();
    slices++;
  } while (!part.done);
  assert.ok(slices > 64);
  assert.deepEqual(part.value, decodeCover(bytes));
});

function bridgeTown(from) {
  const town = gridTown();
  const k = town.nodes.length;
  town.nodes.push([-96, -20, 0], [-120, -11, 0], [-120, -29, 0]);
  town.edges.push([0, k, 'zone', 0, 10, 0, []], [k, k + 1, 'zone', 0, 10, 0, []], [k, k + 2, 'zone', 0, 10, 0, []]);
  town.ways = [{ c: 'residential', bridge: true, p: [from, -20, -96, -20] }];
  const { world, records, details } = bakeWorld(town);
  const bridges = [];
  const levels = [];
  for (const key of world.detail) {
    const text = cellText(records, key);
    const { roads } = workerDetail(key, text);
    assert.deepEqual(roads, details.get(key).roads, key);
    bridges.push(...roads.filter((road) => road.flat));
    levels.push(...finish(decodeCell(key, text)).edges.filter((e) => e.levels?.length));
  }
  return { bridges, levels };
}

test('a short bridge at street level ends at the same place in its cell as in the whole town', () => {
  const { bridges } = bridgeTown(-60);
  assert.ok(bridges.length, 'the town has a bridge at street level');
  assert.ok(bridges.every(({ flat, len, trimA, trimB }) => flat[0][0] >= trimA && flat[0][1] <= len - trimB));
});

test('a bridge that lies fully inside a junction has no railing in its cell', () => {
  const { bridges, levels } = bridgeTown(-93);
  assert.ok(levels.length, 'the town has a bridge in the junction');
  assert.equal(bridges.length, 0);
});
