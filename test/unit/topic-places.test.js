import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { onRing, ringExit } from '../../js/core/roundabouts.js';
import { enoughPlaces } from '../../js/core/topic-round.js';
import { TOPICS, goalOf } from '../../js/data/topics.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { connFor } from '../../js/sim/examiner.js';
import { placesFor } from '../../js/sim/topic-places.js';
import { TR } from '../../js/sim/traffic.js';
import { useTown } from '../helpers/district.js';
import { useCity } from '../helpers/fingerprint.js';

const EVERY = TOPICS.map(({ id }) => id);
const OFFERED = {
  offenbach: EVERY,
  frankfurt: ['left', 'right', 'giveway', 'zebra', 'basics'],
  'frankfurt-kalbach': ['left', 'right', 'rvl', 'roundabout', 'giveway', 'narrow', 'zebra', 'basics'],
  'frankfurt-rebstock': ['left', 'right', 'giveway', 'narrow', 'basics'],
};
const use = (town) => (town === 'offenbach' ? useCity(1, 'exam') : useTown(town, 1));

function followsRoads({ spot, way }) {
  let e = MAP.edges[spot.edgeId];
  assert.equal(way[0], e.id);
  for (const { node, out, back } of spot.plan) {
    if (back) return;
    const n = MAP.nodes[node];
    assert.ok(e.na === n || e.nb === n, `${e.id} reaches ${node}`);
    const c = connFor(n, e, out);
    assert.ok(c && !c.closed, `${e.id} leads into ${out}`);
    e = c.out;
  }
}

for (const [town, topics] of Object.entries(OFFERED))
  test(`${town} offers a topic only where the real map has enough places for it`, () => {
    use(town);
    const places = Object.fromEntries(EVERY.map((id) => [id, placesFor(MAP, id, START)]));
    assert.deepEqual(
      EVERY.filter((id) => enoughPlaces(places[id])),
      topics,
    );
    for (const topic of TOPICS)
      for (const place of places[topic.id]) {
        assert.ok(place.name.every(Boolean), place.id);
        assert.ok(goalOf(topic, place.kind).flat().every(Boolean), place.id);
        assert.equal(place.way.at(-1), place.task ? place.way.at(-1) : place.finish.edge, place.id);
        if (place.ab) continue;
        followsRoads(place);
        assert.ok(place.metres === 0 || (place.metres > 130 && place.metres < 700), `${place.id}: ${place.metres} m`);
      }
  });

test('a roundabout place names the exit that the examiner announces, and no place starts inside a roundabout', () => {
  for (const town of Object.keys(OFFERED)) {
    use(town);
    for (const { id, kind, spot } of EVERY.flatMap((topic) => placesFor(MAP, topic, START))) {
      if (!spot.edgeId) continue;
      assert.equal(onRing(MAP.edges[spot.edgeId]), false, id);
      if (!kind.startsWith('exit')) continue;
      const enter = spot.plan.findIndex(({ out }) => onRing(MAP.edges[out]));
      const from = MAP.edges[spot.plan[enter - 1]?.out || spot.edgeId];
      assert.equal(kind, 'exit' + ringExit(spot.plan.slice(enter), from), id);
    }
  }
});

test('the Autobahn sessions use every way on and off the A 3 that the map has', () => {
  use('offenbach');
  const places = placesFor(MAP, 'autobahn', START);
  const named = (kind) => places.filter((place) => place.kind === kind).map((place) => place.name[0]);
  assert.deepEqual(named('join').sort(), ['A 3, Auffahrt Hanau', 'A 3, Auffahrt Offenbach']);
  assert.deepEqual(
    new Set(named('leave')),
    new Set(['Obertshausen', 'Hanau', 'Offenbach'].map((q) => 'A 3, Ausfahrt ' + q)),
  );
  assert.deepEqual(new Set(places.map(({ ab }) => ab)), new Set(Object.keys(MAP.ab.list)));
  for (const { kind, spot } of places) assert.ok(kind === 'leave' ? spot.v * 3.6 > 90 : spot.v * 3.6 > 50);
});

test('a simple town without real streets has no topics', () => {
  const town = { ...MAP, info: { ...MAP.info, city: null } };
  assert.deepEqual(
    EVERY.flatMap((id) => placesFor(town, id, START)),
    [],
  );
});

test('the person for a zebra exercise that was left early does not turn up in the next drive', () => {
  use('frankfurt-kalbach');
  const { spot, stage } = placesFor(MAP, 'zebra', START)[0];
  const waiting = { ...stage, ahead: -1 };
  const personComes = () => {
    waiting.ahead = Infinity;
    TR.pedT = Infinity;
    driveStep(1 / 60, {}, null);
    return TR.peds.some((p) => p.zebra);
  };
  startSimDrive('free', true, { ...spot, stage: waiting });
  assert.equal(personComes(), true);
  waiting.ahead = -1;
  startSimDrive('free', true, { ...spot, stage: waiting });
  startSimDrive('free', true, { ...spot, plan: null });
  assert.equal(personComes(), false);
});
