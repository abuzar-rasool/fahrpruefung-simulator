import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from '../../js/data/cities.js';
import { streetsOf } from '../../js/ui/area-map.js';
import {
  KIND_LINES,
  findNames,
  linesOf,
  nameAt,
  placeNames,
  rankOf,
  shortName,
  streetNames,
  streetOfSpot,
} from '../../js/ui/map-names.js';
import { straightPart } from '../../js/ui/spot-map.js';

const HERE = { x: 0, z: 0 };
const graphOf = ({ id, version }) =>
  JSON.parse(readFileSync(new URL(`../../public/towns/${id}/v${version}/graph.json`, import.meta.url), 'utf8'));
const firstNames = (query, names) => findNames(query, names).map(({ name }) => name[0]);
const street = (name, x, z) => nameAt('street', [name, name], x, z, 3);

test('names of stations lose the city and say what they are', () => {
  const cities = ['Musterstadt', 'Neustadt'];
  for (const [name, wanted] of [
    ['Musterstadt (Main) Hauptbahnhof', 'Hauptbahnhof'],
    ['Musterstadt am Main Ost', 'Bahnhof Ost'],
    ['Neustadt-Süd', 'Bahnhof Süd'],
    ['Neustadt Neustädter Berg', 'Bahnhof Neustädter Berg'],
    ['Hauptbahnhof (tief)', 'Hauptbahnhof'],
    ['Südbahnhof', 'Südbahnhof'],
    ['Am Zoo', 'Station Am Zoo'],
    ['Neustadt', 'Station Neustadt'],
  ])
    assert.equal(shortName(name, 'station', cities), wanted, name);
  assert.equal(shortName('Städtisches Klinikum Musterstadt', 'hospital', cities), 'Städtisches Klinikum');
  assert.equal(shortName('RW Musterstadt', 'stadium', []), 'RW Musterstadt');
  assert.equal(shortName('Neustadt-Arena', 'stadium', cities), 'Neustadt-Arena');
});

test('well-known places come before the others', () => {
  assert.equal(rankOf('station', 1, 'Hauptbahnhof'), 1);
  assert.equal(rankOf('station', 1, 'Station Am Zoo'), 2);
  assert.equal(rankOf('square', 1), 1);
  assert.equal(rankOf('museum', 1), 2);
  assert.equal(rankOf('hospital', 0), 2);
  assert.equal(rankOf('square', 0), 3);
});

test('a street, district or place is found however it is written', () => {
  const names = [
    nameAt('district', ['Bürgel', 'Bürgel'], 0, 0),
    nameAt('station', ['Bahnhof Ost', 'Bahnhof Ost'], 900, 0),
    nameAt('hospital', ['Städtisches Klinikum', 'Städtisches Klinikum'], 0, 900),
    street('Bürgeler Straße', 100, 0),
    street('Große Gasse', 0, 100),
    street('Am Markt', 50, 50),
    street('Markwaldstraße', 60, 50),
    street('Waldstraße', 70, 50),
  ];
  for (const query of ['Bürgel', 'burgel', 'buergel', 'BÜRG'])
    assert.equal(firstNames(query, names)[0], 'Bürgel', query);
  for (const query of ['Waldstraße', 'waldstr', 'Waldstr.', 'wald strasse', 'waldstrasse'])
    assert.equal(firstNames(query, names)[0], 'Waldstraße', query);
  assert.equal(firstNames('grosse g', names)[0], 'Große Gasse');
  assert.equal(firstNames('am markt', names)[0], 'Am Markt');
  assert.deepEqual(firstNames('waldstr', names), ['Waldstraße', 'Markwaldstraße']);
  assert.deepEqual(firstNames('krankenhaus', names), ['Städtisches Klinikum'], 'by what it is');
  assert.deepEqual(firstNames('station', names), ['Bahnhof Ost']);
  assert.deepEqual([firstNames('  ', names), firstNames('zzz', names)], [[], []]);
  assert.deepEqual(linesOf(names[3], names), ['Straße nahe Bürgel', 'Street near Bürgel']);
  assert.deepEqual(linesOf(names[0], names), KIND_LINES.district);
  assert.deepEqual(linesOf({ ...names[3], kind: 'test' }, names), KIND_LINES.test);
});

for (const city of CITIES)
  test(`the names of ${city.id} come from its map alone`, () => {
    const graph = graphOf(city);
    const roads = streetsOf(graph, HERE, city.id);
    const streets = streetNames(roads);
    const named = new Set(
      roads.filter(({ kind, street: own }) => own && !/motorway|ramp/.test(kind)).map((e) => e.street),
    );
    assert.deepEqual(new Set(streets.map(({ name }) => name[0])), named, 'every street can be found');
    const ids = streets.map(({ id }) => id);
    assert.equal(new Set(ids).size, ids.length);
    for (const one of streets.slice(0, 40)) {
      assert.equal(findNames(one.name[0], streets)[0].name[0], one.name[0]);
      assert.equal(streetOfSpot(streets, one.name[0], one.x, one.z), one);
    }
    const places = placeNames(graph, { shift: HERE, roads, cities: [] });
    for (const { kind, name } of places) assert.ok(KIND_LINES[kind] && name.every(Boolean), name[0]);
  });

test('places without a street nearby and doubles are left out', () => {
  const road = { kind: 'zone', bb: [0, 100, 0, 0], poly: { project: (x, z) => ({ dist: Math.hypot(x - 50, z) }) } };
  const landmarks = [
    ['Muster Ost', 'station', 10, 0, 0],
    ['Muster Ost', 'station', 60, 0, 1],
    ['Weit weg', 'museum', 5000, 0, 1],
    ['Unbekannt', 'volcano', 10, 0, 1],
  ];
  const names = placeNames({ landmarks }, { shift: { x: 5, z: 0 }, roads: [road], cities: ['Muster'] });
  assert.deepEqual(
    names.map(({ name, rank, x }) => [name[0], rank, x]),
    [['Bahnhof Ost', 1, 65]],
  );
  assert.deepEqual(placeNames({ landmarks }, { shift: HERE, roads: [road], cities: [], canStart: () => false }), []);
});

test('a street name is written where the street is straight', () => {
  const line = Array.from({ length: 21 }, (_, i) => ({ x: i * 10, z: i * 5 }));
  const part = straightPart(line, line[10], 80);
  assert.ok(Math.abs(part.turn - Math.atan2(5, 10)) < 0.001);
  assert.ok(part.off < 0.01 && part.reach > 70);
  const corner = [...line, ...Array.from({ length: 20 }, (_, i) => ({ x: 200, z: 100 + i * 10 }))];
  assert.ok(straightPart(corner, { x: 200, z: 100 }, 80).off > 10);
  assert.equal(straightPart(line, { x: 900, z: 900 }, 50), null);
});
