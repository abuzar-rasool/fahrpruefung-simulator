import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { Poly } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { driveStep } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { TR } from '../../js/sim/traffic.js';
import { DT, driveThrough, moveTo, putCar, useTown } from '../helpers/district.js';

const PER_CITY = 40;
const SPEED = 6;
const BACK = 15;

test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

const evenly = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);
const endingAt = (n, e) => (e.nb === n ? 0 : 1);
const pointsOf = (line, from, to) => {
  const step = from < to ? 1 : -1;
  return Array.from({ length: Math.floor(Math.abs(to - from)) }, (_, k) => line.at(from + k * step));
};
const isInside = (e, { x, z }) => e.poly.project(x, z).dist <= e.hw;

function wrongEntries() {
  const oneWays = MAP.edgeList.filter((e) => e.oneway && e.lane[0]?.len > 25 && !/motorway|ramp/.test(e.kind));
  return oneWays
    .filter((e) => {
      const middle = e.lane[0].at(e.lane[0].len / 2);
      return !MAP.edgeList.some((o) => o !== e && isInside(o, middle));
    })
    .flatMap((to) =>
      to.nb.arms
        .map((arm) => arm.e)
        .filter((e) => e !== to && e.lane[endingAt(to.nb, e)]?.len > BACK)
        .map((from) => [from, to]),
    );
}

function driveAgainst(from, to) {
  const idx = endingAt(to.nb, from);
  const [own, wrong] = [from.lane[idx], to.lane[0]];
  const line = new Poly([
    ...pointsOf(own, own.len - BACK, own.len),
    ...pointsOf(wrong, wrong.len, Math.max(1, wrong.len - 60)),
  ]);
  putCar(from, idx, BACK, SPEED);
  for (let s = 0; s < line.len; s += SPEED * DT) {
    moveTo(line, s, SPEED);
    TR.veh = [];
    driveStep(DT, {}, null);
  }
  return EX.faults.map((f) => f.code);
}

test('in every city a driver who goes against a one-way street gets this fault and is not told to have left the road', () => {
  for (const { id } of CITIES) {
    useTown(id);
    const missed = evenly(wrongEntries(), PER_CITY).filter(([from, to]) => {
      const faults = driveAgainst(from, to);
      return !faults.includes('wrongway') || faults.includes('offroad');
    });
    assert.deepEqual(
      missed.map(([from, to]) => from.id + ' into ' + to.id),
      [],
      id,
    );
  }
});

test('in every city a driver who takes an allowed way beside a one-way street is not blamed for the wrong direction', () => {
  for (const { id } of CITIES) {
    useTown(id);
    const ways = MAP.nodeList
      .flatMap((n) => n.conns)
      .filter((c) => !c.bike && !c.closed && c.node.conns.some((o) => o.in.oneway));
    const blamed = evenly(ways, PER_CITY).filter((c) => driveThrough(c, { v: SPEED, after: 40 }).includes('wrongway3'));
    assert.deepEqual(
      blamed.map((c) => c.id),
      [],
      id,
    );
  }
});
