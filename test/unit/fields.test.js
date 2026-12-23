import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { JUNCTION_FIELDS, STREET_FIELDS, VEHICLE_FIELDS, WAY_FIELDS } from '../../js/core/fields.js';
import { CITIES } from '../../js/data/cities.js';
import { AP } from '../../js/sim/autopilot.js';
import { TR } from '../../js/sim/traffic.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { closeCity } from '../helpers/exam-drive.js';
import { town } from '../helpers/game.js';
import { realTown } from '../helpers/real-town.js';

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
