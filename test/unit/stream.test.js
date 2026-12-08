import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { decodeBuildingTile } from '../../js/core/tiles.js';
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
import { STREAM_RANGE } from '../../js/render/stream.js';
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
  assert.ok(out.shell && out.shellTris > out.tris * 0.5);
  for (const m of [...out.meshes, out.shell]) {
    assert.equal(m.pos.length, m.nrm.length);
    const n = m.pos.length / 3;
    assert.ok(m.idx.every((q) => q < n));
    if (m.uv) assert.equal(m.uv.length, n * 2);
    for (let k = 0; k < m.pos.length; k += 3) {
      assert.ok(m.pos[k] > -STREAM_TILE && m.pos[k] < 2 * STREAM_TILE, 'positions are relative to the tile');
      assert.ok(m.pos[k + 2] > -STREAM_TILE && m.pos[k + 2] < 2 * STREAM_TILE);
    }
  }
});

test('a far tile carries only its merged shell and no shadow casters', () => {
  const out = meshTile(job(startTile[0] + 3, startTile[1], false));
  assert.equal(out.meshes.length, 0);
  assert.ok(out.shell && out.shell.col && !out.shell.uv);
  assert.equal(out.shell.shadow, false);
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
