import assert from 'node:assert/strict';
import test from 'node:test';
import { DT } from '../../js/core/state.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { stopText, watchStops } from '../helpers/longest-stop.js';

function go(stops, seconds, v, street) {
  P.v = v;
  P.e = street ? { street } : null;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    EX.t += DT;
    stops.step();
  }
}

test('The big drives name the longest stop, when it began and the street', () => {
  EX.t = 0;
  const stops = watchStops();
  go(stops, 10, 8, 'Hafenstraße');
  go(stops, 40, 0, 'Hafenstraße');
  go(stops, 20, 8, 'Mainstraße');
  go(stops, 184, 0, 'Mainstraße');
  go(stops, 5, 8, 'Mainstraße');
  go(stops, 60, 0, 'Ludwigstraße');
  assert.equal(stopText(stops.longest), 'longest stop 184 s@70 Mainstraße');
});
