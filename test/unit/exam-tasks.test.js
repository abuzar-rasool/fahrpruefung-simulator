import test from 'node:test';
import assert from 'node:assert/strict';
import { CW } from '../../js/core/carriageway.js';
import { EXAM, autobahnSeconds } from '../../js/core/exam-route.js';
import { latestSeconds, longestSeconds, routeSeconds } from '../../js/core/exam-tasks.js';
import { ROUND } from '../../js/core/exam-round.js';
import { MAP, START } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { closeCity } from '../helpers/exam-drive.js';
import { useTown } from '../helpers/district.js';

const ON_THE_WAY = ['gb', 'turn', 'box'];
const AT_THE_END = ['last', 'rev'];
const seedsOf = ({ profile }) => (profile === 'district' ? 25 : 6);

test('a round trip out of town is never planned longer than a mock test may be', () => {
  assert.ok(ROUND.latest <= latestSeconds());
});

test('a driver who needs 9 % longer than planned still finishes every mock test', () => {
  for (const seconds of [longestSeconds(), ROUND.latest, EXAM.autobahn.latest]) assert.ok(seconds * 1.09 <= EXAM.max);
});

function assertDrivable(route, label) {
  let at = MAP.edges[START.edge];
  for (const st of route) {
    const ways = MAP.nodes[st.node].connMap[at.id] || [];
    if (!st.back && !st.ab)
      assert.ok(
        ways.some((c) => c.out.id === st.out && !c.bike),
        `${label}: no way from ${at.id} over ${st.node} to ${st.out}`,
      );
    at = MAP.edges[st.out];
  }
}

for (const city of CITIES)
  test(`every mock test in ${city.id} has three basic exercises: two of braking, turning and a bay, then reversing`, () => {
    try {
      for (let seed = 1; seed <= seedsOf(city); seed++) {
        useTown(city.id, seed);
        const { route, info } = MAP;
        const label = `${city.id} seed ${seed}`;
        const tasks = route.filter((st) => st.task).map((st) => st.task);
        assert.equal(tasks.length, 3, `${label}: ${tasks}`);
        assert.ok(AT_THE_END.includes(route.at(-1).task), `${label}: ${tasks}`);
        assert.equal(new Set(tasks.filter((task) => ON_THE_WAY.includes(task))).size, 2, `${label}: ${tasks}`);
        const seconds = routeSeconds(MAP, MAP.edges[START.edge], 0, route, autobahnSeconds(CW));
        assert.ok(seconds <= longestSeconds() && seconds >= EXAM.shortest, `${label}: ${seconds} s`);
        assert.ok(Math.abs(seconds - info.route.min * 60) < 5, `${label}: ${seconds} s, ${info.route.min} min`);
        for (const { task, out, node } of route) {
          const e = MAP.edges[out];
          if (task === 'box') assert.equal(e.bay.side > 0 ? e.na.id : e.nb.id, node, `${label}: bay on the left`);
          if (task === 'gb') assert.equal(out, MAP.role.gb, label);
          if (task === 'last') assert.ok(e.bay.gap && out === MAP.role.park, label);
        }
        if (tasks.includes('box')) assert.ok(info.route.tags.includes('box'), label);
        assertDrivable(route, label);
      }
    } finally {
      closeCity();
    }
  });
