import test from 'node:test';
import assert from 'node:assert/strict';
import { APP } from '../../js/ui/actions.js';
import { readTowns } from '../../js/ui/city-search.js';
import { canRequest, requestTown, wasRequested } from '../../js/ui/city-request.js';
import { GERMAN_TOWNS } from '../../js/data/german-towns.js';

const towns = readTowns(GERMAN_TOWNS);
const named = (name) => towns.filter((town) => town.name === name);

function tab() {
  const kept = {};
  globalThis.sessionStorage = {
    getItem: (key) => kept[key] ?? null,
    setItem: (key, value) => {
      kept[key] = value;
    },
  };
  return kept;
}

function statistics(on) {
  const sent = [];
  APP.takesRequests = () => on;
  APP.requestCity = (name) => {
    if (on) sent.push(name);
    return on;
  };
  return sent;
}

test('a missing city is asked for once in each tab, by its official name only', () => {
  const kept = tab();
  const sent = statistics(true);
  const [hamburg] = named('Hamburg');
  assert.deepEqual([canRequest(hamburg), wasRequested(hamburg)], [true, false]);
  assert.equal(requestTown(hamburg), true);
  assert.equal(requestTown(hamburg), true);
  assert.deepEqual(sent, ['Hamburg']);
  assert.equal(wasRequested(hamburg), true);
  assert.deepEqual(kept, { fahrsimRequests: '["Hamburg"]' });
});

test('two towns of the same name are told apart by their state', () => {
  tab();
  const sent = statistics(true);
  const both = named('Lichtenau');
  assert.equal(both.length, 2);
  for (const town of both) assert.equal(requestTown(town), true);
  assert.equal(new Set(sent).size, 2);
  for (const name of sent) assert.match(name, /^Lichtenau, \p{L}/u);
});

test('without the statistics nothing can be asked for and nothing is remembered', () => {
  const kept = tab();
  const sent = statistics(false);
  const [bremen] = named('Bremen');
  assert.equal(canRequest(bremen), false);
  assert.equal(requestTown(bremen), false);
  assert.equal(wasRequested(bremen), false);
  assert.deepEqual([sent, kept], [[], {}]);
});
