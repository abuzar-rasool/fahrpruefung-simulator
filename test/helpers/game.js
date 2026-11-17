// The game's rule layers for Node tests. core/, sim/ and input/ need no browser, so tests import them directly.
// Modules keep their state (MAP, TR, EX, P); each helper below resets what it uses, and node --test runs every
// test file in its own process.
import { setRng, mulberry32 } from '../../js/core/util.js';
import { MAP, START, buildMap } from '../../js/core/map.js';
import { TR, trafficInit } from '../../js/sim/traffic.js';
import { EX, exInit } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';

// Builds the town for a seed, with seeded randomness for traffic and examiner
export function town(seed) {
  MAP.seed = seed; setRng(mulberry32(seed * 7919)); buildMap();
  return MAP;
}

// The player's car parked at the route start, as at the beginning of a drive
export function carAtStart() {
  const e = MAP.edges[START.edge], c = e.poly.at(START.s), off = e.hw + 1.15;
  playerReset(c.x - c.dz * off, c.z + c.dx * off, Math.atan2(c.dz, c.dx), 0);
  return P;
}

// A started exam in town 7, with no AI traffic around
export function exam(seed = 7) {
  town(seed); carAtStart(); trafficInit(P); exInit('exam', P); TR.veh.length = 0;
  return EX;
}

// A town with traffic set up but the player far away and no vehicles yet (for junction rules)
export function emptyTraffic(seed) {
  town(seed); playerReset(-9999, -9999, 0, 0); trafficInit(P); TR.veh.length = 0; TR.player = null;
}

// Every pair of car paths that cross at junctions of one type
export function crossingPairs(type) {
  const out = [];
  for (const n of MAP.nodeList) if (n.type === type) {
    const cs = Object.values(n.connMap || {}).flat().filter((c) => !c.bike);
    for (const a of cs) for (const b of cs) if (a !== b && a.in !== b.in && n.cr[a.id + '|' + b.id]) out.push([a, b]);
  }
  return out;
}
