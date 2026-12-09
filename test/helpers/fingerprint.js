import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MAP, START, TOWN_STYLES, setCityGraph } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { Poly } from '../../js/core/util.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { JAM } from '../../js/sim/jam.js';
import { P } from '../../js/sim/player.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { town } from './game.js';

export const FINGERPRINT_DIR = path.join(import.meta.dirname, '..', 'fingerprints');
export const TOWNS_FILE = path.join(FINGERPRINT_DIR, 'towns.json');
export const DRIVES_FILE = path.join(FINGERPRINT_DIR, 'drives.json');
export const STYLES = Object.keys(TOWN_STYLES);
export const ALL_SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
export const DRIVE_SEEDS = [3, 7, 21, 150, 43051];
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

export function useCity(seed, route = 'city') {
  setCityGraph(JSON.parse(fs.readFileSync(CITY_GRAPH, 'utf8')));
  MAP.town = 'offenbach';
  MAP.city = true;
  MAP.cityOnly = route === 'city';
  MAP.built = false;
  return town(seed);
}
export const SAMPLE = [
  ['klein', 1],
  ['klein', 101],
  ['alt', 7],
  ['alt', 150],
  ['dorf', 42],
  ['dorf', 199],
  ['vorstadt', 99],
  ['vorstadt', 200],
];

const MAP_FIELDS = ['style', 'role', 'parks', 'route', 'info'];
const SKIP = new Set(['na', 'nb', 'arms']);
const round = (v) => Math.round(v * 1e6) / 1e6;

function canonical(value, refs, stack) {
  if (value === null || value === undefined) return value === null ? null : '~undefined';
  if (typeof value === 'number') return Number.isFinite(value) ? round(value) : String(value);
  if (typeof value !== 'object') return value;
  if (refs.has(value)) return refs.get(value);
  if (value instanceof Poly) return ['~poly', value.p.map((p) => [round(p.x), round(p.z)])];
  if (ArrayBuffer.isView(value)) return Array.from(value, round);
  if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw new Error('town data holds a ' + value.constructor.name + ': teach the fingerprint to read it');
  if (stack.includes(value))
    throw new Error(
      'cycle in town data outside nodes and edges: ' + stack.map((v) => Object.keys(v).join(',')).join(' > '),
    );
  stack.push(value);
  const out = Array.isArray(value)
    ? value.map((v) => canonical(v, refs, stack))
    : Object.fromEntries(
        Object.keys(value)
          .filter((k) => !SKIP.has(k))
          .sort()
          .map((k) => [k, canonical(value[k], refs, stack)]),
      );
  stack.pop();
  return out;
}

export function townData() {
  const refs = new Map();
  for (const n of MAP.nodeList) refs.set(n, '@n:' + n.id);
  for (const e of MAP.edgeList) refs.set(e, '@e:' + e.id);
  const own = (thing) =>
    Object.fromEntries(
      Object.keys(thing)
        .filter((k) => !SKIP.has(k))
        .sort()
        .map((k) => [k, canonical(thing[k], refs, [])]),
    );
  return {
    start: { edge: START.edge, s: round(START.s) },
    map: Object.fromEntries(MAP_FIELDS.map((k) => [k, canonical(MAP[k], refs, [])])),
    nodes: MAP.nodeList.map(own),
    edges: MAP.edgeList.map(own),
  };
}

export const hash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 20);

export function townFingerprint(seed, style) {
  const keep = SIM.opt.townStyle;
  SIM.opt.townStyle = style;
  try {
    MAP.town = null;
    MAP.built = false;
    town(seed);
    return hash(JSON.stringify(townData()));
  } finally {
    SIM.opt.townStyle = keep;
  }
}

export function driveTrace(seed, city = false) {
  const keep = SIM.opt.townStyle;
  SIM.opt.townStyle = 'auto';
  try {
    JAM.drives = 0;
    if (city) useCity(seed);
    else {
      MAP.town = null;
      MAP.built = false;
      town(seed);
    }
    startSimDrive('demo');
    const poses = [];
    let steps = 0;
    for (; steps < 60 * (city ? 3600 : 2200) && EX.phase === 'drive' && !EX.crash && AP.on; steps++) {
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
