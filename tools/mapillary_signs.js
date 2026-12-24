import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addAll } from '../js/core/util.js';

export const MAPILLARY_ATTRIBUTION = 'Verkehrszeichen: Mapillary (https://www.mapillary.com), bearbeitet';
export const SIGN_BOX = { s: 50.0465, w: 8.72, n: 50.139, e: 8.85 };
const STEP = 0.005;
const LIMIT = 5000;
const FIELDS = 'id,object_value,object_type,geometry,aligned_direction,first_seen_at,last_seen_at';
const VALUES = 'regulatory--*,warning--*,information--*';
const HOST = 'https://graph.mapillary.com';

export const defaultSignCache = () => path.join(os.homedir(), '.cache', 'glowlane', 'mapillary');
const tokenFile = () => path.join(os.homedir(), '.config', 'glowlane', 'mapillary-token');

export function signGrid({ s, w, n, e }) {
  const low = (v) => +(Math.floor(v / STEP + 1e-9) * STEP).toFixed(4);
  const high = (v) => +(Math.ceil(v / STEP - 1e-9) * STEP).toFixed(4);
  return { s: low(s), w: low(w), n: high(n), e: high(e) };
}

export function signTiles(box = SIGN_BOX, step = STEP) {
  const out = [];
  for (let i = 0; box.s + i * step < box.n - 1e-9; i++)
    for (let j = 0; box.w + j * step < box.e - 1e-9; j++) {
      const s = +(box.s + i * step).toFixed(4);
      const w = +(box.w + j * step).toFixed(4);
      out.push({ s, w, n: +Math.min(box.n, s + step).toFixed(4), e: +Math.min(box.e, w + step).toFixed(4) });
    }
  return out;
}

const tileName = (b) => `mf_${b.s.toFixed(4)}_${b.w.toFixed(4)}_${b.n.toFixed(4)}_${b.e.toFixed(4)}.json`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function readToken() {
  if (process.env.MAPILLARY_TOKEN?.trim()) return process.env.MAPILLARY_TOKEN.trim();
  const file = tokenFile();
  if (!fs.existsSync(file)) return null;
  const t = fs.readFileSync(file, 'utf8').trim();
  return t || null;
}

let lastCall = 0;
async function ask(box, token, log, attempts) {
  const q = new URLSearchParams({
    fields: FIELDS,
    bbox: [box.w, box.s, box.e, box.n].join(','),
    object_values: VALUES,
  });
  q.set('limit', String(LIMIT));
  for (let attempt = 0; attempt < attempts; attempt++) {
    const wait = lastCall + 250 - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    try {
      const res = await fetch(`${HOST}/map_features?${q}`, { headers: { Authorization: 'OAuth ' + token } });
      const text = await res.text();
      if (res.ok) {
        const json = JSON.parse(text);
        if (Array.isArray(json.data)) return json.data;
      }
      if (res.status === 401 || res.status === 403) return Promise.reject(new Error('Mapillary refuses the token'));
      log(`  mapillary ${box.s},${box.w}: HTTP ${res.status}, retrying`);
    } catch (err) {
      log(`  mapillary ${box.s},${box.w}: ${String(err && err.name)}, retrying`);
    }
    await sleep(Math.min(60000, 2000 * 2 ** attempt));
  }
  return null;
}

async function boxData(box, token, log, depth = 0) {
  const smallest = depth > 3;
  const data = await ask(box, token, log, smallest ? 6 : 2);
  if (!data && smallest) throw new Error('Mapillary did not answer. Run the same command again later');
  if (data && (data.length < LIMIT - 100 || smallest)) return data;
  const ms = +((box.s + box.n) / 2).toFixed(5);
  const mw = +((box.w + box.e) / 2).toFixed(5);
  const parts = [
    { s: box.s, w: box.w, n: ms, e: mw },
    { s: box.s, w: mw, n: ms, e: box.e },
    { s: ms, w: box.w, n: box.n, e: mw },
    { s: ms, w: mw, n: box.n, e: box.e },
  ];
  const out = [];
  for (const p of parts) addAll(out, await boxData(p, token, log, depth + 1));
  return out;
}

export function signCacheComplete(cache = defaultSignCache(), box = SIGN_BOX) {
  return signTiles(box).every((b) => fs.existsSync(path.join(cache, tileName(b))));
}

export async function fetchSigns(cache = defaultSignCache(), log = console.log, box = SIGN_BOX) {
  fs.mkdirSync(cache, { recursive: true });
  const tiles = signTiles(box);
  const missing = tiles.filter((b) => !fs.existsSync(path.join(cache, tileName(b))));
  if (!missing.length) return true;
  const token = readToken();
  if (!token) {
    log(`  ${missing.length} Mapillary tiles missing and no token in ~/.config/glowlane/mapillary-token`);
    return false;
  }
  let k = 0;
  let next = 0;
  const worker = async () => {
    while (next < missing.length) {
      const b = missing[next++];
      const data = await boxData(b, token, log);
      const file = path.join(cache, tileName(b));
      fs.writeFileSync(file + '.part', JSON.stringify({ bbox: b, data }));
      fs.renameSync(file + '.part', file);
      if (++k % 20 === 0) log(`  mapillary ${k}/${missing.length} tiles`);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return true;
}

export function loadSigns(cache = defaultSignCache(), box = SIGN_BOX) {
  const byId = new Map();
  for (const b of signTiles(box)) {
    const file = path.join(cache, tileName(b));
    if (!fs.existsSync(file)) continue;
    for (const f of JSON.parse(fs.readFileSync(file, 'utf8')).data)
      if (f.geometry && f.geometry.type === 'Point') byId.set(f.id, f);
  }
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const ok = await fetchSigns();
  const all = loadSigns();
  console.log(`${ok ? 'complete' : 'incomplete'}: ${all.length} map features`);
}
