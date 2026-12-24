import { marketFrontages } from '../../js/data/offenbach-frontages.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { decodeBuildingTile } from '../../js/core/tiles.js';
import { GLAZING } from '../../js/render/shell-windows.js';
import { ROOF_COLOURS, WALL_COLOURS, lod2Set, meshPart } from '../../js/render/lod2mesh.js';
import {
  STREAM_TILE,
  buildingTilesFor,
  graphRoads,
  mapRoads,
  meshTile,
  roadIndex,
  signalHeads,
  slicePts,
  tileParts,
  vertexNormals,
} from '../../js/render/stream-mesh.js';
import { BRIDGE, bridgeInstances } from '../../js/render/bridges.js';
import { cityGround, cutGround, cutsNear, tunnelCuts } from '../../js/render/tunnel-ground.js';
import {
  STREAM,
  STREAM_LAYER,
  STREAM_RANGE,
  dropPart,
  loadFronts,
  showTileDetail,
  streamAdoptObjects,
  streamSquares,
  updateTileLayers,
} from '../../js/render/stream.js';
import { driveways } from '../../js/render/stream-detail.js';
import { Poly } from '../../js/core/util.js';
import { buildOffenbach } from '../helpers/fidelity.js';

const DIR = path.join(import.meta.dirname, '..', '..', 'public', 'towns', 'offenbach', 'v1');
const graph = JSON.parse(fs.readFileSync(path.join(DIR, 'graph.json'), 'utf8'));
const records = graphRoads(graph);
const index = roadIndex(records.roads, records.nodes);
const big = new Map();
const tile = (a, b) => {
  const k = a + ',' + b;
  const file = path.join(DIR, `t_${a}_${b}.bin`);
  if (!big.has(k))
    big.set(
      k,
      fs.existsSync(file) ? decodeBuildingTile(new Uint8Array(fs.readFileSync(file))) : { parts: [], flags: [] },
    );
  return big.get(k);
};
const job = (i, j, detail) => ({
  i,
  j,
  parts: tileParts(
    buildingTilesFor(i, j).map(([a, b]) => tile(a, b)),
    i,
    j,
  ),
  roads: records.roads,
  nodes: records.nodes,
  keys: index.get(i + ',' + j),
  detail,
  decoded: buildingTilesFor(i, j).map(([a, b]) => tile(a, b)),
});
const startTile = [Math.floor(graph.start[0] / STREAM_TILE), Math.floor(graph.start[1] / STREAM_TILE)];

test('mirrors switch between textured geometry and shells without holes or overlap', () => {
  const shell = new THREE.Mesh();
  const detail = new THREE.Group();
  const road = new THREE.Mesh();
  road.layers.set(STREAM_LAYER.far);
  const statics = { roads: [road] };
  const wall = new THREE.Mesh();
  wall.layers.set(STREAM_LAYER.detail);
  detail.add(wall);
  const check = (d, textured) => {
    updateTileLayers({ d, shell, detail }, statics);
    assert.equal(road.layers.isEnabled(STREAM_LAYER.mirror), textured);
    assert.ok(road.layers.isEnabled(STREAM_LAYER.far));
    assert.equal(wall.layers.isEnabled(STREAM_LAYER.mirror), textured);
    assert.equal(shell.layers.isEnabled(STREAM_LAYER.mirror), !textured);
    assert.ok(wall.layers.isEnabled(STREAM_LAYER.detail));
    assert.equal(shell.layers.isEnabled(STREAM_LAYER.far), false);
  };
  updateTileLayers({ d: 0, shell });
  assert.ok(shell.layers.isEnabled(STREAM_LAYER.mirror));
  check(0, true);
  check(STREAM_RANGE.mirrorDetail + 1, true);
  check(STREAM_RANGE.mirrorDetail + 30, false);
  check(STREAM_RANGE.mirrorDetail + 1, false);
  check(0, true);
});

test('the streaming ranges keep near detail inside the build radius and far shells beyond it', () => {
  const R = STREAM_RANGE;
  assert.ok(R.detail < R.build && R.build < R.drop);
  assert.ok(R.far < R.farBuild && R.farBuild < R.farDrop);
  assert.ok(R.mirror <= R.drop && R.signals <= R.build);
});

test('a near tile at the test centre has textured buildings, roads, kerbs, markings and a mirror shell', () => {
  const out = meshTile(job(startTile[0], startTile[1] - 1, true));
  const kinds = new Set(out.meshes.map((m) => m.mat));
  for (const k of ['win', 'plain', 'walk', 'kerb', 'kerbV', 'white']) assert.ok(kinds.has(k), k);
  assert.ok(out.shell && out.shellTris > 0 && out.shellTris < out.tris * 0.5);
  for (const m of [...out.meshes, out.shell]) {
    const n = m.pos.length / 3;
    assert.equal(m.nrm.length, n * 4);
    assert.ok(m.idx.every((q) => q < n));
    if (m.uv) assert.equal(m.uv.length, n * 2);
    for (let k = 0; k < m.pos.length; k += 3) {
      assert.ok(m.pos[k] > -STREAM_TILE && m.pos[k] < 2 * STREAM_TILE, 'positions are relative to the tile');
      assert.ok(m.pos[k + 2] > -STREAM_TILE && m.pos[k + 2] < 2 * STREAM_TILE);
    }
  }
});

test('distant and mirror shells keep the actual roof profile and omit close decorations', () => {
  const tile = job(1, -1, true);
  const near = meshTile(tile);
  const far = meshTile({ ...tile, detail: false });
  assert.deepEqual(near.shell, far.shell);
  const vertices = new Set();
  for (let k = 0; k < far.shell.pos.length; k += 3) vertices.add(far.shell.pos.subarray(k, k + 3).join(','));
  const roof = near.meshes.find((m) => m.mat === 'roof');
  assert.ok(roof.pos.length > 0);
  for (let k = 0; k < roof.pos.length; k += 3) assert.ok(vertices.has(roof.pos.subarray(k, k + 3).join(',')));
});

test('approaching a previously built distant tile uploads only the missing detail', () => {
  const tile = job(1, -1, true);
  const near = meshTile(tile);
  const promoted = meshTile({ ...tile, skipShell: true });
  assert.equal(promoted.shell, null);
  assert.equal(promoted.shellTris, 0);
  assert.ok(promoted.bytes < near.bytes);
  assert.deepEqual(promoted.meshes, near.meshes);
  assert.deepEqual(promoted.props, near.props);
  assert.deepEqual(promoted.trees, near.trees);
});

test('a far tile carries only its merged shell and no shadow casters', () => {
  const out = meshTile(job(startTile[0] + 3, startTile[1], false));
  assert.equal(out.meshes.length, 0);
  assert.ok(out.shell && out.shell.col && !out.shell.uv);
  assert.equal(out.shell.shadow, false);
});

test('a far shell carries its windows in the free colour channel and adds no vertices', () => {
  const { shell } = meshTile(job(startTile[0] + 3, startTile[1], false));
  const codes = new Set();
  for (let i = 3; i < shell.col.length; i += 4) codes.add(THREE.DataUtils.fromHalfFloat(shell.col[i]));
  assert.ok(codes.has(GLAZING.none), 'ground and roofs stay without windows');
  const glazed = [...codes].filter((code) => code !== GLAZING.none);
  assert.ok(glazed.length > 3);
  for (const code of glazed) {
    const storey = (code % 1) * 10;
    assert.ok(Math.floor(code) >= 1 && storey > 1.5 && storey < 9.95, `code ${code}`);
  }
  assert.equal(shell.col.length / 4, shell.pos.length / 3);
});

test('the same tile is meshed the same way every time', () => {
  const a = meshTile(job(startTile[0], startTile[1], true));
  const b = meshTile(job(startTile[0], startTile[1], true));
  assert.deepEqual(
    a.meshes.map((m) => [m.mat, Array.from(m.pos)]),
    b.meshes.map((m) => [m.mat, Array.from(m.pos)]),
  );
});

test('tile normals are the normals three.js computes for the same building', () => {
  const G = lod2Set();
  for (const { rec } of job(startTile[0], startTile[1] - 1, true).parts.slice(0, 20))
    meshPart(G, rec, WALL_COLOURS, ROOF_COLOURS);
  const g = G.plain;
  const ours = vertexNormals(new Float32Array(g.pos), new Uint32Array(g.idx));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
  geo.setIndex(g.idx);
  geo.computeVertexNormals();
  const theirs = geo.getAttribute('normal').array;
  assert.equal(ours.length, theirs.length);
  for (let k = 0; k < ours.length; k++) assert.ok(Math.abs(ours[k] - theirs[k]) < 1e-5);
});

test('junction mouths are trimmed so kerbs stop before the crossing street', () => {
  const crossing = records.nodes.filter((n) => n.arms.length >= 3);
  assert.ok(crossing.length > 1000);
  for (const n of crossing.slice(0, 200))
    for (const arm of n.arms) {
      const r = records.roads[arm.r];
      const t = arm.end === 0 ? r.trimA : r.trimB;
      assert.ok(t > 0 && t <= r.len * 0.45 + 1e-9);
    }
  assert.equal(
    slicePts(
      [
        { x: 0, z: 0 },
        { x: 10, z: 0 },
      ],
      2,
      8,
    ).length,
    2,
  );
});

test('every signal junction of the city gets signal heads on its approaches', () => {
  const heads = signalHeads(records.roads, records.nodes);
  const lit = records.nodes.filter((n) => n.sig && n.arms.length >= 3).length;
  assert.ok(lit > 100);
  assert.ok(heads.length >= lit * 2);
});

test('a driveway from a service lane lowers the kerb where it meets the street', () => {
  const pts = [
    { x: 0, z: 0 },
    { x: 100, z: 0 },
  ];
  const street = { ri: 0, poly: new Poly(pts), bb: [0, 100, 0, 0], hw: 3, sw: 2, kind: 'zone', town: true };
  const ground = { service: [[50, 4.5, 50, 30]], lane: [] };
  const drives = driveways([street], ground, 0, -50, 128, 128);
  assert.equal(drives.length, 1);
  assert.equal(drives[0].side, 1);
  assert.ok(drives[0].s0 < 50 && drives[0].s1 > 50);
});

test('a near tile on an Offenbach street gets house fronts, lamps, trees and pavement corners', () => {
  const out = meshTile(job(1, -1, true));
  assert.ok(out.props.balcony && out.props.balcony.length > 0, 'balconies');
  assert.ok(
    Object.keys(out.props).some((k) => /^lamp_/.test(k)),
    'street lamps',
  );
  assert.ok(out.trees.length > 0, 'trees');
  assert.ok(out.meshes.some((m) => m.mat === 'walk'));
});

test('the tile with the test centre draws the yard apron, bays and PRÜFSTELLE signs', () => {
  const at = graph.site.at;
  const i = Math.floor(at[0] / STREAM_TILE);
  const j = Math.floor(at[1] / STREAM_TILE);
  const out = meshTile({ ...job(i, j, true), site: graph.site });
  assert.ok(out.meshes.some((m) => m.mat === 'yardSign'));
  const without = meshTile(job(i, j, true));
  const plain = (r) => r.meshes.find((m) => m.mat === 'plain').idx.length;
  assert.ok(plain(out) > plain(without), 'the apron and yard details add geometry');
});

test('in city mode the streamer reads the driven road: widths, eased lines and trims from the map', () => {
  const M = buildOffenbach(7);
  const recs = mapRoads(M);
  assert.equal(recs.roads.length, M.edgeList.length);
  M.edgeList.forEach((e, k) => {
    const r = recs.roads[k];
    assert.equal(r.hw, e.hw);
    assert.equal(r.sw, e.sw || 0);
    assert.equal(r.trimA, e.trimA || 0);
    assert.equal(r.pts.length, e.poly.p.length);
    assert.equal(recs.nodes[r.a].x, e.na.x);
  });
  assert.ok(recs.nodes.every((n) => n.arms.length > 0));
});

test('city ramps continue across an edge boundary and leave a crossing road at ground level', () => {
  const node = (id, x, z) => ({ id, x, z, arms: [] });
  const a = node('a', 0, 100);
  const b = node('b', 140, 100);
  const c = node('c', 350, 100);
  const d = node('d', 90, 0);
  const f = node('f', 90, 220);
  const edge = (na, nb, levels = undefined) => {
    const poly = new Poly([na, nb]);
    const e = { na, nb, poly, len: poly.len, levels, kind: 'land', hw: 4, sw: 1.5, lw: 3, edgeLine: true };
    na.arms.push({ e, end: 0 });
    nb.arms.push({ e, end: 1 });
    return e;
  };
  const top = edge(a, b, [[10, 130, 1]]);
  const next = edge(b, c);
  const lower = edge(d, f);
  const map = { info: { city: true }, edgeList: [top, next, lower], nodeList: [a, b, c, d, f] };
  const { roads, nodes } = mapRoads(map);
  const boundary = roads[0].pts.at(-1).y;
  assert.ok(boundary > 6 && boundary < 6.5);
  assert.equal(roads[1].pts[0].y, boundary);
  assert.equal(roads[1].pts.at(-1).y, 0);
  assert.equal(roads[2].pts[0].y, undefined);
  const keys = roadIndex(roads, nodes).get('0,0');
  const tile = meshTile({ i: 0, j: 0, keys, roads, nodes, parts: [], detail: true });
  const ys = (mesh) => [...mesh.pos].filter((_, i) => i % 3 === 1);
  const near = (mat) => ys(tile.meshes.find((m) => m.mat === mat));
  for (const [mat, topY] of [
    ['asph', 6.5],
    ['walk', 6.63],
    ['white', 6.52],
    ['kerb', 6.635],
  ]) {
    assert.ok(
      near(mat).some((y) => Math.abs(y - topY) < 0.001),
      mat,
    );
  }
  assert.ok(near('asph').includes(0));
  assert.ok(near('plain').some((y) => Math.abs(y - (6.5 - BRIDGE.deck)) < 1e-6));
  assert.ok(ys(tile.shell).includes(6.5));
  assert.ok(ys(tile.shell).some((y) => Math.abs(y - (6.5 - BRIDGE.deck)) < 1e-6));
  const instances = [...bridgeInstances(roads, roadIndex(roads, nodes), 256).values()].flat();
  assert.ok(instances.some((box) => box[5] === BRIDGE.cap));
  const piers = instances.filter((box) => box[5] > 1);
  assert.ok(piers.length >= 2);
  assert.ok(piers.every(([x]) => Math.abs(x - 90) > 4));
  map.info.city = false;
  assert.ok(mapRoads(map).roads.every((r) => !r.sections && r.pts.every((p) => p.y === undefined)));
});

test('a trim at a ramp station has a single endpoint for the offset kerb', () => {
  const points = [0, 4, 8, 12].map((x) => ({ x, y: x / 10, z: 0 }));
  assert.deepEqual(slicePts(points, 4, 8), points.slice(1, 3));
  const partial = slicePts(points, 4, 6);
  assert.equal(partial.length, 2);
  assert.ok(Math.abs(partial[1].y - 0.6) < 1e-9);
});

test('a tunnel far away in the loaded cells leaves the ground under the car', () => {
  const cutAt = (x, z) => {
    const p = [
      [x, z],
      [x + 20, z],
      [x + 20, z + 8],
      [x, z + 8],
    ];
    return { p, bounds: [x, z, x + 20, z + 8] };
  };
  const near = cutAt(1400, 0);
  const cells = new Map([
    ['0,0', { local: {} }],
    ['2,0', { local: { cuts: [near] } }],
    ['20,0', { local: { cuts: [cutAt(10300, 0)] } }],
  ]);
  assert.deepEqual(cutsNear(cells, { x: 0, z: 0 }), [near]);
  assert.deepEqual(cutsNear(cells, { x: 5000, z: 0 }), []);
  const { pos } = cityGround([{ pts: [{ x: 1400, z: 0 }] }], [near]);
  const xs = pos.filter((_, k) => k % 3 === 0);
  assert.ok(Math.min(...xs) <= -1800 && Math.max(...xs) >= 1800);
});

test('open tunnel approaches cut the ground and the covered stretch keeps its roof', () => {
  const square = (x0, x1) => [
    [x0, 0],
    [x1, 0],
    [x1, 8],
    [x0, 8],
  ];
  const section = (start, end, level) => ({ level, ring: square(start, end).map(([x, z]) => [x, -6.5, z]) });
  const cuts = tunnelCuts([{ sections: [section(0, 10, 0), section(10, 30, -1), section(30, 40, 0)] }]);
  assert.equal(cuts.length, 2);
  assert.deepEqual(cutGround(square(1, 9), cuts), []);
  const roof = square(11, 29);
  assert.deepEqual(cutGround(roof, cuts), [roof]);
  const area = (p) =>
    Math.abs(
      p.reduce((a, [x, z], i) => {
        const q = p[(i + 1) % p.length];
        return a + x * q[1] - z * q[0];
      }, 0),
    ) / 2;
  const left = cutGround(square(-5, 45), cuts);
  assert.equal(
    left.reduce((n, p) => n + area(p), 0),
    (50 - 20) * 8,
  );
});

test('named shops on the Offenbach street share one sign mesh and stay out of the distant shell', () => {
  const { storefronts } = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
  const out = meshTile({ ...job(1, -1, true), detailed: true, storefronts });
  const windows = out.meshes.find((m) => m.mat === 'shop');
  const displays = new Set();
  windows.uv.forEach((value, i) => {
    if (i % 2) displays.add(Math.floor(value * 5));
  });
  assert.ok(displays.has(1) && displays.has(2));
  const signs = out.meshes.filter((m) => m.mat === 'sign');
  assert.equal(signs.length, 1);
  const [m] = signs;
  assert.ok(m.labels.some(([name]) => name === 'Haardesign Birol'));
  assert.ok(m.labels.some(([name]) => name === 'Julia‘s Blumenwelt'));
  assert.equal(m.labels.length * 8, m.uv.length);
  m.labels.forEach((_, i) => {
    for (let k = 1; k < 8; k += 2) assert.equal(Math.floor((1 - m.uv[i * 8 + k]) * m.labels.length), i);
  });
  assert.equal(meshTile({ ...job(1, -1, false), storefronts }).meshes.length, 0);
});

test('approaching a tile once keeps its detailed geometry through movement around the boundary', () => {
  let showing = false;
  const visibility = [380, 352, 349, 351, 347, 380, 400, 390, 348].map((d) => (showing = showTileDetail(d, showing)));
  assert.deepEqual(visibility, [false, false, true, true, true, true, false, false, true]);
  assert.equal(showTileDetail(STREAM_RANGE.build, true), false);
});

test('Marktplatz frontage signs are attached once across the tile boundary', () => {
  const { storefronts } = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
  const names = [1, 2].flatMap((i) => {
    const out = meshTile({ ...job(i, -5, true), frontages: marketFrontages, storefronts, detailed: true });
    return out.meshes.flatMap((m) => m.labels || []).map(([name]) => name);
  });
  for (const { shops = [] } of Object.values(marketFrontages))
    for (const [, , name] of shops) assert.equal(names.filter((n) => n === name).length, 1, name);
});

test('a map brings its house fronts in a file, an older one in its index', async (t) => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    asked.push(url);
    return url.startsWith('a/')
      ? Response.json({ version: 1, fronts: marketFrontages })
      : new Response('', { status: 404 });
  });
  const warn = t.mock.method(console, 'warn', () => {});
  const fronts = { file: 'fronts.json', bytes: 1 };
  assert.deepEqual(await loadFronts('a/', { fronts }), marketFrontages);
  assert.equal(await loadFronts('b/', { fronts }), undefined);
  assert.equal(warn.mock.callCount(), 1);
  assert.deepEqual(await loadFronts('c/', { frontages: { '1,2': {} } }), { '1,2': {} });
  assert.deepEqual(asked, ['a/fronts.json', 'b/fronts.json']);
});

test('all fixed tiles of the city hang on one frozen group, so a picture passes them in one step', () => {
  const scene = new THREE.Scene();
  const places = [0, 1, 2, 3].map((i) => [i * 3 * STREAM_TILE + 10, 2, -i * 2 * STREAM_TILE - 5]);
  const objects = places.map((at) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.position.set(...at);
    return mesh;
  });
  try {
    streamAdoptObjects(objects, scene);
    assert.deepEqual([scene.children.length, STREAM.statics.size], [1, places.length]);
    assert.equal(scene.children[0].userData.frozen, true);
    assert.deepEqual(
      objects.map((o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).toArray()),
      places,
    );
  } finally {
    STREAM.statics.clear();
    STREAM.city = null;
  }
});

test('the renderer forgets the houses of a tile that is left behind', () => {
  const mesh = () => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshLambertMaterial());
  const detail = new THREE.Group().add(mesh(), mesh());
  const tile = { detail, shell: mesh(), bytes: 0 };
  let forgotten = 0;
  for (const drawn of [...detail.children, tile.shell]) drawn.addEventListener('dispose', () => forgotten++);
  STREAM.group = new THREE.Group().add(detail, tile.shell);
  const { bytes } = STREAM.stats;
  try {
    dropPart(tile, 'detail');
    dropPart(tile, 'shell');
    assert.equal(forgotten, 3);
    assert.deepEqual([tile.detail, tile.shell, STREAM.group.children.length], [null, null, 0]);
  } finally {
    STREAM.group = null;
    STREAM.stats.bytes = bytes;
  }
});

test('road tiles join the frozen city, take the current material of their sample and leave it when far away', () => {
  const scene = new THREE.Scene();
  const samples = new THREE.Group();
  const sample = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshLambertMaterial());
  sample.name = 'asph';
  sample.receiveShadow = true;
  samples.add(sample);
  scene.add(samples);
  const plane = () => {
    const geometry = new THREE.PlaneGeometry();
    geometry.computeBoundingBox();
    return geometry;
  };
  const tiles = {
    has: () => true,
    forget() {},
    *build() {
      yield;
      return [{ name: 'asph', geometry: plane() }];
    },
  };
  const eye = { x: 10, z: 10 };
  try {
    streamSquares([tiles], samples, eye);
    const { group, gpu, roads } = STREAM.statics.get('0,0');
    assert.deepEqual([gpu, roads.length, group.children.length], [true, 1, 1]);
    assert.equal(roads[0].material, sample.material);
    assert.equal(roads[0].receiveShadow, true);
    assert.deepEqual([roads[0].layers.mask, roads[0].userData.sheet], [0, true]);
    assert.equal(group.userData.frozen, true);
    assert.equal(STREAM.statics.has('3,0'), false);
    sample.material = new THREE.MeshStandardMaterial();
    while (!STREAM.squares.idle()) STREAM.squares.step(eye, eye, 1);
    assert.equal(STREAM.statics.get('3,0').roads[0].material, sample.material);
    const bytes = STREAM.stats.staticBytes;
    let freed = 0;
    let forgotten = 0;
    roads[0].geometry.addEventListener('dispose', () => freed++);
    roads[0].addEventListener('dispose', () => forgotten++);
    STREAM.squares.arrive({ x: 9000, z: 10 });
    assert.equal(STREAM.statics.has('0,0'), false);
    assert.deepEqual([freed, forgotten, group.parent], [1, 1, null]);
    assert.ok(STREAM.stats.staticBytes < bytes);
  } finally {
    STREAM.statics.clear();
    STREAM.city = STREAM.squares = null;
    STREAM.stats.staticBytes = 0;
  }
});
