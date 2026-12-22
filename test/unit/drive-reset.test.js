import test from 'node:test';
import assert from 'node:assert/strict';
import { TR, trafficInit } from '../../js/sim/traffic.js';
import { P, playerReset } from '../../js/sim/player.js';
import { EX, exInit } from '../../js/sim/examiner.js';
import { carAtStart, town } from '../helpers/game.js';

const snapshot = () => ({
  ids: TR.veh.map((v) => v.id),
  gaps: [TR.abGapE, TR.abGapW],
  bus: TR.bus && [TR.bus.x, TR.bus.z, TR.bus.h],
});

test('a new drive forgets the vehicle numbers, Autobahn gaps and bus of the last drive', () => {
  town(7);
  carAtStart();
  trafficInit(P);
  const first = snapshot();
  TR.nextId = 999;
  TR.abGapE = 12;
  TR.abGapW = 34;
  TR.bus = { x: 1, z: 2, h: 3 };
  town(3);
  town(7);
  carAtStart();
  trafficInit(P);
  assert.deepEqual(snapshot(), first);
});

test('a new drive forgets what the examiner noted about junctions and cars in the last drive', () => {
  town(7);
  carAtStart();
  trafficInit(P);
  exInit('exam', P);
  Object.assign(EX, { rowStill: { ids: new Set([1]) }, indDist: 500, gpStop: {}, trigNode: {}, laneSaid: 'x' });
  exInit('exam', P);
  for (const key of ['rowStill', 'indDist', 'gpStop', 'trigNode', 'laneSaid']) assert.equal(EX[key], undefined, key);
});

test('a new drive starts on the ground, also when the last one ended on a bridge', () => {
  P.level = 1;
  playerReset(0, 0, 0, 0);
  assert.equal(P.level, 0);
});
