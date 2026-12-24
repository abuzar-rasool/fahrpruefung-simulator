import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP } from '../../js/core/map.js';
import {
  CELL_JUNCTION_FIELDS,
  CELL_STREET_FIELDS,
  JUNCTION_FIELDS,
  PLAYER_FIELDS,
  STREET_FIELDS,
  VEHICLE_FIELDS,
  WAY_FIELDS,
} from '../../js/core/fields.js';
import { decodeCell, prepareView, runSlice } from '../../js/core/world-cells.js';
import { CITIES } from '../../js/data/cities.js';
import { AP } from '../../js/sim/autopilot.js';
import { P } from '../../js/sim/player.js';
import { RUN } from '../../js/sim/situation-plan.js';
import { TR } from '../../js/sim/traffic.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { closeCity } from '../helpers/exam-drive.js';
import { town } from '../helpers/game.js';
import { useRoute } from '../helpers/mock-test.js';
import { driveWithCare, placesOnMap } from '../helpers/planned-place.js';
import { realTown } from '../helpers/real-town.js';
import { gridTown } from '../helpers/world.js';
import { bakeWorld, cellText } from '../../tools/split_world.js';

const order = (o) => Object.keys(o).join(' ');

function checkFields(kinds) {
  const unnamed = [];
  for (const [kind, fields, list] of kinds) {
    assert.ok(list.length > 0, `no ${kind}`);
    const others = list.filter((o) => order(o) !== order(fields));
    const names = new Set(others.flatMap((o) => Object.keys(o).filter((k) => !(k in fields))));
    unnamed.push(...[...names].map((name) => `${kind}: ${name}`));
    assert.ok(names.size > 0 || !others.length, `${kind}: a field was deleted, set it to undefined`);
  }
  assert.deepEqual(unnamed, [], 'name these fields in js/core/fields.js');
}

function checkAfterSeconds(seconds) {
  startSimDrive('demo');
  for (let k = 0; k < seconds * 60; k++) driveStep(1 / 60, {}, null);
  checkFields([
    ['street', STREET_FIELDS, MAP.edgeList],
    ['junction', JUNCTION_FIELDS, MAP.nodeList],
    ['way', WAY_FIELDS, MAP.nodeList.flatMap((n) => n.conns)],
    ['vehicle', VEHICLE_FIELDS, [...TR.veh, AP.g]],
  ]);
}

for (const { id } of CITIES)
  test(`${id}: all streets, junctions, ways and cars have the same fields`, () => {
    realTown(id);
    checkAfterSeconds(20);
    closeCity();
  });

test('generated town: all streets, junctions, ways and cars have the same fields', () => {
  for (const seed of [1, 7, 21]) {
    town(seed);
    checkAfterSeconds(20);
  }
});

test('streets, junctions and ways that come in cells have the same fields', () => {
  const graph = { ...gridTown(), bumps: [[3, 'table', 505, 270]], surfaces: { cobblestone: [5] } };
  graph.signalCrossings = [[526, 270]];
  const { world, records } = bakeWorld(graph);
  const finish = (job) => runSlice(job, () => true).value;
  const cells = world.keys.map((key) => [key, finish(decodeCell(key, cellText(records, key)))]);
  const view = finish(prepareView(world, null, new Map(cells)))();
  checkFields([
    ['street', CELL_STREET_FIELDS, view.edgeList],
    ['junction', CELL_JUNCTION_FIELDS, view.nodeList],
    ['way', WAY_FIELDS, view.nodeList.flatMap((n) => n.conns)],
  ]);
});

test('every field that the game sets on the car of the player has a name in the list', () => {
  const js = path.join(import.meta.dirname, '..', '..', 'js');
  const files = fs.readdirSync(js, { recursive: true }).filter((file) => file.endsWith('.js'));
  const set = files.flatMap((file) => [
    ...fs.readFileSync(path.join(js, file), 'utf8').matchAll(/\bP\.(\w+)\s*(?:=(?![=>])|[-+*/]=|\+\+|--|\?\?=|\|\|=)/g),
  ]);
  assert.ok(set.length > 100);
  const unnamed = new Set(set.map(([, name]) => name).filter((name) => !(name in PLAYER_FIELDS)));
  assert.deepEqual([...unnamed, ...Object.keys(P).filter((name) => !(name in PLAYER_FIELDS))], []);
});

test('the cars that come for a traffic situation have the same fields as all others', () => {
  useRoute(
    CITIES.find(({ mockTest }) => mockTest),
    1,
  );
  const watch = () => RUN.now && checkFields([['vehicle', VEHICLE_FIELDS, RUN.now.actors]]);
  const [planned] = placesOnMap('rvlRight');
  assert.equal(driveWithCare(planned, { watch }).state, 'met');
});
