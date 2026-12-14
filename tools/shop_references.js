import fs from 'node:fs';
import path from 'node:path';
import { readToken } from './mapillary_signs.js';
import { createHash } from 'node:crypto';

export function shopBoxes(shops, geo) {
  const [lat, lon, dx, dz] = geo;
  const k = Math.cos((lat * Math.PI) / 180) * 111320;
  const boxes = [];
  for (const [size, min] of [
    [1000, 1],
    [200, 10],
  ]) {
    const cells = new Map();
    for (const [x, z] of shops) {
      const key = Math.floor(x / size) + ',' + Math.floor(z / size);
      cells.set(key, 1 + (cells.get(key) || 0));
    }
    for (const [key, count] of [...cells].sort()) {
      if (count < min) continue;
      const [x, z] = key.split(',').map((t) => Number(t) * size);
      boxes.push(
        [
          lon + (x - 60 - dx) / k,
          lat - (z + size + 60 - dz) / 110540,
          lon + (x + size + 60 - dx) / k,
          lat - (z - 60 - dz) / 110540,
        ]
          .map((v) => v.toFixed(7))
          .join(','),
      );
    }
  }
  return boxes;
}

export async function collectPhotos(shops, geo, cache, offline, cachedOnly = false) {
  const out = new Map();
  for (const bbox of shopBoxes(shops, geo)) {
    const key = createHash('sha256').update(bbox).digest('hex');
    const file = path.join(cache, key + '.json');
    if (!fs.existsSync(file)) {
      if (cachedOnly) continue;
      if (offline) throw new Error('Missing street photo metadata for ' + bbox);
      const token = readToken();
      if (!token) throw new Error('Set MAPILLARY_TOKEN to fetch street photo metadata');
      const params = new URLSearchParams({
        bbox,
        limit: '2000',
        fields: 'id,geometry,computed_geometry,compass_angle,computed_compass_angle,camera_type,captured_at',
      });
      const response = await fetch('https://graph.mapillary.com/images?' + params, {
        headers: { Authorization: 'OAuth ' + token },
        signal: AbortSignal.timeout(45000),
      });
      if (!response.ok) throw new Error('Mapillary returned HTTP ' + response.status + ' for ' + bbox);
      const { data } = await response.json();
      if (!Array.isArray(data)) throw new Error('Missing Mapillary records');
      fs.mkdirSync(cache, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data));
      console.log('Street photo sample', bbox, data.length);
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    for (const p of JSON.parse(fs.readFileSync(file))) out.set(p.id, p);
  }
  return [...out.values()];
}

export function matchPhotos(shops, geo, photos, signs = []) {
  const [lat, lon, dx, dz] = geo;
  const k = Math.cos((lat * Math.PI) / 180) * 111320;
  const grid = new Map();
  const cell = (x, z) => Math.floor(x / 64) + ',' + Math.floor(z / 64);
  for (const p of photos) {
    const [u, v] = (p.computed_geometry || p.geometry)?.coordinates || [];
    const heading = p.computed_compass_angle ?? p.compass_angle;
    const pano = ['spherical', 'equirectangular'].includes(p.camera_type);
    if (!Number.isFinite(u) || !Number.isFinite(v) || (!pano && !Number.isFinite(heading)) || !/^\d+$/.test(p.id))
      continue;
    const x = (u - lon) * k + dx;
    const z = (lat - v) * 110540 + dz;
    const key = cell(x, z);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push({ x, z, heading, pano, id: String(p.id), time: p.captured_at || 0 });
  }
  const used = new Set();
  return shops.map(([sx, sz, kind, name]) => {
    const gap = (s) => Math.hypot(sx - s.x, sz - s.z);
    const sign = signs.filter((s) => s.name === name && !used.has(s) && gap(s) < 28).sort((a, b) => gap(a) - gap(b))[0];
    if (sign) used.add(sign);
    const x = sign?.x ?? sx;
    const z = sign?.z ?? sz;
    const options = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const p of grid.get(cell(x + i * 64, z + j * 64)) || []) {
          const d = Math.hypot(x - p.x, z - p.z);
          if (d < 5 || d > 55) continue;
          if (sign && sign.nx * (p.x - x) + sign.nz * (p.z - z) < 0.24 * d) continue;
          const h = Math.atan2(z - p.z, x - p.x);
          const err = p.pano ? 0 : (Math.acos(Math.cos(h + Math.PI / 2 - (p.heading * Math.PI) / 180)) * 180) / Math.PI;
          if (err > 43) continue;
          options.push({ ...p, d, h, err, score: Math.abs(d - 20) + err * 0.55 });
        }
    options.sort((a, b) => a.score - b.score || b.time - a.time || a.id.localeCompare(b.id));
    const picks = [];
    for (const p of options) {
      if (picks.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 7)) continue;
      picks.push(p);
      if (picks.length === 3) break;
    }
    return {
      name,
      x: sx,
      z: sz,
      sign: sign ? [+x.toFixed(2), +z.toFixed(2)] : null,
      kind,
      candidates: picks.map((p) => ({
        id: p.id,
        captured: p.time,
        distance: +p.d.toFixed(1),
        angle: +p.err.toFixed(1),
        camera: [+p.x.toFixed(1), +p.z.toFixed(1), +p.h.toFixed(4), 0.1],
      })),
    };
  });
}
