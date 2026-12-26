import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, yieldsTo } from '../../js/core/map.js';
import { ms } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { range } from '../../js/sim/situations.js';
import { useTown } from '../helpers/district.js';
import { PLACES, drivesOn, oneDrive } from '../helpers/meetings.js';
import { useSceneTown } from '../helpers/scene-town.js';

const START = 20;
const PER_KIND = 2;
const HARD = -5;
const STOPS = [
  { kmh: 14, brake: 3 },
  { kmh: 23, brake: 5 },
];

const laneTo = (c) => c.appr || c.lead || c.in.lane[c.inIdx];
const forCars = (c) => !c.bike && !c.far && !c.closed && !c.in.noAI && !c.out.noAI && c.in !== c.out;
const longEnough = (c) => forCars(c) && laneTo(c).len > START + 1;
const leadsInto = (own) => (c) => c.out === own.in && c.outIdx === own.inIdx && c.in !== own.out;
const KINDS = [
  (own) => own.node.type === 'rvl' && longEnough(own),
  (own) => own.node.type === 'prio' && longEnough(own),
  (own) => ['rvl', 'prio'].includes(own.node.type) && laneTo(own).len < 6,
];

function startsAt(own) {
  if (longEnough(own)) return { first: own, metres: START };
  const first = (own.inIdx ? own.in.nb : own.in.na).conns.filter(longEnough).find(leadsInto(own));
  return first && { first, metres: START + first.poly.len + laneTo(own).len };
}
function placeAt(own, bike) {
  const start = startsAt(own);
  const its = own.node.conns.find((c) => forCars(c) && laneTo(c).len > 85 && yieldsTo(own, c) && range(c, own));
  if (!start || !its) return null;
  const [way] = range(its, own);
  return {
    ...{ from: start.first.in.id, fromDir: start.first.inIdx, to: own.out.id, back: START },
    ...{ on: its.in.id, dir: its.inIdx, goes: its.out.id, kmh: bike ? 17 : 28, bike },
    ...{ way, metres: start.metres + way, inside: range(own, its)[0] },
  };
}
function placesOf(kind) {
  const found = [];
  for (const n of MAP.nodeList.filter(({ conns, paired }) => conns && !paired)) {
    const ways = n.conns.filter((own) => forCars(own) && kind(own));
    const place = ways.map((own) => placeAt(own, found.length % 2 === 1)).find(Boolean);
    if (place) found.push(place);
  }
  const each = Math.max(1, Math.floor(found.length / PER_KIND));
  const middle = Math.floor(each / 2);
  return found.filter((_, k) => k % each === middle).slice(0, PER_KIND);
}

function meet(place, learner, later = 0) {
  return oneDrive(place, learner, ms(place.kmh) * (place.metres / ms(learner.kmh) + later) - place.inside);
}
function meetings(id, learners) {
  useTown(id);
  return KINDS.flatMap(placesOf).flatMap((place) =>
    learners(place).map((learner) => {
      const { blamed, crash, at } = meet(place, learner);
      const other = `${place.bike ? 'cyclist' : 'car'} from ${place.on} to ${place.goes}`;
      return {
        name: `${place.from} to ${place.to} at ${learner.kmh} km/h, ${other}: ${blamed}`,
        blamed: blamed.length > 0,
        inFront: crash || at.some(({ acc }) => acc < HARD),
      };
    }),
  );
}
const names = (all) => all.map(({ name }) => name);

for (const { id } of CITIES) {
  test(`${id}: who stops just before the way of somebody who goes first gets no priority fault`, () => {
    const all = meetings(id, ({ way }) => STOPS.map((stop) => ({ ...stop, pastLine: way - 1 })));
    assert.ok(all.length > 0);
    assert.deepEqual(names(all.filter(({ blamed }) => blamed)), []);
  });

  test(`${id}: who drives in front of somebody who goes first gets the priority fault`, () => {
    const inFront = meetings(id, () => drivesOn(15)).filter((one) => one.inFront);
    assert.ok(inFront.length > 0);
    assert.deepEqual(names(inFront.filter(({ blamed }) => !blamed)), []);
  });
}

test('a car that can only just stop before a learner who drives on: the serious fault', () => {
  useSceneTown();
  const blamed = [86, 90, 94].map((metres) => oneDrive(PLACES.fromTheRight, ...drivesOn(15), metres).blamed);
  assert.deepEqual(blamed, [['row'], ['row'], ['row']]);
});

test('a cyclist who stops without braking hard, while the learner rolls on: the serious fault', () => {
  useTown('bamberg');
  const own = MAP.nodeList.flatMap(({ conns }) => conns || []).find(({ id }) => id === 'q215>q46');
  const blamed = [-0.4, -0.3, -0.2].map((later) => meet(placeAt(own, true), ...drivesOn(9), later).blamed);
  assert.deepEqual(blamed, [['row'], ['row'], ['row']]);
});
