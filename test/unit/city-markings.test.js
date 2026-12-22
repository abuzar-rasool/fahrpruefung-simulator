import test from 'node:test';
import assert from 'node:assert/strict';
import { cityMarkings, paintLanes } from '../../tools/city_markings.js';
import { Poly } from '../../js/core/util.js';
import { GeomBatch } from '../../js/render/road-geom.js';
import { applyPaintLayout } from '../../js/core/road-paint.js';
import { laneIndex } from '../../js/sim/traffic.js';
import { paintArrows, paintJunction, paintRoadLines, roadGlyph } from '../../js/render/road-markings.js';
import { readCity } from '../helpers/fidelity.js';

const points = (a, b) => [
  { x: a, z: 0 },
  { x: b, z: 0 },
];

test('the paint layer keeps empty lanes blank and distinguishes mixed, slight, single and bus lane turns', () => {
  assert.equal(paintLanes({ 'turn:lanes': 'left|none||through;right|slight_right' }, 1, 1, 5), 'L|-|-|SR|r');
  assert.equal(paintLanes({ 'turn:lanes': 'through|right', 'bus:lanes': 'designated|no' }, 1, 1, 1), 'R');
  assert.equal(paintLanes({ 'turn:lanes': 'left|right' }, 1, 1, 1), '');
  assert.equal(paintLanes({ turn: 'left' }, -1, -1, 1), 'L');
  assert.equal(paintLanes({ turn: 'left' }, -1, 1, 1), '');
});

test('matching preserves source boundaries and flips forward and backward on a reversed edge', () => {
  const attr = { name: 'Test', lv: 0, ow: 0, kind: 'town' };
  const ways = [
    { id: 11, attr, nodes: points(0, 40), tags: { lane_markings: 'no' } },
    {
      id: 12,
      attr,
      nodes: points(40, 100),
      tags: { 'turn:lanes:forward': 'through;right', 'turn:lanes:backward': 'left' },
    },
  ];
  const edge = { ...attr, pts: points(100, 0) };
  const result = cityMarkings(ways, [edge, { ...edge, lv: 1 }, { ...edge, name: 'Other' }]);
  assert.deepEqual(result, [
    [0, 12, 0, 6000, '', 'L', 'SR'],
    [0, 11, 6000, 10000, 'no', '', ''],
  ]);
  assert.deepEqual(cityMarkings(ways, [edge]), result);
});

test('unmarked stretches suppress dashed lines and single lane arrows stay on their approach', () => {
  const core = new Poly(points(0, 100));
  const edge = {
    len: 100,
    trimA: 0,
    trimB: 0,
    lane: [core, core.reversed()],
    center: true,
    town: true,
    markings: [
      { start: 0, end: 0.5, lines: 'no', arrows: [null, null] },
      { start: 0.5, end: 1, lines: 'yes', arrows: [['R'], ['-']] },
    ],
  };
  const batch = { white: new GeomBatch() };
  paintRoadLines(batch, edge, core);
  assert.ok(batch.white.pos.length);
  for (let i = 0; i < batch.white.pos.length; i += 3) assert.ok(batch.white.pos[i] >= 50);
  const hits = [];
  paintArrows(edge, (x, z, dx, dz, kind) => hits.push({ x, dx, kind }));
  assert.ok(hits.length > 0);
  assert.ok(hits.every((p) => p.x > 50 && p.x + 5 < 100 && p.dx === 1 && p.kind === 'R'));
  edge.zebra = 95;
  const clear = [];
  paintArrows(edge, (x) => clear.push(x));
  assert.ok(clear.length < hits.length && clear.every((x) => x < 84));
});

test('the Offenbach graph includes ordered source intervals and the three lanes of Sprendlinger Landstraße', () => {
  const city = readCity();
  const ends = new Map();
  for (const [i, way, a, b] of city.markings) {
    assert.ok(city.edges[i] && way > 0 && a >= (ends.get(i) || 0) && b > a && b <= 10000);
    ends.set(i, b);
  }
  assert.ok(
    city.markings.some(
      ([i, way, , , , f, b]) =>
        city.names[city.edges[i][5]] === 'Sprendlinger Landstraße' && way === 59528714 && [f, b].includes('L|S|SR'),
    ),
  );
});

test('Waldstraße keeps the reserved kerb lane out of car routing and lines all four symbols up', () => {
  const town = readCity();
  const [i] = town.markings.find(([, way]) => way === 1333367858);
  const rows = town.markings.filter((row) => row[0] === i);
  const core = new Poly(points(0, 80));
  const edge = {
    oneway: true,
    nl: [3, 1],
    lw: 3.25,
    trimA: 0,
    trimB: 0,
    len: 80,
    core,
    lane: [core, null],
    turns: [['R', 'S', 'S'], null],
    markings: rows.map(([, way, a, b, lines, f, , fd]) => ({
      way,
      lines,
      start: a / 10000,
      end: b / 10000,
      arrows: [f.split('|').reverse(), null],
      dividers: [fd?.split('').reverse()],
    })),
  };
  applyPaintLayout(edge, 3.25);
  assert.deepEqual(edge.nl, [4, 1]);
  assert.deepEqual(edge.carSlots[0], [1, 2, 3]);
  edge.lanes = [edge.carSlots[0].map((k) => core.offset((1.5 - k) * edge.lw))];
  for (const [k, lane] of edge.lanes[0].entries()) assert.equal(laneIndex(edge, 0, lane.at(15).z, 0), k);
  const result = [];
  paintArrows(edge, (...p) => result.push(p));
  assert.ok(result.length >= 8);
  for (let i = 0; i < result.length; i += 4) {
    const row = result.slice(i, i + 4);
    assert.deepEqual(
      row.map((p) => p[4]),
      ['B', 'R', 'S', 'S'],
    );
    row.forEach(([x, z, dx, dz], k) => {
      assert.equal(x, row[0][0]);
      assert.equal(z, edge.lw * (1.5 - k));
      assert.ok(dx === 1 && dz === 0);
    });
  }
  const b = { white: new GeomBatch() };
  paintRoadLines(b, edge, core);
  assert.ok(b.white.pos.includes(3.125) && b.white.pos.includes(3.375));
  assert.ok(rows.some((row) => row[7] === '||B'));
});

test('a bus strip inside a three-lane approach does not push the outer lane over the kerb', () => {
  for (const arrows of [
    ['R', 'B', 'S', 'L'],
    ['R', 'S', 'L', 'B'],
  ]) {
    const edge = { oneway: true, nl: [3, 1], markings: [{ start: 0, end: 1, arrows: [arrows] }] };
    applyPaintLayout(edge, 3.25);
    assert.deepEqual(edge.nl, [3, 1]);
    assert.equal(edge.carSlots, undefined);
  }
});

test('a bus stop, lane count or bus access alone never reserves a car lane', () => {
  const attr = { kind: 'town', ow: 1, lv: 0, name: 'Road' };
  const edge = { ...attr, pts: points(0, 40), nl: [2, 0] };
  for (const tags of [
    { bus_bay: 'right' },
    { 'lanes:psv': '1' },
    { 'bus:lanes': 'yes|yes' },
    { 'psv:lanes': 'yes|designated', 'vehicle:lanes': 'yes|yes' },
  ]) {
    const rows = cityMarkings([{ id: 1, attr, nodes: edge.pts, tags: { lanes: '2', ...tags } }], [edge]);
    assert.deepEqual(rows, []);
  }
});

test('turn glyphs are mirror images, fit a 2.75m lane and inherit the actual road grade', () => {
  const glyph = (kind) => {
    const mesh = new GeomBatch();
    mesh.height = (x) => x * 0.02;
    roadGlyph(mesh, 0, 0, 1, 0, kind);
    for (let i = 0; i < mesh.pos.length; i += 3) {
      const [x, y, z] = mesh.pos.slice(i, i + 3);
      assert.ok(Math.abs(y - 0.021 - x * 0.02) < 1e-6);
      assert.ok(Math.abs(z) < 1.375 && x >= 0 && x <= 5);
    }
    assert.ok(mesh.idx.length && mesh.idx.every((i) => i < mesh.n));
    return mesh.pos.filter((_, i) => i % 3 === 2);
  };
  for (const [left, right] of [
    ['L', 'R'],
    ['LS', 'SR'],
    ['l', 'r'],
  ]) {
    const a = glyph(left)
      .map((z) => Math.round(z * 1000) || 0)
      .sort();
    const b = glyph(right)
      .map((z) => Math.round(-z * 1000) || 0)
      .sort();
    assert.deepEqual(a, b);
  }
  glyph('B');
});

test('asymmetric approaches stop at the divider, with no paint across the opposing lane or cycle strip', () => {
  const core = new Poly(points(0, 40));
  const b = { white: new GeomBatch() };
  const light = { type: 'light', stop: [], prio: [] };
  paintJunction(b, { hw: 6, bike: 1.5, cs: 0, mid: -1.5, na: light, nb: light }, core);
  const z = b.white.pos.filter((_, i) => i % 3 === 2);
  assert.equal(z.length, 8);
  assert.deepEqual([Math.min(...z.slice(0, 4)), Math.max(...z.slice(0, 4))], [-1.38, 4.38]);
  assert.deepEqual([Math.min(...z.slice(4)), Math.max(...z.slice(4))], [-4.38, -1.62]);
});

test('lane lines stop at a zebra crossing and go on behind it', () => {
  const core = new Poly([
    { x: 0, z: 0 },
    { x: 60, z: 0 },
  ]);
  for (const lines of [null, 'double']) {
    const edge = { len: 60, trimA: 0, cs: 0, lw: 3, center: true, town: true, zebra: 30, core, lane: [core, core] };
    if (lines) edge.markings = [{ start: 0, end: 1, lines, arrows: [], dividers: [] }];
    const b = { white: new GeomBatch() };
    paintRoadLines(b, edge, core);
    const along = b.white.pos.filter((_, i) => i % 3 === 0);
    assert.ok(along.some((x) => x < 27) && along.some((x) => x > 33));
    assert.ok(
      along.every((x) => x <= 28 || x >= 32),
      String(lines),
    );
  }
});
