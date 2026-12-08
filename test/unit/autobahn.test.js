import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, locate } from '../../js/core/map.js';
import { CW } from '../../js/core/carriageway.js';
import { LEVEL, heightAt, levelAt } from '../../js/core/levels.js';
import { town } from '../helpers/game.js';
import { useCity } from '../helpers/fingerprint.js';

const close = () => {
  MAP.city = false;
  MAP.cityOnly = false;
  MAP.town = undefined;
  MAP.built = false;
};

test('the real A 3 eastbound becomes the carriageway, from the Offenbacher Kreuz entry to the AS 53 exit lane', () => {
  try {
    useCity(1, 'exam');
    assert.ok(CW.on && !CW.straight);
    assert.equal(CW.laneE.length, 4);
    assert.equal(CW.accel, null, 'the entry adds a lane, it is not an acceleration lane');
    assert.ok(CW.decel[1] - CW.decel[0] >= 120, 'exit lane');
    const sIn = CW.exits['52'];
    assert.ok(CW.decel[1] - sIn > 5000 && CW.decel[1] - sIn < 6500, `${CW.decel[1] - sIn} m on the A 3`);
    assert.equal(CW.limitAt(sIn + 1000), Infinity);
    const exit = MAP.nodes[MAP.role.abExit];
    const f = CW.local(exit.x, exit.z);
    assert.ok(Math.abs(f.s - CW.decel[1]) < 1 && Math.abs(f.d) < 1);
    assert.equal(MAP.edges[MAP.role.abEntryRamp].kind, 'ramp');
    assert.equal(MAP.edges[MAP.role.exitRamp].kind, 'ramp');
    assert.equal(MAP.edges[MAP.role.exitRamp].na, exit);
  } finally {
    close();
  }
});

test('the full exam in the city drives onto the A 3 and leaves it at AS 53, then comes back through the Stadtwald', () => {
  try {
    useCity(2, 'exam');
    const ab = MAP.route.filter((st) => st.ab);
    assert.deepEqual(ab, [{ node: MAP.role.abEntry, out: MAP.role.exitRamp, ab: true }]);
    const k = MAP.route.indexOf(ab[0]);
    assert.equal(MAP.route[k - 1].out, MAP.role.abEntryRamp);
    assert.ok(MAP.route.slice(k).some((st) => MAP.edges[st.out].street === 'Waldstraße'));
    assert.ok(MAP.route.every((st) => st.ab || !CW.chain.includes(st.out)));
  } finally {
    close();
  }
});

test('bridges and tunnels give streets a level, and a car on one level is not placed on the street above or below', () => {
  try {
    useCity(1, 'exam');
    const up = MAP.edgeList.filter((e) => e.levels && e.levels.some(([, , l]) => l > 0));
    assert.ok(up.length > 20, `${up.length} streets with a bridge`);
    const e = up.find((q) => q.levels.some(([a, b]) => b - a > 20));
    const [a, b] = e.levels.find(([p, q]) => q - p > 20);
    const s = (a + b) / 2;
    assert.equal(levelAt(e, s), 1);
    assert.equal(heightAt(e, s), LEVEL.height);
    assert.ok(heightAt(e, a - 10) > 0 && heightAt(e, a - 10) < LEVEL.height);
    const q = e.poly.at(s);
    assert.equal(locate(q.x, q.z, 1, e).e, e);
    assert.notEqual(locate(q.x, q.z, 0)?.e, e);
  } finally {
    close();
  }
});

test('generated towns keep the straight Autobahn and have no levels', () => {
  town(3);
  assert.ok(CW.on && CW.straight);
  assert.deepEqual(CW.accel, [630, 880]);
  assert.ok(MAP.edgeList.every((e) => !e.levels));
});
