import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCENE_FIELDS,
  accidentHotspots,
  junctionScenes,
  parseAccidents,
  pattern,
  sceneOf,
  streetsAt,
  typicalHours,
} from '../../tools/city_accidents.js';
import { crossingKind, crossings, placesByRoad } from '../../tools/city_crossings.js';
import { bothWaysStreets, cyclistsBothWays } from '../../tools/city_cyclists.js';
import { countStations, edgeRefs, stationTraffic, streetTraffic } from '../../tools/city_traffic.js';
import { activeServices, csvCells, roadVehicle, transitStops, weekdaysOf } from '../../tools/city_transit.js';
import { municipalitiesAt, municipalitiesOf, stopName } from '../../tools/stop_names.js';
import { graphBox, graphProjection, inBox, plainStreet, streetIndex } from '../../tools/street_index.js';
import { mapQuery, onewayQuery, table, unionBox } from '../../tools/build_street_facts.js';

const NAMES = ['Hauptstraße', 'Querweg', '', 'Ringstraße'];
const graph = {
  id: 'toy',
  geo: [50.1, 8.7, 100, 50],
  names: NAMES,
  nodes: [
    [0, 0, 0],
    [400, 0, 0],
    [800, 0, 0],
    [400, 300, 0],
    [400, -300, 0],
    [0, 40, 0],
    [800, 40, 0],
    [1200, 0, 0],
  ],
  edges: [
    [0, 1, 'main', 0, 50, 0, []],
    [1, 2, 'main', 0, 50, 0, []],
    [1, 3, 'zone', 0, 30, 1, []],
    [4, 1, 'zone', 0, 30, 1, []],
    [5, 6, 'motorway', 1, 0, 2, []],
    [2, 7, 'main', 0, 50, 3, []],
  ],
};
const index = streetIndex(graph);
const { to, back } = graphProjection(graph);
const car = { car: true, bike: false, foot: false, severe: false, dark: false, wet: false, year: 2024, type: 3 };
const at = (x, z, more = {}) => ({ ...car, x, z, ...more });
const geo = (x, z) => {
  const p = back(x, z);
  return { lat: p.lat, lon: p.lon };
};

test('places on the earth and places in the game convert both ways', () => {
  const p = back(400, 300);
  const q = to(p.lat, p.lon);
  assert.ok(Math.hypot(q.x - 400, q.z - 300) < 1e-6);
  const box = graphBox(graph);
  assert.ok(inBox(box, p.lat, p.lon));
  const far = back(5000, 0);
  assert.ok(!inBox(box, far.lat, far.lon));
  assert.deepEqual(unionBox([box, box]), box);
});

test('the accident table is read by its column names, whatever their order in a year', () => {
  const p = geo(400, 0);
  const comma = (v) => String(v).replace('.', ',');
  const nineDigits = (v) => Number(String(v).slice(0, String(v).indexOf('.') + 10));
  const old =
    '﻿OID_;UJAHR;UMONAT;USTUNDE;UWOCHENTAG;UKATEGORIE;UART;UTYP1;IstRad;IstPKW;IstFuss;IstKrad;IstGkfz;ULICHTVERH;XGCSWGS84;YGCSWGS84;IstStrassenzustand\r\n' +
    `1;2021;11;17;3;2;5;2;1;1;0;0;1;2;${comma(p.lon)};${comma(p.lat)};1\r\n2;2021;1;8;2;3;2;6;0;1;0;0;0;0;9,99;53,55;0\r\n`;
  const recent =
    'UIDENTSTLAE;UJAHR;UMONAT;USTUNDE;UWOCHENTAG;UKATEGORIE;UART;UTYP1;ULICHTVERH;IstStrassenzustand;IstRad;IstPKW;IstFuss;IstKrad;IstGkfz;XGCSWGS84;YGCSWGS84;PLST\n' +
    `x;2025;6;7;2;3;6;4;1;0;0;0;1;1;0;${comma(p.lon)};${comma(p.lat)};1\n`;
  const [first, ...rest] = parseAccidents(old, graphBox(graph));
  assert.equal(rest.length, 0);
  assert.deepEqual(first, {
    lat: nineDigits(p.lat),
    lon: nineDigits(p.lon),
    year: 2021,
    severe: true,
    type: 2,
    kind: 5,
    hour: 17,
    weekday: 3,
    month: 11,
    dusk: false,
    dark: true,
    wet: true,
    bike: true,
    car: true,
    foot: false,
    motorbike: false,
    lorry: true,
  });
  const [second] = parseAccidents(recent, graphBox(graph));
  assert.deepEqual([second.year, second.severe, second.foot, second.car], [2025, false, true, false]);
  assert.deepEqual([second.dusk, second.dark, second.hour, second.motorbike], [true, false, 7, true]);
  assert.throws(() => parseAccidents('A;B\n1;2\n', graphBox(graph)), /without/);
});

test('accidents close to a junction count for the junction, the rest for their stretch of road', () => {
  const list = [
    ...[at(398, 2), at(380, -3), at(401, 25), at(402, -28)],
    ...[at(150, 1), at(180, -2), at(230, 0), at(700, 0)],
  ];
  const { spots, used } = accidentHotspots(index, list);
  assert.equal(used, 8);
  assert.deepEqual(
    spots.map((s) => [s.count, s.nodes, s.edge]),
    [
      [4, [1], -1],
      [3, [], 0],
    ],
  );
  assert.ok(Math.abs(spots[1].s - 186.7) < 0.1);
  assert.deepEqual(streetsAt(index, spots[0]), ['Hauptstraße', 'Querweg']);
});

test('accidents without a car or far from every street are no hotspot for a car driver', () => {
  const list = [at(400, 0, { car: false }), at(400, 1, { car: false }), at(200, 160), at(201, 160), at(202, 160)];
  assert.deepEqual(accidentHotspots(index, list), { spots: [], used: 0 });
});

test('a cyclist hit next to a motorway belongs to the street beside it', () => {
  const bikes = [600, 605, 610].map((x) => at(x, 21, { bike: true }));
  const cars = [600, 605, 610].map((x) => at(x, 21));
  assert.equal(accidentHotspots(index, bikes).spots[0].edge, 1);
  assert.equal(accidentHotspots(index, cars).spots[0].edge, 4);
});

test('the typical hours are the shortest time of day that holds two thirds of the accidents', () => {
  assert.deepEqual(typicalHours([8, 15, 14, 16, 15, 22]), { from: 14, to: 17 });
  assert.deepEqual(typicalHours([9, 9, 9, 9]), { from: 9, to: 10 });
  assert.deepEqual(typicalHours([8, 9, 10]), { from: -1, to: -1 }, 'three accidents have no typical time');
});

test('a trained junction tells who took part in the kind of accident it is known for, and when', () => {
  const when = { hour: 15, weekday: 4, month: 6, dusk: false, motorbike: false, lorry: false };
  const list = [
    ...[14, 15, 16].map((hour) => at(400, 0, { ...when, hour, bike: true })),
    at(400, 0, { ...when, hour: 7, weekday: 1, month: 12, dusk: true, bike: true, wet: true }),
    at(400, 0, { ...when, hour: 23, dark: true }),
    at(400, 0, { ...when, type: 6, bike: true }),
  ];
  const { spots } = accidentHotspots(index, list);
  const scenes = junctionScenes(spots, [{ hint: 'crossingBike' }], (hazard) => hazard.nodes.length > 0);
  assert.deepEqual(scenes, [{ spot: 0, ...sceneOf(list, 'crossingBike') }]);
  const [scene] = scenes;
  assert.deepEqual(Object.keys(scene).sort(), [...SCENE_FIELDS].sort());
  assert.deepEqual([scene.count, scene.bike, scene.from, scene.to, scene.workdays], [4, 4, 14, 17, 3]);
  assert.deepEqual([scene.winter, scene.dusk, scene.dark, scene.wet], [1, 1, 0, 1]);
  assert.deepEqual(
    junctionScenes(spots, [{ hint: 'crossingBike' }], () => false),
    [],
  );
});

test('nearby nodes of one wide junction are one hotspot, separate junctions stay apart', () => {
  const wide = {
    ...graph,
    nodes: [
      ...graph.nodes.slice(0, 1),
      [400, 0, 1],
      [440, 0, 1],
      ...graph.nodes.slice(3, 5),
      [440, 300, 0],
      [440, -300, 0],
      [900, 0, 0],
    ],
    edges: [
      [0, 1, 'main', 0, 50, 0, []],
      [1, 2, 'main', 0, 50, 0, []],
      [1, 3, 'zone', 0, 30, 1, []],
      [4, 1, 'zone', 0, 30, 1, []],
      [2, 5, 'zone', 0, 30, 1, []],
      [6, 2, 'zone', 0, 30, 1, []],
      [2, 7, 'main', 0, 50, 0, []],
    ],
  };
  const list = [at(399, 0), at(441, 0), at(438, 5)];
  assert.deepEqual(
    accidentHotspots(streetIndex(wide), list).spots.map((s) => s.nodes),
    [[1, 2]],
  );
  const unsignalled = { ...wide, nodes: wide.nodes.map(([x, z]) => [x, z, 0]) };
  assert.deepEqual(accidentHotspots(streetIndex(unsignalled), list).spots, []);
});

test('the main pattern is the most frequent accident type, and the more severe one when two are equal', () => {
  const list = [
    at(0, 0, { type: 6 }),
    at(0, 0, { type: 2, severe: true, bike: true }),
    at(0, 0, { type: 6, dark: true }),
  ];
  const found = pattern(list);
  assert.deepEqual([found.type, found.typeCount, found.typeBike, found.bike, found.dark], [6, 2, 0, 1, 1]);
  assert.equal(pattern(list.slice(0, 2)).type, 2);
});

test('crossings keep zebras, pedestrian lights and islands on the carriageway only', () => {
  assert.equal(crossingKind({ highway: 'crossing', crossing: 'uncontrolled' }), null);
  assert.equal(crossingKind({ highway: 'crossing', crossing: 'uncontrolled', 'crossing:markings': 'zebra' }), 'zebra');
  const node = (x, z, tags) => ({ type: 'node', ...geo(x, z), tags: { highway: 'crossing', ...tags } });
  const found = crossings(
    index,
    [
      node(100, 1, { crossing: 'zebra' }),
      node(106, -2, { 'crossing:island': 'yes' }),
      node(300, 0, { crossing: 'traffic_signals' }),
      node(300, 60, { crossing: 'zebra' }),
      node(100, 40, { crossing: 'zebra' }),
    ],
    to,
  );
  assert.deepEqual(
    found.map((c) => [c.edge, Math.round(c.s), c.kind]),
    [
      [0, 100, 0],
      [0, 300, 1],
    ],
  );
});

test('a playground is noted on every street it touches, a private one is not', () => {
  const ring = [geo(380, -200), geo(380, -12), geo(200, -12), geo(200, -200), geo(380, -200)];
  const way = (tags) => ({ type: 'way', geometry: ring, tags: { leisure: 'playground', ...tags } });
  assert.deepEqual(
    placesByRoad(index, [way({})], to).map((p) => [p.edge, p.kind]),
    [
      [0, 2],
      [3, 2],
    ],
  );
  assert.deepEqual(placesByRoad(index, [way({ access: 'private' })], to), []);
});

test('the sign lets cyclists ride against a one-way street, their own track beside it does not', () => {
  const open = [
    { 'oneway:bicycle': 'no' },
    { 'oneway:bicycle': 'no', 'cycleway:left': 'lane' },
    { cycleway: 'opposite' },
    { 'cycleway:left': 'opposite_lane' },
  ];
  const closed = [
    {},
    { 'oneway:bicycle': 'yes' },
    { cycleway: 'opposite_track' },
    { 'oneway:bicycle': 'no', 'cycleway:left': 'track' },
    { 'oneway:bicycle': 'no', 'cycleway:both': 'separate' },
  ];
  assert.deepEqual(open.map(cyclistsBothWays), [true, true, true, true]);
  assert.deepEqual(closed.map(cyclistsBothWays), [false, false, false, false, false]);
});

test('a one-way street is open to cyclists when most of it is, not because of the street beside it', () => {
  const corners = [
    [0, 0, 0],
    [400, 0, 0],
    [400, 5, 0],
    [0, 5, 0],
    [0, 100, 0],
    [400, 100, 0],
  ];
  const street = (a, b, oneway) => [a, b, 'zone', oneway, 30, 0, []];
  const edges = [street(0, 1, 1), street(2, 3, 1), street(4, 5, 1), street(0, 4, 0)];
  const oneWays = streetIndex({ ...graph, nodes: corners, edges });
  const way = (points, tags = {}) => ({
    type: 'way',
    tags: { highway: 'residential', oneway: 'yes', ...tags },
    geometry: points.map(([x, z]) => geo(x, z)),
  });
  const open = { 'oneway:bicycle': 'no' };
  const found = (...ways) => bothWaysStreets(oneWays, ways, to).map(({ edge }) => edge);
  const [there, back, long] = [
    [corners[0], corners[1]],
    [corners[2], corners[3]],
    [corners[4], corners[5]],
  ];
  assert.deepEqual(found(way(there, open), way(back)), [0]);
  assert.deepEqual(found(way(there), way(back, open)), [1]);
  assert.deepEqual(found(way([...there].reverse(), { ...open, oneway: '-1' })), [0]);
  const twoWays = (x) => [way([long[0], [x, 100]], open), way([[x, 100], long[1]])];
  assert.deepEqual(found(...twoWays(300)), [2]);
  assert.deepEqual(found(...twoWays(100)), []);
  assert.deepEqual(found(way([corners[0], corners[4]], { ...open, oneway: 'no' })), []);
});

const square = (gen, w, e) => ({
  properties: { gen },
  geometry: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [w, 50],
        [e, 50],
        [e, 50.2],
        [w, 50.2],
        [w, 50],
      ],
    ].map((ring) => [ring]),
  },
});
const municipalities = (...features) => municipalitiesOf({ features, numberMatched: features.length });
const TOWNS = municipalities(square('Frankfurt am Main', 8.6, 8.75));

const timetable = (visits) => ({
  stops: {
    west: { ...geo(100, 0), name: 'West', parent: '' },
    mid: { ...geo(250, 0), name: 'F Rathaus', parent: 'hall' },
    hall: { ...geo(250, 0), name: 'Frankfurt (Main) Rathaus', parent: '' },
    east: { ...geo(700, 0), name: 'East', parent: '' },
    end: { ...geo(1215, 0), name: 'Beyond the map', parent: '' },
  },
  visits,
});
test('a stop has the place and the name of the timetable and is on the right of its buses, one for each direction', () => {
  const stops = transitStops(
    index,
    timetable([
      ['mid', 'west', 'east', '10', 'bus', 600],
      ['mid', 'west', 'east', '2', 'bus', 630],
      ['mid', 'east', 'west', '10', 'bus', 600],
    ]),
    to,
    TOWNS,
  );
  assert.deepEqual(
    stops.map((s) => [s.side, Math.round(s.x), Math.round(s.z) + 0, s.name, s.lines, s.departures]),
    [
      [-1, 250, 0, 'Rathaus', ['10'], 1],
      [1, 250, 0, 'Rathaus', ['2', '10'], 2],
    ],
  );
});

test('a few rides that turn off elsewhere stay with the other rides of the same stop', () => {
  const crossing = streetIndex({
    ...graph,
    edges: [
      [0, 2, 'town', 0, 50, 0, []],
      [1, 3, 'town', 0, 50, 0, []],
    ],
  });
  const many = Array.from({ length: 20 }, (_, i) => ['mid', 'west', 'east', '10', 'bus', 500 + i]);
  const rides = timetable([...many, ['mid', 'west', 'corner', '11', 'bus', 640]]);
  rides.stops.corner = { ...geo(330, 260), name: 'Ecke' };
  const stops = transitStops(crossing, rides, to, TOWNS);
  assert.deepEqual(
    stops.map((s) => [s.edge, s.departures]),
    [[0, 21]],
  );
});

test('a stop in the middle of a square belongs to the next street in the direction of its buses', () => {
  const rides = timetable([['mid', 'west', 'east', '10', 'bus', 600]]);
  rides.stops.mid = { ...rides.stops.mid, ...geo(250, -80) };
  const [stop] = transitStops(index, rides, to, TOWNS);
  assert.deepEqual([stop.side, Math.round(stop.z)], [1, -80]);
  rides.stops.mid = { ...rides.stops.mid, ...geo(250, -160) };
  assert.deepEqual(transitStops(index, rides, to, TOWNS), []);
});

test('buses against a one-way street still count at their stop', () => {
  const oneWay = streetIndex({ ...graph, edges: [[0, 2, 'main', 1, 50, 0, []]] });
  const stops = transitStops(oneWay, timetable([['mid', 'east', 'west', '10', 'bus', 600]]), to, TOWNS);
  assert.deepEqual([stops.length, stops[0].side, stops[0].departures], [1, -1, 1]);
});

test('a tram stop in the middle of a divided road is on the left of its carriageway', () => {
  const divided = streetIndex({ ...graph, edges: [[0, 2, 'main', 1, 50, 0, []]] });
  const rides = timetable([['mid', 'west', 'east', '11', 'tram', 600]]);
  rides.stops.mid = { ...rides.stops.mid, ...geo(250, -8) };
  const [stop] = transitStops(divided, rides, to, TOWNS);
  assert.deepEqual([stop.side, stop.tram], [-1, 1]);
});

test('a ride delivered twice counts once, and rides at night do not count for the day', () => {
  const ride = ['mid', 'west', 'east', '10', 'bus', 600];
  const [stop] = transitStops(index, timetable([ride, ride, [...ride.slice(0, 5), 1430]]), to, TOWNS);
  assert.equal(stop.departures, 1);
});

test('a stop beyond the end of the mapped streets is left out', () => {
  assert.deepEqual(transitStops(index, timetable([['end', 'east', null, '10', 'bus', 600]]), to, TOWNS), []);
});

test('the timetable day follows the weekly calendar and its exceptions', () => {
  const calendar = [
    { service_id: 'a', monday: '0', thursday: '1', start_date: '20270111', end_date: '20270117' },
    { service_id: 'b', monday: '1', thursday: '1', start_date: '20270111', end_date: '20270117' },
  ];
  const exceptions = [
    { service_id: 'b', date: '20270114', exception_type: '2' },
    { service_id: 'c', date: '20270114', exception_type: '1' },
  ];
  assert.deepEqual([...activeServices(calendar, exceptions, '20270114')], ['a', 'c']);
  assert.deepEqual(weekdaysOf(calendar), ['20270112', '20270113', '20270114']);
  assert.deepEqual([3, 700, 900, 0, 1, 109].map(roadVehicle), ['bus', 'bus', 'tram', 'tram', null, null]);
  assert.deepEqual(csvCells('a,"b, ""c""",'), ['a', 'b, "c"', '']);
});

test('a stop name loses the platform and the direction', () => {
  assert.equal(stopName('Kaiserleistr. (Bst. 2) -> Nordring/Goethering'), 'Kaiserleistraße');
  assert.equal(plainStreet('Kaiserleistr.'), plainStreet('Kaiserleistraße'));
});

const nameIn = (town, text) => stopName(text, municipalities(square(town, 8, 9)));

test('a stop name loses its town in every way a timetable writes it', () => {
  const written = [
    ['Offenbach am Main', 'Offenbach (Main)-Zentrum Marktplatz/Berliner Str', 'Marktplatz/Berliner Straße'],
    ['Offenbach am Main', 'Offenbach (Main)-Offenbach Ost Rhönstraße', 'Rhönstraße'],
    ['Offenbach am Main', 'Offenbach (Main)-Bieberer Berg Heusenstammer Weg', 'Heusenstammer Weg'],
    ['Offenbach am Main', 'Offenbach am Main Carl-Legien-Straße', 'Carl-Legien-Straße'],
    ['Offenbach am Main', 'OF Marktplatz', 'Marktplatz'],
    ['Frankfurt am Main', 'Ffm Eschborner Landstraße West | Einstieg', 'Eschborner Landstraße West'],
    ['Mühlheim am Main', 'Mühlheim a.M. Hausener Weg', 'Hausener Weg'],
    ['Neu-Isenburg', 'Neu-Isenburg Pappelweg', 'Pappelweg'],
    ['Neu-Isenburg', 'Neu-Isenburg-Zeppelinheim Bahnhof', 'Bahnhof'],
    ['Bad Homburg v.d.Höhe', 'Bad Homburg v.d.H.-Ober-Eschbach Am Grünen Weg', 'Am Grünen Weg'],
    ['Hanau', 'Hanau-Steinheim (Main) Bahnhof', 'Bahnhof'],
    ['Nidderau', 'Nidderau-Eichen Nidderau-Eichen Bahnhof', 'Bahnhof'],
    ['Paderborn', 'Pb-Schl.Neuhaus, Schillerstr', 'Schillerstraße'],
    ['Garching b.München', 'Garching, Auweg', 'Auweg'],
    ['Neubiberg', 'Neubiberg,Brunhildenstr.', 'Brunhildenstraße'],
    ['Puchheim', 'Puchheim Bf, Benzstraße', 'Benzstraße'],
  ];
  for (const [town, text, name] of written) assert.equal(nameIn(town, text), name, text);
});

test('a stop keeps its whole name when the town belongs to it or nothing useful is left', () => {
  const kept = [
    ['Frankfurt am Main', 'Frankfurter Berg'],
    ['Eschborn', 'Eschborner Dreieck'],
    ['Neu-Isenburg', 'Isenburger Schloss'],
    ['Kronberg im Taunus', 'Kronberg (Taunus) Süd'],
    ['Karlsfeld', 'Karlsfeld (S) Ost'],
    ['Garching b.München', 'Garching'],
    ['Aschheim', 'Am Messesee'],
    ['Stahnsdorf', 'S Griebnitzsee'],
    ['Steinbach (Taunus)', 'St Josef'],
  ];
  for (const [town, text] of kept) assert.equal(nameIn(town, text), text);
});

test('the town of a stop is the one where it stands, with the neighbours behind the border', () => {
  const towns = municipalities(
    square('Offenbach am Main', 8.7, 8.8),
    square('Neu-Isenburg', 8.6, 8.7),
    square('Hanau', 8.9, 9),
  );
  const at = (lon) => municipalitiesAt(towns, { lat: 50.1, lon }).map(({ name }) => name);
  assert.deepEqual(at(8.65), ['Neu-Isenburg']);
  assert.deepEqual(at(8.69), ['Neu-Isenburg', 'Offenbach am Main']);
  assert.deepEqual(at(8.71), ['Offenbach am Main', 'Neu-Isenburg']);
  assert.equal(stopName('Neu-Isenburg Pappelweg', municipalitiesAt(towns, { lat: 50.1, lon: 8.71 })), 'Pappelweg');
  assert.equal(
    stopName('Hanau Freiheitsplatz', municipalitiesAt(towns, { lat: 50.1, lon: 8.65 })),
    'Hanau Freiheitsplatz',
  );
  assert.throws(() => municipalitiesOf({ features: [square('Hanau', 8, 9)], numberMatched: 2 }));
});

test('a stop beside a street of the next town loses the name of its own town', () => {
  const rides = timetable([['mid', 'west', 'east', '10', 'bus', 600]]);
  rides.stops.hall.name = 'Neu-Isenburg Rathaus';
  const { lon } = rides.stops.mid;
  const towns = municipalities(
    square('Neu-Isenburg', 8.6, lon + 0.0001),
    square('Frankfurt am Main', lon + 0.0001, 8.8),
  );
  assert.deepEqual(
    transitStops(index, rides, to, towns).map(({ name, edge }) => [name, edge]),
    [['Rathaus', 0]],
  );
});

test('a traffic count holds for its own street and spreads only along that street', () => {
  const line = (name, a, b) => ({
    name,
    perDay: 12000,
    points: [
      { x: a, z: 4 },
      { x: b, z: 4 },
    ],
  });
  const rows = streetTraffic(index, [line('Hauptstr.', 50, 350)], new Map());
  assert.deepEqual(rows, [
    { edge: 0, perDay: 12000, counted: 1 },
    { edge: 1, perDay: 12000, counted: 0 },
  ]);
  assert.deepEqual(streetTraffic(index, [line('Nebenstraße', 50, 350)], new Map()), []);
});

test('a motorway takes the count of the nearest station on the same road', () => {
  const geometry = [geo(0, 40), geo(400, 40), geo(800, 40)];
  const refs = edgeRefs(index, [{ type: 'way', geometry, tags: { highway: 'motorway', ref: 'A 661' } }], to);
  assert.deepEqual([...refs], [[4, 'A 661']]);
  const row = (id, zone, number, perDay, x) => {
    const p = geo(x, 40);
    return [id, 'HE', 'A', number, zone, perDay, String(p.lat).replace('.', ','), String(p.lon).replace('.', ',')].join(
      ';',
    );
  };
  const head = 'DZ_Nr;Land_Code;Str_Kl;Str_Nr;Str_Zus;DTV_Kfz_W_Q;Koor_WGS84_N;Koor_WGS84_E';
  const text = [head, row(1, '', 661, '113.481', 300), row(2, '', 3, '150.565', 350), row(3, '', 661, '', 400)].join(
    '\n',
  );
  assert.deepEqual(stationTraffic(index, countStations([text], to), refs), [{ edge: 4, perDay: 113481, counted: 1 }]);
});

test('the map queries ask for the box only, and a table holds whole numbers in the order of its fields', () => {
  for (const query of [mapQuery, onewayQuery])
    assert.match(
      query({ s: 50, w: 8, n: 51, e: 9 }),
      /^\[out:json\]\[timeout:180\]\[bbox:50\.00000,8\.00000,51\.00000,9\.00000\];/,
    );
  assert.deepEqual(table(['x', 'name'], [{ name: 'a', x: -0.4, extra: 1 }]), {
    fields: ['x', 'name'],
    rows: [[0, 'a']],
  });
});
