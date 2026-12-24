import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAP, START, buildMap, setCityGraph } from '../../js/core/map.js';
import { EXAM, outsideSeconds } from '../../js/core/exam-route.js';
import { routeSeconds } from '../../js/core/exam-tasks.js';
import { ROUND, knowsTown } from '../../js/core/exam-round.js';
import { hyp } from '../../js/core/util.js';
import { CITY_GRAPH, useCity } from '../helpers/fingerprint.js';
import { closeCity } from '../helpers/exam-drive.js';

const graph = JSON.parse(fs.readFileSync(CITY_GRAPH, 'utf8'));
const landRoads = graph.edges.flatMap((e, i) => (e && e[2] === 'land' ? [i] : []));
const withLimits = { ...graph, limits: { outside: landRoads, unsure: [] } };

function drive(seed) {
  setCityGraph(withLimits);
  Object.assign(MAP, { town: graph.id, city: true, cityOnly: true, seed, built: false, route: [] });
  buildMap();
  return MAP.route;
}

test('a city that knows its town limits plans round trips that differ and end near the start', () => {
  try {
    const routes = new Set();
    for (let seed = 1; seed <= 6; seed++) {
      const route = drive(seed);
      const label = `seed ${seed}`;
      const start = MAP.edges[START.edge];
      assert.ok(knowsTown(MAP), label);
      const secs = routeSeconds(MAP, start, 0, route, 0);
      assert.ok(secs >= EXAM.shortest && secs <= ROUND.latest, `${label}: ${secs} s`);
      assert.ok(outsideSeconds(MAP, start, route) > 0, `${label}: leaves the town`);
      const home = start.poly.at(start.len / 2);
      const last = MAP.edges[route.at(-1).out];
      const end = last.poly.at(last.len / 2);
      assert.ok(hyp(end.x - home.x, end.z - home.z) <= ROUND.homeFar, `${label}: ends near the start`);
      const tasks = route.filter((st) => st.task).map((st) => st.task);
      assert.equal(new Set(tasks).size, 3, `${label}: ${tasks}`);
      assert.ok(['rev', 'last'].includes(tasks.at(-1)), `${label}: ${tasks}`);
      for (const { task, out } of route)
        if (task === 'box') assert.ok(MAP.edges[out].bay.boxes, `${label}: parking bay`);
      for (const { task, out } of route)
        if (task === 'gb') assert.ok(MAP.edges[out].limit >= ROUND.braking, `${label}: braking`);
      const zone = route.map((st) => MAP.edges[st.out]).filter((e) => e.kind === 'zone');
      assert.ok(zone.reduce((sum, e) => sum + e.len, 0) >= EXAM.zone, `${label}: 30 zone`);
      routes.add(route.map((st) => st.out).join());
    }
    assert.equal(routes.size, 6);
    const first = drive(3).map((st) => st.out);
    assert.deepEqual(
      drive(3).map((st) => st.out),
      first,
    );
  } finally {
    closeCity();
  }
});

test('a city without town limits keeps its plan', () => {
  try {
    useCity(1, 'city');
    assert.equal(knowsTown(MAP), false);
  } finally {
    closeCity();
  }
});
