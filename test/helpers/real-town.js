import fs from 'node:fs';
import path from 'node:path';
import { readFacts } from '../../js/core/facts.js';
import { MAP, buildMap, setCityGraph } from '../../js/core/map.js';
import { useFitTable } from '../../js/core/kerbs.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';

export const REAL_TOWNS = ['offenbach', 'frankfurt', 'frankfurt-kalbach', 'frankfurt-rebstock'];
export const townDir = (id) => path.join(import.meta.dirname, '..', '..', 'public', 'towns', id, 'v1');

export function realTown(id, seed = 1) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(townDir(id), name), 'utf8'));
  const graph = read('graph.json');
  setCityGraph(graph, readFacts(read('facts.json'), graph));
  useFitTable(read('fits.json'));
  Object.assign(MAP, { town: id, city: true, cityOnly: true, built: false, seed });
  SIM.opt.townStyle = 'auto';
  setRng(mulberry32(seed * 7919));
  buildMap();
  return MAP;
}

export const connection = (id) => {
  const from = MAP.edges[id.split('>')[0]];
  return [from.na, from.nb].flatMap((n) => n.conns || []).find((c) => !c.bike && c.id === id);
};
