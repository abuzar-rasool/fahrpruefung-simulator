import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BOX, BOX_ANGLES, bayDepth, boxAlong, boxPlaces, rowFrame, rowPoint, useBayTable } from '../../js/core/bays.js';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { boxNow, boxWay, startBox } from '../../js/sim/box-task.js';
import { EX, exLook, exStep } from '../../js/sim/examiner.js';
import { kerbContact } from '../../js/sim/kerb.js';
import { P } from '../../js/sim/player.js';
import { TR, mkVeh, placeOnLane, updatePlayerNav } from '../../js/sim/traffic.js';
import { packDir } from '../../tools/city_sources.js';
import { DT, putCar, useTown } from '../helpers/district.js';

const SPEED = 0.8;
const rowsOf = (id) => JSON.parse(fs.readFileSync(path.join(packDir(id), 'bays.json'), 'utf8'));
const degrees = (e) => Math.round((e.bay.angle * 180) / Math.PI);
const boxStreets = () => MAP.role.boxes.map((id) => MAP.edges[id]);
const faults = () => EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev);
const praise = () => EX.faults.filter((f) => f.sev === 0).map((f) => f.code);

test('every registered city has its own places for parking in a bay, square and at an angle', () => {
  for (const { id } of CITIES) {
    const table = rowsOf(id);
    assert.equal(table.id, id);
    useTown(id);
    const places = boxPlaces(MAP);
    assert.ok(places.length >= 5, `${id}: ${places.length} places`);
    assert.deepEqual(new Set(boxStreets().map(degrees)), new Set(BOX_ANGLES), id);
    for (const e of boxStreets()) {
      assert.equal(e.bay.depth, BOX.depth);
      assert.ok(e.bay.s0 > e.trimA && e.bay.s1 < e.len - e.trimB, `${id} ${e.id}: the row reaches into the junction`);
      if (e.oneway) assert.deepEqual([e.bay.side, degrees(e)], [1, 45], `${id} ${e.id}`);
    }
  }
});

test('every drive in every city leaves a place for each kind of parking in a bay, wherever its route goes', () => {
  for (const { id } of CITIES)
    for (const seed of [1, 2, 6, 11, 15]) {
      useTown(id, seed);
      assert.deepEqual(new Set(boxStreets().map(degrees)), new Set(BOX_ANGLES), `${id}, drive ${seed}`);
    }
});

test('a city whose files have no list of places finds some by the shape of its streets', () => {
  for (const { id } of CITIES) {
    useTown(id);
    useBayTable({ id, rows: [] });
    try {
      const places = boxPlaces(MAP);
      assert.ok(places.length >= 5, `${id}: ${places.length} places`);
      assert.deepEqual(new Set(places.map(({ angle }) => angle)), new Set(BOX_ANGLES), id);
    } finally {
      useBayTable(rowsOf(id));
    }
  }
});

function streetWith(angle) {
  useTown('frankfurt-kalbach');
  return boxStreets().find((e) => degrees(e) === angle);
}

function put({ x, z, h }, v, gear) {
  Object.assign(P, { x, z, h, v: Math.abs(v), sv: v, gear });
  updatePlayerNav(P);
  P.navEv.length = 0;
  exStep(DT);
}

function atRow(angle) {
  const e = streetWith(angle);
  const idx = e.bay.side > 0 ? 0 : 1;
  putCar(e, idx, e.lane[idx].len / 2, 0, 'exam');
  startBox(e);
  return { e, way: boxWay(e) };
}

const shifted =
  (e, along = 0, right = 0, turned = 0) =>
  (q) => {
    const F = rowFrame(e);
    return {
      x: q.x + F.tx * along - F.tz * right,
      z: q.z + F.tz * along + F.tx * right,
      h: q.h + turned,
    };
  };
const same = (q) => q;

function stand(q, seconds, gear = 'D', each = () => {}) {
  for (let t = 0; t < seconds; t += DT) {
    each();
    put(q, 0, gear);
  }
}
const lookRound = () => {
  exLook('mirror');
  exLook('shR');
  exLook('shL');
};

function parkIn({ way }, { look = true, signal = true, move = same } = {}) {
  const gear = way.backwards ? 'R' : 'D';
  P.ind = signal ? 1 : 0;
  stand(move(way.at(0)), 1, gear, look ? lookRound : undefined);
  for (let u = 0; u < way.len; u += SPEED * DT) put(move(way.at(u)), way.sign * SPEED, gear);
  P.ind = 0;
}
function driveOut({ way }, { look = true } = {}) {
  const gear = way.backwards ? 'D' : 'R';
  stand(way.at(way.len), 1, gear, look ? lookRound : undefined);
  for (let u = way.len; u > 0; u -= SPEED * DT) put(way.at(u), -way.sign * SPEED, gear);
  const { x, z, h } = way.at(0);
  for (let m = 0; m < 6 && EX.task; m += 1.5 * DT) put({ x: x + Math.cos(h) * m, z: z + Math.sin(h) * m, h }, 1.5, 'D');
}
const settle = ({ way }, move = same, seconds = 2) => stand(move(way.at(way.len)), seconds, 'N');

for (const [angle, how] of [
  [90, 'backwards into a square bay'],
  [45, 'forwards into an angled bay'],
])
  test(`parking ${how} and leaving it again is praised and has no fault`, () => {
    const at = atRow(angle);
    assert.equal(at.way.backwards, angle === 90);
    parkIn(at);
    settle(at);
    assert.deepEqual([faults(), praise()], [[], ['boxok']]);
    assert.equal(EX.task.phase, 'out');
    driveOut(at);
    assert.equal(EX.task, null);
    assert.deepEqual(faults(), []);
  });

test('the candidate may also drive forwards into the square bay', () => {
  const at = atRow(90);
  at.way = boxWay(at.e, false);
  parkIn(at);
  settle(at);
  assert.equal(EX.task.phase, 'out');
  assert.equal(EX.task.corrections, 0);
  assert.ok(boxNow(at.e).angle < 1);
});

for (const angle of BOX_ANGLES) {
  test(`parking at ${angle} degrees without looking round or signalling gets exactly these two faults`, () => {
    const at = atRow(angle);
    parkIn(at, { look: false, signal: false });
    settle(at);
    assert.deepEqual(faults().sort(), ['parkInd1', 'parkLook1']);
  });

  test(`a car over the line at ${angle} degrees has flaws or fails, by how far it stands over`, () => {
    for (const [over, wanted] of [
      [0.03, []],
      [0.15, ['boxMinor1']],
      [0.4, ['boxBad2']],
    ]) {
      const at = atRow(angle);
      parkIn(at);
      const free = -boxNow(at.e).line;
      const move = shifted(at.e, (free + over) / Math.sin(at.e.bay.angle));
      settle(at, move);
      stand(move(at.way.at(at.way.len)), 6, 'N');
      assert.deepEqual(faults(), wanted, `${over} m over the line`);
    }
  });
}

test('a car that sticks out into the road or stands askew is told so', () => {
  for (const [move, words] of [
    [(e) => shifted(e, 0, -1), /ragt in die Fahrbahn/],
    [(e) => shifted(e, 0, 0, 0.25), /steht schräg/],
    [(e) => shifted(e, BOX.wide), /nicht in der freien Parklücke/],
  ]) {
    const at = atRow(90);
    TR.parked = [];
    parkIn(at);
    settle(at, move(at.e), 27);
    const bad = EX.faults.find((f) => f.code === 'boxBad');
    assert.match(bad?.de || '', words);
  }
});

test('waiting halfway for another car is not judged as the end of the exercise', () => {
  const at = atRow(90);
  parkIn(at);
  const half = at.way.at(at.way.arc * 0.95);
  const { e } = at;
  const idx = e.bay.side > 0 ? 0 : 1;
  const behind = e.lane[idx].project(half.x, half.z).s - 25;
  const other = mkVeh('car');
  const wait = (seconds, busy) =>
    stand(half, seconds, 'R', () => {
      TR.veh = busy ? [other] : [];
      if (busy) placeOnLane(other, e, idx, behind);
      if (busy) other.v = 12;
    });
  wait(12, true);
  assert.equal(EX.task.phase, 'in');
  wait(5, false);
  assert.equal(EX.task.phase, 'in');
  wait(22, false);
  assert.equal(EX.task.phase, 'out');
  assert.deepEqual(faults(), ['boxBad2']);
});

test('two corrections are allowed and the third one fails', () => {
  for (const [corrections, wanted] of [
    [2, []],
    [3, ['boxBad2']],
  ]) {
    const at = atRow(90);
    parkIn(at);
    const { len } = at.way;
    for (let k = 0; k < corrections; k++) {
      for (let m = 0; m < 1; m += SPEED * DT) put(at.way.at(len - m), SPEED, 'D');
      for (let m = 1; m > 0; m -= SPEED * DT) put(at.way.at(len - m), -SPEED, 'R');
    }
    settle(at);
    assert.equal(EX.faults.filter((f) => f.code === 'boxBad').length, wanted.length, `${corrections} corrections`);
  }
});

test('driving past the free space fails the exercise and the drive goes on', () => {
  const { e } = atRow(90);
  const F = rowFrame(e);
  for (let along = -20; along < 25 && EX.task; along += 5 * DT)
    put({ ...rowPoint(F, along, -e.lw / 2), h: F.h }, 5, 'D');
  assert.deepEqual(faults(), ['boxBad2']);
  assert.match(EX.faults.at(-1).de, /vorbeigefahren/);
  assert.equal(EX.task, null);
  assert.equal(EX.phase, 'drive');
});

test('leaving the bay without looking round is a fault', () => {
  const at = atRow(90);
  parkIn(at);
  settle(at);
  stand(at.way.at(at.way.len), 6, 'D');
  driveOut(at, { look: false });
  assert.deepEqual(faults(), ['boxOut1']);
});

test('the kerb of a bay is behind the cars, not at the edge of the road', () => {
  const e = streetWith(90);
  const contact = (right) => {
    const F = rowFrame(e);
    putCar(e, e.bay.side > 0 ? 0 : 1, 60);
    Object.assign(P, rowPoint(F, boxAlong(e.bay, BOX.free, right), right), { h: F.h + e.bay.angle });
    updatePlayerNav(P);
    return kerbContact(P).worst.overlap;
  };
  assert.ok(contact(bayDepth(e.bay) / 2) < 0);
  assert.ok(contact(bayDepth(e.bay) - 1) > 0);
});
