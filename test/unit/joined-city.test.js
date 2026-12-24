import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { constants } from 'node:perf_hooks';
import { MAP, START, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { carriedOver, startFrom } from '../../js/core/starts.js';
import { BUILDING_TILE } from '../../js/core/tiles.js';
import { addCity } from '../../tools/add_city.js';
import { projector } from '../../tools/build_city.js';
import { junctionsOf } from '../../tools/build_street_facts.js';
import { checkKept, checkStarts, findings, layOut, openPack, viewsOf } from '../../tools/city_check.js';
import { comparePacks } from '../../tools/compare_packs.js';
import { EXAM } from '../../js/core/exam-route.js';
import { alwaysAutobahn, planRoutes } from '../../tools/plan_routes.js';
import { keepSlowest, memoryPauses, routeTo } from '../../tools/trip.js';
import { borderLimits, cityLimits } from '../../tools/limit_signs.js';
import { movedRegion, openRegion } from '../../tools/city_region.js';
import { cityRecord, packDir, relationsOf } from '../../tools/city_sources.js';
import {
  addFrontages,
  bundledHand,
  frontsIn,
  groupsOf,
  handChecked,
  joinedPlaces,
  markFullTests,
  startList,
} from '../../tools/joined_city.js';
import { landmarksOf, withSuburbs } from '../../tools/landmarks.js';
import { marketFrontages } from '../../js/data/offenbach-frontages.js';
import { Poly } from '../../js/core/util.js';
import { compareLayers } from '../../tools/kept_data.js';
import { joinedRegion, outerRoadTest, signRegion } from '../../tools/joined_region.js';
import { readExtract } from '../../tools/osm_pbf.js';
import { streetIndex } from '../../tools/street_index.js';
import { writeExtract } from '../helpers/extract.js';

const RECORD = {
  id: 'nachbarn',
  cities: [
    { id: 'west', name: 'Weststadt', relation: 101 },
    { id: 'ost', name: 'Oststadt', relation: 102 },
  ],
  roads: [{ ref: ['L 7'], box: { s: 51.99, w: 13.0, n: 52.02, e: 13.05 }, margin: 50 }],
};
const square = (first, s, w, n, e) => [
  [first, s, w],
  [first + 1, s, e],
  [first + 2, n, e],
  [first + 3, n, w],
];
const TWO_TOWNS = {
  nodes: [
    ...square(1, 52.0, 13.0, 52.01, 13.02),
    ...square(5, 52.0, 13.03, 52.01, 13.05),
    [20, 52.005, 13.01],
    [21, 52.005, 13.025],
    [22, 52.005, 13.04],
    [30, 52.008, 13.01],
    [31, 52.008, 13.024],
    [32, 52.03, 13.024],
    [40, 52.002, 13.01],
    [41, 52.002, 13.026],
    [42, 52.002, 13.04],
    [50, 52.0045, 13.026],
    [51, 52.0045, 13.027],
  ],
  ways: [
    [201, [1, 2, 3, 4, 1], {}],
    [202, [5, 6, 7, 8, 5], {}],
    [210, [20, 21, 22], { highway: 'motorway', ref: 'A 1', oneway: 'yes' }],
    [211, [30, 31, 32], { highway: 'trunk', ref: 'B 2' }],
    [212, [40, 41, 42], { highway: 'secondary', ref: 'L 7;K 3' }],
    [213, [50, 51], { highway: 'residential', name: 'Feldweg' }],
  ],
  relations: [
    [101, [['way', 201, 'outer']], { type: 'boundary' }],
    [102, [['way', 202, 'outer']], { type: 'boundary' }],
  ],
};

function openBoth(t, record = RECORD) {
  const { to } = projector(52.005, 13.025);
  let region;
  const file = writeExtract(t, TWO_TOWNS);
  const isRoad = (tags) => !!tags.highway;
  const page = readExtract(
    file,
    relationsOf(record),
    (boundaries, outerRoads) => {
      region = joinedRegion(record, boundaries, outerRoads, to);
      return (lat, lon) => {
        const p = to(lat, lon);
        return region.inside(p.x, p.z);
      };
    },
    isRoad,
    outerRoadTest(record),
  );
  return { region, to, elements: page.elements };
}

test('two cities give one region with the motorway between them, and a road that leads nowhere stays out', (t) => {
  const { region, to } = openBoth(t);
  const at = (lat, lon) => {
    const p = to(lat, lon);
    return region.inside(p.x, p.z);
  };
  assert.deepEqual(
    region.parts.map(({ id }) => id),
    ['west', 'ost'],
  );
  assert.ok(at(52.005, 13.01) && at(52.005, 13.04), 'both cities');
  assert.ok(at(52.005, 13.025), 'the motorway that links them');
  assert.ok(at(52.002, 13.025), 'the named country road');
  assert.ok(!at(52.02, 13.024), 'the trunk road that never comes back');
  assert.ok(!at(52.0085, 13.0275), 'the fields between them');
});

test('signs of Mapillary come only from the cities the record names, and from its roads', (t) => {
  const record = { ...RECORD, mapillary: { cities: ['ost'] } };
  let area;
  const { to } = projector(52.005, 13.025);
  readExtract(
    writeExtract(t, TWO_TOWNS),
    relationsOf(record),
    (boundaries, outerRoads) => {
      area = signRegion(record, boundaries, outerRoads, to);
      return () => false;
    },
    (tags) => !!tags.highway,
    outerRoadTest(record),
  );
  const at = (lat, lon) => {
    const p = to(lat, lon);
    return area.inside(p.x, p.z);
  };
  assert.deepEqual([at(52.007, 13.04), at(52.002, 13.024)], [true, true]);
  assert.deepEqual([at(52.007, 13.01), at(52.005, 13.025)], [false, false]);
});

test('the area of a test centre goes beyond its city, as far as the record says', (t) => {
  const starts = [
    { id: 'pruefstelle', lat: 52.005, lon: 13.015, test: true },
    { id: 'markt', lat: 52.02, lon: 13.045 },
  ];
  const seen = (record) => {
    const { region, to } = openBoth(t, record);
    const at = (lat, lon) => {
      const p = to(lat, lon);
      return region.inside(p.x, p.z) && p.x >= region.bounds.x0 && p.z >= region.bounds.z0;
    };
    return [at(52.0085, 13.0275), at(52.005, 12.99), at(52.02, 13.045)];
  };
  assert.deepEqual(seen({ ...RECORD, starts, testArea: 2000 }), [true, true, false]);
  assert.deepEqual(seen({ ...RECORD, starts }), [false, false, false]);
});

test('the streets of both cities come out of one reading, joined at the same crossings', (t) => {
  const { elements } = openBoth(t);
  const ways = elements.filter((el) => el.type === 'way').map((el) => el.id);
  assert.ok(ways.includes(210) && ways.includes(212));
  assert.deepEqual(elements.find((el) => el.id === 210).nodes, [20, 21, 22]);
});

test('a road in the record that matches nothing is reported', (t) => {
  const record = { ...RECORD, roads: [{ ...RECORD.roads[0], ref: ['L 8'] }] };
  assert.throws(() => openBoth(t, record), /No road matches .*L 8/);
});

test('a region moves with the origin of the map as a whole', (t) => {
  const { region, elements, to } = openBoth(t);
  const open = openRegion(region, elements, to);
  assert.equal(movedRegion(open, { dx: 0, dz: 0 }), open);
  const moved = movedRegion(open, { dx: 5000, dz: -3000 });
  const p = to(52.005, 13.01);
  assert.ok(open.inside(p.x, p.z) && !moved.inside(p.x, p.z));
  assert.ok(moved.inside(p.x + 5000, p.z - 3000) && moved.inCity(p.x + 5000, p.z - 3000));
  assert.ok(moved.parts[0].inCity(p.x + 5000, p.z - 3000) && !moved.parts[1].inCity(p.x + 5000, p.z - 3000));
  assert.equal(moved.bounds.x0, open.bounds.x0 + 5000);
  assert.deepEqual(moved.outer[0][0], { x: open.outer[0][0].x + 5000, z: open.outer[0][0].z - 3000 });
  const tile = [p.x + 5000, p.z - 3000].map((v) => Math.floor(v / BUILDING_TILE.size));
  assert.ok(moved.touches(...tile));
});

test('a point keeps its place on the earth when it is carried over to another origin', () => {
  const from = [50.1042, 8.66965, 0, 0];
  const into = [50.0868, 8.7713, 972.7, 886.4];
  const { to } = projector(into[0], into[1]);
  const start = to(from[0], from[1]);
  const [x, z] = carriedOver([0, 0], from, into);
  assert.ok(Math.hypot(x - start.x - 972.7, z - start.z - 886.4) < 0.01);
  const back = carriedOver(carriedOver([321, -654], from, into), into, from);
  assert.ok(Math.hypot(back[0] - 321, back[1] + 654) < 1e-6);
});

function borderTown() {
  return JSON.parse(fs.readFileSync(path.join(packDir('frankfurt-rebstock'), 'graph.json'), 'utf8'));
}

test('the city limit stands where a street crosses the border, with the towns on both sides', () => {
  const graph = borderTown();
  const index = streetIndex(graph);
  const open = index.edges.filter((e) => e.open && !/^(motorway|ramp)$/.test(e.kind));
  const xs = open.map((e) => e.poly.at(e.poly.len / 2).x).sort((a, b) => a - b);
  const border = xs[Math.floor(xs.length / 2)];
  const townAt = (x) => (x < border ? 'Weststadt' : 'Oststadt');
  const rows = borderLimits(index, townAt, []);
  assert.ok(rows.length > 0);
  for (const { edge, s, into, from } of rows) {
    assert.notEqual(into, from);
    assert.ok(Math.abs(edge.poly.at(s).x - border) < 6);
    assert.equal(townAt(edge.poly.at(Math.min(edge.poly.len, s)).x), into);
  }
  const [first] = rows;
  const p = first.edge.poly.at(first.s);
  const sign = { edge: first.edge, x: p.x + 50, z: p.z };
  const fewer = borderLimits(index, townAt, [sign]);
  assert.ok(!fewer.some((row) => row.edge === first.edge), 'a real sign on the same street wins');
});

test('a mapped city-limit sign keeps its name, and its direction comes from its tags', () => {
  const graph = borderTown();
  const { to, back } = projector(graph.geo[0], graph.geo[1]);
  const index = streetIndex(graph);
  const edge = index.edges.find((e) => e.open && e.kind === 'town' && e.poly.len > 80);
  const q = edge.poly.at(edge.poly.len / 2);
  const place = back(q.x, q.z);
  const compass = ((Math.atan2(q.dx, -q.dz) * 180) / Math.PI + 540) % 360;
  const limit = (tags) =>
    cityLimits(
      graph,
      [{ type: 'node', id: 1, ...place, tags }],
      to,
      () => null,
      () => {},
    );
  const facing = String(Math.round(compass));
  const entry = limit({ traffic_sign: 'city_limit', name: 'Oststadt', direction: facing });
  assert.deepEqual(entry.fields, ['edge', 'permille', 'dir', 'into', 'from', 'mapped']);
  const [row] = entry.rows;
  assert.deepEqual([row[0], row[2], entry.names[row[3]], row[5]], [edge.i, 1, 'Oststadt', 1]);
  assert.ok(Math.abs(row[1] - 500) <= 15);
  const exit = limit({ traffic_sign: 'DE:311', name: 'Oststadt', direction: facing });
  assert.equal(exit.rows[0][2], -1);
  assert.equal(limit({ traffic_sign: 'DE:274-30' }).rows.length, 0);
});

const START_SCREEN = {
  'frankfurt-start': { pack: 'frankfurt', at: [50.11654, 8.6645], test: false },
  'tuev-kalbach': { pack: 'frankfurt-kalbach', at: [50.1889, 8.6513], test: true },
  rebstock: { pack: 'frankfurt-rebstock', at: [50.107, 8.6115], test: false },
  'tuev-offenbach': { pack: 'offenbach', at: [50.08686, 8.77182], test: true },
  'offenbach-start': { at: [50.10505, 8.75596], test: false },
};

test('the starts of the joined map and the places of the start screen are the same ones', () => {
  const record = cityRecord('rhein-main');
  const hand = handChecked(record);
  const { to } = projector(record.lat, record.lon);
  const moved = (lat, lon) => {
    const p = to(lat, lon);
    return { x: p.x + record.shift.dx, z: p.z + record.shift.dz };
  };
  const packs = Object.fromEntries(
    record.starts
      .filter(({ pack }) => pack)
      .map(({ pack }) => [pack, JSON.parse(fs.readFileSync(path.join(packDir(pack), 'graph.json'), 'utf8'))]),
  );
  const geo = [record.lat, record.lon, record.shift.dx, record.shift.dz];
  assert.deepEqual(packs.offenbach.geo, geo);
  const starts = startList(record, [], { start: packs.offenbach.start }, hand, moved, {
    geoOf: (id) => packs[id].geo,
    exitsOf: ({ exits }) => Object.fromEntries(exits.map((ref) => [ref, { x: Number(ref), z: 0.04 }])),
  });
  assert.deepEqual(starts[3].exits, { 52: [52, 0], 53: [53, 0], 54: [54, 0] });
  assert.deepEqual(
    starts.map(({ id, pack, test: centre }) => [id, pack, centre]).sort(),
    Object.entries(START_SCREEN)
      .map(([id, { pack, test: centre }]) => [id, pack, centre])
      .sort(),
  );
  for (const { id, pack, at, geo: from } of starts) {
    const { x, z } = moved(...START_SCREEN[id].at);
    assert.ok(Math.hypot(x - at[0], z - at[1]) < 50, `${id} is ${Math.hypot(x - at[0], z - at[1])} m from its place`);
    assert.deepEqual(from, packs[pack]?.geo, `${id} knows the origin of its old map`);
    if (!pack || pack === 'frankfurt') continue;
    const [oldX, oldZ] = carriedOver(packs[pack].start, packs[pack].geo, geo);
    assert.ok(Math.hypot(oldX - at[0], oldZ - at[1]) < 1, `${id} starts where its old map starts`);
  }
});

test('hand-checked places lie at the same place on the earth under another origin', () => {
  const record = cityRecord('rhein-main');
  const here = handChecked(record);
  assert.equal(here.start, 'tuev-offenbach');
  const there = handChecked({ ...record, lat: record.lat + 0.01 });
  const north = projector(record.lat + 0.01, record.lon).to(record.lat, record.lon).z;
  for (const [k, { z }] of here.places.entries()) assert.ok(Math.abs(there.places[k].z - z - north) < 0.1);
  for (const [k, [, z]] of here.trees.entries()) assert.ok(Math.abs(there.trees[k][1] - z - north) < 0.1);
  for (const [k, { z, front }] of here.frontages.entries()) {
    assert.ok(Math.abs(there.frontages[k].z - z - north) < 0.1);
    const signs = there.frontages[k].front.shops || [];
    for (const [i, [, sz]] of signs.entries()) assert.ok(Math.abs(sz - front.shops[i][1] - north) < 0.1);
  }
  assert.throws(() => handChecked({ ...record, starts: [{ id: 'x', town: 'atlantis' }] }), /no hand-checked town/);
  assert.equal(handChecked(cityRecord('frankfurt')), null);
});

function copyOfOffenbach(t) {
  const from = packDir('offenbach');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-kept-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  for (const name of fs.readdirSync(from))
    if (/^(index|fronts)\.json$/.test(name)) fs.copyFileSync(path.join(from, name), path.join(dir, name));
    else fs.symlinkSync(path.join(from, name), path.join(dir, name));
  return openPack(dir);
}

const keptProblems = (pack) => {
  const out = findings();
  checkKept(pack, out, [packDir('offenbach')]);
  return out.problems.join('\n');
};

test('the fronts of a map are a file of its own, each at the building it belongs to', (t) => {
  const { dir, index } = copyOfOffenbach(t);
  const hand = bundledHand('offenbach');
  const off = hand.frontages.map((f) => ({ ...f, x: f.x + 0.2, z: f.z - 0.2 }));
  addFrontages(dir, index, { ...hand, frontages: off, credit: 'Fronts' });
  assert.deepEqual(frontsIn({ dir, index }), marketFrontages);
  const file = JSON.parse(fs.readFileSync(path.join(dir, 'fronts.json'), 'utf8'));
  assert.deepEqual([file.version, file.attribution], [1, ['Fronts']]);
  assert.equal(fs.statSync(path.join(dir, 'fronts.json')).size, index.fronts.bytes);
  const away = [{ ...off[0], x: 0.5, z: 90000 }];
  assert.throws(() => addFrontages(dir, index, { frontages: away, credit: '' }), /no building any more: 0.5\/90000/);
});

test('a joined map keeps every sign, front, tree and place of Offenbach, or the check names what is gone', (t) => {
  const pack = openPack(packDir('offenbach'));
  assert.equal(keptProblems(pack), '');

  const fewer = structuredClone(pack.graph);
  fewer.msigns.list.splice(100, 1);
  assert.match(keptProblems({ ...pack, graph: fewer }), /^1 of 5264 signs of offenbach are missing: [^\n]+$/);

  const moved = structuredClone(pack.graph);
  const long = streetIndex(pack.graph).edges;
  const row = moved.msigns.list.find(([, e, at]) => long[e].poly.len > 100 && long[e].poly.len < 200 && at < 500);
  row[2] += Math.round(4000 / long[row[1]].poly.len);
  assert.match(keptProblems({ ...pack, graph: moved }), /^1 of 5264 signs of offenbach moved: \S+ .+ by [34]\.\d m\. /);

  const places = structuredClone(bundledHand('offenbach').places);
  assert.equal(keptProblems({ ...pack, graph: { ...pack.graph, places } }), '');
  places[0].x += 3;
  places.pop();
  const gone = keptProblems({ ...pack, graph: { ...pack.graph, places } });
  assert.match(gone, /1 of 6 places of offenbach are missing/);
  assert.match(gone, /1 of 6 places of offenbach moved: .+ by 3\.0 m/);

  const copy = copyOfOffenbach(t);
  const frontages = Object.entries(frontsIn(pack)).map(([key, front]) => {
    const [x, z] = key.split(',').map(Number);
    return { x, z, front };
  });
  addFrontages(copy.dir, copy.index, {
    frontages: frontages.filter(({ front }) => front.shops?.[0]?.[2] !== 'KFC'),
    credit: 'Fronts',
  });
  const bare = keptProblems({ ...copy, graph: { ...copy.graph, id: 'rhein-main' } });
  assert.match(bare, new RegExp(`1 of ${frontages.length} fronts of offenbach are missing`));
  assert.match(bare, /8 of 4574 trees of offenbach are missing/);
});

test('a sign on a street that goes on now, and a tree of a row, are named with their reason', () => {
  const at = (x, extra) => ({ x, z: 0, name: 'stop', way: { x: 1, z: 0 }, slack: 0, ...extra });
  const ends = [
    { x: 0, z: 0 },
    { x: 50, z: 0 },
  ];
  const longer = [ends[0], { x: 90, z: 0 }];
  const same = (p) => p;
  const layers = { fronts: [], places: [], trees: [], signs: [at(20, { ends })] };
  const reason = (now) => compareLayers(layers, { ...layers, ...now }, same).signs.shifted.map((p) => p.reason);
  assert.deepEqual(reason({ signs: [at(24, { ends: longer })] }), ['their piece of street has other ends now']);
  assert.deepEqual(reason({ signs: [at(24, { ends })] }), [null]);
  const signs = (now, before = layers.signs) =>
    compareLayers({ ...layers, signs: before }, { ...layers, ...now }, same).signs;
  const poly = new Poly([
    { x: 0, z: 3 },
    { x: 50, z: 3 },
  ]);
  assert.deepEqual(reason({ signs: [{ ...at(20, { ends, poly }), z: 3 }] }), [
    'the line of their street lies elsewhere now',
  ]);
  const [far] = signs({ signs: [at(40, { ends: longer })] }).shifted;
  assert.deepEqual([far.by, far.reason], [20, 'their piece of street has other ends now']);
  assert.deepEqual(
    signs({ signs: [at(40, { ends })] }).lost.map((p) => p.reason),
    [null],
  );
  const pair = signs({ signs: [at(20, { ends })] }, [at(20, { ends }), at(26, { ends })]);
  assert.deepEqual([pair.kept, pair.lost.map((p) => p.reason)], [1, ['an equal sign stands beside them']]);
  const trees = (gap) =>
    compareLayers({ ...layers, trees: [{ x: 0, z: 0 }] }, { ...layers, trees: [{ x: gap, z: 0 }] }, same).trees;
  assert.equal(trees(1.4).shifted[0].reason, 'closer than two trees may stand');
  assert.equal(trees(3).shifted[0].reason, null);
  assert.equal(trees(30).lost.length, 1);
});

test('well-known places get a kind, once each, and closed ones and places outside stay out', () => {
  const place = (id, tags, lat = 0, lon = id) => ({ type: 'node', id, lat, lon, tags });
  const to = (lat, lon) => ({ x: lon * 100, z: lat * 100 });
  const rows = landmarksOf(
    [
      place(1, { name: 'Ostbahnhof', railway: 'station' }),
      place(2, { name: 'Ostbahnhof', railway: 'station', wikidata: 'Q1' }),
      place(3, { name: 'Alte Klinik', amenity: 'hospital', 'disused:amenity': 'hospital' }),
      place(4, { name: 'Fernes Museum', tourism: 'museum' }, 50),
      place(5, { railway: 'station' }),
      place(6, { name: 'Bäckerei', shop: 'bakery' }),
      {
        type: 'way',
        id: 7,
        tags: { name: 'Osthafen', water: 'harbour' },
        geometry: [1, 3].map((v) => ({ lat: v, lon: v })),
      },
      {
        type: 'relation',
        id: 8,
        tags: { name: 'Arena', leisure: 'stadium' },
        members: [{ geometry: [{ lat: 0, lon: 0 }] }, { geometry: [{ lat: 4, lon: 2 }] }],
      },
      place(9, { name: 'Ostbahnhof', railway: 'station' }, 9, 9),
    ],
    to,
    (x, z) => z < 2000,
  );
  assert.deepEqual(rows, [
    ['Arena', 'stadium', 100, 200, 0],
    ['Ostbahnhof', 'station', 200, 0, 1],
    ['Ostbahnhof', 'station', 900, 900, 0],
    ['Osthafen', 'harbour', 200, 200, 0],
  ]);
});

test('suburbs missing in the hand list are added, those of another town are not', () => {
  const node = (name, lon, place = 'suburb') => ({ type: 'node', lat: 0, lon, tags: { name, place } });
  const elements = [
    node('Waldhof', 4),
    node('Bieber', 2),
    node('Bürgel', 3),
    node('Fern', 90),
    node('Rand', 5, 'locality'),
  ];
  const to = (lat, lon) => ({ x: lon * 10, z: lat });
  assert.deepEqual(
    withSuburbs([['Bieber', 7, 7]], elements, to, (x) => x < 100),
    [
      ['Bieber', 7, 7],
      ['Bürgel', 30, 0],
      ['Waldhof', 40, 0],
    ],
  );
});

const JOINED = {
  id: 'nachbarn',
  geo: [50.0868, 8.7713, 0, 0],
  start: [0, 0],
  areas: [['Mitte', 0, 0]],
  starts: [
    { id: 'west', name: 'TÜV West', at: [-10, 5], test: true, exam: true, exits: { 5: [1, 2], 7: [3, 4] } },
    { id: 'ost', name: 'Markt', at: [20, 5], test: false, exam: false, exits: {} },
  ],
};

test('a drive from one start sees the same map with its own start, and exam routes only at a test centre', () => {
  const west = startFrom(JOINED, 'west');
  assert.deepEqual([west.start, west.centre, west.from, west.areas], [[-10, 5], 'TÜV West', 'west', JOINED.areas]);
  assert.deepEqual([west.exits, startFrom(JOINED, 'ost').exits], [JOINED.starts[0].exits, {}]);
  assert.equal('areas' in startFrom(JOINED, 'ost'), false);
  assert.deepEqual(JOINED.start, [0, 0]);
  assert.throws(() => startFrom(JOINED, 'nord'), /No start "nord"/);
  assert.deepEqual(
    viewsOf({ dir: 'x', graph: JOINED }).map(({ graph }) => graph.from),
    ['west', 'ost'],
  );
  const single = { graph: { id: 'einzeln' } };
  assert.deepEqual(viewsOf(single), [single]);
});

test('only a test centre with routes for every seed gets the full test', () => {
  const graph = structuredClone(JOINED);
  graph.starts.push({ id: 'sued', name: 'TÜV Süd', at: [0, 9], test: true });
  const asked = [];
  markFullTests(graph, (view) => asked.push(view.from) && view.from === 'west' && !!view.areas);
  assert.deepEqual(asked, ['west', 'sued']);
  assert.deepEqual(
    graph.starts.map(({ exam }) => exam),
    [true, false, false],
  );
});

test('another start on the same map is laid out again, and each drive begins at its own place', () => {
  const pack = JSON.parse(fs.readFileSync(path.join(packDir('frankfurt-rebstock'), 'graph.json'), 'utf8'));
  delete pack.areas;
  const far = pack.nodes
    .map(([x, z]) => [x, z])
    .filter(([x, z]) => Math.hypot(x - pack.start[0], z - pack.start[1]) > 400)[0];
  const graph = {
    ...pack,
    starts: [
      { id: 'a', name: 'A', at: pack.start },
      { id: 'b', name: 'B', at: far },
    ],
  };
  const begin = (id) => {
    setCityGraph(startFrom(graph, id));
    Object.assign(MAP, { town: graph.id, city: true, cityOnly: true, route: [] });
    buildPieceMap(7);
    return [MAP.builtKey, START.edge];
  };
  MAP.built = false;
  const [keyA, edgeA] = begin('a');
  const [keyB, edgeB] = begin('b');
  assert.notEqual(keyA, keyB);
  assert.notEqual(edgeA, edgeB);
});

test('the practice junctions of the old packs move with their starts', () => {
  const record = cityRecord('rhein-main');
  const geo = [record.lat, record.lon, record.shift.dx, record.shift.dz];
  const old = JSON.parse(fs.readFileSync(path.join(packDir('frankfurt'), 'graph.json'), 'utf8'));
  const alone = junctionsOf(old);
  const joined = junctionsOf({
    id: 'rhein-main',
    geo,
    starts: [{ id: 'frankfurt-start', pack: 'frankfurt', geo: old.geo }],
  });
  assert.ok(alone.length > 2);
  assert.equal(joined.length, alone.length);
  const at = (row) => (Array.isArray(row) ? row : (row.at ?? [row.x, row.z]));
  const [x, z] = carriedOver(at(alone[0]).slice(0, 2), old.geo, geo);
  assert.ok(Math.hypot(at(joined[0])[0] - x, at(joined[0])[1] - z) < 1);
});

test('a hand-checked entrance is not drawn a second time from the map', () => {
  const hand = {
    places: [
      { kind: 'entrance', x: 0, z: 0 },
      { kind: 'market', x: 900, z: 0 },
    ],
  };
  const list = joinedPlaces(hand, [
    { kind: 'entrance', x: 100, z: 0 },
    { kind: 'entrance', x: 900, z: 0 },
  ]);
  assert.deepEqual(
    list.map(({ x }) => x),
    [0, 900, 900],
  );
});

test('the parts of one building share a colour group, and a single part needs none', () => {
  const parts = [{ id: 'a' }, { id: 'a' }, { id: 'b' }, {}];
  const group = groupsOf(parts);
  assert.ok(group(parts[0]) && group(parts[0]) === group(parts[1]));
  assert.deepEqual([group(parts[2]), group(parts[3])], [0, 0]);
});

test('a joined map is never published by accident while the game cannot load it', async () => {
  await assert.rejects(addCity('rhein-main', { offline: true }), /joins several cities.*--out/);
});

test('the comparison finds everything of an unchanged pack, and names what a new build lost', () => {
  const pack = openPack(packDir('frankfurt-kalbach'));
  const same = comparePacks(pack, pack);
  for (const [name, { before, kept }] of Object.entries(same.points)) assert.equal(kept, before, name);
  for (const { name, before, kept } of same.tables) assert.equal(kept, before, name);
  assert.ok(Math.abs(same.streets.kept - same.streets.metres) < 1);
  const graph = structuredClone(pack.graph);
  const street = graph.names.indexOf(graph.edges.map(([, , , , , name]) => graph.names[name]).find(Boolean));
  for (const edge of graph.edges) if (edge[5] === street) edge[5] = graph.names.length;
  graph.names.push('Umbenannt');
  graph.lights.pop();
  const less = comparePacks(pack, { ...pack, graph });
  assert.equal(less.streets.lost[0][0], graph.names[street]);
  assert.equal(less.points['traffic lights'].lost.length, 1);
});

test('a trip finds its way over the streets and avoids a turn it missed', () => {
  const pack = openPack(packDir('frankfurt-kalbach'));
  const M = layOut(pack);
  const far = M.edgeList
    .filter((e) => e.street && !e.private && !e.cut)
    .map((e) => e.poly.at(e.len / 2))
    .sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z));
  const goal = far.map((p) => [p.x, p.z]).find((at) => routeTo(M, at)?.steps.length > 6);
  const { steps, seconds } = routeTo(M, goal);
  const [third] = steps.slice(2);
  const missed = new Set([third.node + '>' + third.out]);
  const other = routeTo(M, goal, { missed });
  assert.ok(!other.steps.some(({ node, out }) => missed.has(node + '>' + out)) || other.seconds === seconds);
  assert.equal(routeTo(M, [1e6, 1e6]), null);
});

test('the route table names a reason for every mock test without an Autobahn', () => {
  const share = EXAM.autobahnShare;
  const [view] = viewsOf(openPack(packDir('offenbach')));
  const rows = [...planRoutes(view, [1, 2, 3]), ...alwaysAutobahn(() => planRoutes(view, [1]))];
  for (const { route, reasons } of rows) {
    assert.ok(route.minutes <= 30 && route.km > 5 && route.countryKm > 0.5 && route.country.length);
    assert.equal(route.autobahnKm > 0, !reasons.some((r) => r.startsWith('Autobahn')));
  }
  assert.throws(() =>
    alwaysAutobahn(() => {
      throw new Error('stop');
    }),
  );
  assert.equal(EXAM.autobahnShare, share);
  const [district] = viewsOf(openPack(packDir('frankfurt-kalbach')));
  assert.deepEqual(planRoutes(district, [1])[0].reasons, ['no full test here']);
});

test('the city check wants a full mock test from every test centre, not from a start for free roam', () => {
  const problems = (graph) => {
    const out = findings();
    checkStarts(graph, out);
    return out.problems.join();
  };
  assert.equal(problems(JOINED) + problems({ id: 'einzeln' }), '');
  const [west, ost] = JOINED.starts;
  assert.match(problems({ starts: [{ ...west, exam: false }, ost] }), /No full mock test from TÜV West/);
});

test('the drive report keeps the five slowest steps and finds the memory pauses inside them', () => {
  const slowest = [];
  for (const [k, ms] of [3, 9, 1, 7, 5, 8, 2].entries()) keepSlowest(slowest, { ms, from: k * 10, to: k * 10 + ms });
  assert.deepEqual(
    slowest.map(({ ms }) => ms),
    [9, 8, 7, 5, 3],
  );
  const pause = (startTime, duration, kind) => ({ startTime, duration, detail: { kind } });
  const { NODE_PERFORMANCE_GC_MAJOR: full, NODE_PERFORMANCE_GC_MINOR: small } = constants;
  const entries = [
    pause(-20, 15, full),
    pause(11, 4, full),
    pause(20, 1, small),
    pause(52, 2, small),
    pause(90, 9, full),
  ];
  assert.deepEqual(memoryPauses(entries, { began: 0, ended: 70, slowest }), {
    count: 3,
    full: 1,
    longest: 4,
    inSlowest: [4, 2, 0, 0, 0],
  });
});
