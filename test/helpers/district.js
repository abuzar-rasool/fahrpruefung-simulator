import fs from 'node:fs';
import path from 'node:path';
import { useBayTable } from '../../js/core/bays.js';
import { MAP, buildMap, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { CITY_BY_ID } from '../../js/data/cities.js';
import { useFitTable } from '../../js/core/kerbs.js';
import { openFacts } from '../../tools/facts_files.js';
import { levelAt } from '../../js/core/levels.js';
import { SIM } from '../../js/core/state.js';
import { EX, exInit, exStep } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';
import { sameCity } from './fingerprint.js';
import { loadOnce, seedRng } from './game.js';

export const DT = 1 / 60;
export const DISTRICTS = ['frankfurt', 'frankfurt-kalbach', 'frankfurt-rebstock'];
const TOWNS = path.join(import.meta.dirname, '..', '..', 'public', 'towns');

export function useTown(id, seed = 1) {
  SIM.opt.townStyle = 'auto';
  if (id === 'offenbach') sameCity(seed);
  else loadOnce(`${id} ${seed}`, seed, () => loadDistrict(id, seed));
}

function loadDistrict(id, seed) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(TOWNS, id, 'v1', name), 'utf8'));
  const graph = read('graph.json');
  if (CITY_BY_ID[id]?.houses) graph.houses = read('houses.json');
  setCityGraph(graph, openFacts(path.join(TOWNS, id, 'v1'), graph));
  useFitTable(read('fits.json'));
  useBayTable(read('bays.json'));
  const cityOnly = CITY_BY_ID[id]?.profile === 'district';
  Object.assign(MAP, { town: id, city: true, cityOnly, built: false, seed });
  seedRng(seed);
  if (cityOnly) buildPieceMap(seed);
  else buildMap();
}

export function putCar(e, idx, front, v = 0, mode = 'free') {
  const lane = e.lane[idx];
  const q = lane.at(Math.max(0, lane.len - front - P.len / 2));
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), v);
  Object.assign(P, { hand: false, gear: 'D', lastEdge: e, e, level: levelAt(e, e.poly.project(q.x, q.z).s) });
  exInit(mode, P);
  Object.assign(EX, { started: true, inBay: false, wasBay: false, onSay: null, onFault: null, dist: 20 });
  Object.assign(EX, { puT: 1e9, sirT: 1e9, hazardCoolT: 1e9 });
  Object.assign(TR, { veh: [], peds: [], parked: [], siren: null, player: P });
  updatePlayerNav(P);
  P.navEv.length = 0;
}

export function moveTo(line, s, v = 5) {
  const q = line.at(s);
  Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v, sv: v });
}

export function driveThrough(c, { v = 5, before = 12, after = 8, each = () => {} } = {}) {
  const from = c.appr || c.lead || c.in.lane[c.inIdx];
  const to = c.out.lane[c.outIdx];
  const start = Math.max(1, from.len - before);
  putCar(c.in, c.inIdx, before, v);
  const end = from.len + c.poly.len + Math.min(after, to.len - 1);
  for (let s = start; s < end; s += v * DT) {
    if (s <= from.len) moveTo(from, s, v);
    else if (s <= from.len + c.poly.len) moveTo(c.poly, s - from.len, v);
    else moveTo(to, s - from.len - c.poly.len, v);
    if (!EX.lastExit) EX.plan = [{ node: c.node.id, out: c.out.id, said: true, said2: true }];
    P.wantOut = c.node.id + '>' + c.out.id;
    each(s - from.len);
    updatePlayerNav(P);
    exStep(DT);
  }
  return EX.faults.map((f) => f.code + f.sev);
}

export function crossJunction(c, { ind = 0, indOut = ind } = {}) {
  const jx = { node: c.node, inEdge: c.in };
  const step = (events) => {
    P.navEv.push(...events);
    exStep(DT);
  };
  P.jx = jx;
  P.ind = ind;
  step([{ type: 'enter', node: c.node, inEdge: c.in, jx }]);
  P.ind = indOut;
  step([]);
  P.jx = null;
  step([{ type: 'exit', node: c.node, inEdge: c.in, outEdge: c.out, jx }]);
}
export const connOf = (node, id) => MAP.nodes[node].conns.find((c) => c.id === id);
