import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { partGeometry } from './build_buildings.js';
import { CITY, cityTown, defaultCache, loadRegion, projector } from './build_city.js';
import { fetchBulk, gmlMembers, readMember, utmToLatLon, zipEntries } from './lod2_bulk.js';
import { BUILDING_TILE, ON_ROAD, encodeBuildingTile, tileOf } from '../js/core/tiles.js';

const ROOT = path.join(import.meta.dirname, '..');
export const CITY_DIR = path.join(ROOT, 'public/towns', CITY.id, 'v' + CITY.version);
const ROAD_GAP = 2.5;
const HALF = { zone: 2.75, town: 3.0, main: 6.725, land: 3.5, ramp: 3.5, motorway: 7.5 };

export const BULK = [
  ['Kreisfreie Stadt Offenbach-am-Main', 'Offenbach_am_Main-LoD2'],
  ['Landkreis Offenbach', 'Heusenstamm-LoD2'],
  ['Landkreis Offenbach', 'Obertshausen-LoD2'],
];

const r1 = (v) => Math.round(v * 10) / 10;

function compact(ring, c) {
  const out = [];
  for (let i = 0; i < ring.length; i += 3)
    out.push(Math.round((ring[i] - c.x) * 10), Math.round(ring[i + 1] * 10), Math.round((ring[i + 2] - c.z) * 10));
  return out;
}

function inside(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}

function segDist(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1e-9)));
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
}

export function roadTest(graph) {
  const cell = 20;
  const grid = new Map();
  for (const [a, b, kind, , , , sh] of graph.edges) {
    const pts = [graph.nodes[a][0], graph.nodes[a][1], ...sh, graph.nodes[b][0], graph.nodes[b][1]];
    const r = (HALF[kind] || 3) + Math.min(ROAD_GAP, 2.65);
    for (let k = 2; k + 1 < pts.length; k += 2) {
      const p0 = { x: pts[k - 2], z: pts[k - 1] };
      const p1 = { x: pts[k], z: pts[k + 1] };
      const L = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      for (let s = 0; s <= L; s += 1.5) {
        const t = L ? s / L : 0;
        const q = { x: p0.x + (p1.x - p0.x) * t, z: p0.z + (p1.z - p0.z) * t, r };
        const key = Math.floor(q.x / cell) + ',' + Math.floor(q.z / cell);
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(q);
      }
    }
  }
  return (foot) => {
    const xs = foot.map((p) => p.x);
    const zs = foot.map((p) => p.z);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    for (let i = Math.floor((x0 - 12) / cell); i <= Math.floor((x1 + 12) / cell); i++)
      for (let j = Math.floor((z0 - 12) / cell); j <= Math.floor((z1 + 12) / cell); j++)
        for (const q of grid.get(i + ',' + j) || []) {
          if (q.x < x0 - q.r || q.x > x1 + q.r || q.z < z0 - q.r || q.z > z1 + q.r) continue;
          if (inside(q, foot)) return true;
          for (let k = 0; k < foot.length; k++) if (segDist(q, foot[k], foot[(k + 1) % foot.length]) < q.r) return true;
        }
    return false;
  };
}

export function partRecord(g) {
  const c = { x: r1(g.box.x), z: r1(g.box.z) };
  return [
    g.use,
    [c.x, c.z, r1(g.box.hl), r1(g.box.hw), Math.round(g.box.ang * 1000) / 1000],
    g.walls.map((w) => compact(w, c)),
    g.roofs.map((w) => compact(w, c)),
  ];
}

export async function cityParts(files, toGame, keep, log = () => {}) {
  const seen = new Set();
  const out = [];
  for (const file of files)
    for await (const entry of zipEntries(file)) {
      if (!/\.gml$/i.test(entry.name)) continue;
      let n = 0;
      for await (const member of gmlMembers(entry))
        for (const raw of readMember(member)) {
          if (seen.has(raw.gid)) continue;
          const first = raw.rings[0][0];
          const ll = utmToLatLon(first[0], first[1]);
          if (!keep(toGame(ll.lat, ll.lon))) continue;
          seen.add(raw.gid);
          const part = {
            ...raw,
            rings: raw.rings.map((ring) =>
              ring.map(([e, nn, h]) => {
                const q = utmToLatLon(e, nn);
                return { lat: q.lat, lon: q.lon, h };
              }),
            ),
          };
          const g = partGeometry(part, toGame);
          if (g && keep(g.c)) {
            out.push({ id: g.id, c: g.c, foot: g.foot, rec: partRecord(g) });
            n++;
          }
        }
      log(`  ${path.basename(file)}: ${n} parts`);
    }
  return out;
}

export function tileParts(parts, flagOf) {
  const tiles = new Map();
  for (const g of parts) {
    const rec = g.rec;
    const [i, j] = tileOf(rec[1][0], rec[1][1]);
    const k = i + ',' + j;
    if (!tiles.has(k)) tiles.set(k, { i, j, list: [] });
    tiles.get(k).list.push({ rec, flag: flagOf(g), id: g.id });
  }
  return [...tiles.values()]
    .sort((p, q) => p.j - q.j || p.i - q.i)
    .map((t) => {
      t.list.sort((p, q) => p.rec[1][1] - q.rec[1][1] || p.rec[1][0] - q.rec[1][0] || (p.id < q.id ? -1 : 1));
      return t;
    });
}

async function main() {
  const cacheArg = process.argv.find((a) => a.startsWith('--cache='));
  const osmCache = cacheArg ? cacheArg.slice(8) : defaultCache();
  const bulkCache = path.join(os.homedir(), '.cache', 'glowlane', 'lod2-bulk');
  const graph = JSON.parse(fs.readFileSync(path.join(CITY_DIR, 'graph.json'), 'utf8'));
  const town = cityTown();
  const proj = projector(town.lat, town.lon).to;
  const { region } = await loadRegion(osmCache);
  const [lat0, lon0, dx, dz] = graph.geo;
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  const toGame = (lat, lon) => ({ x: (lon - lon0) * kx + dx, z: -(lat - lat0) * 110540 + dz });
  const keep = (p) => region.inside(p.x - dx, p.z - dz);
  const files = [];
  for (const [area, name] of BULK) files.push(await fetchBulk(area, name, bulkCache));
  console.log('LoD2 parts from the bulk download');
  const parts = await cityParts(files, toGame, keep, console.log);
  const o = proj(town.site.origin.lat, town.site.origin.lon);
  const local = (poly) => poly.map(([x, z]) => ({ x: o.x + dx + x, z: o.z + dz + z }));
  const siteArea = (town.site.area || []).map(local);
  const siteDrop = (town.site.drop || []).map(local);
  const kept = parts.filter((g) => !siteDrop.some((poly) => inside(g.c, poly)));
  for (const g of kept) if (siteArea.some((poly) => inside(g.c, poly))) g.rec[0] = 's';
  const onRoad = roadTest(graph);
  const tiles = tileParts(kept, (g) => (onRoad(g.foot) ? ON_ROAD : 0));
  for (const f of fs.readdirSync(CITY_DIR)) if (/^t_-?\d+_-?\d+\.bin$/.test(f)) fs.rmSync(path.join(CITY_DIR, f));
  const list = [];
  for (const t of tiles) {
    const bytes = encodeBuildingTile(
      t.i,
      t.j,
      t.list.map((p) => p.rec),
      t.list.map((p) => p.flag),
    );
    fs.writeFileSync(path.join(CITY_DIR, `t_${t.i}_${t.j}.bin`), bytes);
    list.push([t.i, t.j, t.list.length, bytes.length, zlib.gzipSync(bytes, { level: 9 }).length]);
  }
  const graphText = fs.readFileSync(path.join(CITY_DIR, 'graph.json'));
  const index = {
    id: CITY.id,
    version: CITY.version,
    attribution: [
      'Streets: © OpenStreetMap contributors, ODbL 1.0',
      '3D-Gebäudemodelle LoD2: HVBG Hessen, dl-de/zero-2.0, bearbeitet',
    ],
    graph: { file: 'graph.json', bytes: graphText.length, gzip: zlib.gzipSync(graphText, { level: 9 }).length },
    buildings: {
      size: BUILDING_TILE.size,
      format: BUILDING_TILE.version,
      parts: kept.length,
      onRoad: tiles.reduce((s, t) => s + t.list.filter((p) => p.flag & ON_ROAD).length, 0),
      tiles: list,
    },
  };
  fs.writeFileSync(path.join(CITY_DIR, 'index.json'), JSON.stringify(index) + '\n');
  const raw = list.reduce((s, t) => s + t[3], 0);
  const gz = list.reduce((s, t) => s + t[4], 0);
  console.log(
    `${kept.length} parts (${index.buildings.onRoad} touch a game road, ${parts.length - kept.length} outdated on the ` +
      `test centre) in ${list.length} tiles: ${(raw / 1e6).toFixed(2)} MB, ${(gz / 1e6).toFixed(2)} MB gzip`,
  );
}

if (import.meta.url === 'file://' + process.argv[1]) await main();
