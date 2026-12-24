import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openFacts } from '../../tools/facts_files.js';
import { closuresOf } from '../../js/core/closures.js';
import { MAP } from '../../js/core/map.js';
import { JUNCTIONS } from '../../js/data/hotspots.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { SCENE } from '../../js/sim/junction-scene.js';
import { P } from '../../js/sim/player.js';
import { junctionSpots } from '../../js/sim/spots.js';
import { TR } from '../../js/sim/traffic.js';
import { useTown } from './district.js';
import { demoToJunction, driveToJunction } from './learner.js';

const SEEDS = [1, 2, 3];
const SHARES = [0.6, 1];
const LONGEST = 75;
const TOGETHER_S = 7;
const HIDDEN_FROM = 25;
const RIGHT_FAULT = {
  crossingBike: ['row', 'rowH', 'crash'],
  crossingLight: ['lookout', 'rowH', 'crash'],
  crossing: ['row', 'rowH', 'crash'],
  turningBike: ['row', 'rowH', 'crash'],
  turningFoot: ['pedturn', 'pednear', 'pedhit'],
  turning: ['row', 'rowH', 'pedturn', 'pednear', 'crash', 'pedhit'],
  following: ['followQ', 'followH', 'crash'],
  pedestrian: ['pednear', 'pedturn', 'pedhit'],
};

const TOWNS = path.join(import.meta.dirname, '..', '..', 'public', 'towns');

export function spotsAt(id, visit) {
  const { hazards } = openFacts(path.join(TOWNS, id, 'v1'));
  return junctionSpots(MAP, hazards, JUNCTIONS[id], () => visit);
}

const others = (S) => [...(S.actors || []), ...(S.crossers || []), ...(S.person ? [S.person] : [])];
const away = (v) => Math.hypot(v.x - P.x, v.z - P.z);

function firstLook(found) {
  return (S) => {
    if (S.other === 'ahead') return;
    for (const v of others(S)) if (!found.has(v)) found.set(v, away(v));
  };
}

export function meetsCarefully(spot, seed) {
  const { hint, other, calm } = spot.scene;
  const name = `${spot.id} (${other}) with seed ${seed}`;
  const found = new Map();
  const drive = demoToJunction(spot, { seed, watch: firstLook(found) });
  assert.ok(drive.result, `${name}: past the junction within ${LONGEST} s`);
  assert.ok(drive.seconds < LONGEST, `${name}: took ${drive.seconds.toFixed(0)} s`);
  assert.equal(drive.crash, null, name);
  assert.deepEqual(
    drive.faults.filter((f) => f.sev > 1).map((f) => f.code),
    [],
    name,
  );
  assert.equal(drive.result.state, calm ? 'calm' : 'met', name);
  assert.equal(drive.result.fault, null, name);
  for (const distance of found.values()) assert.ok(distance > HIDDEN_FROM, `${name}: appears ${distance} m away`);
  const { passEta } = drive.scene;
  if (!calm && !['ahead', 'crossing'].includes(other) && hint !== 'pedestrian')
    assert.ok(passEta < TOGETHER_S, `${name}: ${passEta} s apart`);
}

function everybodyIsThere(spot) {
  startSimDrive('free', true, spot);
  const { actors = [], crossers = [], person } = SCENE.now;
  const crossing = Math.max(0, crossers.length - 1);
  assert.equal(actors.length + crossing + (person ? 1 : 0), 1 + spot.scene.more, spot.id);
  for (const v of actors) assert.ok(TR.veh.includes(v), spot.id);
  for (const p of [...crossers, ...(person ? [person] : [])]) assert.ok(TR.peds.includes(p), spot.id);
}

function getsThrough(spot, share) {
  const drive = driveToJunction(spot, { share, minds: true });
  const name = `${spot.id} at ${share * 100} % of the limit`;
  assert.equal(drive.crash, null, name);
  assert.equal(drive.result?.state, 'met', name);
}

function faultWhenIgnored(spot) {
  const { result, faults } = driveToJunction(spot, { share: 0.85 });
  const name = `${spot.id} (${spot.scene.other})`;
  assert.equal(result?.state, 'missed', name);
  const codes = faults.map((f) => f.code);
  assert.ok(result.fault, `${name}: ${codes}`);
  assert.ok(RIGHT_FAULT[spot.scene.hint].includes(result.fault.code), `${name}: ${result.fault.code}`);
}

export function provesItself(spotOf) {
  const spot = spotOf(0);
  everybodyIsThere(spot);
  faultWhenIgnored(spot);
  for (const share of SHARES) getsThrough(spot, share);
  for (const seed of SEEDS) meetsCarefully(spot, seed);
  meetsCarefully(spotOf(2), SEEDS[0]);
}

export function passesTheTests(spotOf) {
  for (const spot of [0, 1].map(spotOf)) {
    everybodyIsThere(spot);
    faultWhenIgnored(spot);
    for (const seed of SEEDS) meetsCarefully(spot, seed);
  }
  for (const share of SHARES) getsThrough(spotOf(0), share);
  meetsCarefully(spotOf(2), SEEDS[0]);
}

function closedAtRandom(spot) {
  const mapped = new Set(MAP.turnBans);
  const touches = ({ node, edge }) =>
    spot.scene.nodes.some((n) => n === node || [MAP.edges[edge].a, MAP.edges[edge].b].includes(n));
  return closuresOf(MAP)
    .list.filter((cl) => !mapped.has(cl) && touches(cl))
    .map((cl) => `${spot.id}: ${cl.kind} ${cl.edge}`);
}

export function junctionTests(id) {
  test(`${id}: no road is closed at a trained junction, whatever the number of the drive`, () => {
    for (const seed of SEEDS) {
      useTown(id, seed);
      assert.deepEqual(spotsAt(id, 0).flatMap(closedAtRandom), [], `drive ${seed}`);
    }
  });

  test(`${id}: everybody the situation needs is on the road from the start`, () => {
    useTown(id, 7);
    for (const visit of [0, 1]) for (const spot of spotsAt(id, visit)) everybodyIsThere(spot);
  });

  test(`${id}: at every trained junction a careful driver meets the typical situation without a fault`, () => {
    useTown(id, 7);
    for (const visit of [0, 1])
      for (const spot of spotsAt(id, visit)) for (const seed of SEEDS) meetsCarefully(spot, seed);
  });

  test(`${id}: the third visit stays calm, so that looking counts and not remembering`, () => {
    useTown(id, 7);
    for (const spot of spotsAt(id, 2)) {
      assert.equal(spot.scene.calm, true);
      meetsCarefully(spot, SEEDS[0]);
    }
  });

  test(`${id}: slow or fast, a learner who looks and waits gets through without harm`, () => {
    useTown(id, 7);
    for (const spot of spotsAt(id, 0)) for (const share of SHARES) getsThrough(spot, share);
  });

  test(`${id}: a learner who ignores the others gets the fault that belongs to it`, () => {
    useTown(id, 7);
    for (const visit of [0, 1]) for (const spot of spotsAt(id, visit)) faultWhenIgnored(spot);
  });
}
