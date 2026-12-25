import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP, cityFacts } from '../js/core/map.js';
import { cornerFits } from '../js/core/kerbs.js';
import { stepsBack, waysOn } from '../js/core/open-roads.js';
import { tramways, zonesOn } from '../js/core/tramways.js';
import { decodeCell, prepareView, runSlice } from '../js/core/world-cells.js';
import { cellFile, testFile, worldKey } from '../js/core/world-format.js';
import { workerDetail } from '../js/render/world-detail.js';
import { bakePack } from './split_world.js';

const [path, dir] = process.argv.slice(2);
if (!dir) throw new Error('node tools/check_world.js graph.json WORLD');
const read = (name) => readFileSync(join(dir, name), 'utf8');
const world = JSON.parse(read('world.json'));
const { props, details, tests, overview, world: reference } = bakePack(path, world.seed, null, world.testCount);
assert.equal(world.revision, reference.revision);
assert.deepEqual(world.tests, reference.tests);
assert.equal(JSON.stringify(JSON.parse(read('map.json'))), JSON.stringify(overview), 'map.json');
for (const test of tests) {
  const name = testFile(test.id, test.number);
  assert.equal(JSON.stringify(JSON.parse(read(name))), JSON.stringify(test), name);
}
const graph = JSON.parse(readFileSync(path, 'utf8'));
for (const k of ['starts', 'limits', 'landmarks', 'testArea', 'exits']) assert.deepEqual(world.graph[k], graph[k], k);
const finish = (job) => runSlice(job, () => true).value;
const ids = (items) => items.map((q) => q.id);
const turns = (n) =>
  n.conns.map((c) => [
    c.id,
    c.in.id,
    c.out.id,
    c.outIdx,
    c.turn,
    c.sigTurn,
    c.poly,
    c.appr,
    c.lead,
    c.vmax,
    c.rmin,
    c.closed,
    c.closure,
  ]);
const arms = (n) => n.arms.map((a) => [a.e.id, a.ang, a.trim, a.appr, a.leads]);
const lights = (rows) =>
  rows.map(({ n, left, heads }) => [n.id, left, heads.map(({ e, arrow, ...q }) => ({ ...q, e: e.id, arrow }))]);
const wrong = [];
const compare = (found, expected, name) => {
  try {
    assert.deepEqual(found, expected, name);
  } catch {
    wrong.push(name);
  }
};
const compareRows = (found, expected, name) => {
  compare(found.length, expected.length, name + ' count');
  expected.forEach((row, k) => compare(found[k], row, name + ' ' + (row.i ?? k)));
};
const net = tramways(MAP, cityFacts());
const byId = new Map(net.lines.map((line) => [line.id, line]));
const meets = (line) =>
  zonesOn(MAP, net, line).map((z) => z.meets.map((m) => [m.conn || m.e.id, m.path, m.rule, [...m.ways], m.signals]));
const trams = new Set();
const edges = new Set();
const nodes = new Set();
let view = null;
let count = 0;
for (const key of [...world.keys].reverse()) {
  const source = read(cellFile(key));
  const fresh = finish(decodeCell(key, source));
  if (details.has(key)) {
    const worker = workerDetail(key, source, world.revision);
    const expected = details.get(key);
    for (const field of ['roads', 'nodes', 'lamps'])
      compareRows(worker[field], expected[field], key + ' worker ' + field);
    compare(worker.frontages, expected.frontages, key + ' worker frontages');
    compare(Array.from(worker.trees), expected.trees, key + ' worker trees');
  }
  const previous = view;
  view = finish(prepareView(world, view, new Map([[key, fresh]])))();
  for (const e of view.edgeList) {
    const full = MAP.edges[e.id];
    if (previous?.edges[e.id]) assert.equal(e, previous.edges[e.id]);
    edges.add(e.id);
    for (const field of [
      'a',
      'b',
      'kind',
      'limit',
      'pk',
      'len',
      'hw',
      'band',
      'mid',
      'bb',
      'vcap',
      'poly',
      'core',
      'lane',
      'lanes',
      'blane',
      'trimA',
      'trimB',
      'lowered',
      'closed',
      'closure',
      'levels',
      'noAI',
      'surface',
      'bumps',
      'advisory',
    ])
      assert.deepEqual(e[field], full[field], e.id + ' ' + field);
    for (const idx of [0, 1]) {
      if ((idx ? e.na : e.nb).rim) continue;
      assert.equal(stepsBack(view, e, idx), stepsBack(MAP, full, idx));
      assert.deepEqual(ids(waysOn(view, e, idx)), ids(waysOn(MAP, full, idx)));
    }
  }
  for (const n of view.nodeList) {
    if (n.rim) continue;
    const full = MAP.nodes[n.id];
    if (!nodes.has(n.id)) count += n.conns.length;
    nodes.add(n.id);
    for (const field of [
      'x',
      'z',
      'type',
      'prio',
      'groups',
      'stop',
      'sigOff',
      'crossings',
      'sigCycle',
      'leftIn',
      'rarr',
      'pairIn',
      'cr',
    ])
      assert.deepEqual(n[field], full[field], n.id + ' ' + field);
    assert.deepEqual(arms(n), arms(full), n.id + ' arms');
    assert.deepEqual(cornerFits(n), cornerFits(full), n.id + ' corners');
    assert.deepEqual(turns(n), turns(full), n.id + ' turns');
  }
  for (const line of view.world.trams.lines) {
    if (trams.has(line.id)) continue;
    trams.add(line.id);
    const full = byId.get(line.id);
    assert.ok(Math.abs(line.poly.len - full.poly.len) < 0.1, 'tram line ' + line.id);
    assert.deepEqual(line.joins.next, ids(full.next), 'tram line ' + line.id);
    const found = meets(line);
    const expected = meets(full);
    assert.equal(found.length, expected.length, 'tram line ' + line.id);
    for (const [k, zone] of expected.entries())
      for (const [n, way] of zone.entries())
        for (const [i, part] of way.entries())
          if (Array.isArray(part)) part.forEach((q, j) => assert.equal(found[k][n][i][j], q));
          else assert.equal(found[k][n][i], part);
  }
  const inside = (q) => worldKey(q.x, q.z) === key;
  for (const field of ['signs', 'poles'])
    assert.deepEqual(view.world.props[field], props[field].filter(inside), key + ' ' + field);
  assert.deepEqual(lights(view.world.props.lights), lights(props.lights.filter((q) => inside(q.n))), key + ' lights');
}
assert.equal(wrong.length, 0, wrong.length + ' differences in the cells:\n' + wrong.join('\n'));
assert.equal(edges.size, MAP.edgeList.length);
assert.equal(trams.size, net.lines.length);
assert.equal(nodes.size, MAP.nodeList.length);
console.log({
  town: world.graph.id,
  cells: world.keys.length,
  edges: edges.size,
  nodes: nodes.size,
  turns: count,
  signs: props.signs.length,
  signals: props.lights.length,
  tramLines: trams.size,
});
