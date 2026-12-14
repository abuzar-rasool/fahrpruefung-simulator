import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TOWNS as CONFIG, overpass } from './build_towns.js';
import { TOWNS } from '../js/data/towns.js';
import { MAP, buildMap } from '../js/core/map.js';

const ROOT = path.join(import.meta.dirname, '..');
const WFS = 'https://inspire-hessen.de/ows/services/org.2.ef07833e-78a6-4c2c-a895-e31de788aac3_wfs';
const UA = 'glowlane-build';
const TILE = 0.002;
const KZ = 110540;
const ROAD_GAP = 2.5;
const USE = { residential: 'r', commerceAndServices: 'c', industrial: 'i', publicServices: 'p', agriculture: 'a' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (v) => Math.round(v * 10) / 10;

async function fetchTile(bbox, cache) {
  const file = path.join(cache, 'lod2_' + bbox.map((v) => v.toFixed(4)).join('_') + '.xml');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const url =
    WFS +
    '?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=bu-core3d:Building' +
    '&SRSNAME=urn:ogc:def:crs:EPSG::7423&BBOX=' +
    bbox.map((v) => v.toFixed(5)).join(',') +
    ',urn:ogc:def:crs:EPSG::4326';
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      const text = await res.text();
      if (res.ok && text.includes('wfs:FeatureCollection')) {
        fs.writeFileSync(file, text);
        await sleep(1500);
        return text;
      }
      console.log(`  WFS ${res.status}, retrying`);
    } catch (err) {
      console.log(`  WFS ${err.message}, retrying`);
    }
    await sleep(10000 * (attempt + 1));
  }
  throw new Error('the LoD2 service did not answer');
}

export function readParts(xml) {
  const parts = [];
  const chunks = xml.split('<bu-core3d:Building gml:id="').slice(1);
  for (const chunk of chunks) {
    const id = chunk.slice(0, chunk.indexOf('"'));
    const use = (chunk.match(/CurrentUseValue\/(\w+)/) || [])[1] || '';
    const blocks = chunk.matchAll(
      /<bu-core3d:geometryMultiSurface>[\s\S]*?gml:id="([^"]+)"([\s\S]*?)<\/bu-core3d:geometryMultiSurface>/g,
    );
    for (const [, gid, body] of blocks) {
      const rings = [...body.matchAll(/<gml:posList[^>]*>([^<]*)<\/gml:posList>/g)].map((m) => {
        const v = m[1].trim().split(/\s+/).map(Number);
        const ring = [];
        for (let i = 0; i + 2 < v.length; i += 3) ring.push({ lat: v[i], lon: v[i + 1], h: v[i + 2] });
        return ring;
      });
      parts.push({ id, gid, use: USE[use] || 'o', rings });
    }
  }
  return parts;
}

function normal(ring) {
  const n = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    n.x += (a.y - b.y) * (a.z + b.z);
    n.y += (a.z - b.z) * (a.x + b.x);
    n.z += (a.x - b.x) * (a.y + b.y);
  }
  const L = Math.hypot(n.x, n.y, n.z) || 1;
  return { x: n.x / L, y: n.y / L, z: n.z / L, area: L / 2 };
}

const area2 = (pts) => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.z - q.x * p.z;
  }
  return a / 2;
};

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

export function boxOf(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 0.5) continue;
    const ux = (b.x - a.x) / L;
    const uz = (b.z - a.z) / L;
    let u0 = 1e9;
    let u1 = -1e9;
    let v0 = 1e9;
    let v1 = -1e9;
    for (const p of pts) {
      const u = p.x * ux + p.z * uz;
      const v = -p.x * uz + p.z * ux;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A) {
      const cu = (u0 + u1) / 2;
      const cv = (v0 + v1) / 2;
      best = {
        A,
        x: cu * ux - cv * uz,
        z: cu * uz + cv * ux,
        hl: (u1 - u0) / 2,
        hw: (v1 - v0) / 2,
        ang: Math.atan2(uz, ux),
      };
    }
  }
  return best;
}

export function partGeometry(part, toGame) {
  const rings = part.rings
    .map((ring) => ring.map((q) => ({ ...toGame(q.lat, q.lon), y: q.h })))
    .map((ring) =>
      ring.length > 3 && Math.hypot(ring[0].x - ring.at(-1).x, ring[0].z - ring.at(-1).z) < 0.01
        ? ring.slice(0, -1)
        : ring,
    )
    .filter((ring) => ring.length >= 3);
  if (!rings.length) return null;
  const ys = rings.flat().map((p) => p.y);
  const low = Math.min(...ys);
  const high = Math.max(...ys);
  const tol = Math.min(1.2, (high - low) * 0.5);
  const groundAt = new Map();
  const key = (p) => Math.round(p.x * 10) + ',' + Math.round(p.z * 10);
  for (const p of rings.flat()) if (!groundAt.has(key(p)) || groundAt.get(key(p)) > p.y) groundAt.set(key(p), p.y);
  const isGround = (p) => p.y < low + tol && groundAt.get(key(p)) === p.y;
  const walls = [];
  const roofs = [];
  let foot = null;
  for (const ring of rings) {
    const n = normal(ring);
    if (n.area < 0.05) continue;
    if (n.y < -0.9 && ring.every(isGround)) {
      const pts = ring.map((p) => ({ x: p.x, z: p.z }));
      if (!foot || Math.abs(area2(pts)) > Math.abs(area2(foot))) foot = pts;
      continue;
    }
    const out = ring.flatMap((p) => [r1(p.x), r1(isGround(p) ? -0.3 : p.y - low), r1(p.z)]);
    if (Math.abs(n.y) < 0.25) walls.push(out);
    else if (n.y > 0) roofs.push(out);
  }
  if (!foot) {
    const all = rings.flat().filter(isGround);
    if (all.length < 3) return null;
    foot = all.map((p) => ({ x: p.x, z: p.z }));
  }
  const box = boxOf(foot);
  if (!box || high - low < 1.5 || !roofs.length) return null;
  const c = foot.reduce((s, p) => ({ x: s.x + p.x / foot.length, z: s.z + p.z / foot.length }), { x: 0, z: 0 });
  return { id: part.id, use: part.use, foot, c, box, walls, roofs, height: high - low };
}

function roadGrid() {
  const cell = 20;
  const grid = new Map();
  for (const e of MAP.edgeList) {
    const r = e.hw + Math.min(ROAD_GAP, (e.sw || 0) + 0.15);
    for (let s = 0; s <= e.len; s += 1.5) {
      const p = e.poly.at(Math.min(s, e.len));
      const k = Math.floor(p.x / cell) + ',' + Math.floor(p.z / cell);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push({ x: p.x, z: p.z, r });
    }
  }
  return (foot) => {
    let x0 = 1e9;
    let x1 = -1e9;
    let z0 = 1e9;
    let z1 = -1e9;
    for (const p of foot) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z);
      z1 = Math.max(z1, p.z);
    }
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

const GREEN = /^(grass|meadow|village_green|recreation_ground|cemetery|allotments|greenfield|flowerbed|orchard)$/;
const LEISURE = /^(park|garden|playground|pitch|sports_centre|golf_course|dog_park)$/;
const PAVED = /^(commercial|retail|industrial|railway|construction|garages)$/;

export function groundKind(t) {
  if (t.amenity === 'parking' && !/underground|multi-storey|rooftop/.test(t.parking || '')) return 'parking';
  if (t.highway === 'service') return t.service === 'parking_aisle' || t.service === 'driveway' ? 'lane' : 'service';
  if (t.landuse === 'forest' || t.natural === 'wood' || t.natural === 'scrub') return 'wood';
  if (t.natural === 'water' || t.landuse === 'basin' || t.landuse === 'reservoir') return 'water';
  if (t.leisure === 'pitch') return 'pitch';
  if (GREEN.test(t.landuse || '') || LEISURE.test(t.leisure || '') || /^(grassland|heath)$/.test(t.natural || ''))
    return 'green';
  if (PAVED.test(t.landuse || '')) return 'yard';
  if (t.natural === 'tree_row') return 'row';
  if (/^(fence|wall|hedge)$/.test(t.barrier || '')) return t.barrier;
  return null;
}

const SHOP_SIGN = {
  bakery: 0,
  hairdresser: 1,
  florist: 2,
  fast_food: 3,
  optician: 4,
  cafe: 5,
  kiosk: 6,
  butcher: 7,
  ice_cream: 8,
  books: 9,
  travel_agency: 10,
  pharmacy: 11,
  chemist: 11,
  mobile_phone: 12,
  beverages: 13,
  shoes: 14,
  restaurant: 15,
};

export function shopKind(t) {
  if (!t.shop && !t.amenity) return null;
  if (
    t.amenity &&
    !/^(cafe|restaurant|fast_food|bank|pharmacy|bar|pub|ice_cream|post_office|doctors|dentist)$/.test(t.amenity)
  )
    return null;
  const k = SHOP_SIGN[t.shop] ?? SHOP_SIGN[t.amenity];
  return k == null ? -1 : k;
}

function groundQuery(b) {
  return (
    `[out:json][timeout:180][bbox:${b.map((v) => v.toFixed(5)).join(',')}];(` +
    'way["landuse"];way["natural"~"^(wood|scrub|grassland|heath|tree_row|water)$"];' +
    'way["leisure"~"^(park|garden|playground|pitch|sports_centre|golf_course|dog_park)$"];' +
    'way["amenity"="parking"];way["highway"="service"];way["barrier"~"^(fence|wall|hedge)$"];' +
    'node["natural"="tree"];node["highway"="bus_stop"];nwr["shop"];' +
    'nwr["amenity"~"^(cafe|restaurant|fast_food|bank|pharmacy|bar|pub|ice_cream|post_office|doctors|dentist)$"];' +
    ');out geom;'
  );
}

function compact(ring, c) {
  const out = [];
  for (let i = 0; i < ring.length; i += 3)
    out.push(Math.round((ring[i] - c.x) * 10), Math.round(ring[i + 1] * 10), Math.round((ring[i + 2] - c.z) * 10));
  return out;
}

function extentOf(conf, T, toGame) {
  const o = conf.site.origin;
  const centre = toGame(o.lat, o.lon);
  const kx = Math.cos((T.geo[0] * Math.PI) / 180) * 111320;
  if (conf.buildings.radius) {
    const m = conf.buildings.radius + 40;
    return {
      centre,
      ll: [o.lat - m / KZ, o.lon - m / kx, o.lat + m / KZ, o.lon + m / kx],
      inside: (p) => Math.hypot(p.x - centre.x, p.z - centre.z) < conf.buildings.radius,
      out: { centre: [r1(centre.x), r1(centre.z)], radius: conf.buildings.radius },
    };
  }
  const b = conf.box;
  const ll = [conf.lat - b.s / KZ, conf.lon - b.w0 / kx, conf.lat + b.n / KZ, conf.lon + b.e / kx];
  const p0 = toGame(ll[2], ll[1]);
  const p1 = toGame(ll[0], ll[3]);
  return {
    centre,
    ll,
    inside: (p) => p.x > p0.x && p.x < p1.x && p.z > p0.z && p.z < p1.z,
    out: { centre: [r1(centre.x), r1(centre.z)], box: [r1(p0.x), r1(p0.z), r1(p1.x), r1(p1.z)] },
  };
}

function groundOf(data, toGame, ext, onRoad) {
  const out = { parking: [], service: [], lane: [], yard: [], green: [], pitch: [], wood: [], water: [] };
  const lines = { fence: [], wall: [], hedge: [] };
  const trees = [];
  const shops = [];
  const stops = [];
  const pt = (q) => toGame(q.lat, q.lon);
  const flat = (pts) => pts.flatMap((p) => [r1(p.x), r1(p.z)]);
  const clear = (p) => !onRoad([p, { x: p.x + 0.01, z: p.z }, { x: p.x, z: p.z + 0.01 }]);
  for (const el of data.elements) {
    const t = el.tags || {};
    const kindOfShop = shopKind(t);
    if (kindOfShop != null) {
      const g = el.type === 'node' ? [el] : (el.geometry || []).filter(Boolean);
      if (g.length) {
        const p = pt({
          lat: g.reduce((a, q) => a + q.lat, 0) / g.length,
          lon: g.reduce((a, q) => a + q.lon, 0) / g.length,
        });
        if (ext.inside(p)) shops.push(r1(p.x), r1(p.z), kindOfShop);
      }
      continue;
    }
    if (el.type === 'node' && t.highway === 'bus_stop') {
      const p = pt(el);
      if (ext.inside(p)) stops.push(r1(p.x), r1(p.z));
      continue;
    }
    if (el.type === 'node') {
      if (t.natural !== 'tree') continue;
      const p = pt(el);
      if (ext.inside(p) && clear(p)) trees.push(r1(p.x), r1(p.z));
      continue;
    }
    const kind = groundKind(t);
    if (!kind || !el.geometry) continue;
    const pts = el.geometry.filter(Boolean).map(pt);
    if (!pts.some((p) => ext.inside(p))) continue;
    if (kind === 'row') {
      for (let i = 1; i < pts.length; i++) {
        const L = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
        for (let s = 0; s < L; s += 8) {
          const p = {
            x: pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * s) / L,
            z: pts[i - 1].z + ((pts[i].z - pts[i - 1].z) * s) / L,
          };
          if (ext.inside(p) && clear(p)) trees.push(r1(p.x), r1(p.z));
        }
      }
      continue;
    }
    if (lines[kind]) {
      lines[kind].push(flat(pts));
      continue;
    }
    if (kind === 'service' || kind === 'lane') {
      if (t.area !== 'yes') {
        out[kind].push(flat(pts));
        continue;
      }
    }
    const closed = pts.length > 3 && Math.hypot(pts[0].x - pts.at(-1).x, pts[0].z - pts.at(-1).z) < 0.5;
    if (!closed) continue;
    out[kind === 'lane' || kind === 'service' ? 'parking' : kind].push(flat(pts.slice(0, -1)));
  }
  return { ...out, ...lines, trees, shops, stops };
}

export async function buildTown(conf, cache) {
  const T = TOWNS.find((t) => t.id === conf.id);
  const [lat0, lon0, dx, dz] = T.geo;
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  const toGame = (lat, lon) => ({ x: (lon - lon0) * kx + dx, z: -(lat - lat0) * KZ + dz });
  const ext = extentOf(conf, T, toGame);
  const { centre, ll } = ext;
  const parts = new Map();
  for (let la = ll[0]; la < ll[2]; la += TILE)
    for (let lo = ll[1]; lo < ll[3]; lo += TILE * 1.5) {
      const xml = await fetchTile([la, lo, Math.min(la + TILE, ll[2]), Math.min(lo + TILE * 1.5, ll[3])], cache);
      for (const p of readParts(xml)) parts.set(p.gid, p);
    }
  MAP.town = conf.id;
  MAP.seed = 1;
  MAP.built = false;
  buildMap();
  const onRoad = roadGrid();
  const local = (p) => ({ x: centre.x + p[0], z: centre.z + p[1] });
  const siteArea = (conf.site.area || []).map((poly) => poly.map(local));
  const siteDrop = (conf.site.drop || []).map((poly) => poly.map(local));
  const keepOut = (conf.site.model && conf.site.model.apron ? conf.site.model.apron : []).map((poly) =>
    poly.map(local),
  );
  const geo = [...parts.values()].map((p) => partGeometry(p, toGame)).filter(Boolean);
  const near = geo.filter((g) => ext.inside(g.c));
  const drop = new Set();
  const why = { road: 0, site: 0 };
  for (const g of near) {
    if (siteArea.some((poly) => inside(g.c, poly))) g.use = 's';
    else if (siteDrop.some((poly) => inside(g.c, poly))) {
      drop.add(g.id);
      why.site++;
    } else if (onRoad(g.foot)) {
      drop.add(g.id);
      why.road++;
    }
  }
  const kept = near.filter((g) => !drop.has(g.id));
  const osm = await overpass(groundQuery(ll), path.join(cache, 'ground2_' + conf.id + '.json'));
  const ground = groundOf(osm, toGame, ext, onRoad);
  const t = ground.trees;
  ground.trees = [];
  for (let i = 0; i < t.length; i += 2)
    if (!keepOut.some((poly) => inside({ x: t[i], z: t[i + 1] }, poly))) ground.trees.push(t[i], t[i + 1]);
  MAP.town = null;
  MAP.built = false;
  console.log(
    `  ${parts.size} LoD2 parts fetched, ${near.length} in the area, ` +
      `${why.road} parts on a road and ${why.site} outdated parts on the test centre dropped, ${kept.length} kept`,
  );
  console.log(
    '  ground: ' +
      Object.entries(ground)
        .map(([k, v]) => k + ' ' + (k === 'trees' ? v.length / 2 : v.length))
        .join(', '),
  );
  return {
    ...ext.out,
    parts: kept.map((g) => {
      const c = { x: r1(g.box.x), z: r1(g.box.z) };
      return [
        g.use,
        [c.x, c.z, r1(g.box.hl), r1(g.box.hw), Math.round(g.box.ang * 1000) / 1000],
        g.walls.map((w) => compact(w, c)),
        g.roofs.map((w) => compact(w, c)),
      ];
    }),
    ground,
  };
}

async function main() {
  const cacheArg = process.argv.find((a) => a.startsWith('--cache='));
  const cache = cacheArg ? cacheArg.slice(8) : path.join(os.tmpdir(), 'glowlane-lod2');
  fs.mkdirSync(cache, { recursive: true });
  const want = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  for (const conf of CONFIG) {
    if (!conf.buildings || (want.length && !want.includes(conf.id))) continue;
    console.log(conf.id);
    const data = await buildTown(conf, cache);
    const out = path.join(ROOT, 'js/data/buildings_' + conf.id + '.js');
    fs.writeFileSync(out, 'export const BUILDINGS = ' + JSON.stringify(data) + ';\n');
    console.log('  wrote', path.relative(ROOT, out), (fs.statSync(out).size / 1024).toFixed(0) + ' kB');
  }
}

if (import.meta.url === 'file://' + process.argv[1]) await main();
