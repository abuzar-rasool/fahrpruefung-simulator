import fs from 'node:fs';
import path from 'node:path';
import { decodeBuildingTile } from '../js/core/tiles.js';
import { PLACES } from '../js/data/places.js';
import { JUNCTIONS } from '../js/data/hotspots.js';
import { riverPieces } from '../js/render/river.js';

const STEP = 4;
const WET = 12;
const SQUARE = 512;
const TESTS = 10;

const tileFile = (dir, i, j) => path.join(dir, `t_${i}_${j}.bin`);

function groundOf(dir, tiles) {
  const count = { trees: 0, lamps: 0, houses: 0, water: 0 };
  const water = new Map();
  for (const [i, j] of tiles) {
    const { parts, ground } = decodeBuildingTile(new Uint8Array(fs.readFileSync(tileFile(dir, i, j))));
    count.houses += parts.length;
    if (!ground) continue;
    count.trees += ground.trees.length / 2;
    count.lamps += ground.lamps.length / 2;
    count.water += ground.water.length;
    if (ground.water.length)
      water.set(i + ',' + j, { river: riverPieces(ground.water), decks: riverPieces(ground.decks) });
  }
  return { count, water };
}

export function streetsInWater(M, water) {
  const found = [];
  for (const e of M.edgeList) {
    const high = (s) => (e.levels || []).some(([a, b, level]) => level && s > a - WET && s < b + WET);
    let wet = 0;
    for (let s = STEP; s < e.len - STEP; s += STEP) {
      const { x, z } = e.poly.at(s);
      const at = water.get(Math.floor(x / SQUARE) + ',' + Math.floor(z / SQUARE));
      wet = at && !high(s) && at.river.inWater(x, z) && !at.decks.inWater(x, z) ? wet + STEP : 0;
      if (wet < WET) continue;
      found.push({ name: e.street || 'no name', x: Math.round(x), z: Math.round(z) });
      break;
    }
  }
  return found;
}

function testsOf(cells) {
  const tests = {};
  for (const name of fs.readdirSync(cells)) {
    const [, id] = name.match(/^test_(.+)_\d+\.json$/) || [];
    if (id) tests[id] = (tests[id] || 0) + 1;
  }
  return tests;
}

const FACTS_AGAIN = 'A source gave nothing: look at the step facts in the log and build the city again';
const sourceRows = (facts) =>
  facts
    ? [
        ['accident and danger places', facts.hazards.length, FACTS_AGAIN],
        ['stops with a timetable', facts.stops.length, FACTS_AGAIN],
        ['streets with traffic counts', facts.traffic.size, FACTS_AGAIN],
      ]
    : [];

export function everything(M, pack, record, { cells, registered = false } = {}) {
  const { graph, dir, index } = pack;
  const { count, water } = groundOf(dir, index.buildings.tiles);
  const centres = record.starts
    ? record.starts.filter(({ test }) => test).length
    : Number(record.startConfirmed !== false);
  const places = PLACES.filter((place) => place.pack === graph.id).length;
  const bridges = M.edgeList.filter((e) => (e.levels || []).some(([, , level]) => level > 0)).length;
  const lit = graph.lit ? graph.lit.yes.length + graph.lit.no.length : 0;
  const rows = [
    ['streets', M.edgeList.length, 'Build the map again'],
    ['signs', graph.msigns?.list.length || 0, 'Build the map again: OpenStreetMap or Mapillary must give signs'],
    ['traffic lights', M.nodeList.filter((n) => n.type === 'light').length, 'Check the lights in tools/build_city.js'],
    ['streets with lamp data', lit, graph.relation && `Run npm run city:add -- ${record.id} --graph`],
    ['houses', count.houses, 'Check the building source in tools/city_sources.js'],
    ['trees', count.trees, 'Check the tree source in tools/city_sources.js'],
    ['bus stops', (graph.streetPoints || []).filter(([kind]) => kind === 'bus').length, 'Build the map again'],
    ['test centres', centres, 'Find a source that names the test centre and write it into the record'],
    ...sourceRows(pack.facts),
    ['bridges', bridges],
    ['rivers and lakes', count.water],
    ['tram tracks', graph.tram?.length || 0],
  ];
  if (registered) {
    rows.push(
      ['starting places', places, 'Add one to js/data/places.js'],
      ['practice junctions', JUNCTIONS[graph.id]?.length || 0, `Run npm run city:register -- ${record.id}`],
    );
  }
  const tests = cells ? testsOf(cells) : null;
  const few = tests ? (record.starts || []).filter(({ id, test }) => test && (tests[id] || 0) < TESTS) : [];
  if (tests) rows.push(['mock tests', Object.values(tests).reduce((a, b) => a + b, 0), 'Make the cells again']);
  return {
    rows: rows.map(([name, n, todo]) => ({ name, count: Math.round(n), needed: !!todo, todo })),
    wet: streetsInWater(M, water),
    few: few.map(({ id, name }) => ({ name: name || id, tests: tests[id] || 0 })),
  };
}

export function checkEverything(M, pack, record, out, options) {
  const { rows, wet, few } = everything(M, pack, record, options);
  for (const { name, count, needed, todo } of rows) if (needed && !count) out.bad(`The city has no ${name}`, todo);
  if (wet.length)
    out.bad(
      `${wet.length} streets lie in the water: ${wet.map(({ name, x, z }) => `${name} ${x}/${z}`).join(', ')}`,
      'The bridge is missing in the map: look at the place in OpenStreetMap',
    );
  for (const { name, tests } of few)
    out.bad(`${name} has ${tests} of ${TESTS} mock tests`, 'Look at the roads around the test centre');
  return rows;
}
