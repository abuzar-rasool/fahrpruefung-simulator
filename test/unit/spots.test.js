import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, REAL_TOWNS, START, buildMap } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { hyp, mulberry32, setRng, wrapPi } from '../../js/core/util.js';
import { TOPICS } from '../../js/data/topics.js';
import { INPUT } from '../../js/input/controls.js';
import { discoverSpots } from '../../js/sim/spots.js';
import { jumpToSpot, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { withKeys } from '../../js/ui/lesson-run.js';
import { DISTRICTS, useTown } from '../helpers/district.js';
import { town } from '../helpers/game.js';
import { startIntro } from '../helpers/intro-learner.js';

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

test('startSimDrive and jumpToSpot place the car directly on the chosen free-drive spot ready to roll', () => {
  SIM.mode = 'free';
  buildMap();
  const spots = discoverSpots(MAP, START);
  const rb = spots.find((s) => s.id === 'roundabout');
  assert.ok(rb);
  setRng(mulberry32(7919));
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

test('with the camera on, no exercise names a key for a look', () => {
  buildMap();
  const intros = discoverSpots(MAP, START).flatMap((s) => [s.introDe, s.introEn]);
  const goals = TOPICS.flatMap(({ goals }) => Object.values(goals).flat(2));
  const texts = [...intros, ...goals].filter((text) => /\{(shL|shR|mirror)\}/.test(text));
  assert.ok(texts.length >= 4, texts.length + ' texts with a look');
  INPUT.lookKeys = false;
  try {
    for (const text of texts) assert.doesNotMatch(withKeys(text), /[{}()]/, text);
    assert.equal(withKeys('Links blinken ({indL}), Schulterblick ({shL}).'), 'Links blinken (Q), Schulterblick.');
  } finally {
    INPUT.lookKeys = true;
  }
});

const headingOf = (q) => Math.atan2(q.dz, q.dx);

function checkIntroStreet(name) {
  const spot = discoverSpots(MAP, START).find((s) => s.id === 'straight');
  assert.ok(spot?.way?.length, name + ' has no street for the intro');
  const I = startIntro();
  const start = headingOf(I.points[0]);
  assert.ok(I.mouth > 125, `${name}: only ${I.mouth} m of straight road`);
  for (const [k, q] of I.points.entries()) {
    const before = I.points[k - 1];
    if (before) assert.ok(hyp(q.x - before.x, q.z - before.z) < 0.9, `${name}: the line jumps at ${k / 2} m`);
    if (k / 2 < I.mouth - 5) assert.ok(Math.abs(wrapPi(headingOf(q) - start)) < 0.2, `${name}: bend at ${k / 2} m`);
  }
  const turn = wrapPi(headingOf(I.points.at(-1)) - start);
  assert.ok(turn < -0.9 && turn > -2.2, `${name} ends in a left turn, not ${turn.toFixed(2)}`);
  let e = MAP.edges[spot.edgeId];
  for (const { out } of spot.way) {
    assert.ok(e.hw >= 3 && !e.oneway && !e.tl.some(Boolean) && (e.limit || 50) <= 50, `${name}: ${e.street || e.id}`);
    e = MAP.edges[out];
  }
}

test('every town has a wide, straight and quiet street for the intro that ends in a left turn', () => {
  for (const id of ['offenbach', ...DISTRICTS]) {
    useTown(id);
    checkIntroStreet(id);
  }
  for (const id of REAL_TOWNS.map((t) => t.id)) {
    Object.assign(MAP, { town: id, city: false, cityOnly: false, built: false });
    town(1);
    checkIntroStreet(id + ', recreation');
  }
  Object.assign(MAP, { town: 'auto', built: false });
  for (let seed = 1; seed <= 12; seed++) {
    town(seed);
    checkIntroStreet('town ' + seed);
  }
});

test('in Offenbach the intro street is near the start, where the streets are loaded first', () => {
  useTown('offenbach');
  const spot = discoverSpots(MAP, START).find((s) => s.id === 'straight');
  const start = MAP.edges[START.edge].poly.at(START.s);
  assert.ok(hyp(spot.x - start.x, spot.z - start.z) < 300);
});
