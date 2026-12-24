import { RNG, setRng, mulberry32 } from '../../js/core/util.js';
import { MAP, START, buildMap } from '../../js/core/map.js';
import { TR, trafficInit, updatePlayerNav } from '../../js/sim/traffic.js';
import { EX, exInit } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';

export function seedRng(seed, drawn = 0) {
  const next = mulberry32(seed * 7919);
  for (let i = 0; i < drawn; i++) next();
  const counted = () => {
    counted.drawn++;
    return next();
  };
  counted.drawn = drawn;
  setRng(counted);
}

let kept = null;
export function loadOnce(key, seed, load) {
  if (kept?.key === key && MAP.built && MAP.edgeList === kept.streets) seedRng(seed, kept.drawn);
  else {
    load();
    kept = { key, streets: MAP.edgeList, drawn: RNG.drawn };
  }
  return MAP;
}

export function town(seed) {
  MAP.seed = seed;
  seedRng(seed);
  buildMap();
  return MAP;
}

export function carAtStart() {
  const e = MAP.edges[START.edge];
  const c = e.poly.at(START.s);
  const off = e.hw + 1.15;
  playerReset(c.x - c.dz * off, c.z + c.dx * off, Math.atan2(c.dz, c.dx), 0);
  return P;
}

export function exam(seed = 7) {
  town(seed);
  carAtStart();
  trafficInit(P);
  exInit('exam', P);
  TR.veh.length = 0;
  return EX;
}

export function onTheRoad(v = 0) {
  const lane = MAP.edges[START.edge].lane[0];
  const q = lane.at(lane.project(P.x, P.z).s);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), v);
  updatePlayerNav(P);
  return P;
}

export function emptyTraffic(seed) {
  town(seed);
  playerReset(-9999, -9999, 0, 0);
  trafficInit(P);
  TR.veh.length = 0;
  TR.player = null;
}

export function crossingPairs(type) {
  const out = [];
  for (const n of MAP.nodeList)
    if (n.type === type) {
      const cs = Object.values(n.connMap || {})
        .flat()
        .filter((c) => !c.bike);
      for (const a of cs) for (const b of cs) if (a !== b && a.in !== b.in && n.cr[a.id + '|' + b.id]) out.push([a, b]);
    }
  return out;
}
