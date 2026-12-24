import { pointAt } from '../core/geo.js';
import { MAP, START, realTown } from '../core/map.js';
import { isOnMap } from '../core/place-maps.js';
import { SIM } from '../core/state.js';
import { hyp } from '../core/util.js';
import { worldKey } from '../core/world-format.js';
import { PLACES } from '../data/places.js';
import { EX } from './examiner.js';
import { INTRO } from './intro-run.js';
import { P } from './player.js';
import { roamFromStart, roamSpot } from './roam.js';

const NEAR_THE_START = 500;
const ROADSIDE = 1.15;
const STANDS = { still: 0.1, seconds: 1, along: 8, outside: 3, arrived: 40 };
const KNOWN = { edges: null, starts: [] };

export const packHere = () => (MAP.city && realTown()?.geo ? MAP.town : null);

const isHere = (place) => isOnMap(place, packHere());

export function spotNear(x, z, h = null) {
  const loaded = !MAP.world || MAP.world.cells.has(worldKey(x, z));
  return loaded ? roamSpot(MAP, x, z, { heading: h }) : { x, z, h };
}

export function placeSpot(place) {
  if (!isHere(place)) return roamFromStart(MAP, START);
  const { x, z, h } = MAP.world?.manifest.centres[place.id]?.centre || pointAt(realTown().geo, place.at);
  return spotNear(x, z, h);
}

export function practiceStart(place) {
  const spot = place && isHere(place) ? placeSpot(place) : null;
  if (!spot?.edgeId) return START;
  const centre = MAP.edges[START.edge].poly.at(START.s);
  if (hyp(centre.x - spot.x, centre.z - spot.z) < NEAR_THE_START) return START;
  return { edge: spot.edgeId, s: MAP.edges[spot.edgeId].poly.project(spot.x, spot.z).s };
}

function worldTest({ id }) {
  const { tests, centres } = MAP.world.manifest;
  return tests[id] ? centres[id].start : null;
}

function testStart(place) {
  const { edge, s } = (MAP.world ? worldTest(place) : practiceStart(place)) || {};
  const road = MAP.edges[edge];
  if (!road) return [];
  const { x, z, dx, dz } = road.poly.at(s);
  const side = road.hw + ROADSIDE;
  return [{ place, road, s, side, x: x - dz * side, z: z + dx * side, dx, dz }];
}

export function testStarts() {
  if (KNOWN.edges === MAP.edgeList) return KNOWN.starts;
  const centres = packHere() ? PLACES.filter((place) => place.testCentre && isHere(place)) : [];
  return Object.assign(KNOWN, { edges: MAP.edgeList, starts: centres.flatMap(testStart) }).starts;
}

export const drivesFreely = () =>
  SIM.mode === 'free' && !!EX.roam && !SIM.lesson && EX.phase === 'drive' && !EX.crash && !INTRO.now;

function standsAt({ x, z, dx, dz, side }) {
  const along = (P.x - x) * dx + (P.z - z) * dz;
  const across = (P.z - z) * dx - (P.x - x) * dz;
  return Math.abs(along) < STANDS.along && across > -side && across < STANDS.outside;
}

export function testStartHere() {
  if (!drivesFreely() || P.v > STANDS.still || P.waitT < STANDS.seconds) return null;
  const start = testStarts().find(standsAt);
  return start ? { ...start, arrived: EX.dist > STANDS.arrived } : null;
}
