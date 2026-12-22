import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { partOfTown, placeText, streetLabel, streetLabelStep, whereabouts } from '../../js/core/whereabouts.js';
import { CITY_GRAPH } from '../helpers/fingerprint.js';

function town() {
  const node = () => ({ arms: [] });
  const [a, b, c, d, side] = [node(), node(), node(), node(), node()];
  const road = (street, na, nb, len) => {
    const e = { street, na, nb, len };
    na.arms.push({ e });
    nb.arms.push({ e });
    return e;
  };
  const west = road('Waldstraße', a, b, 80);
  const middle = road('Waldstraße', b, c, 60);
  road('Bieberer Straße', c, d, 90);
  road('Hof', a, side, 20);
  return { west, middle };
}

test('a place is named by its street and the nearest street that crosses it', () => {
  const { west, middle } = town();
  assert.deepEqual(whereabouts(west, 10), { street: 'Waldstraße', cross: 'Hof' });
  assert.deepEqual(whereabouts(middle, 50), { street: 'Waldstraße', cross: 'Bieberer Straße' });
  assert.deepEqual(whereabouts(west, 75), { street: 'Waldstraße', cross: 'Bieberer Straße' });
});

test('a far crossing is left out and a nameless road has no place', () => {
  const { west } = town();
  assert.deepEqual(whereabouts(west, 40, 30), { street: 'Waldstraße', cross: '' });
  assert.equal(whereabouts({ na: null, nb: null, len: 50 }, 5), null);
  assert.equal(whereabouts(undefined), null);
  assert.deepEqual(placeText(null), ['', '']);
  assert.deepEqual(placeText({ street: 'Waldstraße', cross: '' }), ['Waldstraße', 'Waldstraße']);
  assert.deepEqual(placeText({ street: 'Waldstraße', cross: 'Hof' }), ['Waldstraße, nahe Hof', 'Waldstraße, near Hof']);
});

test('the part of town is named only where it is clear', () => {
  const { areas } = JSON.parse(fs.readFileSync(CITY_GRAPH, 'utf8'));
  const [, x, z] = areas.find(([name]) => name === 'Westend');
  assert.equal(partOfTown(areas, x + 50, z), 'Westend');
  const [, northX, northZ] = areas.find(([name]) => name === 'Nordend');
  assert.equal(partOfTown(areas, (x + northX) / 2, (z + northZ) / 2), null, 'on the border');
  assert.equal(partOfTown(areas, 9000, 9000), '', 'far outside');
  assert.equal(partOfTown([], 0, 0), '');
});

test('the street label waits until the car is really on another street and never shows an old part of town', () => {
  const label = streetLabel();
  const at = (t, street, area = null) => {
    const { street: s, area: a } = streetLabelStep(label, street, area, t);
    return [s, a];
  };
  assert.deepEqual(at(0, 'Waldstraße', 'Westend'), ['Waldstraße', 'Westend']);
  assert.deepEqual(at(5, 'Hof', 'Zentrum'), ['Waldstraße', 'Westend'], 'just crossing');
  assert.deepEqual(at(6, 'Waldstraße'), ['Waldstraße', 'Westend']);
  assert.deepEqual(at(10, 'Hof'), ['Waldstraße', 'Westend']);
  assert.deepEqual(at(11.6, 'Hof'), ['Hof', '']);
  assert.deepEqual(at(12, 'Hof', 'Zentrum'), ['Hof', 'Zentrum']);
  assert.deepEqual(at(13, 'Hof', ''), ['Hof', '']);
  assert.deepEqual(at(20, ''), ['Hof', '']);
  assert.deepEqual(at(22, ''), ['', ''], 'a road without a name shows nothing');
  assert.deepEqual(at(0, 'Hof'), ['Hof', ''], 'a new drive starts afresh');
});
