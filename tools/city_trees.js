import fs from 'node:fs';
import path from 'node:path';
import { utmToLatLon } from './lod2_bulk.js';
import { addAll } from '../js/core/util.js';

const plausible = (east, north) => east > 1e5 && east < 9e5 && north > 5.2e6 && north < 6.2e6;

function parseNum(value) {
  const n = Number(
    String(value || '')
      .replace(',', '.')
      .trim(),
  );
  return Number.isFinite(n) ? n : NaN;
}

async function ask(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'glowlane-build (municipal tree cadastre for driving simulator)' },
  });
  if (!res.ok) throw new Error('Tree register download failed: ' + res.status);
  return res.text();
}

const TREE_COLUMNS = 'Objekt ID;Rechtswert;Hochwert;Gattung/Art lateinisch;Kronendurchmesser;Baumhöhe';
const TREE_PAGE = 50000;

const TREE_FIELDS = { id: 'gisid', name: 'art_bot', crown: 'kronedurch', height: 'baumhoehe' };

export const heightFromCrown = (crown) => (crown > 0 ? Math.round(Math.min(23, 3.5 + 1.35 * crown)) : '');

export const treeRows = ({ features }, fields = TREE_FIELDS) =>
  features
    .filter((f) => ['Point', 'MultiPoint'].includes(f.geometry?.type))
    .map(({ geometry, properties }) => {
      const { id, name, crown, height } = fields;
      const [east, north] = geometry.coordinates.flat().map((v) => v.toFixed(2));
      return [
        properties[id],
        east,
        north,
        properties[name],
        properties[crown],
        height ? properties[height] : heightFromCrown(properties[crown]),
      ]
        .map((v) => String(v ?? '').replaceAll(';', ' '))
        .join(';');
    });

async function treeLayers({ url, layers, format = 'application/json', fields = TREE_FIELDS }) {
  const rows = [TREE_COLUMNS];
  for (const layer of layers)
    for (let start = 0; ; start += TREE_PAGE) {
      const query = new URLSearchParams({
        SERVICE: 'WFS',
        VERSION: '2.0.0',
        REQUEST: 'GetFeature',
        TYPENAMES: layer,
        PROPERTYNAME: [...Object.values(fields), 'geom'].join(),
        OUTPUTFORMAT: format,
        SORTBY: fields.id,
        COUNT: String(TREE_PAGE),
        STARTINDEX: String(start),
      });
      const page = JSON.parse(await ask(url + '?' + query));
      addAll(rows, treeRows(page, fields));
      if (page.features.length < TREE_PAGE) break;
    }
  return rows.join('\n') + '\n';
}

export async function fetchTreeCsv(register, cacheDir, offline = false, log = console.log) {
  const file = path.join(cacheDir, register.file);
  if (fs.existsSync(file)) return file;
  if (offline) throw new Error('Missing local tree register: ' + file);
  log('  downloading the tree register');
  const text = register.layers ? await treeLayers(register) : await ask(register.url);
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

export function municipalTrees(file, to, inside, existing = [], zone = 32) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const header = lines[0].split(';').map((s) => s.trim().replace(/^"|"$/g, ''));
  const col = (re) => header.findIndex((h) => re.test(h));
  const iId = col(/objekt\s*id/i);
  const iNorth = col(/hochwert/i);
  const iEast = col(/rechtswert/i);
  if (iNorth < 0 || iEast < 0) throw new Error('No Hochwert and Rechtswert columns in the tree register ' + file);
  const seen = new Set();
  const grid = new Map();
  const cellKey = (x, z) => Math.floor(x / 4) + ',' + Math.floor(z / 4);
  const addPoint = (x, z) => {
    const key = cellKey(x, z);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push([x, z]);
  };
  for (const p of existing) addPoint(p.x, p.z);
  const nearExisting = (x, z) => {
    const ci = Math.floor(x / 4);
    const cj = Math.floor(z / 4);
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const list = grid.get(ci + di + ',' + (cj + dj));
        if (!list) continue;
        for (const [ex, ez] of list) if ((ex - x) ** 2 + (ez - z) ** 2 < 4) return true;
      }
    return false;
  };
  const added = [];
  for (let i = 1; i < lines.length; i++) {
    const row = lines[i];
    if (!row) continue;
    const cols = row.split(';');
    const id = iId >= 0 ? cols[iId]?.trim() : String(i);
    if (seen.has(id)) continue;
    const east = parseNum(cols[iEast]);
    const north = parseNum(cols[iNorth]);
    if (!Number.isFinite(east) || !Number.isFinite(north) || !plausible(east, north)) continue;
    const ll = utmToLatLon(east, north, zone);
    const p = to(ll.lat, ll.lon);
    if (!inside(p.x, p.z)) continue;
    seen.add(id);
    if (nearExisting(p.x, p.z)) continue;
    addPoint(p.x, p.z);
    added.push({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 });
  }
  return added;
}

const CONIFERS = /^(picea|abies|pinus|taxus|larix|pseudotsuga|cedrus|thuja|chamaecyparis|tsuga|metasequoia|sequoia)/i;
const SPECIES = [
  [/^betula/i, 2],
  [/^(aesculus|castanea|platanus|acer|juglans|catalpa)/i, 4],
  [/(fastigiata|columnaris|pyramidalis|populus nigra|erecta)/i, 6],
];

export function treeKind(name) {
  if (CONIFERS.test(name)) return 7;
  const hit = SPECIES.toReversed().find(([re]) => re.test(name));
  return hit ? hit[1] : 0;
}

export function readTreeSpecies(file, to, zone = 32) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const header = lines[0].split(';').map((s) => s.trim());
  const col = (re) => header.findIndex((h) => re.test(h));
  const [north, east, name, crown, height] = [/hochwert/i, /rechtswert/i, /lateinisch/i, /kronen/i, /baumh/i].map(col);
  const out = new Map();
  for (const line of lines.slice(1)) {
    const cols = line.split(';');
    const [y, x] = [parseNum(cols[north]), parseNum(cols[east])];
    if (!plausible(x, y)) continue;
    const ll = utmToLatLon(x, y, zone);
    const p = to(ll.lat, ll.lon);
    out.set(Math.round(p.x * 10) + ',' + Math.round(p.z * 10), {
      kind: treeKind(cols[name] || ''),
      height: Math.round(Math.min(35, Math.max(3, parseNum(cols[height]) || 9)) * 10),
      crown: Math.round(Math.min(22, Math.max(1.5, parseNum(cols[crown]) || 6)) * 10),
    });
  }
  return out;
}
