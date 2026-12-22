import test from 'node:test';
import assert from 'node:assert/strict';
import { placeText, whereabouts } from '../../js/core/whereabouts.js';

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
