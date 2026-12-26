import test from 'node:test';
import assert from 'node:assert/strict';
import { squareStream } from '../../js/render/square-stream.js';
import { rectDistance } from '../../js/render/squares.js';

const range = { statics: 500, roads: 900, roadsDrop: 1200 };
const STEPS = 60;

function setup({ has = () => true, stepMs = 0.1 } = {}) {
  const log = { placed: [], dropped: [], forgot: 0, now: 0 };
  const tiles = {
    has,
    forget: () => log.forgot++,
    *build(key) {
      for (let k = 0; k < STEPS; k++) {
        log.now += stepMs;
        yield;
      }
      return [key];
    },
  };
  const roads = squareStream({
    builders: [tiles],
    range,
    place: (key, made) => {
      assert.deepEqual(made, [key]);
      log.placed.push(key);
    },
    drop: (key) => log.dropped.push(key),
    clock: () => log.now,
  });
  return { roads, log };
}

function missing(roads, p, reach) {
  const out = [];
  for (let i = -60; i <= 60; i++)
    for (let j = -60; j <= 60; j++)
      if (rectDistance(i, j, p.x, p.z) < reach && !roads.built.has(i + ',' + j)) out.push(i + ',' + j);
  return out;
}

test('the area in view is complete before the first picture', () => {
  const { roads } = setup();
  const p = { x: 100, z: 100 };
  assert.equal(roads.arrive(p), true);
  assert.deepEqual(missing(roads, p, range.statics), []);
});

test('after a jump the road at the car is there at once and the rest of the view follows in a few short pictures', () => {
  const { roads, log } = setup();
  roads.arrive({ x: 100, z: 100 });
  for (const p of [
    { x: 5000, z: -3000 },
    { x: 5400, z: -3000 },
    { x: -4000, z: 200 },
  ]) {
    const toward = { x: p.x + 135, z: p.z };
    let before = log.now;
    assert.equal(roads.arrive(p, toward), true);
    assert.ok(log.now - before < 61, 'first picture ' + (log.now - before));
    assert.deepEqual(missing(roads, p, 100), []);
    let pictures = 0;
    while (missing(roads, p, range.statics).length) {
      before = log.now;
      assert.equal(roads.step(p, toward, 1, true), true);
      assert.ok(log.now - before < 61, 'later picture ' + (log.now - before));
      assert.ok(++pictures < 4);
    }
    before = log.now;
    assert.equal(roads.step(p, toward, 1), false);
    assert.ok(log.now - before <= 1.11);
  }
  assert.equal(new Set(log.placed).size, log.placed.length);
});

test('when the map around a waiting car comes later, its road is there in the next picture', () => {
  let loaded = 0;
  const { roads, log } = setup({ has: (key) => Math.abs(Number(key.split(',')[0])) < loaded });
  loaded = 8;
  roads.arrive({ x: 100, z: 100 });
  const p = { x: 5000, z: 100 };
  roads.arrive(p);
  roads.step(p, p, 1);
  assert.deepEqual(missing(roads, p, 1).length, 1, 'this part of the map is not loaded yet');
  loaded = 40;
  roads.mapGrew();
  assert.equal(roads.arrive(p), true);
  assert.deepEqual(missing(roads, p, 100), []);
  for (let picture = 0; picture < 100 && !roads.idle(); picture++) {
    roads.arrive(p);
    roads.step(p, p, 1);
  }
  assert.deepEqual(missing(roads, p, range.statics), []);
  const { length } = log.placed;
  roads.mapGrew();
  assert.equal(roads.arrive(p), false, 'nothing is missing, so nothing is built again');
  assert.equal(log.placed.length, length);
});

test('on a slow computer the road at the car is still complete in the first picture', () => {
  const { roads } = setup({ stepMs: 5 });
  roads.arrive({ x: 100, z: 100 });
  const p = { x: 5120, z: -3072 };
  roads.arrive(p);
  assert.deepEqual(missing(roads, p, 100), []);
  assert.notDeepEqual(missing(roads, p, range.statics), []);
});

test('at 200 km/h every tile is finished before it can be seen, in small slices', () => {
  const { roads, log } = setup();
  const p = { x: 0, z: 0 };
  roads.arrive(p);
  let longest = 0;
  for (let frame = 0; frame < 60 * 180; frame++) {
    p.x += 200 / 3.6 / 60;
    p.z += 0.2;
    assert.equal(roads.arrive(p), false);
    const before = log.now;
    roads.step(p, { x: p.x + 135, z: p.z }, 1, frame % 3 > 0);
    longest = Math.max(longest, log.now - before);
    if (frame % 20 === 0) assert.deepEqual(missing(roads, p, range.statics), [], 'frame ' + frame);
  }
  assert.ok(longest <= 1.11, 'longest slice ' + longest);
  assert.ok(log.dropped.length > 100);
  assert.ok(roads.built.size < 100, roads.built.size + ' tiles kept');
});

test('a tile that would be seen too early gets more time, even in a busy picture', () => {
  const { roads, log } = setup({ stepMs: 0.5 });
  const p = { x: 0, z: 0 };
  roads.arrive(p);
  while (!roads.idle()) roads.step(p, p, 1);
  for (let k = 0; k < 12; k++) {
    p.x += 60;
    roads.arrive(p);
  }
  const before = log.now;
  roads.step(p, p, 1, true);
  assert.ok(log.now - before >= 4);
});

test('nothing is built twice or outside the city, and the helper data goes when all is done', () => {
  const { roads, log } = setup({ has: (key) => !key.includes('-') });
  const p = { x: 10, z: 10 };
  roads.arrive(p);
  while (!roads.idle()) roads.step(p, p, 1);
  roads.step(p, p, 1);
  roads.step(p, p, 1);
  assert.equal(log.forgot, 1);
  assert.equal(new Set(log.placed).size, log.placed.length);
  assert.ok(log.placed.every((key) => !key.includes('-')));
});

test('a jump in the middle of a tile leaves no half tile behind', () => {
  const { roads, log } = setup();
  const p = { x: 0, z: 0 };
  roads.arrive(p);
  roads.step(p, p, 1);
  assert.equal(roads.idle(), false);
  const placed = log.placed.length;
  roads.arrive({ x: 90, z: 0 });
  while (!roads.idle()) roads.step({ x: 90, z: 0 }, { x: 90, z: 0 }, 1);
  assert.ok(log.placed.length > placed);
  assert.equal(new Set(log.placed).size, log.placed.length);
  assert.deepEqual(missing(roads, { x: 90, z: 0 }, range.roads), []);
});

test('every builder of a square gets its turn, and hears when the square goes or is left half built', () => {
  const heard = [];
  const builder = (name, has) => ({
    has,
    forget: () => heard.push(name + ' forget'),
    drop: (key) => heard.push(`${name} drop ${key}`),
    *build(key) {
      let whole = false;
      try {
        yield;
        whole = true;
        return [`${name} ${key}`];
      } finally {
        if (!whole) heard.push(`${name} left ${key}`);
      }
    },
  });
  const placed = new Map();
  const squares = squareStream({
    builders: [builder('road', () => true), builder('signs', (key) => key === '0,0')],
    range,
    place: (key, made) => placed.set(key, made),
    drop: (key) => placed.delete(key),
    clock: () => 0,
  });
  squares.arrive({ x: 1, z: 1 });
  assert.deepEqual(placed.get('0,0'), ['road 0,0', 'signs 0,0']);
  assert.deepEqual(placed.get('1,0'), ['road 1,0']);
  squares.step({ x: 1, z: 1 }, { x: 1, z: 1 }, -1);
  squares.arrive({ x: 90000, z: 1 });
  assert.equal(heard.filter((line) => line.startsWith('road left')).length, 1);
  assert.ok(heard.includes('road drop 0,0') && heard.includes('signs drop 0,0'));
  assert.equal(placed.has('0,0'), false);
});
