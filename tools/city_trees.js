import fs from 'node:fs';
import path from 'node:path';
import { utmToLatLon } from './lod2_bulk.js';

const FRANKFURT_TREES_URL =
  'https://offenedaten.frankfurt.de/dcat/dataset/de-he-frankfurtam-baumkataster_op/content.csv';
export const FRANKFURT_TREES_ATTRIBUTION = 'Baumkataster Stadt Frankfurt am Main · dl-de/by-2-0, bearbeitet';

function parseNum(value) {
  const n = Number(
    String(value || '')
      .replace(',', '.')
      .trim(),
  );
  return Number.isFinite(n) ? n : NaN;
}

export async function fetchFrankfurtTreeCsv(cacheDir, offline = false, log = console.log) {
  const file = path.join(cacheDir, 'frankfurt-baumkataster.csv');
  if (fs.existsSync(file)) return file;
  if (offline) throw new Error('Missing local Frankfurt Baumkataster cache: ' + file);
  log('  downloading Frankfurt Baumkataster CSV');
  const res = await fetch(FRANKFURT_TREES_URL, {
    headers: { 'User-Agent': 'glowlane-build (municipal tree cadastre for driving simulator)' },
  });
  if (!res.ok) throw new Error('Baumkataster download failed: ' + res.status);
  const text = await res.text();
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

export async function loadFrankfurtTrees(cacheDir, to, inside, existing = [], offline = false, log = console.log) {
  const file = await fetchFrankfurtTreeCsv(cacheDir, offline, log);
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(';').map((s) => s.trim().replace(/^"|"$/g, ''));
  const col = (re) => header.findIndex((h) => re.test(h));
  const iId = col(/objekt\s*id/i);
  const iNorth = col(/hochwert/i);
  const iEast = col(/rechtswert/i);
  if (iNorth < 0 || iEast < 0) return [];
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
    if (!Number.isFinite(east) || !Number.isFinite(north) || east < 400000 || north < 5500000) continue;
    const ll = utmToLatLon(east, north, 32);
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

export function readTreeSpecies(file, to) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const header = lines[0].split(';').map((s) => s.trim());
  const col = (re) => header.findIndex((h) => re.test(h));
  const [north, east, name, crown, height] = [/hochwert/i, /rechtswert/i, /lateinisch/i, /kronen/i, /baumh/i].map(col);
  const out = new Map();
  for (const line of lines.slice(1)) {
    const cols = line.split(';');
    const [y, x] = [parseNum(cols[north]), parseNum(cols[east])];
    if (!(x >= 400000) || !(y >= 5500000)) continue;
    const ll = utmToLatLon(x, y, 32);
    const p = to(ll.lat, ll.lon);
    out.set(Math.round(p.x * 10) + ',' + Math.round(p.z * 10), {
      kind: treeKind(cols[name] || ''),
      height: Math.round(Math.min(35, Math.max(3, parseNum(cols[height]) || 9)) * 10),
      crown: Math.round(Math.min(22, Math.max(1.5, parseNum(cols[crown]) || 6)) * 10),
    });
  }
  return out;
}
