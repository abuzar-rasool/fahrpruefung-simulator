import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CITIES } from '../../js/data/cities.js';
import { MAP, buildPieceMap, cityGraphUrl, setCityGraph } from '../../js/core/map.js';
import { applyStreetFacts } from '../../js/core/activities.js';
import { areaFile, factsUrl, hazardsNear, loadFacts, readFacts, stopsNear, trafficOf } from '../../js/core/facts.js';
import { JUNCTIONS } from '../../js/data/hotspots.js';
import { isTrainedJunction } from '../../js/sim/spots.js';
import { LICENCES, SOURCES, graphStamp } from '../../tools/build_street_facts.js';
import { FACTS_LIMIT, openFacts, splitFacts, writeFacts } from '../../tools/facts_files.js';
import { followFacts, startFacts } from '../../js/app/city-facts.js';

const TOWNS = path.join(import.meta.dirname, '..', '..', 'public', 'towns');
const file = (id, name) => path.join(TOWNS, id, 'v1', name);
const townDir = (id) => path.join(TOWNS, id, 'v1');
const read = (id, name) => JSON.parse(fs.readFileSync(file(id, name), 'utf8'));

const pack = (change = {}) => ({
  id: 'toy',
  version: 1,
  graph: { nodes: 2, edges: 1 },
  sources: ['a source'],
  accidents: {
    years: [2021, 2025],
    fields: [
      ...['x', 'z', 'count', 'severe', 'bike', 'foot', 'type', 'typeCount', 'typeBike', 'typeFoot'],
      ...['dark', 'wet', 'edge', 's', 'nodes'],
    ],
    rows: [
      [0, 0, 6, 1, 3, 0, 2, 4, 3, 0, 1, 2, -1, 0, [1]],
      [500, 0, 5, 0, 0, 1, 6, 2, 0, 0, 0, 0, 0, 500, []],
    ],
  },
  stops: {
    hours: 12,
    fields: ['x', 'z', 'edge', 's', 'side', 'tram', 'departures', 'name', 'lines'],
    rows: [[30, 5, 0, 30, 1, 0, 54, 'Marktplatz', ['101', '102']]],
  },
  crossings: {
    kinds: ['zebra', 'signals', 'island'],
    fields: ['x', 'z', 'edge', 's', 'kind'],
    rows: [[40, 0, 0, 40, 0]],
  },
  places: {
    kinds: ['school', 'kindergarten', 'playground'],
    fields: ['x', 'z', 'edge', 's', 'kind'],
    rows: [[90, 0, 0, 90, 2]],
  },
  traffic: { fields: ['edge', 'hundredsPerDay', 'counted'], rows: [[0, 163, 1]] },
  ...change,
});

test('hazards near a point come nearest first and name the usual accident pattern of the junction', () => {
  const facts = readFacts(pack());
  assert.equal(facts.problem, null);
  const near = hazardsNear(facts, 10, 0, 100);
  assert.deepEqual(
    near.map((h) => [h.kind, h.dist]),
    [
      ['accidents', 10],
      ['crossing', 30],
      ['playground', 80],
    ],
  );
  const { pattern, clear, count, typeBike, nodes, edge, years } = near[0];
  assert.deepEqual([pattern, clear, count, typeBike], ['turning', true, 6, 3]);
  assert.deepEqual([nodes, edge, years], [['Q1'], null, [2021, 2025]]);
  assert.equal(near[1].crossing, 'zebra');
  assert.deepEqual(
    hazardsNear(facts, 10, 0, 100, ['playground']).map((h) => h.kind),
    ['playground'],
  );
});

const SCENES = {
  fields: [
    ...['spot', 'count', 'bike', 'foot', 'motorbike', 'lorry', 'from', 'to'],
    ...['workdays', 'winter', 'dusk', 'dark', 'wet'],
  ],
  rows: [[0, 4, 3, 0, 0, 0, 14, 17, 4, 1, 0, 1, 1]],
};

test('a trained junction carries its typical accident, and a pack without that table still works', () => {
  const [junction] = hazardsNear(readFacts(pack({ scenes: SCENES })), 10, 0, 20);
  assert.deepEqual([junction.scene.count, junction.scene.bike], [4, 3]);
  assert.deepEqual([junction.scene.from, junction.scene.to], [14, 17]);
  const [older] = hazardsNear(readFacts(pack()), 10, 0, 20);
  assert.equal(older.scene, undefined);
  const broken = readFacts(pack({ scenes: { ...SCENES, rows: [[0]] } }));
  assert.equal(broken.problem, null);
  assert.equal(hazardsNear(broken, 10, 0, 20)[0].scene, undefined);
});

test('a stretch without one main accident pattern says so', () => {
  const [stretch] = hazardsNear(readFacts(pack()), 500, 10, 20);
  assert.deepEqual([stretch.pattern, stretch.clear, stretch.edge, stretch.s], ['following', false, 'q0', 500]);
});

test('a stop tells its lines and how many buses leave in an hour of the day', () => {
  const [stop] = stopsNear(readFacts(pack()), 0, 0);
  assert.deepEqual([stop.name, stop.lines, stop.perHour, stop.tram], ['Marktplatz', ['101', '102'], 4.5, false]);
  assert.deepEqual(stopsNear(readFacts(pack()), 0, 0, 10), []);
});

test('a street with a traffic count has a level, a street without one has none', () => {
  const facts = readFacts(pack());
  assert.deepEqual(trafficOf(facts, 'q0'), { level: 4, perDay: 16300, counted: true });
  assert.equal(trafficOf(facts, 'q7'), null);
});

test('a one-way street that cyclists may use both ways is open to them, and a pack without that table still works', () => {
  const open = (change) => {
    const facts = readFacts(pack(change));
    assert.equal(facts.problem, null);
    const streets = ['q0', 'q1'].map((id) => ({ id, oneway: true }));
    applyStreetFacts(streets, facts);
    return streets.map(({ cf }) => !!cf);
  };
  assert.deepEqual(open({ bothWays: { fields: ['edge'], rows: [[0]] } }), [true, false]);
  assert.deepEqual(open(), [false, false]);
  assert.deepEqual(open({ bothWays: { fields: ['edge'], rows: [['0']] } }), [false, false]);
});

test('a missing, broken or foreign pack leaves a city without facts instead of an error', async () => {
  const graph = { id: 'toy', nodes: [0, 0], edges: [0] };
  assert.equal(readFacts(pack(), graph).problem, null);
  const broken = [
    null,
    '<!doctype html>',
    {},
    pack({ version: 2 }),
    pack({ stops: undefined }),
    pack({ traffic: { fields: ['edge'], rows: [] } }),
    pack({ traffic: { fields: ['edge', 'hundredsPerDay', 'counted'], rows: [[0, '163', 1]] } }),
    pack({ traffic: { fields: ['edge', 'hundredsPerDay', 'counted'], rows: [null] } }),
    pack({ places: { kinds: ['school'], fields: ['x', 'z', 'edge', 's', 'kind'], rows: [[0, 0, 0, 0, 5]] } }),
  ];
  for (const raw of broken) {
    const facts = readFacts(raw, graph);
    assert.ok(facts.problem);
    assert.deepEqual(
      [hazardsNear(facts, 0, 0, 500), stopsNear(facts, 0, 0, 500), trafficOf(facts, 'q0')],
      [[], [], null],
    );
  }
  assert.equal(readFacts(pack(), { ...graph, id: 'elsewhere' }).problem, 'another city');
  assert.equal(readFacts(pack(), { ...graph, edges: [0, 0] }).problem, 'another map');
  const offline = async () => {
    throw new Error('offline');
  };
  assert.equal((await loadFacts('facts.json', graph, offline)).problem, 'missing');
  assert.equal((await loadFacts('facts.json', graph, async () => null)).problem, 'missing');
  assert.equal((await loadFacts('facts.json', graph, async () => pack())).problem, null);
});

test('the facts of a city lie next to its map', () => {
  assert.equal(factsUrl(cityGraphUrl('offenbach')), 'towns/offenbach/v1/facts.json');
});

const LEAST = {
  offenbach: { accidents: 200, stops: 250, crossings: 400, places: 200, traffic: 100, bothWays: 150 },
  frankfurt: { accidents: 90, stops: 25, crossings: 250, places: 40, traffic: 100, bothWays: 90 },
  'frankfurt-kalbach': { accidents: 8, stops: 30, crossings: 50, places: 12, traffic: 20, bothWays: 10 },
  'frankfurt-rebstock': { accidents: 20, stops: 20, crossings: 35, places: 20, traffic: 35, bothWays: 10 },
};

for (const { id } of CITIES)
  test(`the published street facts of ${id} are small, credited and belong to its map`, () => {
    const raw = read(id, 'facts.json');
    const graph = read(id, 'graph.json');
    for (const name of fs.readdirSync(townDir(id)).filter((n) => n.startsWith('facts')))
      assert.ok(fs.statSync(file(id, name)).size < FACTS_LIMIT, name);
    assert.equal(raw.graph.stamp, graphStamp(graph), 'the map changed: run node tools/build_street_facts.js');
    assert.equal(readFacts(raw, graph).problem, null);
    for (const source of [SOURCES.accidents, SOURCES.map, SOURCES.timetable]) assert.ok(raw.sources.includes(source));
    for (const [name, own] of Object.entries(LICENCES)) {
      assert.deepEqual(raw[name].licences.slice(0, own.length), own, name);
      for (const licence of raw[name].licences)
        assert.ok(
          raw.sources.some((s) => s.includes(licence)),
          licence,
        );
    }
    for (const [name, least] of Object.entries(LEAST[id] || {}))
      assert.ok(raw[name].rows.length >= least, `${id} ${name}`);
  });

for (const { id } of CITIES)
  test(`every street fact of ${id} lies on the street of the game it names`, () => {
    const graph = read(id, 'graph.json');
    const facts = openFacts(townDir(id), graph);
    const before = { town: MAP.town, city: MAP.city, cityOnly: MAP.cityOnly, built: MAP.built };
    try {
      setCityGraph(graph);
      Object.assign(MAP, { town: id, city: true, cityOnly: true, built: false });
      assert.ok(buildPieceMap(7));
      for (const fact of [...facts.hazards, ...facts.stops]) {
        if (!fact.edge) {
          assert.ok(fact.nodes.length);
          for (const n of fact.nodes) assert.ok(Math.hypot(MAP.nodes[n].x - fact.x, MAP.nodes[n].z - fact.z) < 61);
          continue;
        }
        const { dist } = MAP.edges[fact.edge].poly.project(fact.x, fact.z);
        const reach = facts.stops.includes(fact) ? 112 : 32;
        assert.ok(dist < reach, `${fact.kind || fact.name} is ${Math.round(dist)} m from ${fact.edge}`);
      }
      const beside = facts.stops.filter((q) => MAP.edges[q.edge].poly.project(q.x, q.z).dist < 32);
      assert.ok(
        beside.length >= 0.85 * facts.stops.length,
        `${beside.length} of ${facts.stops.length} at their street`,
      );
      for (const stop of beside) {
        const edge = MAP.edges[stop.edge];
        const flipped = edge.a !== 'Q' + graph.edges[+stop.edge.slice(1)][0];
        const { d } = edge.poly.project(stop.x, stop.z);
        assert.ok(d * stop.side * (flipped ? -1 : 1) > -4.5, `${stop.name} on the wrong side of ${stop.edge}`);
      }
      for (const edge of facts.traffic.keys()) assert.ok(MAP.edges[edge]);
      for (const edge of facts.bothWays) assert.ok(MAP.edges[edge].oneway, `${edge} is no one-way street`);
    } finally {
      Object.assign(MAP, before);
    }
  });

for (const { id } of CITIES)
  test(`${id}: every trained junction knows how often, with whom and when its accidents happened`, () => {
    const { hazards, problem } = openFacts(townDir(id), read(id, 'graph.json'));
    assert.equal(problem, null);
    for (const junction of JUNCTIONS[id]) {
      const hazard = hazards.find((h) => isTrainedJunction(h, junction));
      const { count, bike, foot, from, to, ...parts } = hazard.scene;
      assert.ok(count >= 2 && count <= hazard.count, junction.id);
      if (/Bike$/.test(junction.hint)) assert.equal(bike, count, junction.id);
      if (/Foot$|^pedestrian$/.test(junction.hint)) assert.equal(foot, count, junction.id);
      for (const [name, n] of Object.entries(parts)) assert.ok(n >= 0 && n <= count, `${junction.id} ${name}`);
      assert.equal(from < 0, count < 4, junction.id);
      assert.ok(from < 0 ? to < 0 : from < to && to <= 24, junction.id);
    }
    assert.equal(hazards.filter((h) => h.scene).length, JUNCTIONS[id].length);
  });

const byPlace = (list) => list.map((v) => JSON.stringify(v)).sort();
const SMALL = 9000;

test('large street facts are split by area without losing any, and small ones stay one file', (t) => {
  const graph = read('offenbach', 'graph.json');
  const raw = read('offenbach', 'facts.json');
  const whole = readFacts(raw, graph);
  assert.deepEqual(splitFacts(raw, graph), { base: raw, areas: [] });
  const { base, areas } = splitFacts(raw, graph, SMALL);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-facts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'facts.json'), JSON.stringify(base));
  for (const area of areas) fs.writeFileSync(path.join(dir, areaFile(area)), JSON.stringify(area.rows));
  assert.ok(JSON.stringify(base).length < SMALL && areas.length > 5);
  for (const name of Object.keys(LICENCES)) assert.deepEqual(base[name].licences, raw[name].licences, name);
  const joined = openFacts(dir, graph);
  assert.deepEqual(byPlace(joined.hazards), byPlace(whole.hazards));
  assert.deepEqual(byPlace(joined.stops), byPlace(whole.stops));
  assert.deepEqual(new Map([...joined.traffic].sort()), new Map([...whole.traffic].sort()));
  assert.deepEqual(joined.bothWays, whole.bothWays);
  assert.equal(joined.hazards.filter((h) => h.scene).length, JUNCTIONS.offenbach.length);
  writeFacts(dir, raw, graph);
  assert.deepEqual(fs.readdirSync(dir), ['facts.json']);
  assert.equal(
    fs.readFileSync(path.join(dir, 'facts.json'), 'utf8'),
    fs.readFileSync(file('offenbach', 'facts.json'), 'utf8'),
  );
});

test('a drive loads the street facts around the car, and tries a lost area again', async () => {
  const before = { town: MAP.town, city: MAP.city, cityOnly: MAP.cityOnly, built: MAP.built };
  try {
    const graph = read('offenbach', 'graph.json');
    const { base, areas } = splitFacts(read('offenbach', 'facts.json'), graph, SMALL);
    const asked = [];
    let online = true;
    const load = async (url) => {
      const name = url.split('/').at(-1);
      asked.push(name);
      if (!online) throw new Error('offline');
      return structuredClone(areas.find((area) => areaFile(area) === name).rows);
    };
    const facts = await startFacts(graph, base, load);
    const atStart = asked.length;
    assert.ok(atStart > 0 && atStart < areas.length, `${atStart} of ${areas.length}`);
    setCityGraph(graph, facts);
    Object.assign(MAP, { town: 'offenbach', city: true, cityOnly: true, built: false });
    assert.ok(buildPieceMap(7));
    const far = facts.areas.left.map(({ i, j }) => ({ x: (i + 0.5) * 2048, z: (j + 0.5) * 2048 }))[0];
    online = false;
    await followFacts(far, load);
    const waiting = facts.areas.left.length;
    assert.ok(waiting > 0);
    online = true;
    const quiet = asked.length;
    await followFacts({ x: far.x + 50, z: far.z }, load);
    assert.equal(asked.length, quiet, 'a car that hardly moved asks for nothing');
    await followFacts({ x: far.x + 250, z: far.z }, load);
    assert.ok(facts.areas.left.length < waiting);
    for (const { x, z } of facts.areas.left.map(({ i, j }) => ({ x: i * 2048, z: j * 2048 })))
      await followFacts({ x, z }, load);
    assert.equal(facts.areas.left.length, 0);
    const told = (e) => [e.id, e.perDay, e.riders, e.bus?.name, e.cf];
    const loaded = MAP.edgeList.map(told);
    applyStreetFacts(MAP.edgeList, readFacts(read('offenbach', 'facts.json'), graph));
    assert.deepEqual(loaded, MAP.edgeList.map(told));
  } finally {
    Object.assign(MAP, before);
  }
});
