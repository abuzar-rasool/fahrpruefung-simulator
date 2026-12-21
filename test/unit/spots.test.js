import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START, buildMap } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { discoverSpots, mapBounds, nearestRoadSpot, randomSpot } from '../../js/sim/spots.js';
import { jumpToSpot, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { withKeys } from '../../js/ui/lesson-run.js';

test('discoverSpots finds distinct curated learning spots across the town', () => {
  buildMap();
  const spots = discoverSpots(MAP, START);
  const ids = spots.map((s) => s.id);
  assert.ok(spots.length >= 5, `only ${spots.length} spots`);
  assert.equal(ids[0], 'start');
  assert.ok(ids.includes('roundabout'), 'includes roundabout');
  assert.ok(ids.includes('light'), 'includes traffic lights');
  assert.ok(ids.includes('rvl'), 'includes right before left');
  assert.ok(ids.includes('zone30'), 'includes 30 zone');
  for (const s of spots) {
    assert.ok(MAP.edges[s.edgeId], 'valid edge for ' + s.id);
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.h));
    assert.ok(s.de && s.en && s.tipDe && s.tipEn);
  }
});

test('nearestRoadSpot snaps any map click cleanly onto a driveable lane and randomSpot picks another street', () => {
  buildMap();
  const b = mapBounds(MAP);
  assert.ok(b.maxX > b.minX && b.maxZ > b.minZ);
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const snapped = nearestRoadSpot(MAP, cx, cz);
  assert.ok(snapped && MAP.edges[snapped.edgeId]);
  assert.equal(snapped.parked, false);
  const rnd = randomSpot(MAP, snapped.edgeId);
  assert.ok(rnd && rnd.edgeId !== snapped.edgeId);
});

test('startSimDrive and jumpToSpot place the car directly on the chosen free-drive spot ready to roll', () => {
  SIM.mode = 'free';
  buildMap();
  const spots = discoverSpots(MAP, START);
  const rb = spots.find((s) => s.id === 'roundabout');
  assert.ok(rb);
  startSimDrive('free', true, rb);
  assert.equal(P.e.id, rb.edgeId);
  assert.equal(P.hand, false);
  assert.equal(EX.started, true);
  assert.equal(SIM.offroad, false);

  const rvl = spots.find((s) => s.id === 'rvl');
  assert.ok(rvl);
  jumpToSpot(rvl);
  assert.equal(P.e.id, rvl.edgeId);
  assert.equal(P.hand, false);
  assert.equal(P.v, 0);
});

test('spot intros name the shoulder-check keys of the current layout instead of fixed letters', () => {
  buildMap();
  const spots = discoverSpots(MAP, START);
  for (const s of spots) {
    for (const text of [s.introDe, s.introEn].filter(Boolean)) {
      assert.doesNotMatch(text, /\([A-Z]\)/, s.id + ': ' + text);
      assert.doesNotMatch(withKeys(text), /\{\w+\}/, s.id + ': ' + withKeys(text));
    }
  }
  assert.equal(withKeys('Schulterblick ({shL})'), 'Schulterblick (Z)');
});
