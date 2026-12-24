import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const CELL = 500;
const REACH = 40;
const HALF = 0.0005;

export function isSummer(date) {
  const [, day, month] = /^(\d\d)[.-](\d\d)[.-]\d{4}$/.exec(date || '') || [];
  return month >= 6 && (month <= 8 || (+month === 9 && day <= 15));
}

export const dateIn = (text, field) => new RegExp(`\\b${field} = '([^']*)'`).exec(text)?.[1] || '';

export async function patiently(request, { tries = 5, pause = 10000, log = console.log } = {}) {
  for (let attempt = 1; ; attempt++)
    try {
      return await request();
    } catch (error) {
      if (attempt >= tries) throw error;
      log(`  ${error.message}, trying again`);
      await sleep(pause * attempt);
    }
}

async function askDate({ wms, flown }, { lat, lon }) {
  const query = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetFeatureInfo',
    LAYERS: flown.layer,
    QUERY_LAYERS: flown.layer,
    STYLES: '',
    CRS: 'EPSG:4326',
    BBOX: [lat - HALF, lon - HALF, lat + HALF, lon + HALF].join(','),
    WIDTH: '101',
    HEIGHT: '101',
    I: '50',
    J: '50',
    FORMAT: 'image/png',
    INFO_FORMAT: 'text/plain',
  });
  const res = await fetch(wms + '?' + query, { headers: { 'User-Agent': 'glowlane-build (ground cover)' } });
  const text = await res.text();
  if (!res.ok || !text.startsWith('GetFeatureInfo')) throw new Error('date of the aerial photographs: ' + res.status);
  return dateIn(text, flown.field);
}

export async function photoDates({ file, places, latlon, ask, offline = false }) {
  const known = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const cell = (v) => Math.floor(v / CELL);
  const corners = (x, z) => [0, 1].flatMap((i) => [0, 1].map((j) => [cell(x) + i, cell(z) + j]));
  const missing = new Map();
  for (const [x, z] of places)
    for (const [i, j] of [-REACH, REACH].flatMap((a) => [-REACH, REACH].flatMap((b) => corners(x + a, z + b))))
      if (!(i + ',' + j in known)) missing.set(i + ',' + j, [i, j]);
  if (missing.size && offline) throw new Error('Missing local dates of the aerial photographs: ' + file);
  for (const [key, [i, j]] of missing) known[key] = await patiently(() => ask(latlon(i * CELL, j * CELL)));
  if (missing.size) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(known));
  }
  return {
    dates: [...new Set(Object.values(known))].sort(),
    summer: (x, z) => corners(x, z).every((c) => isSummer(known[c.join()])),
  };
}

export const datesOf = (aerial, options) => photoDates({ ...options, ask: (place) => askDate(aerial, place) });
