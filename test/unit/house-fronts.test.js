import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeBuildingTile } from '../../js/core/tiles.js';
import { CITIES } from '../../js/data/cities.js';
import { marketFrontages } from '../../js/data/offenbach-frontages.js';
import { PLASTER, TILED } from '../../js/render/facades.js';
import { between, gableOutline, isHouse, trimCode, windowAxes, windowStrips } from '../../js/render/house-front.js';
import { lod2Set, meshPart } from '../../js/render/lod2mesh.js';
import {
  STREAM_TILE,
  buildingTilesFor,
  graphRoads,
  meshTile,
  roadIndex,
  tileParts,
} from '../../js/render/stream-mesh.js';
import { carried, frontOf, houseFronts, houseSources } from '../../tools/build_house_fronts.js';
import { cityRecord } from '../../tools/city_sources.js';

const DIR = 'public/towns/offenbach/v1/';
const read = (name) => JSON.parse(fs.readFileSync(DIR + name, 'utf8'));
const graph = read('graph.json');
const index = read('index.json');
const { fronts } = read(index.fronts.file);
const houses = Object.entries(fronts).filter(([, front]) => isHouse(front));
const tiles = new Map();
const tile = ([a, b]) => {
  const key = `t_${a}_${b}.bin`;
  if (!tiles.has(key)) tiles.set(key, decodeBuildingTile(new Uint8Array(fs.readFileSync(DIR + key))));
  return tiles.get(key);
};
const partAt = (key) => {
  const [x, z] = key.split(',').map(Number);
  const place = [Math.floor(x / STREAM_TILE), Math.floor(z / STREAM_TILE)];
  return buildingTilesFor(...place)
    .flatMap((at) => tile(at).parts)
    .find(([, [px, pz]]) => px === x && pz === z);
};
const drawn = (key, front, detail = true) => {
  const G = lod2Set();
  const part = meshPart(G, partAt(key), PLASTER, TILED, { detail, frontages: front && { [key]: front } });
  return { G, part };
};
const HOUSE = '690,-156.4';

function area(g) {
  let sum = 0;
  for (let i = 0; i < g.idx.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => g.pos.slice(g.idx[i + k] * 3, g.idx[i + k] * 3 + 3));
    const [u, v] = [b, c].map((p) => p.map((value, k) => value - a[k]));
    sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return sum;
}

test('a joined map takes the recorded houses of each of its cities', () => {
  const streets = (record) => houseSources(record).map(({ street }) => street);
  assert.deepEqual(streets(cityRecord('rhein-main')), streets({ id: 'offenbach' }));
  assert.ok(streets({ id: 'offenbach' }).includes('Waldstraße'));
  assert.deepEqual(streets(cityRecord('paderborn')), []);
});

test('the published fronts of every city are exactly what its recorded facts say', () => {
  let checked = 0;
  for (const { id } of CITIES) {
    const sources = houseSources({ id });
    const dir = `public/towns/${id}/v1/`;
    const at = (name) => JSON.parse(fs.readFileSync(dir + name, 'utf8'));
    const list = at('index.json');
    assert.equal(!!list.fronts, sources.length > 0, id);
    if (!sources.length) continue;
    const parts = list.buildings.tiles.flatMap(
      ([i, j]) => decodeBuildingTile(new Uint8Array(fs.readFileSync(`${dir}t_${i}_${j}.bin`))).parts,
    );
    const built = houseFronts(sources, parts, at('graph.json').geo);
    assert.deepEqual(at(list.fronts.file).fronts, JSON.parse(JSON.stringify(built)), id);
    assert.equal(fs.statSync(dir + list.fronts.file).size, list.fronts.bytes, id);
    for (const { credit } of sources) assert.ok(list.attribution.includes(credit), id);
    checked++;
  }
  assert.ok(checked);
  for (const [key, front] of Object.entries(marketFrontages)) assert.deepEqual(fronts[key], front);
});

test('every known house has the floors and the windows that were counted in the street', () => {
  assert.ok(houses.length >= 40);
  for (const [key, front] of houses) {
    const { known, floors, fh } = drawn(key, front).part.fronts.find((f) => f.known);
    const counted = [front.axes].flat().reduce((a, b) => a + b, 0);
    assert.equal(known.nu, counted, key);
    assert.equal(floors, front.floors, key);
    assert.ok(fh > 2.3 && fh < 5, `${key}: ${fh}`);
  }
});

test('windows stand in the groups that were seen, all of the same width and inside the wall', () => {
  const { at, pitch } = windowAxes(14.2, [2, 1, 1, 2]);
  const gaps = at.slice(1).map((x, k) => x - at[k]);
  assert.ok(gaps[0] < gaps[1] * 0.6 && gaps[4] < gaps[3] * 0.6);
  at.forEach((x, k) => assert.ok(Math.abs(x + at[at.length - 1 - k] - 14.2) < 1e-9));
  for (const [width, groups] of [
    [3.3, [1]],
    [5, [3, 3]],
    [12, [1, 3, 1]],
  ]) {
    const axes = windowAxes(width, groups);
    const strips = windowStrips(width, axes);
    assert.equal(strips[0].from, 0);
    assert.ok(Math.abs(strips.at(-1).to - width) < 1e-9);
    strips.slice(1).forEach((s, k) => assert.ok(Math.abs(s.from - strips[k].to) < 0.011));
    assert.equal(strips.filter((s) => s.u0 !== s.u1).length, axes.at.length);
  }
  assert.ok(pitch < 1.6);
});

test('the first group of windows is the left one for somebody who looks at the house', () => {
  const front = { ...fronts[HOUSE], axes: [3, 1], gable: undefined, doors: [] };
  const { known, ux, uz, nx, nz } = drawn(HOUSE, front).part.fronts.find((f) => f.known);
  assert.ok(known.cols[0] < known.cols[3]);
  assert.ok(ux * nz - uz * nx < 0, 'the wall runs from right to left, so its columns count against it');
});

test('cutting a wall for its windows and colours leaves no hole and no double wall', () => {
  const plain = area(drawn(HOUSE, null).G.win);
  const { gable, ...front } = fronts[HOUSE];
  assert.ok(gable);
  for (const extra of [{}, { base: 0x112233 }, { base: 0x112233, attic: 0x332211 }, { ground: 'lobby' }]) {
    const cut = area(drawn(HOUSE, { ...front, ...extra }).G.win);
    assert.ok(Math.abs(cut / plain - 1) < 0.002, `${JSON.stringify(extra)} ${cut} ${plain}`);
  }
  const square = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ];
  assert.equal(between(square, (p) => p[0], 5, 6).length, 0);
});

test('a house far away has the colours, the roof and the gable of the house nearby', () => {
  const [near, far] = [true, false].map((detail) => {
    const pos = [];
    const shell = { n: 0, idx: [], v: (...p) => (pos.push(p.slice(0, 3)), shell.n++) };
    const G = lod2Set();
    const view = { detail, shell, frontages: { [HOUSE]: fronts[HOUSE] } };
    meshPart(G, partAt(HOUSE), PLASTER, TILED, view);
    return Math.max(...pos.map(([, y]) => y));
  });
  const without = Math.max(
    ...drawn(HOUSE, { ...fronts[HOUSE], gable: undefined }).G.win.pos.filter((v, k) => k % 3 === 1),
  );
  assert.ok(Math.abs(near - far) < 1e-6);
  assert.ok(far > without + 1.5);
});

test('the colour of the stone frames survives the way to the graphics card', () => {
  assert.equal(trimCode(undefined), 0);
  for (const hex of [0, 0xffffff, 0x8a4a35, 0x4a78c0, 0xdcd6c6]) {
    const code = trimCode(hex) - 2;
    assert.ok(code >= 0 && code + 2 <= 2048);
    const back = [Math.floor(code / 144), Math.floor(code / 12) % 12, code % 12].map((v) => (v / 11) * 255);
    [16, 8, 0].forEach((shift, k) => assert.ok(Math.abs(back[k] - ((hex >> shift) & 255)) <= 12));
  }
});

test('facts about one house change nothing at its neighbours', () => {
  const { roads, nodes } = graphRoads(graph);
  const keys = roadIndex(roads, nodes);
  const [i, j] = HOUSE.split(',').map((v) => Math.floor(Number(v) / STREAM_TILE));
  const decoded = buildingTilesFor(i, j).map(tile);
  const mesh = (frontages) =>
    meshTile({
      i,
      j,
      parts: tileParts(decoded, i, j),
      roads,
      nodes,
      keys: keys.get(i + ',' + j),
      detail: true,
      decoded,
      storefronts: index.storefronts,
      frontages,
      detailed: true,
      skipRoads: true,
    });
  const [x, z] = HOUSE.split(',').map(Number);
  const elsewhere = (out) =>
    out.meshes.flatMap((m) => {
      const rows = [];
      for (let v = 0; v < m.pos.length; v += 3) {
        const at = [out.ox + m.pos[v], m.pos[v + 1], out.oz + m.pos[v + 2]];
        if (Math.hypot(at[0] - x, at[2] - z) > 16) rows.push(m.mat + at.map((q) => q.toFixed(2)).join());
      }
      return rows;
    });
  const [before, after] = [mesh(null), mesh({ [HOUSE]: fronts[HOUSE] })];
  assert.deepEqual(elsewhere(after), elsewhere(before));
  assert.deepEqual(after.trees, before.trees);
});

test('a wrong fact stops the build instead of painting the wrong house', () => {
  const parts = [partAt(HOUSE)];
  const source = houseSources({ id: 'offenbach' }).find(({ street }) => street === 'Waldstraße');
  const house = source.houses.find(({ at }) => at.join() === HOUSE);
  const build = (change) => houseFronts([{ ...source, houses: [{ ...house, ...change }] }], parts, graph.geo);
  assert.equal(Object.keys(build({}))[0], HOUSE);
  assert.throws(() => build({ at: [690, -160] }), /no building/);
  assert.throws(() => build({ floors: 9 }), /do not fit/);
  assert.throws(() => build({ normal: [0, 0] }), /no wall looks/);
  assert.throws(() => build({ style: 'castle' }), /Unknown front style/);
  assert.throws(() => build({ wall: 'red' }), /Not a colour/);
});

test('the same facts fit a map with another origin', () => {
  const other = [50.1093, 8.674, 0, 0];
  const there = carried(graph.geo, other)([690, -156.4]);
  const back = carried(other, graph.geo)(there);
  assert.ok(Math.hypot(there[0] - 690, there[1] + 156.4) > 1000);
  assert.ok(Math.hypot(back[0] - 690, back[1] + 156.4) < 1);
  const shop = frontOf({ normal: [1, 0], shops: [[1, 2, 'Kiosk', 6]] }, ([x, z]) => [x + 10, z]).shops[0];
  assert.deepEqual(shop, [11, 2, 'Kiosk', 6]);
});

test('a gable starts and ends at the eaves and is highest in the middle', () => {
  for (const round of [false, true]) {
    const outline = gableOutline({ width: 6, height: 4, round });
    assert.deepEqual(
      [outline[0], outline.at(-1)],
      [
        [-3, 0],
        [3, 0],
      ],
    );
    assert.ok(Math.abs(Math.max(...outline.map(([, y]) => y)) - 4) < 1e-9);
  }
});
