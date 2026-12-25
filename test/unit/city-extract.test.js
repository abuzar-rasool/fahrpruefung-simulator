import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { projector } from '../../tools/build_city.js';
import { cityParts } from '../../tools/build_city_buildings.js';
import { osmPart } from '../../tools/build_districts.js';
import { patiently } from '../../tools/photo_dates.js';
import { roadElements } from '../../tools/build_street_facts.js';
import { cityRegion, motorwayExits, openRegion } from '../../tools/city_region.js';
import { STATES, cityRecord, fallbacks, relationsOf } from '../../tools/city_sources.js';
import { combineBuildings } from '../../tools/district_geometry.js';
import { countLines, countStations } from '../../tools/city_traffic.js';
import { heightFromCrown, municipalTrees, readTreeSpecies, treeRows } from '../../tools/city_trees.js';
import {
  buildingFiles,
  download,
  fetchTiles,
  latLonToUtm,
  readBulk,
  tileNames,
  utmToLatLon,
} from '../../tools/lod2_bulk.js';
import { readExtract } from '../../tools/osm_pbf.js';
import { writeExtract } from '../helpers/extract.js';

const FAR = 13123456789;
const TOWN = {
  nodes: [
    [1, 52, 13],
    [2, 52, 13.02],
    [3, 52.01, 13.02],
    [4, 52.01, 13],
    [5, 52.005, 13.005, { highway: 'traffic_signals' }],
    [6, 52.005, 13.01],
    [7, 52.005, 13.04],
    [8, 52.006, 13.01, { highway: 'motorway_junction', ref: '6' }],
    [9, 52.006, 13.012, { highway: 'motorway_junction', ref: '6' }],
    [10, 52.2, 13.2, { highway: 'bus_stop' }],
    [11, 52.004, 13.011, { highway: 'crossing' }],
    [FAR, 52.004, 13.012, { highway: 'crossing' }],
  ],
  ways: [
    [20, [1, 2, 3], {}],
    [21, [3, 4, 1], {}],
    [22, [5, 6, 7], { highway: 'primary', name: 'Heerstraße' }],
    [23, [8, 9], { highway: 'motorway', ref: 'A 100' }],
    [24, [6, 11], { highway: 'residential' }],
    [25, [6, FAR], { highway: 'cycleway' }],
    [26, [7, 10], { highway: 'primary' }],
    [27, [5, 6, 8, 5], { amenity: 'school' }],
  ],
  relations: [
    [
      30,
      [
        ['node', 5, 'via'],
        ['way', 22, 'from'],
        ['way', 24, 'to'],
      ],
      { type: 'restriction', restriction: 'no_left_turn' },
    ],
    [31, [['way', 26, 'from']], { type: 'restriction' }],
    [
      32,
      [
        ['way', 20, 'outer'],
        ['way', 21, 'outer'],
      ],
      { type: 'multipolygon', natural: 'water' },
    ],
    [
      62422,
      [
        ['way', 20, 'outer'],
        ['way', 21, 'outer'],
      ],
      { type: 'boundary' },
    ],
  ],
};

function openTown(t) {
  const { to, back } = projector(52.005, 13.01);
  let region;
  const page = readExtract(writeExtract(t, TOWN), 62422, (boundary) => {
    region = cityRegion(boundary, to);
    return (lat, lon) => {
      const p = to(lat, lon);
      return region.inside(p.x, p.z);
    };
  });
  return { ...page, region: openRegion(region, page.elements, to), to, back };
}

test('an OpenStreetMap extract gives the roads, signals and rules inside the boundary of a city', (t) => {
  const { elements, osm3s } = openTown(t);
  const ids = (type) => elements.filter((el) => el.type === type).map((el) => el.id);
  assert.deepEqual(ids('way'), [22, 23, 24, 25, 27]);
  assert.deepEqual(ids('relation'), [30, 32]);
  assert.deepEqual(ids('node'), [5, 6, 7, 8, 9, 11, FAR]);
  const road = elements.find((el) => el.id === 22);
  assert.deepEqual(road.geometry[0], { lat: 52.005, lon: 13.005 });
  assert.equal(road.tags.name, 'Heerstraße');
  assert.deepEqual(
    elements.find((el) => el.id === 30).members.map((m) => [m.role, m.ref]),
    [
      ['via', 5],
      ['from', 22],
      ['to', 24],
    ],
  );
  assert.equal(elements.find((el) => el.id === 32).members[0].geometry.length, 3);
  assert.ok(elements.find((el) => el.id === 27).center);
  assert.match(osm3s.timestamp_osm_base, /^2026-09-21T/);
  assert.throws(() => readExtract(writeExtract(t, TOWN), 1, () => () => true), /Relation 1 is not/);
});

test('a city is its boundary with a small margin and the roads that lead out of it', (t) => {
  const { region, to } = openTown(t);
  const at = (lat, lon) => {
    const p = to(lat, lon);
    return region.inside(p.x, p.z);
  };
  assert.ok(at(52.005, 13.01) && at(52.0001, 13.0001));
  assert.ok(at(52.005, 13.021), 'margin');
  assert.ok(at(52.005, 13.035), 'the road that leaves the city');
  assert.ok(!at(52.008, 13.035) && !at(52.02, 13.01));
  assert.ok(region.touches(0, 0) && !region.touches(9, 9));
});

test('the exits of the Autobahn come from the map, and a wrong number is reported', (t) => {
  const { elements, to } = openTown(t);
  const exits = motorwayExits({ ref: 'A 100', exits: ['6'] }, elements, to);
  const middle = to(52.006, 13.011);
  assert.ok(Math.hypot(exits[6].x - middle.x, exits[6].z - middle.z) < 0.1);
  assert.throws(() => motorwayExits({ ref: 'A 100', exits: ['7'] }, elements, to), /no exit 7/);
  assert.throws(() => motorwayExits({ ref: 'A 111', exits: ['6'] }, elements, to), /no exit 6/);
});

test('the street facts keep only crossings on a road for cars', (t) => {
  const crossings = roadElements(openTown(t).elements).filter((el) => el.tags?.highway === 'crossing');
  assert.deepEqual(
    crossings.map((el) => el.id),
    [11],
  );
});

test('places convert to both UTM zones and back', () => {
  for (const [lat, lon, zone, e, n] of [
    [52.53044, 13.21446, 33, 378883, 5821580],
    [51.74771, 8.74764, 32, 482582, 5732890],
  ]) {
    const p = latLonToUtm(lat, lon, zone);
    const q = utmToLatLon(p.e, p.n, zone);
    assert.ok(Math.hypot(p.e - e, p.n - n) < 1500, `${p.e} ${p.n}`);
    assert.ok(Math.abs(q.lat - lat) < 1e-7 && Math.abs(q.lon - lon) < 1e-7);
  }
});

test('a city takes the official building tiles that its area touches and that exist', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-lod2-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { back } = projector(52.53044, 13.21446);
  const inside = (x, z) => Math.hypot(x, z) < 600;
  const names = tileNames({ inside, bounds: { x0: -600, x1: 600, z0: -600, z1: 600 } }, back, 33);
  assert.ok(names.length >= 2 && names.every((name) => /^37[89]_582[012]$/.test(name)), names.join());
  const { buildings } = STATES['DE-BE'];
  fs.writeFileSync(path.join(dir, 'index.atom'), `<link href="${buildings.tile(names[0])}"/>`);
  await assert.rejects(fetchTiles(buildings, names, dir, { offline: true }), /1 LoD2 tiles missing/);
  fs.writeFileSync(path.join(dir, `LoD2_${names[0]}.zip`), '');
  assert.deepEqual(await fetchTiles(buildings, names, dir, { offline: true }), [
    path.join(dir, `LoD2_${names[0]}.zip`),
  ]);
  const plain = path.join(dir, 'LoD2_32_482_5732_1_NW.gml');
  fs.writeFileSync(plain, '<gml/>');
  const entries = await Array.fromAsync(buildingFiles(plain));
  assert.deepEqual(entries, [{ name: path.basename(plain), method: 0, start: 0, csize: 6, file: plain }]);
});

test("Bavaria's buildings come in 2 km tiles without the core prefix of CityGML", async (t) => {
  const { back } = projector(49.8975, 10.8931);
  const { buildings } = STATES['DE-BY'];
  const inside = (x, z) => Math.hypot(x, z) < 900;
  const names = tileNames({ inside, bounds: { x0: -900, x1: 900, z0: -900, z1: 900 } }, back, 32, {
    km: buildings.tileKm,
  });
  assert.ok(names.length && names.every((name) => name.split('_').every((v) => v % 2 === 0)), names.join());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-bavaria-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'index.meta4'), `<file name="${names[0]}.gml"><size>1</size></file>`);
  await assert.rejects(fetchTiles(buildings, names, dir, { offline: true }), /1 LoD2 tiles missing/);
  const ring = '<gml:LinearRing><gml:posList>0 0 0 9 0 0 9 9 0 0 0 0</gml:posList></gml:LinearRing>';
  for (const prefix of ['', 'core:']) {
    const member = (id) =>
      `<${prefix}cityObjectMember><bldg:Building gml:id="${id}">${ring}</bldg:Building></${prefix}cityObjectMember>`;
    const file = path.join(dir, `houses${prefix.length}.gml`);
    fs.writeFileSync(file, `<CityModel>${' '.repeat(70000)}${member('a')}${member('b')}</CityModel>`);
    const parts = await readBulk(file, () => true);
    assert.deepEqual(
      parts.map((p) => p.id),
      ['a', 'b'],
    );
  }
});

test("Baden-Württemberg's 2 km tiles start at an odd kilometre in the east and need no list", async (t) => {
  const { back } = projector(48.7758, 9.1829);
  const { buildings } = STATES['DE-BW'];
  const inside = (x, z) => Math.hypot(x, z) < 1500;
  const names = tileNames({ inside, bounds: { x0: -1500, x1: 1500, z0: -1500, z1: 1500 } }, back, 32, {
    km: buildings.tileKm,
    from: buildings.tileFrom,
  });
  assert.ok(names.includes('513_5402'), names.join());
  assert.ok(names.every((name) => /^\d+[13579]_\d+[02468]$/.test(name)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-bw-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(fetchTiles(buildings, ['513_5402'], dir, { offline: true }), /1 LoD2 tiles missing/);
  const file = path.join(dir, 'LoD2_32_513_5402_2_bw.zip');
  fs.writeFileSync(file, '');
  assert.deepEqual(await fetchTiles(buildings, ['513_5402'], dir, { offline: true }), [file]);
});

test('building tiles are stored packed, read the same and leave nothing but the buildings in memory', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-packed-'));
  const ring = '<gml:LinearRing><gml:posList>0 0 0 9 0 0 9 9 0 0 0 0</gml:posList></gml:LinearRing>';
  const text = Array.from(
    { length: 300 },
    (_, k) =>
      `<cityObjectMember><bldg:Building gml:id="DE-building-number-${k}">${'<x/>'.repeat(20000)}` +
      `<bldg:BuildingPart gml:id="DE-building-part-${k}">${ring}</bldg:BuildingPart></bldg:Building></cityObjectMember>`,
  ).join('');
  const server = http.createServer((_, res) => res.end(text)).listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((r) => server.once('listening', r));
  const packed = path.join(dir, 'tile.gml.gz');
  await download(`http://127.0.0.1:${server.address().port}/tile.gml`, packed, () => {});
  assert.equal(zlib.gunzipSync(fs.readFileSync(packed)).toString(), text);
  assert.ok(fs.statSync(packed).size < text.length / 20);
  fs.writeFileSync(path.join(dir, 'tile.gml'), text);
  v8.setFlagsFromString('--expose-gc');
  const collect = vm.runInNewContext('gc');
  const used = () => {
    collect();
    return process.memoryUsage().heapUsed;
  };
  const before = used();
  const parts = await readBulk(packed, () => true);
  assert.ok(used() - before < 5e6, 'the text of the tiles stays in memory');
  assert.equal(parts.length, 300);
  assert.equal(parts[7].gid, 'DE-building-part-7');
  assert.deepEqual(await readBulk(path.join(dir, 'tile.gml'), () => true), parts);
  const buildings = { index: 'index.meta4', tile: (name) => `https://example.org/${name}.gml` };
  fs.writeFileSync(path.join(dir, 'index.meta4'), 'tile.gml other.gml');
  fs.writeFileSync(path.join(dir, 'other.gml.gz'), '');
  assert.deepEqual(await fetchTiles(buildings, ['tile', 'other'], dir, { offline: true }), [
    path.join(dir, 'tile.gml'),
    path.join(dir, 'other.gml.gz'),
  ]);
});

test('a stopped download goes on with the missing tiles, and a tile with a wrong checksum is loaded again', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-goes-on-'));
  const asked = [];
  const server = http
    .createServer((req, res) => {
      asked.push(req.url);
      res.end(asked.length === 1 ? 'broken' : 'whole');
    })
    .listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((r) => server.once('listening', r));
  const sum = createHash('sha256').update('whole').digest('hex');
  const entry = (name) => `<file name="${name}.gml"><size>5</size><hash type="sha-256">${sum}</hash></file>`;
  fs.writeFileSync(path.join(dir, 'index.meta4'), entry('done') + entry('half'));
  fs.writeFileSync(path.join(dir, 'done.gml'), 'whole');
  fs.writeFileSync(path.join(dir, 'half.gml.gz.part'), 'wh');
  const buildings = {
    index: 'index.meta4',
    tile: (name) => `http://127.0.0.1:${server.address().port}/${name}.gml`,
  };
  const files = await fetchTiles(buildings, ['done', 'half'], dir, { log: () => {}, pause: 1 });
  assert.deepEqual(asked, ['/half.gml', '/half.gml']);
  assert.equal(zlib.gunzipSync(fs.readFileSync(files[1])).toString(), 'whole');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['done.gml', 'half.gml.gz', 'index.meta4']);
});

test("Hamburg's street trees have a crown and get a height that fits it", () => {
  const { fields } = STATES['DE-HH'].trees.hamburg;
  const feature = {
    geometry: { type: 'MultiPoint', coordinates: [[567536.703, 5935716.684]] },
    properties: { baumid: 7, art_latein: 'Platanus acerifolia', kronendurchmesser: 12 },
  };
  assert.deepEqual(treeRows({ features: [feature] }, fields), ['7;567536.70;5935716.68;Platanus acerifolia;12;20']);
  assert.equal(heightFromCrown(0), '');
  assert.equal(heightFromCrown(30), 23);
});

test("Berlin's trees keep their place, species and size", (t) => {
  const { to } = projector(52.53044, 13.21446);
  const { e, n } = latLonToUtm(52.53044, 13.21446, 33);
  const feature = {
    geometry: { type: 'Point', coordinates: [e + 10, n] },
    properties: { gisid: 'a1', art_bot: "Carpinus betulus 'Fastigiata'", kronedurch: 0, baumhoehe: 15 },
  };
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-trees-')), 'trees.csv');
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
  const head = 'Objekt ID;Rechtswert;Hochwert;Gattung/Art lateinisch;Kronendurchmesser;Baumhöhe';
  fs.writeFileSync(file, [head, ...treeRows({ features: [feature, { geometry: null }] })].join('\n'));
  const [tree] = municipalTrees(file, to, () => true, [], 33);
  assert.ok(Math.abs(tree.x - 10) < 0.3 && Math.abs(tree.z) < 0.5, JSON.stringify(tree));
  assert.deepEqual([...readTreeSpecies(file, to, 33).values()], [{ kind: 6, height: 150, crown: 60 }]);
});

test('traffic counts follow the fields, the zone and the state of the city', () => {
  const { to } = projector(52.53044, 13.21446);
  const { e, n } = latLonToUtm(52.53044, 13.21446, 33);
  const { fields } = STATES['DE-BE'].counts;
  const features = [
    {
      geometry: {
        type: 'LineString',
        coordinates: [
          [e, n],
          [e + 100, n],
        ],
      },
      properties: { str_name: 'Heerstraße', dtvw_kfz: 10900 },
    },
  ];
  const [line] = countLines({ features }, to, { fields, zone: 33 });
  assert.deepEqual([line.name, line.perDay], ['Heerstraße', 10900]);
  assert.ok(Math.abs(line.points[0].x) < 0.1 && Math.abs(line.points[1].x - 100) < 3);
  const table =
    'DZ_Nr;Land_Code;Str_Kl;Str_Nr;Str_Zus;Koor_WGS84_N;Koor_WGS84_E;DTV_Kfz_W_Q\n' +
    '1;BE;A;100;;52,5;13,2;150.000\n2;HE;A;3;;50,1;8,7;100.000';
  assert.deepEqual(
    countStations([table], to, 'BE').map((s) => [s.ref, s.perDay]),
    [['A 100', 150000]],
  );
  assert.equal(countStations([table], to)[0].ref, 'A 3');
});

test('Paderborn and Berlin are whole cities with official buildings and photographs', () => {
  for (const id of ['paderborn', 'berlin']) {
    const record = cityRecord(id);
    assert.ok(relationsOf(record) && record.extract && !record.radius);
    assert.ok(!fallbacks(record).some((line) => /^no (official 3D buildings|aerial photographs)/.test(line)));
  }
});

test('a dropped connection does not end the download of the photographs, a lasting fault does', async () => {
  let calls = 0;
  const request = (good) => async () => {
    if (++calls < good) throw new Error('other side closed');
    return 'picture';
  };
  const quick = { tries: 3, pause: 0, log: () => {} };
  assert.equal(await patiently(request(3), quick), 'picture');
  calls = 0;
  await assert.rejects(patiently(request(4), quick), /other side closed/);
  assert.equal(calls, 3);
});

test('a bridge in the building data does not become a house', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-bridge-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { to } = projector(50.11, 8.74);
  const { e, n } = latLonToUtm(50.11, 8.74, 32);
  const corners = [
    [0, 0],
    [12, 0],
    [12, 9],
    [0, 9],
  ];
  const surface = (points) =>
    `<gml:LinearRing><gml:posList>${points.map(([x, y, h]) => `${e + x} ${n + y} ${h}`).join(' ')}</gml:posList></gml:LinearRing>`;
  const object = (id, code) => {
    const walls = corners.map((a, k) => {
      const b = corners[(k + 1) % 4];
      return surface([
        [...a, 100],
        [...b, 100],
        [...b, 106],
        [...a, 106],
        [...a, 100],
      ]);
    });
    const roof = surface([...corners, corners[0]].map((c) => [...c, 106]));
    return (
      `<core:cityObjectMember><bldg:Building gml:id="${id}"><bldg:function>${code}</bldg:function>` +
      `${walls.join('')}${roof}</bldg:Building></core:cityObjectMember>`
    );
  };
  const file = path.join(dir, 'LoD2_test.gml');
  fs.writeFileSync(file, object('house', '31001_1000') + object('bridge', '53001_1800') + object('roof', '51009_1610'));
  const official = await cityParts([file], to, () => true);
  const housesWith = (osm) => combineBuildings(osm.filter(Boolean), official).parts.map((part) => part.id);
  assert.deepEqual(housesWith([]).sort(), ['house', 'roof']);

  const mapped = (tags, metres) => {
    const geometry = [...corners, corners[0]].map(([x, y]) => utmToLatLon(e + metres + x, n + y, 32));
    return osmPart({ type: 'way', id: 'mapped', nodes: [1, 2, 3, 4, 1], tags, geometry }, to);
  };
  const onlyBridge = official.filter((part) => part.id === 'bridge');
  const besideBridge = (tags, metres) =>
    combineBuildings([mapped(tags, metres)].filter(Boolean), onlyBridge).parts.length;
  assert.equal(besideBridge({ building: 'service' }, 0), 0, 'a pier under the bridge is no tall house');
  assert.equal(
    besideBridge({ building: 'train_station', 'building:levels': '1' }, 0),
    1,
    'a low station under it stays',
  );
  assert.equal(besideBridge({ building: 'yes' }, 9), 1, 'a house at the edge of the bridge stays');
  assert.equal(besideBridge({ building: 'bridge' }, 30), 0, 'a mapped bridge is no house');
});
