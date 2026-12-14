import fs from 'node:fs';
import path from 'node:path';
import { decodeBuildingTile, tileOf } from '../js/core/tiles.js';

export function shopLabel(t) {
  if (['vacant', 'no', 'closed', 'construction'].includes(t.shop) || t.disused === 'yes' || t.abandoned === 'yes')
    return '';
  if (
    ['private', 'no'].includes(t.access) ||
    ['underground', 'indoor'].includes(t.location) ||
    (t.indoor && t.indoor !== 'no')
  )
    return '';
  if (
    t.level != null &&
    !String(t.level)
      .split(';')
      .some((l) => l.trim() === '0')
  )
    return '';
  if (['doctors', 'dentist'].includes(t.amenity)) return '';
  return (t['name:de'] || t.name || t.brand || '').replace(/\s+/gu, ' ').trim();
}

function footprintDistance(x, z, walls) {
  let inside = false;
  let gap = Infinity;
  for (const w of walls) {
    for (let i = 0, j = w.length - 3; i < w.length; j = i, i += 3) {
      if (w[i + 1] >= 0 || w[j + 1] >= 0) continue;
      const ax = w[i];
      const az = w[i + 2];
      const dx = w[j] - ax;
      const dz = w[j + 2] - az;
      if (az > z !== w[j + 2] > z && x < ax + ((z - az) * dx) / dz) inside = !inside;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      gap = Math.min(gap, Math.hypot(x - ax - t * dx, z - az - t * dz));
    }
  }
  return (inside ? -gap : gap) / 10;
}

export function matchShops(shops, parts) {
  const cells = new Map();
  const cell = (x, z) => tileOf(x, z, 32).join(',');
  for (const p of shops) {
    if (!p.name) continue;
    const key = cell(p.x, p.z);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(p);
  }
  const matches = new Map();
  for (const [use, [x, z, hl, hw], walls] of parts) {
    const hall = use !== 'r' && hl * hw > 110;
    if (use === 's' || (hall && use !== 'c')) continue;
    const r = Math.hypot(hl, hw) + 2;
    for (let i = Math.floor((x - r) / 32); i <= Math.floor((x + r) / 32); i++)
      for (let j = Math.floor((z - r) / 32); j <= Math.floor((z + r) / 32); j++) {
        for (const p of cells.get(i + ',' + j) || []) {
          if (Math.hypot(p.x - x, p.z - z) > r) continue;
          const gap = footprintDistance((p.x - x) * 10, (p.z - z) * 10, walls);
          if (gap > 2 || (hall && gap < -8)) continue;
          const key = x + ',' + z;
          const prior = matches.get(p);
          const rank = prior && (Number(gap > 0) - Number(prior.gap > 0) || Math.abs(gap) - Math.abs(prior.gap));
          if (!prior || rank < 0 || (rank === 0 && key < prior.key)) matches.set(p, { key, gap });
        }
      }
  }
  const out = {};
  for (const [p, { key }] of matches) {
    const rows = (out[key] ??= []);
    if (!rows.some((row) => row[3] === p.name))
      rows.push([Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, p.k, p.name]);
  }
  return out;
}

export function storeDirectory(dir, index, shops) {
  function* parts() {
    for (const [i, j] of index.buildings.tiles) {
      const file = path.join(dir, `t_${i}_${j}.bin`);
      yield* decodeBuildingTile(fs.readFileSync(file)).parts;
    }
  }
  index.storefronts = matchShops(shops, parts());
  console.log(Object.values(index.storefronts).flat().length, 'matched shop names');
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index) + '\n');
}
