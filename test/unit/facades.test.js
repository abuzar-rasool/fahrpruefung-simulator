import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeBuildingTile } from '../../js/core/tiles.js';
import { LOD2_KINDS, lod2Set, meshPart, ROOF_COLOURS, WALL_COLOURS } from '../../js/render/lod2mesh.js';
import { FACADES, FACADE_ROWS, facadeBytes, facadeLook, mutedPaint } from '../../js/render/facades.js';
import { facadeMaterial, facadesReady } from '../../js/render/facade-material.js';
import { FACADE_CODE, toGlsl, toWgsl } from '../../js/render/facade-shader.js';
import { buildingTilesFor, graphRoads, meshTile, roadIndex, tileParts } from '../../js/render/stream-mesh.js';

const folder = (town) => `public/towns/${town}/v1/`;
const readJson = (path) => JSON.parse(fs.readFileSync(path, 'utf8'));
const tileCache = new Map();

function buildings(town, i, j) {
  const file = `${folder(town)}t_${i}_${j}.bin`;
  if (!tileCache.has(file)) {
    const empty = { parts: [], flags: [], ground: null };
    tileCache.set(file, fs.existsSync(file) ? decodeBuildingTile(new Uint8Array(fs.readFileSync(file))) : empty);
  }
  return tileCache.get(file);
}

function mesh(rec, flag = 0) {
  const G = lod2Set();
  const part = meshPart(G, rec, WALL_COLOURS, ROOF_COLOURS, { detail: true }, flag);
  return { G, part };
}

function lab(hex) {
  const linear = [hex >> 16, (hex >> 8) & 255, hex & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const [r, g, b] = linear;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const DORMER = 40;
const contrast = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));

function streetSides(town, from, to) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const dx = (to[0] - from[0]) / length;
  const dz = (to[1] - from[1]) / length;
  const sides = [[], []];
  for (let i = Math.floor(Math.min(from[0], to[0]) / 512); i <= Math.floor(Math.max(from[0], to[0]) / 512); i++)
    for (let j = Math.floor(Math.min(from[1], to[1]) / 512); j <= Math.floor(Math.max(from[1], to[1]) / 512); j++) {
      const { parts, flags } = buildings(town, i, j);
      parts.forEach((rec, k) => {
        const [x, z, hl, hw] = rec[1];
        const s = (x - from[0]) * dx + (z - from[1]) * dz;
        const d = (z - from[1]) * dx - (x - from[0]) * dz;
        if (s < 0 || s > length || Math.abs(d) > 17 || Math.min(hl, hw) < 3) return;
        const { part } = mesh(rec, flags[k]);
        if (part) sides[d > 0 ? 1 : 0].push({ s, colour: part.wc });
      });
    }
  return sides.map((side) => side.sort((a, b) => a.s - b.s));
}

const STREETS = [
  ['offenbach', 'Mittelseestraße', [317.1, -767.7], [341.4, -578.2]],
  ['offenbach', 'Friedrichstraße', [789.8, -919.6], [830.9, -717.6]],
  ['frankfurt', 'Münchener Straße', [-455.9, 223.9], [-585.3, 274.5]],
];

for (const [town, name, from, to] of STREETS)
  test(`neighbouring houses in ${name} wear clearly different colours`, () => {
    let pairs = 0;
    let different = 0;
    const colours = new Set();
    for (const side of streetSides(town, from, to))
      side.forEach((house, k) => {
        colours.add(house.colour);
        if (!k) return;
        pairs++;
        if (contrast(house.colour, side[k - 1].colour) > 7) different++;
      });
    assert.ok(pairs >= 8, `${pairs} pairs of neighbours`);
    assert.ok(colours.size >= 7, `${colours.size} colours`);
    assert.ok(different / pairs >= 0.75, `${different} of ${pairs} neighbours differ`);
  });

test('a building looks the same every time and has one style, one colour and one seed on all its walls', () => {
  const { parts, flags } = buildings('offenbach', 0, -2);
  let seen = 0;
  parts.slice(0, 400).forEach((rec, k) => {
    const { G } = mesh(rec, flags[k]);
    const again = mesh(rec, flags[k]).G;
    assert.deepEqual(G.win.st, again.win.st);
    assert.deepEqual(G.win.col, again.win.col);
    if (!G.win.n) return;
    seen++;
    const first = JSON.stringify([G.win.st.slice(0, 2), G.win.col.slice(0, 3), G.win.sd[0]]);
    for (let v = 1; v < G.win.n; v++) {
      if (G.win.st[v * 4 + 2] === DORMER) continue;
      const other = [G.win.st.slice(v * 4, v * 4 + 2), G.win.col.slice(v * 3, v * 3 + 3), G.win.sd[v]];
      assert.equal(JSON.stringify(other), first);
    }
  });
  assert.ok(seen > 200);
});

test('a real quarter mixes many kinds of houses instead of one', () => {
  const { parts, flags } = buildings('offenbach', 0, -2);
  const count = new Map();
  parts.forEach((rec, k) => {
    const { G } = mesh(rec, flags[k]);
    if (G.win.n) count.set(G.win.st[1], (count.get(G.win.st[1]) || 0) + 1);
  });
  const all = [...count.values()].reduce((a, b) => a + b, 0);
  assert.ok(count.size >= 8, `${count.size} styles`);
  assert.ok(Math.max(...count.values()) / all < 0.5);
});

const block = { x: 40, z: 90, area: 900, width: 20, pitched: false, observed: null };
const names = Object.keys(FACADES);
const lookOf = (extra) => {
  const look = facadeLook({ ...block, hash: () => 0.3, ...extra });
  return [names[look.ground], names[look.upper]];
};

test('offices, schools, halls and garages do not look like flats', () => {
  const homes = new Set([...lookOf({ use: 'r', top: 14 }), ...lookOf({ use: 'r', top: 6, area: 120 })]);
  for (const extra of [
    { use: 'c', top: 18 },
    { use: 'p', top: 12 },
    { use: 'i', top: 9 },
    { use: 'r', top: 2.8, area: 18, width: 3 },
  ])
    for (const name of lookOf(extra)) assert.ok(!homes.has(name), `${extra.use}: ${name}`);
  assert.deepEqual(lookOf({ use: 'i', top: 9 }), ['gates', 'strip']);
  assert.equal(lookOf({ use: 'c', top: 18 })[0], 'lobby');
});

test('glaring mapped colours become a house paint and ordinary ones stay as mapped', () => {
  for (const hex of [0xffffff, 0, 0xefb697, 0xf5f5dc, 0xd2b48c]) assert.equal(mutedPaint(hex), hex);
  for (const hex of [0xff0000, 0xffff00, 0x008000, 0xffa500]) {
    const paint = mutedPaint(hex);
    const spread = (c) => Math.max(c >> 16, (c >> 8) & 255, c & 255) - Math.min(c >> 16, (c >> 8) & 255, c & 255);
    assert.ok(spread(paint) < spread(hex) * 0.5, hex.toString(16) + ' became ' + paint.toString(16));
  }
});

test('window rows end below the eaves and gables are marked so that no window is cut by the roof', () => {
  const look = { ground: 2, upper: 1 };
  assert.deepEqual(facadeBytes(look, 5, 7), [2, 1, 5, 7]);
  assert.deepEqual(facadeBytes(look, 5, 7, { gable: true }), [2, 1, 69, 7]);
  assert.deepEqual(facadeBytes(look, 5, 7, { gable: true, attic: true }), [2, 1, 197, 7]);
  assert.deepEqual(facadeBytes(look, 90, 900), [2, 1, 63, 255]);
});

test('all fronts of a tile are one draw call and the tile stays within its triangle budget', () => {
  assert.deepEqual(LOD2_KINDS, ['win', 'shop', 'roof', 'plain', 'wire', 'hedge', 'glass']);
  const graph = readJson(folder('offenbach') + 'graph.json');
  const index = readJson(folder('offenbach') + 'index.json');
  const { roads, nodes } = graphRoads(graph);
  const decoded = buildingTilesFor(1, -3).map(([a, b]) => buildings('offenbach', a, b));
  const out = meshTile({
    i: 1,
    j: -3,
    parts: tileParts(decoded, 1, -3),
    roads,
    nodes,
    keys: roadIndex(roads, nodes).get('1,-3'),
    detail: true,
    decoded,
    storefronts: index.storefronts,
    detailed: true,
    paved: true,
    skipRoads: true,
  });
  const walls = out.meshes.filter((m) => ['win', 'winS', 'brick', 'clad'].includes(m.mat));
  assert.equal(walls.length, 1);
  assert.equal(walls[0].style.length, (walls[0].pos.length / 3) * 4);
  assert.ok(out.meshes.length <= 7, `${out.meshes.length} meshes`);
  assert.ok(out.tris / out.parts < 95, `${(out.tris / out.parts).toFixed(1)} triangles per building`);
});

test('both renderers run the same facade code', () => {
  const functions = [...FACADE_CODE.matchAll(/^\w+ (facade\w*)\(/gm)].map((m) => m[1]);
  assert.ok(functions.length >= 4);
  const wgsl = toWgsl(FACADE_CODE);
  const glsl = toGlsl(FACADE_CODE);
  for (const name of functions) {
    assert.ok(wgsl.includes(`fn ${name}(`), name);
    assert.equal(glsl.split(` ${name}(`).length - 1 >= 2, true, name);
  }
  assert.doesNotMatch(wgsl, /\b(float|vec[234]|mat4)\b/);
  assert.ok(FACADE_ROWS.length <= 128 && FACADE_ROWS.every((row) => row.length === 4 && row.every(Number.isFinite)));
});

test('fronts built before the light exists are dressed once it does, so a small town does not fail to load', async () => {
  const dressed = [];
  const gpuSurfaces = { uniforms: null, masonry: (...args) => dressed.push(args[3]) };
  facadeMaterial({ renderer: { gpuSurfaces }, reach: 900 });
  assert.equal(dressed.length, 0);
  gpuSurfaces.uniforms = { envOn: { value: 0 } };
  await facadesReady();
  await facadesReady();
  assert.deepEqual(dressed, [gpuSurfaces.uniforms]);
});
