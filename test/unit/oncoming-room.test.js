import test from 'node:test';
import assert from 'node:assert/strict';
import { roomBetween } from '../../js/core/forks.js';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { closeOncoming, waysToGiveWay } from '../../tools/lane_room.js';
import { useTown } from '../helpers/district.js';

const LEAST_WAY = 3;
const TOUCH = 0.2;
const ROUNDED = 0.05;
const ROOM_TO_CHANGE = 8.5;
const LINES_TOO_CLOSE_ON_THE_MAP = ['q3026 and q3049 in offenbach', 'q5849 and q5850 in paderborn'];

test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

test('the room between two cars is the gap between their sides, and less than nothing when they overlap', () => {
  const car = { x: 0, z: 0, dx: 1, dz: 0 };
  const oncoming = (z, x = 0) => ({ x, z, dx: -1, dz: 0 });
  assert.equal(roomBetween(car, oncoming(2.5)).toFixed(2), '0.65');
  assert.equal(roomBetween(car, oncoming(1.5)).toFixed(2), '-0.35');
  assert.equal(roomBetween(car, oncoming(0, 6)).toFixed(2), '1.40');
});

function betweenKerbs(e) {
  const inside = [e.na, e.nb].map((n) => {
    const own = n.arms.find((a) => a.e === e);
    const reach = n.arms.map((o) => {
      const across = Math.abs(own.d.x * o.d.z - own.d.z * o.d.x);
      return across > 0.3 ? (o.e.hw + e.hw * (own.d.x * o.d.x + own.d.z * o.d.z)) / across : 0;
    });
    return Math.max(0, ...reach);
  });
  return e.len - inside[0] - inside[1];
}
const lanesKeepTheirLength = (e) => e.len - e.trimA - e.trimB > ROOM_TO_CHANGE;

for (const { id } of CITIES) {
  test(`${id}: oncoming cars do not touch where a street splits in two`, () => {
    useTown(id);
    const touching = closeOncoming(MAP)
      .filter(({ a, b, room }) => room < -TOUCH && lanesKeepTheirLength(a) && lanesKeepTheirLength(b))
      .map(({ a, b }) => `${a.id} and ${b.id} in ${id}`)
      .filter((pair) => !LINES_TOO_CLOSE_ON_THE_MAP.includes(pair));
    assert.deepEqual(touching, []);
  });

  test(`${id}: a street before a give-way line has at least ${LEAST_WAY} m, or all the room between the kerbs`, () => {
    useTown(id);
    const short = waysToGiveWay(MAP)
      .filter(({ e, metres }) => metres < Math.min(LEAST_WAY, betweenKerbs(e)) - ROUNDED)
      .map(({ e, metres }) => `${e.id} ${metres.toFixed(1)} m, ${betweenKerbs(e).toFixed(1)} m between the kerbs`);
    assert.deepEqual(short, []);
  });
}
