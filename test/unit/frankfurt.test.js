import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CITIES, CITY_BY_ID, CITY_GROUPS } from '../../js/data/cities.js';
import { MAP, START, buildPieceMap, cityGraphUrl, pinTown, setCityGraph, townFromSearch } from '../../js/core/map.js';
import { activitySites } from '../../js/core/activities.js';
import { discoverSpots } from '../../js/sim/spots.js';
import { stationEntrances } from '../../tools/city_places.js';

const ROOT = path.join(import.meta.dirname, '..', '..');
const PACKS = [
  { id: 'frankfurt', minNodes: 450, minEdges: 600, minParts: 10000, expectTram: true },
  { id: 'frankfurt-kalbach', minNodes: 250, minEdges: 320, minParts: 4000, expectTram: false },
  { id: 'frankfurt-rebstock', minNodes: 200, minEdges: 240, minParts: 3000, expectTram: false },
];

test('city registry groups Frankfurt test centers cleanly and routes all Frankfurt URLs to district mode', () => {
  assert.ok(CITIES.length >= 4);
  assert.equal(CITY_BY_ID.offenbach.profile, 'exam');
  const ffmGroup = CITY_GROUPS.find((g) => g.id === 'frankfurt');
  assert.ok(ffmGroup);
  assert.equal(ffmGroup.areas.length, 3);
  for (const id of ['frankfurt-kalbach', 'frankfurt-rebstock', 'frankfurt']) {
    assert.equal(CITY_BY_ID[id].profile, 'district');
    assert.equal(townFromSearch(`?town=${id}&city=1`), id);
    assert.equal(cityGraphUrl(id), `towns/${id}/v1/graph.json`);
  }
  const prev = { town: MAP.town, city: MAP.city, cityOnly: MAP.cityOnly, seed: MAP.seed };
  try {
    pinTown('?town=frankfurt-kalbach&city=1&seed=7', { town: 'offenbach', city: true });
    assert.equal(MAP.town, 'frankfurt-kalbach');
    assert.equal(MAP.city, true);
    assert.equal(MAP.cityOnly, true);
  } finally {
    Object.assign(MAP, prev);
  }
});

for (const pack of PACKS)
  test(`published ${pack.id} district builds cleanly with real LoD2 buildings, activities, and learning spots`, () => {
    const dir = path.join(ROOT, 'public', 'towns', pack.id, 'v1');
    const graph = JSON.parse(fs.readFileSync(path.join(dir, 'graph.json'), 'utf8'));
    const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    assert.equal(graph.id, pack.id);
    assert.ok(graph.nodes.length >= pack.minNodes, `${pack.id} nodes ${graph.nodes.length}`);
    assert.ok(graph.edges.length >= pack.minEdges, `${pack.id} edges ${graph.edges.length}`);
    if (pack.expectTram) assert.ok(Array.isArray(graph.tram) && graph.tram.length >= 20);
    assert.ok(index.buildings.parts >= pack.minParts, `${pack.id} parts ${index.buildings.parts}`);
    assert.ok(index.buildings.tiles.length >= 12);
    const prev = { town: MAP.town, city: MAP.city, cityOnly: MAP.cityOnly, built: MAP.built };
    try {
      setCityGraph(graph);
      Object.assign(MAP, { town: pack.id, city: true, cityOnly: true, built: false });
      const sim = buildPieceMap(7);
      assert.ok(sim);
      const sites = activitySites(sim.edgeList);
      assert.ok(sites.length >= 3, `${pack.id} activities ${sites.length}`);
      const spots = discoverSpots(MAP, START);
      assert.ok(spots.length >= 4, `${pack.id} spots ${spots.length}`);
      const z30 = spots.find((s) => s.id === 'zone30');
      if (z30) assert.equal(z30.limit, 30, `${pack.id} zone30 limit ${z30.limit}`);
      const m50 = spots.find((s) => s.id === 'main50');
      if (m50) assert.ok(m50.limit >= 50, `${pack.id} main50 limit ${m50.limit}`);
    } finally {
      Object.assign(MAP, prev);
    }
  });

test('station entrances distinguish U-Bahn and S-Bahn badges deterministically', () => {
  const elements = [
    {
      type: 'node',
      id: 1,
      lat: 50.11,
      lon: 8.67,
      tags: { railway: 'station', name: 'Willy-Brandt-Platz', station: 'subway' },
    },
    { type: 'node', id: 2, lat: 50.1101, lon: 8.6701, tags: { railway: 'subway_entrance', subway: 'yes' } },
    {
      type: 'node',
      id: 3,
      lat: 50.1102,
      lon: 8.6702,
      tags: { railway: 'subway_entrance', train: 'yes', name: 'Taunusanlage' },
    },
  ];
  const to = (lat, lon) => ({ x: (lon - 8.67) * 71000, z: -(lat - 50.11) * 111000 });
  const out = stationEntrances(elements, to, () => true);
  assert.equal(out.length, 2);
  assert.equal(out[0].symbol, 'U');
  assert.equal(out[0].name, 'Willy-Brandt-Platz');
  assert.equal(out[1].symbol, 'S');
  assert.equal(out[1].name, 'Taunusanlage');
});
