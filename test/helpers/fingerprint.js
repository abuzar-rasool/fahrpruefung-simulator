import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { useBayTable } from '../../js/core/bays.js';
import { MAP, setCityGraph } from '../../js/core/map.js';
import { readFacts } from '../../js/core/facts.js';
import { useFitTable } from '../../js/core/kerbs.js';
import { SIM } from '../../js/core/state.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { JAM } from '../../js/sim/jam.js';
import { P } from '../../js/sim/player.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { loadOnce, town } from './game.js';

export const FINGERPRINT_DIR = path.join(import.meta.dirname, '..', 'fingerprints');
export const CITY_DRIVES_FILE = path.join(FINGERPRINT_DIR, 'city-drives.json');
export const CITY_SEEDS = [1, 2, 3];
export const CITY_GRAPH = path.join(
  import.meta.dirname,
  '..',
  '..',
  'public',
  'towns',
  'offenbach',
  'v1',
  'graph.json',
);

export const CITY_FACTS = path.join(path.dirname(CITY_GRAPH), 'facts.json');
const CITY_FITS = path.join(path.dirname(CITY_GRAPH), 'fits.json');

export const AUTOBAHN_SEEDS = [2, 4, 7];

export function useCity(seed, route = 'city') {
  const graph = readJson(CITY_GRAPH);
  setCityGraph(graph, readFacts(readJson(CITY_FACTS), graph));
  useFitTable(readJson(CITY_FITS));
  useBayTable(readJson(path.join(path.dirname(CITY_GRAPH), 'bays.json')));
  MAP.town = 'offenbach';
  MAP.city = true;
  MAP.cityOnly = route === 'city';
  MAP.built = false;
  return town(seed);
}
export const sameCity = (seed, route = 'city') =>
  loadOnce(`offenbach ${seed} ${route}`, seed, () => useCity(seed, route));

const round = (v) => Math.round(v * 1e6) / 1e6;

export const hash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 20);

export function driveTrace(seed) {
  const keep = SIM.opt.townStyle;
  SIM.opt.townStyle = 'auto';
  try {
    JAM.drives = 0;
    useCity(seed);
    startSimDrive('demo');
    const poses = [];
    let steps = 0;
    for (; steps < 60 * 3600 && EX.phase === 'drive' && !EX.crash && AP.on; steps++) {
      if (steps % 60 === 0) poses.push([steps, round(P.x), round(P.z), round(P.h), round(P.v), P.e ? P.e.id : '']);
      driveStep(1 / 60, {}, null);
    }
    const faults = EX.faults.map((f) => `${f.code}${f.sev}@${round(f.t)} ${f.road}`);
    return {
      hash: hash(JSON.stringify({ poses, faults })),
      steps,
      phase: EX.phase,
      end: [round(P.x), round(P.z)].map((v) => Math.round(v * 100) / 100),
      faults,
    };
  } finally {
    SIM.opt.townStyle = keep;
    MAP.city = false;
  }
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}
