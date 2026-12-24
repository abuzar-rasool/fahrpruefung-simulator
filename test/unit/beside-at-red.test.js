import test from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../../js/data/cities.js';
import { P } from '../../js/sim/player.js';
import { situationOf } from '../../js/sim/situations.js';
import { trafficInit } from '../../js/sim/traffic.js';
import { useRoute } from '../helpers/mock-test.js';
import { laneTo, waitWithCyclist, waysAtLights } from '../helpers/red-light.js';

const PLACES = 3;
const COMES_FROM = 28;

const usual = ({ out, outIdx }) => !out.vb && out.lane[outIdx].len > 30;
const longEnough = (c) => laneTo(c).len > COMES_FROM + 15 && usual(c);
const besideCycleLane = (c) => situationOf('bikeRight').who(c);
const cyclistIsGone = (bike) => !!bike.lastConn && !bike.conn;
const followsClose = (_, seconds) => seconds > 3.5;

function goesFirst({ beside, first, faults }, where) {
  assert.ok(beside > 1, `${where}: beside the learner for ${beside.toFixed(1)} s`);
  assert.equal(first, 'cyclist', where);
  assert.deepEqual(faults, [], where);
}

function isOneMistake({ beside, faults }, where) {
  assert.ok(beside > 1, `${where}: beside the learner for ${beside.toFixed(1)} s`);
  assert.deepEqual(
    faults.filter((fault) => !fault.startsWith('crash')),
    ['rowH2'],
    where,
  );
}

const CYCLE_LANE = { fits: besideCycleLane, options: { onCycleLane: true, metres: 12 } };
const CASES = [
  { name: 'turning right in front of a cyclist on the cycle lane is one mistake', ...CYCLE_LANE, check: isOneMistake },
  { name: 'waiting for a cyclist on the cycle lane is right', ...CYCLE_LANE, goes: cyclistIsGone, check: goesFirst },
  { name: 'turning right close behind the cyclist is right', ...CYCLE_LANE, goes: followsClose, check: goesFirst },
];

const citiesWith = new Map(CASES.map(({ name }) => [name, 0]));
const cities = CITIES.filter(({ mockTest }) => mockTest);
for (const city of cities)
  for (const { name, fits, options, goes, check } of CASES)
    test(`${city.id}: ${name}`, (t) => {
      useRoute(city, 1);
      trafficInit(P);
      let tried = 0;
      for (const c of waysAtLights().filter((way) => longEnough(way) && fits(way))) {
        const seen = waitWithCyclist(c, { ...options, goes });
        if (!seen.found) continue;
        check(seen, c.id);
        if (++tried === PLACES) break;
      }
      if (tried) citiesWith.set(name, citiesWith.get(name) + 1);
      else t.skip('no such place');
    });

test('the examples above cover every case in at least three cities', () => {
  for (const [name, count] of citiesWith) assert.ok(count >= 3, `${name}: ${count}`);
});
