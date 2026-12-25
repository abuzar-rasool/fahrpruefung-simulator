import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import clip from 'polygon-clipping';
import { shopLabel, storeDirectory } from './city_shops.js';
import { groundKind, partGeometry, shopKind } from './build_buildings.js';
import { CITY, cityTown, defaultCache, loadGround, loadRegion, pointInRing, projector, rings } from './build_city.js';
import { writeHouseKinds } from './build_house_kinds.js';
import { bulkArchives, cityRecord } from './city_sources.js';
import { buildingFiles, fetchBulk, gmlMembers, readMember, utmToLatLon } from './lod2_bulk.js';
import {
  BUILDING_TILE,
  GROUND,
  ON_ROAD,
  decodeBuildingTile,
  encodeBuildingTile,
  groupFlags,
  tileOf,
} from '../js/core/tiles.js';

const ROOT = path.join(import.meta.dirname, '..');
export const CITY_DIR = path.join(ROOT, 'public/towns', CITY.id, 'v' + CITY.version);
const ROAD_GAP = 2.5;
const HALF = { zone: 2.75, town: 3.0, main: 6.725, land: 3.5, ramp: 3.5, motorway: 7.5 };

export const BULK = bulkArchives(cityRecord(CITY.id));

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

export async function cityParts(files, toGame, keep, log = () => {}, zone = 32) {
  const seen = new Set();
  const out = [];
  for (const file of files)
    for await (const entry of buildingFiles(file)) {
      let n = 0;
      for await (const member of gmlMembers(entry))
        for (const raw of readMember(member)) {
          if (seen.has(raw.gid)) continue;
          const first = raw.rings[0][0];
          const ll = utmToLatLon(first[0], first[1], zone);
          if (!keep(toGame(ll.lat, ll.lon))) continue;
          seen.add(raw.gid);
          const part = {
            ...raw,
            rings: raw.rings.map((ring) =>
              ring.map(([e, nn, h]) => {
                const q = utmToLatLon(e, nn, zone);
                return { lat: q.lat, lon: q.lon, h };
              }),
            ),
          };
          const g = partGeometry(part, toGame);
          if (g && keep(g.c)) {
            out.push({ id: g.id, c: g.c, foot: g.foot, bridge: raw.bridge, rec: partRecord(g) });
            n++;
          }
        }
      log(`  ${path.basename(file)}: ${n} parts`);
    }
  return out;
}

export const buildingGroup = (id) => groupFlags(createHash('sha256').update(String(id)).digest().readUInt16LE() + 1);

export function tileParts(parts, flagOf, stripsOf = () => undefined) {
  const tiles = new Map();
  for (const g of parts) {
    const rec = g.rec;
    const [i, j] = tileOf(rec[1][0], rec[1][1]);
    const k = i + ',' + j;
    if (!tiles.has(k)) tiles.set(k, { i, j, list: [] });
    tiles.get(k).list.push({ rec, flag: flagOf(g), id: g.id, strips: stripsOf(g) });
  }
  return [...tiles.values()]
    .sort((p, q) => p.j - q.j || p.i - q.i)
    .map((t) => {
      t.list.sort((p, q) => p.rec[1][1] - q.rec[1][1] || p.rec[1][0] - q.rec[1][0] || (p.id < q.id ? -1 : 1));
      return t;
    });
}

function boxAround(pts) {
  const [xs, zs] = [pts.map((p) => p.x), pts.map((p) => p.z)];
  const [least, most] = [(a, b) => Math.min(a, b), (a, b) => Math.max(a, b)];
  return [xs.reduce(least), xs.reduce(most), zs.reduce(least), zs.reduce(most)];
}

function decksOverWater(polys) {
  const ring = ({ pts }) => [pts.map((p) => [p.x, p.z])];
  const water = polys.filter(({ kind }) => kind === 'water').map((poly) => ({ box: boxAround(poly.pts), poly }));
  return polys.flatMap((poly) => {
    if (poly.kind !== 'decks') return [poly];
    const [x0, x1, z0, z1] = boxAround(poly.pts);
    const under = water.filter(({ box }) => box[0] < x1 && box[1] > x0 && box[2] < z1 && box[3] > z0);
    if (!under.length) return [];
    return clip
      .intersection(ring(poly), clip.union(...under.map((w) => ring(w.poly))))
      .map(([outer]) => ({ kind: 'decks', pts: outer.slice(0, -1).map(([x, z]) => ({ x, z })) }));
  });
}

const sizeOf = (ring) =>
  ring.reduce((sum, p, k) => sum + p.x * ring[(k + 1) % ring.length].z - ring[(k + 1) % ring.length].x * p.z, 0);
const same = (p, q) => p.x === q.x && p.z === q.z;
const side = (a, b, p) => Math.sign((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x));
const meets = (a, b, ring) =>
  ring.some((p, k) => {
    const q = ring[(k + 1) % ring.length];
    if ([p, q].some((r) => same(r, a) || same(r, b))) return false;
    return side(a, b, p) !== side(a, b, q) && side(p, q, a) !== side(p, q, b);
  });

export function aroundIslands(outline, islands) {
  const taken = [];
  let ring = outline;
  for (const [n, found] of islands.entries()) {
    const island = sizeOf(found) > 0 === sizeOf(outline) > 0 ? [...found].reverse() : found;
    const others = islands.slice(n);
    const cuts = island
      .flatMap((b, k) => ring.map((a, i) => ({ i, k, far: Math.hypot(a.x - b.x, a.z - b.z) })))
      .filter(({ i }) => !taken.some((p) => same(p, ring[i])))
      .sort((p, q) => p.far - q.far);
    const cut = cuts.find(({ i, k }) => ![ring, ...others].some((edge) => meets(ring[i], island[k], edge)));
    if (!cut) continue;
    taken.push(ring[cut.i], island[cut.k]);
    const around = [...island.slice(cut.k), ...island.slice(0, cut.k + 1)];
    ring = [...ring.slice(0, cut.i + 1), ...around, ...ring.slice(cut.i)];
  }
  return ring;
}

function waterWithIslands(outlines, islands) {
  const homeOf = (island) =>
    outlines.find((ring) => island.filter((p) => pointInRing(ring, p.x, p.z)).length > island.length / 2);
  const homes = islands.map(homeOf);
  return outlines.map((ring) =>
    aroundIslands(
      ring,
      islands.filter((_, k) => homes[k] === ring),
    ),
  );
}

export function cityGround(elements, toGame) {
  const out = { polys: [], lines: [], trees: [], lamps: [], stops: [], shops: [] };
  const polyKinds = new Set([...GROUND.polys, 'decks']);
  const pt = (q) => toGame(q.lat, q.lon);
  const centre = (g) =>
    pt({ lat: g.reduce((a, q) => a + q.lat, 0) / g.length, lon: g.reduce((a, q) => a + q.lon, 0) / g.length });
  for (const el of elements) {
    const t = el.tags || {};
    const shop = shopKind(t);
    if (shop != null) {
      const g = el.type === 'node' ? [el] : el.center ? [el.center] : (el.geometry || []).filter(Boolean);
      if (el.type === 'relation' || !g.length) continue;
      const p = centre(g);
      out.shops.push({ x: p.x, z: p.z, k: shop, name: shopLabel(t) });
      continue;
    }
    if (el.type === 'node') {
      if (t.highway === 'bus_stop') out.stops.push(pt(el));
      else if (t.highway === 'street_lamp') out.lamps.push(pt(el));
      else if (t.natural === 'tree') out.trees.push(pt(el));
      continue;
    }
    const kind = t.man_made === 'bridge' ? 'decks' : groundKind(t);
    if (!kind) continue;
    if (el.type === 'relation') {
      if (!polyKinds.has(kind)) continue;
      const outlines = (inner) =>
        rings(el, toGame, inner)
          .filter((ring) => ring.length > 3)
          .map((ring) => ring.slice(0, -1));
      const areas = kind === 'water' ? waterWithIslands(outlines(false), outlines(true)) : outlines(false);
      for (const pts of areas) out.polys.push({ kind, pts });
      continue;
    }
    if (!el.geometry) continue;
    const pts = el.geometry.filter(Boolean).map(pt);
    if (kind === 'row') {
      for (let i = 1; i < pts.length; i++) {
        const L = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
        for (let s = 0; s < L; s += 8)
          out.trees.push({
            x: pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * s) / L,
            z: pts[i - 1].z + ((pts[i].z - pts[i - 1].z) * s) / L,
          });
      }
      continue;
    }
    if (/^(fence|wall|hedge)$/.test(kind)) {
      out.lines.push({ kind, pts });
      continue;
    }
    if ((kind === 'service' || kind === 'lane') && t.area !== 'yes') {
      out.lines.push({ kind, pts });
      continue;
    }
    const closed = pts.length > 3 && Math.hypot(pts[0].x - pts.at(-1).x, pts[0].z - pts.at(-1).z) < 0.5;
    if (!closed) continue;
    out.polys.push({ kind: kind === 'lane' || kind === 'service' ? 'parking' : kind, pts: pts.slice(0, -1) });
  }
  out.polys = decksOverWater(out.polys);
  return out;
}

export function clipPolygon(pts, x0, z0, x1, z1) {
  let poly = pts;
  for (const [axis, v, keepAbove] of [
    ['x', x0, true],
    ['x', x1, false],
    ['z', z0, true],
    ['z', z1, false],
  ]) {
    const out = [];
    const ok = (p) => (keepAbove ? p[axis] >= v : p[axis] <= v);
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k];
      const b = poly[(k + 1) % poly.length];
      if (ok(a)) out.push(a);
      if (ok(a) !== ok(b)) {
        const t = (v - a[axis]) / (b[axis] - a[axis]);
        out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      }
    }
    poly = out;
    if (poly.length < 3) return [];
  }
  return poly;
}

export function clipLine(pts, x0, z0, x1, z1) {
  const runs = [];
  let run = [];
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    let t0 = 0;
    let t1 = 1;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    let inside = true;
    for (const [p, q] of [
      [-dx, a.x - x0],
      [dx, x1 - a.x],
      [-dz, a.z - z0],
      [dz, z1 - a.z],
    ]) {
      if (p === 0) {
        if (q < 0) inside = false;
        continue;
      }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
    if (!inside || t0 > t1) {
      if (run.length > 1) runs.push(run);
      run = [];
      continue;
    }
    const A = { x: a.x + dx * t0, z: a.z + dz * t0 };
    const B = { x: a.x + dx * t1, z: a.z + dz * t1 };
    if (!run.length || t0 > 0) {
      if (run.length > 1) runs.push(run);
      run = [A];
    }
    run.push(B);
    if (t1 < 1) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

export function tileGround(ground, size = BUILDING_TILE.size) {
  const tiles = new Map();
  const at = (i, j) => {
    const k = i + ',' + j;
    if (!tiles.has(k))
      tiles.set(k, {
        i,
        j,
        g: {
          shops: [],
          ...Object.fromEntries([...GROUND.polys, ...GROUND.lines].map((n) => [n, []])),
          trees: [],
          lamps: [],
          stops: [],
        },
      });
    return tiles.get(k).g;
  };
  const flat = (pts) => pts.flatMap((p) => [r1(p.x), r1(p.z)]);
  const span = (pts, fn) => {
    const xs = pts.map((p) => p.x);
    const zs = pts.map((p) => p.z);
    for (let i = Math.floor(Math.min(...xs) / size); i <= Math.floor(Math.max(...xs) / size); i++)
      for (let j = Math.floor(Math.min(...zs) / size); j <= Math.floor(Math.max(...zs) / size); j++)
        fn(i, j, i * size, j * size, (i + 1) * size, (j + 1) * size);
  };
  for (const { kind, pts } of ground.polys)
    span(pts, (i, j, x0, z0, x1, z1) => {
      const piece = clipPolygon(pts, x0, z0, x1, z1);
      if (piece.length >= 3) (at(i, j)[kind] ??= []).push(flat(piece));
    });
  for (const { kind, pts } of ground.lines)
    span(pts, (i, j, x0, z0, x1, z1) => {
      for (const run of clipLine(pts, x0, z0, x1, z1)) at(i, j)[kind].push(flat(run));
    });
  for (const kind of GROUND.points)
    for (const p of ground[kind]) at(...tileOf(p.x, p.z, size))[kind].push(r1(p.x), r1(p.z));
  for (const p of ground.shops) at(...tileOf(p.x, p.z, size)).shops.push(r1(p.x), r1(p.z), p.k);
  return tiles;
}

async function main() {
  const cacheArg = process.argv.find((a) => a.startsWith('--cache='));
  const osmCache = cacheArg ? cacheArg.slice(8) : defaultCache();
  const bulkCache = path.join(os.homedir(), '.cache', 'glowlane', 'lod2-bulk');
  return buildBuildings({
    dir: CITY_DIR,
    osmCache,
    bulkCache,
    shopsOnly: process.argv.includes('--shops-only'),
    cachedGround: process.argv.includes('--cached-ground'),
    facadeFile: process.argv.find((arg) => arg.startsWith('--facades='))?.slice(10),
  });
}

export async function buildBuildings({
  dir,
  osmCache,
  bulkCache,
  shopsOnly = false,
  cachedGround = false,
  facadeFile,
  offline = false,
}) {
  const graph = JSON.parse(fs.readFileSync(path.join(dir, 'graph.json'), 'utf8'));
  const town = cityTown();
  const proj = projector(town.lat, town.lon).to;
  const { region } = await loadRegion(osmCache);
  const [lat0, lon0, dx, dz] = graph.geo;
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  const toGame = (lat, lon) => ({ x: (lon - lon0) * kx + dx, z: -(lat - lat0) * 110540 + dz });
  if (shopsOnly) {
    const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    const data = await loadGround(osmCache, region, town, console.log, null, cachedGround);
    const shops = cityGround(data, toGame).shops.filter((p) => region.inside(p.x - dx, p.z - dz));
    if (!shops.some((p) => p.name)) throw new Error('No named shops in the ground data');
    storeDirectory(dir, index, shops);
    return;
  }
  const keep = (p) => region.inside(p.x - dx, p.z - dz);
  const files = [];
  for (const [area, name] of BULK) files.push(await fetchBulk(area, name, bulkCache));
  console.log('LoD2 parts from the bulk download');
  const parts = await cityParts(files, toGame, keep, console.log);
  const o = proj(town.site.origin.lat, town.site.origin.lon);
  const local = (poly) => poly.map(([x, z]) => ({ x: o.x + dx + x, z: o.z + dz + z }));
  const siteArea = (town.site.area || []).map(local);
  const siteDrop = (town.site.drop || []).map(local);
  const kept = parts.filter((g) => !g.bridge && !siteDrop.some((poly) => inside(g.c, poly)));
  for (const g of kept) if (siteArea.some((poly) => inside(g.c, poly))) g.rec[0] = 's';
  const onRoad = roadTest(graph);
  const tiles = tileParts(kept, (g) => (onRoad(g.foot) ? ON_ROAD : 0));
  console.log('ground from OSM');
  const partial = cachedGround;
  const ground = cityGround(await loadGround(osmCache, region, town, console.log, null, partial), toGame);
  const keepGround = (p) => region.inside(p.x - dx, p.z - dz);
  for (const k of ['trees', 'lamps', 'stops', 'shops']) ground[k] = ground[k].filter(keepGround);
  ground.polys = ground.polys.filter((q) => q.pts.some(keepGround));
  ground.lines = ground.lines.filter((q) => q.pts.some(keepGround));
  const groundTiles = tileGround(ground);
  const size = BUILDING_TILE.size;
  const touches = (i, j) => {
    for (let x = i * size; x <= (i + 1) * size; x += 32)
      for (let z = j * size; z <= (j + 1) * size; z += 32) if (keepGround({ x, z })) return true;
    return false;
  };
  for (const [k, g] of groundTiles) if (!touches(g.i, g.j)) groundTiles.delete(k);
  for (const g of groundTiles.values())
    if (!tiles.some((t) => t.i === g.i && t.j === g.j)) tiles.push({ i: g.i, j: g.j, list: [] });
  tiles.sort((p, q) => p.j - q.j || p.i - q.i);
  console.log(
    `  ${ground.polys.length} areas, ${ground.lines.length} lines, ${ground.trees.length} trees, ` +
      `${ground.lamps.length} lamps, ${ground.stops.length} bus stops, ${ground.shops.length} shops`,
  );
  for (const f of fs.readdirSync(dir)) if (/^t_-?\d+_-?\d+\.bin$/.test(f)) fs.rmSync(path.join(dir, f));
  const index = writeCityTiles(dir, CITY, tiles, groundTiles, ground.shops, [
    'Streets: © OpenStreetMap contributors, ODbL 1.0',
    '3D-Gebäudemodelle LoD2: HVBG Hessen, dl-de/zero-2.0, bearbeitet',
    'Ground, trees, lamps, shops: © OpenStreetMap contributors, ODbL 1.0',
  ]);

  if (facadeFile) {
    const { bakeFacades } = await import('./city_facades.js');
    console.log(bakeFacades(dir, kept, JSON.parse(fs.readFileSync(facadeFile))));
  }
  console.log('building ages', await writeHouseKinds(dir, cityRecord(CITY.id), { offline }));
  const list = index.buildings.tiles;
  const raw = list.reduce((s, t) => s + t[3], 0);
  const gz = list.reduce((s, t) => s + t[4], 0);
  console.log(
    `${kept.length} parts (${index.buildings.onRoad} touch a game road, ${parts.length - kept.length} outdated on the ` +
      `test centre) in ${list.length} tiles: ${(raw / 1e6).toFixed(2)} MB, ${(gz / 1e6).toFixed(2)} MB gzip`,
  );
}

export function graphFile(dir) {
  const text = fs.readFileSync(path.join(dir, 'graph.json'));
  return { file: 'graph.json', bytes: text.length, gzip: zlib.gzipSync(text, { level: 9 }).length };
}

export function lookTable(list) {
  return list.flatMap(({ flag, strips }, k) => (flag || strips ? [{ k, flag, strips }] : []));
}

export function writeCityTiles(dir, city, tiles, groundTiles, shops, attribution, { apart = null } = {}) {
  const list = [];
  for (const t of tiles) {
    const bytes = encodeBuildingTile(
      t.i,
      t.j,
      t.list.map((p) => p.rec),
      apart ? [] : t.list.map((p) => p.flag),
      (groundTiles.get(t.i + ',' + t.j) || {}).g || null,
      apart ? lookTable(t.list) : null,
      apart,
    );
    fs.writeFileSync(path.join(dir, `t_${t.i}_${t.j}.bin`), bytes);
    const count = apart ? decodeBuildingTile(bytes).parts.length : t.list.length;
    list.push([t.i, t.j, count, bytes.length, zlib.gzipSync(bytes, { level: 9 }).length]);
  }
  const index = {
    id: city.id,
    version: city.version,
    attribution,
    graph: graphFile(dir),
    buildings: {
      size: BUILDING_TILE.size,
      format: BUILDING_TILE.version,
      parts: list.reduce((n, [, , count]) => n + count, 0),
      onRoad: tiles.reduce((s, t) => s + t.list.filter((p) => p.flag & ON_ROAD).length, 0),
      tiles: list,
    },
  };
  storeDirectory(dir, index, shops, { apart: !!apart });
  return index;
}

if (import.meta.url === 'file://' + process.argv[1])
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
