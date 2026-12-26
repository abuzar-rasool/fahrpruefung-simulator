import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  Net,
  TOWNS,
  attachSite,
  chains,
  condOf,
  dist,
  filletCorners,
  flip,
  laneSpec,
  openWays,
  UNKNOWN,
  leftApproaches,
  limitOf,
  markLefts,
  nearestNode,
  noThroughList,
  polyLen,
  siteOut,
  simplify,
  tidy,
  ARC,
} from './build_towns.js';
import {
  MAPILLARY_ATTRIBUTION,
  defaultSignCache,
  fetchSigns,
  loadSigns,
  signCacheComplete,
} from './mapillary_signs.js';
import { streetFurniture } from './city_crossings.js';
import { lanePlacements, placementsOf } from './city_placements.js';
import { bumpKind, edgeLights, edgeSurfaces, speedBumps } from './city_surfaces.js';
import { edgeLimits, isTownSign } from './city_limits.js';
import { advisoryLanes, cityMarkings } from './city_markings.js';
import { spreadPairs } from './city_pairs.js';
import { joinRampMouths } from './city_ramps.js';
import { giveWaySigns, packSigns, snapCitySigns } from './city_signs.js';
import { restrictionQuery, turnBans, turnRules } from './city_turns.js';
import { addAll, boundsOf, wrapPi } from '../js/core/util.js';

const ROOT = path.join(import.meta.dirname, '..');
const UA = 'glowlane-city-build/1.0 (street maps for a driving simulator)';
const SERVERS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
const KZ = 110540;

export const DRIVABLE =
  '^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street)$';

export const CITY = {
  id: 'offenbach',
  version: 1,
  relation: 62695,
  tile: 1000,
  cityMargin: 150,
  wayMargin: 20,
  corridorMargin: 200,
  corridorBox: { s: 50.05, w: 8.72, n: 50.11, e: 8.85 },
  a3: {
    ref: /(^|;)\s*A 3\s*($|;)/,
    exits: { 52: 'Offenbach', 53: 'Obertshausen' },
    before: 1000,
    after: 1000,
    linkReach: 1200,
  },
  loop: /^(L 3001|L 3313|B 459|L 3117|L 3405)$/,
  minCore: -5,
  lightLink: 30,
  medianMax: 30,
  a661: {
    ref: /(^|;)\s*A 661\s*($|;)/,
    from: 'Offenbach-Kaiserlei',
    to: 'Offenbacher Kreuz',
    ramps: /^1[56]$/,
    margin: 60,
  },
  west: {
    box: { s: 50.069, w: 8.7155, n: 50.0785, e: 8.728 },
    roads: /^(trunk|trunk_link)$/,
    street: /^Kesselbruchschneise$/,
    margin: 40,
  },
  a3east: {
    box: { s: 50.025, w: 8.8, n: 50.07, e: 8.945 },
    exits: { 54: 'Hanau' },
    end: { ref: '55', name: 'Seligenstadt', after: 300 },
    margin: 30,
    hub: { ref: '54', r: 650 },
    hubRoads: /^(trunk|trunk_link|motorway_link)$/,
  },
  areas: [
    ['Zentrum', 262, -1188],
    ['Mathildenviertel', 1296, -1114],
    ['Westend', -598, -816],
    ['Nordend', -562, -1569],
    ['Kaiserlei', -1627, -1483],
    ['Senefelderquartier', 259, -258],
    ['Lindenfeld', 1278, -412],
    ['Musikerviertel', 171, 215],
    ['Buchhügel', 1509, 217],
    ['Bieberer Berg', 3120, -158],
    ['Offenbach-Ost', 2545, -1293],
    ['Bieber', 4297, 908],
    ['Lauterborn', -57, 1158],
    ['Buchrain', -1359, 1568],
    ['Carl-Ulrich-Siedlung', 929, 1442],
    ['Tempelsee', 1923, 2361],
    ['Rosenhöhe', -314, 3189],
  ],
};

export const cityTown = () => ({ ...TOWNS.find((t) => t.id === CITY.id), areas: CITY.areas });

export function projector(lat0, lon0) {
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  return {
    to: (lat, lon) => ({ x: (lon - lon0) * kx, z: -(lat - lat0) * KZ }),
    back: (x, z) => ({ lat: lat0 - z / KZ, lon: lon0 + x / kx }),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastCall = 0;

export async function overpassCached(query, file, log = console.log, offset = 0, servers = SERVERS) {
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = lastCall + 2500 - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const url = servers[(attempt + offset) % servers.length];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
      });
      const text = await res.text();
      if (res.ok && text.includes('"elements"') && !text.includes('"remark": "runtime error')) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file + '.part', text);
        fs.renameSync(file + '.part', file);
        return JSON.parse(text);
      }
      log(`  ${url}: ${res.status}, retrying`);
    } catch (err) {
      log(`  ${url}: ${err.message}, retrying`);
    }
    if (attempt < 4) await sleep(10000 * 2 ** attempt);
  }
  throw new Error('The OpenStreetMap servers did not answer. Run the same command again, finished downloads are kept');
}

export function rings(relation, proj, inner = false) {
  const ways = relation.members
    .filter((m) => m.type === 'way' && (m.role === 'inner') === inner && m.geometry)
    .map((m) => m.geometry.map((g) => proj(g.lat, g.lon)));
  const out = [];
  const key = (p) => p.x.toFixed(2) + ',' + p.z.toFixed(2);
  while (ways.length) {
    const ring = ways.shift();
    for (let grown = true; grown && key(ring[0]) !== key(ring.at(-1));) {
      grown = false;
      for (let i = 0; i < ways.length; i++) {
        const w = ways[i];
        if (key(w[0]) === key(ring.at(-1))) addAll(ring, w.slice(1));
        else if (key(w.at(-1)) === key(ring.at(-1))) addAll(ring, w.slice(0, -1).reverse());
        else continue;
        ways.splice(i, 1);
        grown = true;
        break;
      }
    }
    out.push(ring);
  }
  return out.sort((a, b) => b.length - a.length);
}

export function pointInRing(ring, x, z) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}

export function lineIndex(lines, cell = 100) {
  const grid = new Map();
  for (const { pts, r } of lines)
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const x0 = Math.floor((Math.min(a.x, b.x) - r) / cell);
      const x1 = Math.floor((Math.max(a.x, b.x) + r) / cell);
      const z0 = Math.floor((Math.min(a.z, b.z) - r) / cell);
      const z1 = Math.floor((Math.max(a.z, b.z) + r) / cell);
      for (let gx = x0; gx <= x1; gx++)
        for (let gz = z0; gz <= z1; gz++) {
          const k = gx + ',' + gz;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push({ a, b, r });
        }
    }
  return (x, z) => {
    for (const s of grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) || []) {
      const dx = s.b.x - s.a.x;
      const dz = s.b.z - s.a.z;
      const t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / (dx * dx + dz * dz || 1e-9)));
      if (Math.hypot(s.a.x + dx * t - x, s.a.z + dz * t - z) <= s.r) return true;
    }
    return false;
  };
}

function westLines(west, proj, runs) {
  const b = CITY.west.box;
  const sw = proj(b.s, b.w);
  const ne = proj(b.n, b.e);
  const inBox = (p) => p.x >= sw.x && p.x <= ne.x && p.z >= ne.z && p.z <= sw.z;
  for (const el of west.elements) {
    if (el.type !== 'way' || !el.geometry) continue;
    const t = el.tags || {};
    const road = CITY.west.roads.test(t.highway || '');
    const open = (!t.access || /^(yes|permissive)$/.test(t.access)) && new RegExp(DRIVABLE).test(t.highway || '');
    if (!road && !(CITY.west.street.test(t.name || '') && open)) continue;
    runs(
      el.geometry.map((g) => proj(g.lat, g.lon)),
      inBox,
      'west',
      CITY.west.margin,
    );
  }
}

function eastLines(east, proj, runs, at, x1) {
  const C = CITY.a3east;
  const nodes = east.elements.filter((el) => el.type === 'node' && el.tags && el.tags.highway === 'motorway_junction');
  const mean = (list) =>
    list.length
      ? { x: list.reduce((s, p) => s + p.x, 0) / list.length, z: list.reduce((s, p) => s + p.z, 0) / list.length }
      : null;
  for (const [ref, name] of Object.entries(C.exits))
    at[ref] = mean(
      nodes.filter((el) => el.tags.ref === ref && el.tags.name === name).map((el) => proj(el.lat, el.lon)),
    );
  const end = mean(
    nodes.filter((el) => el.tags.ref === C.end.ref && el.tags.name === C.end.name).map((el) => proj(el.lat, el.lon)),
  );
  const hub = at[C.hub.ref];
  if (!hub || !end) throw new Error('the A 3 junctions 54 and 55 are not in the eastern corridor data');
  const x2 = end.x + C.end.after;
  for (const el of east.elements) {
    if (el.type !== 'way' || !el.geometry) continue;
    const t = el.tags || {};
    const pts = el.geometry.map((g) => proj(g.lat, g.lon));
    if (t.highway === 'motorway' && CITY.a3.ref.test(t.ref || ''))
      runs(pts, (p) => p.x >= x1 - CITY.corridorMargin && p.x <= x2, 'a3east', C.margin);
    else if (t.highway === 'motorway_link')
      runs(pts, (p) => Math.hypot(p.x - hub.x, p.z - hub.z) < C.hub.r, 'ramp', C.margin);
  }
  return { hub, r: C.hub.r };
}

function corridorLines(corridor, proj, a661 = { elements: [] }, west = { elements: [] }, east = { elements: [] }) {
  const exits = {};
  const north = [];
  const junctions = corridor.elements.filter(
    (el) => el.type === 'node' && el.tags && el.tags.highway === 'motorway_junction',
  );
  for (const el of junctions)
    if (el.tags.ref in CITY.a3.exits && CITY.a3.exits[el.tags.ref] === el.tags.name)
      (exits[el.tags.ref] = exits[el.tags.ref] || []).push(proj(el.lat, el.lon));
  const named = (name) => junctions.filter((el) => el.tags.name === name).map((el) => proj(el.lat, el.lon));
  for (const el of junctions) if (CITY.a661.ramps.test(el.tags.ref || '')) north.push(proj(el.lat, el.lon));
  const at = Object.fromEntries(
    Object.entries(exits).map(([k, list]) => [
      k,
      { x: list.reduce((s, p) => s + p.x, 0) / list.length, z: list.reduce((s, p) => s + p.z, 0) / list.length },
    ]),
  );
  if (!at['52'] || !at['53']) throw new Error('the A 3 junctions 52 and 53 are not in the corridor data');
  const x0 = Math.min(at['52'].x, at['53'].x) - CITY.a3.before;
  const x1 = Math.max(at['52'].x, at['53'].x) + CITY.a3.after;
  const b = CITY.corridorBox;
  const sw = proj(b.s, b.w);
  const ne = proj(b.n, b.e);
  const inBox = (p) => p.x >= sw.x && p.x <= ne.x && p.z >= ne.z && p.z <= sw.z;
  const lines = [];
  const runs = (pts, keep, kind, r = CITY.corridorMargin) => {
    let run = [];
    for (const p of [...pts, null]) {
      if (p && keep(p)) run.push(p);
      else {
        if (run.length > 1) lines.push({ pts: run, r, kind });
        run = [];
      }
    }
  };
  for (const el of corridor.elements) {
    if (el.type !== 'way' || !el.geometry) continue;
    const t = el.tags || {};
    const pts = el.geometry.map((g) => proj(g.lat, g.lon));
    if (t.highway === 'motorway' && CITY.a3.ref.test(t.ref || '')) runs(pts, (p) => p.x >= x0 && p.x <= x1, 'a3');
    else if (t.highway === 'motorway_link') {
      if (pts.some((p) => Object.values(at).some((q) => Math.hypot(p.x - q.x, p.z - q.z) < CITY.a3.linkReach)))
        runs(pts, () => true, 'ramp');
      else if (pts.some((p) => north.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < CITY.a3.linkReach)))
        runs(pts, () => true, 'ramp', CITY.a661.margin);
    } else if (CITY.loop.test(t.ref || '')) runs(pts, inBox, 'loop');
  }
  const from = named(CITY.a661.from);
  const to = named(CITY.a661.to);
  if (from.length && to.length) {
    const z0 = boundsOf(from).z0 - CITY.corridorMargin;
    const z1 = boundsOf(to).z1;
    for (const el of a661.elements) {
      if (el.type !== 'way' || !el.geometry || !CITY.a661.ref.test((el.tags || {}).ref || '')) continue;
      const pts = el.geometry.map((g) => proj(g.lat, g.lon));
      runs(pts, (p) => p.z >= z0 && p.z <= z1, 'a661', CITY.a661.margin);
    }
  }
  westLines(west, proj, runs);
  const hub = east.elements.length ? eastLines(east, proj, runs, at, x1) : null;
  return { lines, exits: at, a3x: [x0, x1], hub };
}

export function regionOf(boundary, corridor, proj, a661, west, east) {
  const rel = boundary.elements.find((el) => el.type === 'relation');
  const outer = rings(rel, proj);
  const edgeLines = outer.map((ring) => ({ pts: ring, r: CITY.cityMargin }));
  const { lines, exits, a3x, hub } = corridorLines(corridor, proj, a661, west, east);
  const nearBoundary = lineIndex(edgeLines);
  const nearCorridor = lineIndex(lines);
  const inCity = (x, z) => outer.some((ring) => pointInRing(ring, x, z));
  const inHub = (x, z) => !!hub && Math.hypot(x - hub.hub.x, z - hub.hub.z) < hub.r;
  const inside = (x, z) => inCity(x, z) || nearBoundary(x, z) || nearCorridor(x, z);
  const pad = Math.max(CITY.cityMargin, CITY.corridorMargin);
  const bounds = boundsOf([...outer.flat(), ...lines.flatMap((l) => l.pts)], pad);
  return {
    outer,
    inCity,
    inside,
    wide: (x, z) => inside(x, z) || inHub(x, z),
    hub,
    bounds,
    exits,
    a3x,
    corridor: lines,
  };
}

export function tilesOf(region, size = CITY.tile) {
  const out = [];
  for (let i = Math.floor(region.bounds.x0 / size); i * size < region.bounds.x1; i++)
    for (let j = Math.floor(region.bounds.z0 / size); j * size < region.bounds.z1; j++) {
      let hit = false;
      for (let x = i * size; x <= (i + 1) * size && !hit; x += 50)
        for (let z = j * size; z <= (j + 1) * size && !hit; z += 50) hit = (region.wide || region.inside)(x, z);
      if (hit) out.push([i, j]);
    }
  return out;
}

function tileQuery(i, j, proj) {
  const size = CITY.tile;
  const sw = proj.back(i * size, (j + 1) * size);
  const ne = proj.back((i + 1) * size, j * size);
  const bbox = [sw.lat, sw.lon, ne.lat, ne.lon].map((v) => v.toFixed(6)).join(',');
  return (
    `[out:json][timeout:120][bbox:${bbox}];` +
    `(way["highway"~"${DRIVABLE}"];)->.r;(.r;>;)->.n;` +
    `(node["highway"~"^(traffic_signals|stop|give_way|motorway_junction)$"];node["traffic_sign"~"DE:20[56]"];)->.p;` +
    `nwr["amenity"~"^(school|kindergarten)$"]->.s;(.r;.n;.p;);out body;.s out center;`
  );
}

export async function loadRegion(cache, log = console.log) {
  const town = cityTown();
  const proj = projector(town.lat, town.lon).to;
  const b = CITY.corridorBox;
  log('boundary of relation ' + CITY.relation);
  const boundary = await overpassCached(
    `[out:json][timeout:120];rel(${CITY.relation});out geom;`,
    path.join(cache, 'boundary.json'),
    log,
  );
  log('A 3 and Landstraße corridor');
  const corridor = await overpassCached(
    `[out:json][timeout:120][bbox:${b.s},${b.w},${b.n},${b.e}];(way["highway"="motorway"]["ref"~"A 3"];` +
      `way["highway"="motorway_link"];way["ref"~"^(L 3001|L 3313|B 459|L 3117|L 3405)$"];` +
      `node["highway"="motorway_junction"];);out geom;`,
    path.join(cache, 'corridor.json'),
    log,
  );
  log('A 661 from Offenbach-Kaiserlei to the Offenbacher Kreuz');
  const a661 = await overpassCached(
    `[out:json][timeout:120][bbox:${b.s},${b.w},${b.n},${b.e}];way["highway"="motorway"]["ref"~"A 661"];out geom;`,
    path.join(cache, 'corridor-a661.json'),
    log,
  );
  log('B 3 towards Frankfurt-Sachsenhausen up to the Kesselbruchschneise junction');
  const w = CITY.west.box;
  const west = await overpassCached(
    `[out:json][timeout:120][bbox:${w.s},${w.w},${w.n},${w.e}];(way["highway"~"^(trunk|trunk_link)$"];` +
      `way["highway"]["name"="Kesselbruchschneise"];);out geom;`,
    path.join(cache, 'corridor-west.json'),
    log,
  );
  log('A 3 east to AS 54 Hanau (the detour exit) and on to AS 55 Seligenstadt');
  const e = CITY.a3east.box;
  const east = await overpassCached(
    `[out:json][timeout:120][bbox:${e.s},${e.w},${e.n},${e.e}];(way["highway"="motorway"]["ref"~"A 3"];` +
      `way["highway"="motorway_link"];node["highway"="motorway_junction"];);out geom;`,
    path.join(cache, 'corridor-a3east.json'),
    log,
  );
  return { region: regionOf(boundary, corridor, proj, a661, west, east), town, proj };
}

export function withCityWays(region, elements, proj) {
  const at = new Map();
  for (const el of elements) if (el.type === 'node') at.set(el.id, proj(el.lat, el.lon));
  const drivable = new RegExp(DRIVABLE);
  const lines = [];
  for (const el of elements) {
    if (el.type !== 'way' || !el.tags || !drivable.test(el.tags.highway || '')) continue;
    const pts = el.nodes.map((id) => at.get(id)).filter(Boolean);
    if (pts.some((p) => region.inCity(p.x, p.z))) lines.push({ pts, r: CITY.wayMargin });
    else if (region.hub && CITY.a3east.hubRoads.test(el.tags.highway)) {
      const { hub, r } = region.hub;
      const keep = pts.filter((p) => Math.hypot(p.x - hub.x, p.z - hub.z) < r);
      if (keep.length > 1) lines.push({ pts: keep, r: CITY.a3east.margin });
    }
  }
  const near = lineIndex(lines);
  const base = region.inside;
  return { ...region, inside: (x, z) => base(x, z) || near(x, z) };
}

function groundQuery(i, j, proj) {
  const size = CITY.tile;
  const sw = proj.back(i * size, (j + 1) * size);
  const ne = proj.back((i + 1) * size, j * size);
  const bbox = [sw.lat, sw.lon, ne.lat, ne.lon].map((v) => v.toFixed(6)).join(',');
  return (
    `[out:json][timeout:180][bbox:${bbox}];(` +
    'way["landuse"];way["natural"~"^(wood|scrub|grassland|heath|tree_row|water)$"];' +
    'rel["landuse"~"^(forest|grass|meadow|cemetery|allotments|recreation_ground)$"];' +
    'rel["natural"~"^(wood|scrub|water)$"];rel["leisure"~"^(park|garden)$"];' +
    'way["leisure"~"^(park|garden|playground|pitch|sports_centre|golf_course|dog_park)$"];' +
    'way["amenity"="parking"];way["highway"="service"];way["barrier"~"^(fence|wall|hedge)$"];' +
    'node["natural"="tree"];node["highway"~"^(bus_stop|street_lamp)$"];nwr["shop"];' +
    'nwr["amenity"~"^(cafe|restaurant|fast_food|bank|pharmacy|bar|pub|ice_cream|post_office|doctors|dentist)$"];' +
    ');out geom;'
  );
}

export async function loadGround(cache, region, town, log = console.log, lane = null, cachedOnly = false) {
  const back = projector(town.lat, town.lon);
  const all = tilesOf(region);
  const tiles = lane ? all.filter((t, k) => k % lane[1] === lane[0]) : all;
  const byId = new Map();
  const loaded = new Map();
  for (let pass = 0; pass < 6 && loaded.size < tiles.length; pass++)
    for (const [i, j] of tiles) {
      const file = path.join(cache, `ground_${i}_${j}.json`);
      if (loaded.has(file)) continue;
      const fresh = !fs.existsSync(file);
      if (fresh && cachedOnly) continue;
      try {
        loaded.set(file, await overpassCached(groundQuery(i, j, back), file, log, lane ? lane[0] : 0));
      } catch (err) {
        log(`  ground ${i},${j}: ${err.message}, trying again later`);
        continue;
      }
      if (fresh)
        log(`  ground ${i},${j} (${loaded.size}/${tiles.length}): ${loaded.get(file).elements.length} elements`);
    }
  if (loaded.size < tiles.length && !cachedOnly)
    throw new Error(`${tiles.length - loaded.size} ground tiles could not be loaded`);
  for (const data of loaded.values())
    for (const el of data.elements) {
      const id = el.type + el.id;
      if (!byId.has(id)) byId.set(id, el);
    }
  return [...byId.values()].sort((p, q) => (p.type === q.type ? p.id - q.id : p.type < q.type ? -1 : 1));
}

export function loadRestrictions(file, { x0, x1, z0, z1 }, proj, log = console.log, servers = SERVERS) {
  const sw = proj.back(x0, z1);
  const ne = proj.back(x1, z0);
  return overpassCached(restrictionQuery({ s: sw.lat, w: sw.lon, n: ne.lat, e: ne.lon }), file, log, 0, servers);
}

export async function loadCity(cache, log = console.log) {
  const { region, town, proj } = await loadRegion(cache, log);
  const back = projector(town.lat, town.lon);
  const tiles = tilesOf(region);
  log(`${tiles.length} tiles of ${CITY.tile} m`);
  const byId = new Map();
  const loaded = new Map();
  for (let pass = 0; pass < 6 && loaded.size < tiles.length; pass++)
    for (const [i, j] of tiles) {
      const file = path.join(cache, `tile_${i}_${j}.json`);
      if (loaded.has(file)) continue;
      const fresh = !fs.existsSync(file);
      try {
        loaded.set(file, await overpassCached(tileQuery(i, j, back), file, log));
      } catch (err) {
        log(`  tile ${i},${j}: ${err.message}, trying again later`);
        continue;
      }
      if (fresh) log(`  tile ${i},${j} (${loaded.size}/${tiles.length}): ${loaded.get(file).elements.length} elements`);
    }
  if (loaded.size < tiles.length) throw new Error(`${tiles.length - loaded.size} tiles could not be loaded`);
  for (const [i, j] of tiles)
    for (const el of loaded.get(path.join(cache, `tile_${i}_${j}.json`)).elements) {
      const id = el.type + el.id;
      if (!byId.has(id)) byId.set(id, el);
    }
  const turns = await loadRestrictions(path.join(cache, 'restrictions.json'), region.bounds, back, log);
  for (const el of turns.elements) byId.set(el.type + el.id, el);
  const elements = [...byId.values()].sort((p, q) => (p.type === q.type ? p.id - q.id : p.type < q.type ? -1 : 1));
  return { region: withCityWays(region, elements, proj), data: { elements }, town, proj };
}

const CLASS_KIND = {
  motorway: 'motorway',
  motorway_link: 'ramp',
  trunk: 'main',
  primary: 'main',
  secondary: 'main',
  tertiary: 'town',
  unclassified: 'town',
  residential: 'zone',
  living_street: 'zone',
};
const NO = /^(private|no)$/;
const num = (v) => (/^\d+$/.test(String(v || '')) ? +v : null);

const ZONE_TAG = /^DE:zone:?30$/;
const SIGN_TAG = /^(sign|DE:30)$/;

export function zoneTagged(tags) {
  return (
    /^(DE:)?(zone:?)?30$/.test(tags['zone:maxspeed'] || '') ||
    [tags['source:maxspeed'], tags['maxspeed:type'], tags.maxspeed].some((v) => ZONE_TAG.test(v || ''))
  );
}

export function z30Of(tags, limit) {
  if (limit !== 30) return undefined;
  if (zoneTagged(tags)) return 'z';
  const src = [tags['source:maxspeed'], tags['maxspeed:type']].map((v) => v || '');
  if (tags.bicycle_road === 'yes' || src.includes('DE:bicycle_road')) return 'b';
  return src.some((v) => SIGN_TAG.test(v)) ? 's' : 'u';
}

const typedLimit = (tags, kind) => {
  if (tags.maxspeed || kind === 'motorway' || kind === 'ramp') return null;
  const types = [tags['maxspeed:type'], tags['source:maxspeed']];
  return types.includes('DE:urban') ? 50 : types.includes('DE:rural') ? 100 : null;
};

const SLOWEST = [20, 10, 7, 5];
const nearestSign = (v) => Math.min(130, Math.ceil(v / 10 - 0.5) * 10);
const knownLimit = (v) => (v < 20 ? SLOWEST.find((k) => k <= v) || 5 : nearestSign(v));

export function cityLimit(tags, kind) {
  if (zoneTagged(tags) && [null, 30].includes(num(tags.maxspeed))) return 30;
  const ways = [tags['maxspeed:forward'], tags['maxspeed:backward']].map(num).filter(Boolean);
  if (!tags.maxspeed && ways.length) return knownLimit(Math.min(...ways));
  const typed = typedLimit(tags, kind);
  if (typed) return typed;
  const m = String(tags.maxspeed || '');
  if (m === 'none' || m === 'DE:motorway') return 0;
  if (m === 'DE:rural') return 100;
  if (!m && (kind === 'motorway' || kind === 'ramp')) return 0;
  return knownLimit(limitOf(tags, kind));
}

export function onewayOf(tags) {
  const o = String(tags.oneway || '');
  if (o === 'yes' || o === '1' || o === 'true') return 1;
  if (o === '-1' || o === 'reverse') return -1;
  if (o === 'no' || o === 'false' || o === '0') return 0;
  if (/^(roundabout|circular)$/.test(tags.junction || '')) return 1;
  return /^motorway(_link)?$/.test(tags.highway) ? 1 : 0;
}

export function levelOf(tags) {
  const layer = parseInt(tags.layer || '0', 10) || 0;
  if (layer) return layer;
  if (tags.bridge && tags.bridge !== 'no') return 1;
  if (tags.tunnel && tags.tunnel !== 'no') return -1;
  return 0;
}

function bothWays(tags, lanes) {
  const f = num(tags['lanes:forward']);
  const b = num(tags['lanes:backward']);
  if (f && b) return [f, b];
  if (f && lanes > f) return [f, lanes - f];
  if (b && lanes > b) return [lanes - b, b];
  if (lanes && lanes % 2 === 0) return [lanes / 2, lanes / 2];
  return [lanes || 1, 0];
}

export function cityAttrs(tags) {
  const hw = tags.highway;
  const vb = hw === 'living_street';
  let kind = CLASS_KIND[hw.replace(/_link$/, hw === 'motorway_link' ? '_link' : '')];
  let limit = cityLimit(tags, kind);
  if (kind === 'zone' && !vb && limit >= 50) kind = 'town';
  if (kind === 'town' && limit && limit <= 30 && hw === 'unclassified') kind = 'zone';
  const urban = typedLimit(tags, kind) === 50;
  const motorroad = tags.motorroad === 'yes' && !urban && (!limit || !tags.maxspeed);
  if ((kind === 'main' || kind === 'town') && motorroad) limit = num(tags.maxspeed) || (limit ? 100 : 0);
  if ((kind === 'main' || kind === 'town') && (limit >= 70 || motorroad)) kind = 'land';
  const ow = onewayOf(tags);
  const big = kind === 'motorway' || kind === 'ramp';
  const lanes = num(tags.lanes);
  const spec = laneSpec(tags, ow);
  const nl = big ? (ow ? [ow < 0 ? 0 : lanes || 1, ow < 0 ? lanes || 1 : 0] : bothWays(tags, lanes)) : spec.nl;
  const fits = (k) => !!spec.tu[k] && spec.tu[k].length === nl[k];
  const tu = fits(0) || fits(1) ? [fits(0) ? spec.tu[0] : null, fits(1) ? spec.tu[1] : null] : undefined;
  const bl = ['cycleway', 'cycleway:both', 'cycleway:right', 'cycleway:left'].some((k) => /lane/.test(tags[k] || ''));
  const cars = [tags.motor_vehicle, tags.motorcar].some((v) => /^(yes|designated|permissive)$/.test(v || ''));
  const acc =
    [tags.vehicle, tags.motor_vehicle, tags.motorcar].some((v) => NO.test(v || '')) ||
    (NO.test(tags.access || '') && !cars)
      ? 'no'
      : undefined;
  const link = /^(trunk|primary|secondary|tertiary)_link$/.test(hw) ? true : undefined;
  return {
    kind,
    limit: vb ? 10 : limit,
    vb,
    name: tags.name || '',
    ow,
    cond: condOf(tags),
    nl,
    tu,
    bl,
    acc,
    link,
    ring: tags.junction === 'roundabout' || undefined,
    lv: levelOf(tags),
    z30: vb ? undefined : z30Of(tags, limit),
  };
}

export function readCity(data, proj) {
  const pts = new Map();
  const ways = [];
  const lefts = [];
  const schools = [];
  const levels = [];
  const junctions = [];
  const townSigns = [];
  for (const el of data.elements) {
    if (el.type === 'node' && el.lat != null) {
      const p = proj(el.lat, el.lon);
      if (isTownSign(el.tags)) townSigns.push({ id: 'o' + el.id, x: p.x, z: p.z });
      const bump = bumpKind(el.tags);
      const sig = !!(el.tags && el.tags.highway === 'traffic_signals');
      pts.set(el.id, { id: 'o' + el.id, x: p.x, z: p.z, sig, ...(bump ? { bump } : {}) });
      if (el.tags && el.tags.highway === 'motorway_junction')
        junctions.push({ ref: el.tags.ref || '', name: el.tags.name || '', x: p.x, z: p.z });
    }
    if (el.tags && /^(school|kindergarten)$/.test(el.tags.amenity || '')) {
      const c = el.center || (el.lat != null ? el : null);
      if (c) schools.push(proj(c.lat, c.lon));
    }
  }
  const drivable = new RegExp(DRIVABLE);
  for (const el of data.elements) {
    if (el.type !== 'way' || !el.tags || !drivable.test(el.tags.highway || '') || el.tags.area === 'yes') continue;
    const nodes = el.nodes.map((id) => pts.get(id)).filter(Boolean);
    if (nodes.length < 2) continue;
    const attr = cityAttrs(el.tags);
    ways.push({ id: el.id, nodes, attr, tags: el.tags });
    addAll(lefts, leftApproaches(el.tags, nodes));
    if (attr.lv || attr.kind === 'motorway' || attr.kind === 'ramp' || attr.link) levels.push(ways.at(-1));
  }
  const signals = [...pts.values()].filter((p) => p.sig);
  const giveWay = giveWaySigns(data.elements, ways, pts);
  return { ways, schools, signals, lefts, levels, junctions, townSigns, giveWay, turns: turnRules(data.elements) };
}

export function clipPoint(inside, a, b, id) {
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 40; k++) {
    const t = (lo + hi) / 2;
    if (inside(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) lo = t;
    else hi = t;
  }
  return { id, x: a.x + (b.x - a.x) * lo, z: a.z + (b.z - a.z) * lo, edge: true };
}

export function regionGraph(ways, inside) {
  const nodes = new Map();
  const segs = [];
  let cut = 0;
  const flags = new Map();
  const isIn = (p) => {
    if (!flags.has(p.id)) flags.set(p.id, inside(p.x, p.z));
    return flags.get(p.id);
  };
  const addNode = (p) => {
    if (!nodes.has(p.id)) nodes.set(p.id, { ...p, segs: [] });
    return nodes.get(p.id);
  };
  for (const w of ways)
    for (let i = 1; i < w.nodes.length; i++) {
      let a = w.nodes[i - 1];
      let b = w.nodes[i];
      const ia = isIn(a);
      const ib = isIn(b);
      if (!ia && !ib) continue;
      if (!ib) b = clipPoint(inside, a, b, 'c' + cut++);
      if (!ia) a = clipPoint(inside, b, a, 'c' + cut++);
      const s = { a: addNode(a), b: addNode(b), attr: w.attr, way: w.id };
      s.a.segs.push(s);
      s.b.segs.push(s);
      segs.push(s);
    }
  return { nodes, segs };
}

const BIG = (e) => e.kind === 'motorway' || e.kind === 'ramp';

function cutAt(pts, s) {
  const out = [pts[0]];
  let left = s;
  for (let i = 1; i < pts.length; i++) {
    const L = dist(pts[i - 1], pts[i]);
    if (left <= L) {
      const t = L ? left / L : 0;
      const p = { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t };
      return [
        [...out, p],
        [p, ...pts.slice(i)],
      ];
    }
    left -= L;
    out.push(pts[i]);
  }
  return [pts, [pts.at(-1), pts.at(-1)]];
}

const ONE_LINE = 2.5;

function widestGap(p, q) {
  const N = 12;
  const L = polyLen(p);
  let most = 0;
  for (let i = 0; i <= N; i++) {
    const at = cutAt(p, (L * i) / N)[0].at(-1);
    let near = Infinity;
    for (let k = 1; k < q.length; k++) {
      const [a, b] = [q[k - 1], q[k]];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = ((at.x - a.x) * dx + (at.z - a.z) * dz) / (dx * dx + dz * dz || 1);
      const u = Math.max(0, Math.min(1, t));
      near = Math.min(near, Math.hypot(at.x - a.x - dx * u, at.z - a.z - dz * u));
    }
    most = Math.max(most, near);
  }
  return most;
}

const lanesOfWay = (e, k) => (e.ow && e.ow > 0 !== (k === 0) ? 0 : e.nl ? e.nl[k] : 1);

export function joinOneLine(net) {
  const byEnds = new Map();
  const gone = new Set();
  const all = (p = [], q = []) => [...new Set([...p, ...q])];
  for (const e of net.edges) {
    if (e.a === e.b) continue;
    const key = e.a < e.b ? e.a + '|' + e.b : e.b + '|' + e.a;
    const list = byEnds.get(key) || byEnds.set(key, []).get(key);
    const twin = list.find((o) => Math.max(widestGap(o.pts, e.pts), widestGap(e.pts, o.pts)) < ONE_LINE);
    if (!twin) {
      list.push(e);
      continue;
    }
    const f = e.a === twin.a ? e : flip(e);
    const nl = [0, 1].map((k) => Math.max(lanesOfWay(twin, k), lanesOfWay(f, k)));
    const turns = [0, 1].map((k) => [twin, f].map((o) => o.tu?.[k]).find((t) => t && t.length === nl[k]) || null);
    Object.assign(twin, {
      ow: twin.ow === f.ow ? twin.ow : 0,
      nl,
      tu: turns[0] || turns[1] ? turns : undefined,
      endsA: all(twin.endsA, f.endsA),
      endsB: all(twin.endsB, f.endsB),
      through: all(twin.through, f.through),
      ways: all(twin.ways, f.ways),
    });
    gone.add(e);
  }
  net.edges = net.edges.filter((e) => !gone.has(e));
  return gone.size;
}

export function splitRepeats(net) {
  const seen = new Set();
  const edges = [];
  let made = 0;
  for (const e of net.edges) {
    const key = e.a < e.b ? e.a + '|' + e.b : e.b + '|' + e.a;
    const loop = e.a === e.b;
    if (!loop && !seen.has(key)) {
      seen.add(key);
      edges.push(e);
      continue;
    }
    const cuts = loop ? [1 / 3, 1 / 2] : [1 / 2];
    let rest = { ...e };
    for (const f of cuts) {
      const [head, tail] = cutAt(rest.pts, polyLen(rest.pts) * f);
      const id = 'm' + made++;
      net.nodes.set(id, { id, x: head.at(-1).x, z: head.at(-1).z, sig: false, edge: false });
      edges.push({ ...rest, b: id, pts: head, leftB: false, tB: undefined });
      rest = { ...rest, a: id, pts: tail, leftA: false, tA: undefined };
    }
    edges.push(rest);
  }
  net.edges = edges;
  return made;
}

const LANE = { zone: 2.75, town: 3.0, main: 3.25, land: 3.5 };

export function mergeNodes(net) {
  const out = new Set();
  for (const [id, list] of net.incidence()) {
    if (list.length !== 3 || !list[0].name || list.some((e) => e.name !== list[0].name)) continue;
    if (list.filter((e) => e.ow).length === 2) out.add(id);
  }
  return out;
}

export function citySignals(net, signals, within) {
  const merge = mergeNodes(net);
  const inc = net.incidence();
  const junctions = [...net.nodes.values()].filter((n) => inc.get(n.id).length >= 3 && !merge.has(n.id));
  for (const id of merge) net.nodes.get(id).sig = false;
  for (const p of signals) {
    let best = null;
    for (const n of junctions) if (dist(n, p) < within && (!best || dist(n, p) < dist(best, p))) best = n;
    if (best) best.sig = true;
  }
  return junctions;
}

const away = (e, id) => (e.a === id ? e.pts : e.pts.slice().reverse());

const centreStrip = (m, nl) =>
  m.kind === 'main' && (Math.max(nl[0], nl[1]) < 2 || m.leftA || m.leftB) ? LANE.main : 0;

export function laneEnds(net) {
  let moved = 0;
  for (const [id, list] of net.incidence()) {
    const n = net.nodes.get(id);
    for (const m of list) {
      if (m.ow || !m.name || !LANE[m.kind]) continue;
      const mp = away(m, id);
      const L = dist(mp[0], mp[1]) || 1;
      const d = { x: (mp[1].x - mp[0].x) / L, z: (mp[1].z - mp[0].z) / L };
      const right = { x: -d.z, z: d.x };
      const nl = m.nl || [1, 1];
      const lw = Math.max(nl[0], nl[1]) > 1 ? Math.min(LANE[m.kind], 3) : LANE[m.kind];
      const cs = m.gap ? Math.min(12, Math.max(0, m.gap - ((nl[0] + nl[1]) * lw) / 2)) : centreStrip(m, nl);
      const mid = nl[0] !== nl[1] && !cs ? (lw * (nl[1] - nl[0])) / 2 : 0;
      const midR = m.a === id ? mid : -mid;
      const straight = new Map();
      for (const h of list) {
        if (h === m || !h.ow) continue;
        const [from, to] = away(h, id);
        const along = ((to.x - from.x) * d.x + (to.z - from.z) * d.z) / (dist(from, to) || 1);
        const outgoing = (h.a === id) === h.ow > 0;
        if (along <= Math.min(-0.5, straight.get(outgoing)?.along ?? 0)) straight.set(outgoing, { h, along });
      }
      for (const [outgoing, { h }] of straight) {
        if (h.name !== m.name || polyLen(h.pts) < 30) continue;
        const hp = away(h, id);
        const k = (m.a === id) === !outgoing ? 0 : 1;
        const side = outgoing ? -1 : 1;
        const off = cs / 2 + (lw * Math.max(1, nl[k])) / 2;
        const lat = off * side + midR;
        const at = (s) => ({ x: n.x - d.x * s + right.x * lat, z: n.z - d.z * s + right.z * lat });
        const rest = hp.slice(1).filter((p) => dist(p, n) > 12);
        if (!rest.length) continue;
        const pts = [hp[0], at(6), at(11), ...rest];
        h.pts = h.a === id ? pts : pts.reverse();
        h[h.a === id ? 'fixA' : 'fixB'] = 3;
        moved++;
      }
    }
  }
  return moved;
}

const SIDE_LW = { motorway: 3.75, ramp: 4.5, land: 3.5, main: 3.25 };
const lanesOne = (e) => Math.max(1, (e.ow < 0 ? e.nl && e.nl[1] : e.nl && e.nl[0]) || 1);
const laneWidth = (e) => (lanesOne(e) > 1 ? SIDE_LW[e.kind] : 4);

function nearOn(pts, p) {
  let best = Infinity;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1e-9)));
    best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t));
  }
  return best;
}

function pointAt(pts, s) {
  for (let k = 1; k < pts.length; k++) {
    const L = dist(pts[k - 1], pts[k]);
    if (s <= L) {
      const t = L ? s / L : 0;
      return {
        x: pts[k - 1].x + (pts[k].x - pts[k - 1].x) * t,
        z: pts[k - 1].z + (pts[k].z - pts[k - 1].z) * t,
        d: { x: (pts[k].x - pts[k - 1].x) / (L || 1), z: (pts[k].z - pts[k - 1].z) / (L || 1) },
      };
    }
    s -= L;
  }
  return null;
}

function easeBranch(e, id, other, off, side, apart) {
  const pts = away(e, id);
  const o = away(other, id);
  const L = polyLen(pts);
  const out = [pts[0]];
  let s = 4;
  for (; s < Math.min(L - 4, 400); s += 4) {
    const p = pointAt(pts, s);
    const w = Math.max(0, 1 - nearOn(o, p) / apart) * Math.min(1, (L - s) / 12);
    if (!w) break;
    out.push({ x: p.x - p.d.z * off * w * side, z: p.z + p.d.x * off * w * side });
  }
  if (out.length < 2) return false;
  let rest = 0;
  let k = 1;
  for (; k < pts.length && rest + dist(pts[k - 1], pts[k]) <= s; k++) rest += dist(pts[k - 1], pts[k]);
  const tail = pts.slice(k);
  const next = pointAt(pts, s);
  const all = [...out, ...(next && dist(next, tail[0] || next) > 0.5 ? [next] : []), ...tail];
  e.pts = e.a === id ? all : all.reverse();
  e[e.a === id ? 'fixA' : 'fixB'] = out.length;
  return true;
}

const twoWidth = (e) => (Math.max(...e.nl) > 1 ? Math.min(SIDE_LW[e.kind], 3) : SIDE_LW[e.kind]);
const arriving = (e, id) => (e.b === id) === e.ow > 0;

function sideOf(trunk, p, q, id) {
  const s = Math.min(30, 0.8 * Math.min(polyLen(p.pts), polyLen(q.pts)));
  const at = (e) => pointAt(away(e, id), s);
  const pa = at(p);
  const qa = at(q);
  if (!pa || !qa) return 0;
  const u = pointAt(away(trunk, id), 0).d;
  const cross = -u.x * (pa.z - qa.z) + u.z * (pa.x - qa.x);
  return Math.abs(cross) < 0.3 ? 0 : Math.sign(cross);
}

function oneWaySplit(list, id) {
  const ins = list.filter((e) => arriving(e, id));
  if (ins.length !== 1 && ins.length !== 2) return [];
  const trunk = ins.length === 1 ? ins[0] : list.find((e) => !arriving(e, id));
  const [p, q] = list.filter((e) => e !== trunk);
  const nt = lanesOne(trunk);
  const through = (e, f) =>
    (e.kind === trunk.kind && f.kind !== trunk.kind) ||
    (e.kind === f.kind && lanesOne(e) > lanesOne(f)) ||
    (e.kind !== trunk.kind && f.kind !== trunk.kind && lanesOne(e) > lanesOne(f));
  const apart = (lanesOne(p) * laneWidth(p) + lanesOne(q) * laneWidth(q)) / 2;
  const side = sideOf(trunk, p, q, id);
  if (!side) return [];
  return [
    [p, q, side],
    [q, p, -side],
  ]
    .filter(([e, f]) => !through(e, f))
    .map(([e, f, sd]) => [e, f, ((nt - lanesOne(e)) / 2) * (nt > 1 ? SIDE_LW[trunk.kind] : 4), sd, apart]);
}

function twoWaySplit(list, id) {
  const ones = list.filter((e) => e.ow);
  if (ones.length !== 1 || list.some((e) => !e.ow && e.gap)) return [];
  const c = ones[0];
  const cd = pointAt(away(c, id), 0).d;
  const [trunk, sib] = list
    .filter((e) => e !== c)
    .map((e) => ({ e, dot: (({ d }) => d.x * cd.x + d.z * cd.z)(pointAt(away(e, id), 0)) }))
    .sort((a, b) => a.dot - b.dot)
    .map((t) => t.e);
  if (Math.max(...trunk.nl) < 2 || trunk.leftA || trunk.leftB) return [];
  const out = !arriving(c, id);
  const nd = out === (trunk.b === id) ? trunk.nl[0] : trunk.nl[1];
  const side = sideOf(trunk, c, sib, id);
  if (side !== (out ? 1 : -1)) return [];
  const off = (Math.max(1, nd) - lanesOne(c) / 2) * twoWidth(trunk);
  const apart = (lanesOne(c) * laneWidth(c) + (sib.nl[0] + sib.nl[1]) * twoWidth(sib)) / 2;
  return [[c, sib, off, side, apart]];
}

export function laneStarts(net) {
  let moved = 0;
  for (const [id, list] of net.incidence()) {
    if (list.length !== 3 || list.some((e) => e.a === e.b || !SIDE_LW[e.kind])) continue;
    const plan = list.every((e) => e.ow) ? oneWaySplit(list, id) : twoWaySplit(list, id);
    for (const [e, f, off, side, apart] of plan) if (off > 0.2 && easeBranch(e, id, f, off, side, apart)) moved++;
  }
  return moved;
}

export function splitAtGate(net, p, within) {
  let best = null;
  for (const e of net.edges) {
    if (e.lot) continue;
    for (let k = 1; k < e.pts.length; k++) {
      const a = e.pts[k - 1];
      const b = e.pts[k];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1e-9)));
      const q = { x: a.x + dx * t, z: a.z + dz * t };
      const d = dist(p, q);
      if (d < within && (!best || d < best.d)) best = { e, k, q, d };
    }
  }
  if (!best) throw new Error('no street within ' + within + ' m of the test-centre gate');
  const { e, k, q } = best;
  for (const id of [e.a, e.b]) {
    const n = net.nodes.get(id);
    if (dist(n, q) < 3) return n;
  }
  const gate = { id: 'siteGate', x: q.x, z: q.z, sig: false, edge: false };
  net.nodes.set(gate.id, gate);
  const head = { ...e, b: gate.id, pts: [...e.pts.slice(0, k), q], leftB: false };
  const tail = { ...e, a: gate.id, pts: [q, ...e.pts.slice(k)], leftA: false };
  net.edges.splice(net.edges.indexOf(e), 1, head, tail);
  return gate;
}

export function attachCitySite(net, town, data, proj) {
  const site = town.site;
  const o = proj(site.origin.lat, site.origin.lon);
  const [lx, lz] = site.drive[site.drive.length - 1];
  splitAtGate(net, { x: o.x + lx, z: o.z + lz }, 25);
  return attachSite(net, { ...town, site: { ...site, street: undefined } }, data);
}

export function lightPairs(net, signals) {
  citySignals(net, signals, 30);
  const inc = net.incidence();
  const arms = (e) => inc.get(e.a).length + inc.get(e.b).length - 2;
  const links = net.edges
    .filter((e) => e.a !== e.b && !BIG(e) && polyLen(e.pts) < CITY.lightLink)
    .filter((e) => net.nodes.get(e.a).sig && net.nodes.get(e.b).sig)
    .filter((e) => arms(e) <= 6 || polyLen(e.pts) < CITY.lightLink / 2);
  const uses = new Map();
  for (const e of links) for (const id of [e.a, e.b]) uses.set(id, (uses.get(id) || 0) + 1);
  const joined = links.filter((e) => uses.get(e.a) > 1 || uses.get(e.b) > 1);
  for (const e of links) if (!joined.includes(e)) e.pair = true;
  const corners = lastCorners(net, joined);
  const all = [...joined, ...corners];
  if (all.length) net.merge(all.map((e) => [e.a, e.b]));
  return { apart: links.length - joined.length, joined: joined.length, corners: corners.length / 2 };
}

export function lastCorners(net, joined) {
  const inside = new Set(joined.flatMap((e) => [e.a, e.b]));
  const next = new Map();
  for (const e of net.edges) {
    if (e.a === e.b || BIG(e) || polyLen(e.pts) >= CITY.lightLink / 2) continue;
    for (const [id, other] of [
      [e.a, e.b],
      [e.b, e.a],
    ])
      if (!inside.has(id) && inside.has(other)) (next.get(id) || next.set(id, []).get(id)).push([e, other]);
  }
  const partners = (id) => joined.flatMap((e) => (e.a === id ? [e.b] : e.b === id ? [e.a] : []));
  const found = [];
  for (const list of next.values()) {
    if (list.length !== 2 || list[0][1] === list[1][1]) continue;
    const [p, q] = list.map(([, other]) => partners(other));
    if (p.some((id) => q.includes(id))) for (const [e] of list) found.push(e);
  }
  return found;
}

export function inferZones(net) {
  const at = new Map();
  for (const e of net.edges)
    for (const id of [e.a, e.b]) {
      if (!at.has(id)) at.set(id, []);
      at.get(id).push(e);
    }
  const open = (e) => e.z30 === 'u' && e.kind === 'zone' && !e.vb && !e.lot;
  const seen = new Set();
  let n = 0;
  for (const first of net.edges) {
    if (!open(first) || seen.has(first)) continue;
    const part = [first];
    const edge = new Set();
    seen.add(first);
    for (let i = 0; i < part.length; i++)
      for (const id of [part[i].a, part[i].b])
        for (const o of at.get(id)) {
          if (open(o)) {
            if (!seen.has(o)) {
              seen.add(o);
              part.push(o);
            }
          } else edge.add(o);
        }
    const around = [...edge];
    if (around.some((o) => o.z30 === 'z') && !around.some((o) => o.z30 === 's')) {
      for (const e of part) e.z30 = 'i';
      n += part.length;
    }
  }
  return n;
}

const RAMP_STEPS = 40;

function rampLinks(net, banned) {
  const inc = net.incidence();
  const order = new Map(net.edges.map((e, i) => [e, i]));
  const drives = (e, node) => !e.ow || e.ow > 0 === (e.a === node);
  const links = new Set();
  for (const exit of net.edges) {
    const [from, to] = exit.ow > 0 ? [exit.a, exit.b] : [exit.b, exit.a];
    if (exit.kind !== 'ramp' || !inc.get(from).some((e) => e.kind === 'motorway')) continue;
    let front = [[exit, to]];
    const seen = new Set();
    for (let step = 0; step < RAMP_STEPS && front.length; step++) {
      const next = [];
      for (const [e, at] of front)
        for (const o of inc.get(at)) {
          const state = order.get(o) + '@' + at;
          if (o === e || seen.has(state) || !drives(o, at) || banned(at, e, o)) continue;
          if (o.kind === 'motorway') {
            links.add(order.get(exit) + '>' + order.get(o));
            continue;
          }
          seen.add(state);
          next.push([o, o.a === at ? o.b : o.a]);
        }
      front = next;
    }
  }
  return links;
}

const among = (list) => {
  const at = new Map();
  for (const b of list) (at.get(b.node) || at.set(b.node, []).get(b.node)).push(b);
  return (node, from, to) => !!at.get(node)?.some((b) => b.from === from && b.to === to);
};

export function cutsNothing(net) {
  const lost = (list) => {
    const inCore = net.core(among(list));
    return new Set(net.edges.filter((e) => !e.lot && !inCore(e, true) && !inCore(e, false)));
  };
  const already = lost([]);
  const wayBack = rampLinks(net, among([]));
  return (list) => {
    const links = rampLinks(net, among(list));
    return [...wayBack].every((link) => links.has(link)) && [...lost(list)].every((e) => already.has(e));
  };
}

export function closeTurns(approaches, fits) {
  let kept = [];
  let cutting = 0;
  const close = (some) => {
    if (!some.length) return;
    const next = kept.concat(some.flat());
    if (fits(next)) {
      kept = next;
      return;
    }
    if (some.length === 1) {
      cutting++;
      return;
    }
    const half = some.length >> 1;
    close(some.slice(0, half));
    close(some.slice(half));
  };
  close(approaches);
  return { kept, cutting };
}

export function applyTurnBans(net, rules, g, log = () => {}) {
  const { bans, stats } = turnBans(net, rules, g);
  const byApproach = new Map();
  for (const b of bans) {
    const key = b.node + '|' + net.edges.indexOf(b.from);
    (byApproach.get(key) || byApproach.set(key, []).get(key)).push(b);
  }
  const { kept, cutting } = closeTurns([...byApproach.values()], cutsNothing(net));
  net.markThrough(among(kept));
  log(
    `  ${stats.placed} of ${stats.rules} turn rules at a junction of the map, ${kept.length} closed turns, ` +
      `${stats.sealed + cutting} approaches left open because closing would cut off a street`,
  );
  return kept;
}

const LONE_LIGHT = 30;

export function buildCityNet(read, inside, town, data, log = () => {}) {
  const proj = projector(town.lat, town.lon).to;
  const t0 = Date.now();
  const g = regionGraph(read.ways, inside);
  const net = new Net(
    new Map([...g.nodes.values()].map((n) => [n.id, { id: n.id, x: n.x, z: n.z, sig: n.sig, edge: !!n.edge }])),
    chains(g),
    town.keep,
    {
      portals: true,
      fixed: BIG,
      loops: 40,
      duals: true,
      maxGap: 12,
      strictLimits: true,
      apart: true,
      halves: true,
      laneJoin: 25,
    },
  );
  const used = new Set(net.edges.flatMap((e) => [e.a, e.b]));
  for (const id of [...net.nodes.keys()]) if (!used.has(id)) net.nodes.delete(id);
  log(`  ${g.segs.length} segments, ${net.edges.length} chains (${Date.now() - t0} ms)`);
  tidy(net, CITY.minCore);
  log(`  tidy: ${net.nodes.size} nodes, ${net.edges.length} edges (${Date.now() - t0} ms)`);
  log(`  ${joinRampMouths(net)} pairs of Autobahn ramps joined to one junction`);
  const pairs = lightPairs(net, read.signals);
  log(
    `  ${pairs.apart} signal pairs kept apart, ${pairs.joined} links of longer chains joined, ${pairs.corners} corners without a light of their own added`,
  );
  log(`  ${joinOneLine(net)} streets drawn twice on one line joined`);
  log(`  ${splitRepeats(net)} pass nodes split loops and repeated streets`);
  markLefts(net, read.lefts, 35);
  laneEnds(net);
  log(`  ${laneStarts(net)} branches start on the lane they continue`);
  log(`  ${spreadPairs(net, placementsOf(read.ways))} carriageways moved apart that lay on the oncoming one`);
  log(`  ${inferZones(net)} unmarked streets inside a Tempo 30 zone`);
  const junctions = citySignals(net, read.signals, 30);
  const lone = read.signals.filter((p) => !junctions.some((n) => dist(n, p) < LONE_LIGHT));
  for (const l of town.lights || []) nearestNode(net, proj(l.lat, l.lon), 40).sig = true;
  const site = town.site ? attachCitySite(net, town, data, proj) : null;
  const bans = applyTurnBans(net, read.turns, g, log);
  return { net, site, lone, bans };
}

const r1 = (v) => Math.round(v * 10) / 10;

function nearOnDir(pts, p) {
  let best = null;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2));
    const q = { x: a.x + dx * t, z: a.z + dz * t };
    const d = dist(p, q);
    if (!best || d < best.d) best = { q, d, dir: { x: dx / Math.sqrt(L2), z: dz / Math.sqrt(L2) } };
  }
  return best;
}

export function fitHalves(oriented) {
  const byName = new Map();
  oriented.forEach((f) => {
    if (f.ow && f.name && !BIG(f)) (byName.get(f.name) || byName.set(f.name, []).get(f.name)).push(f);
  });
  let cut = 0;
  for (const list of byName.values())
    for (const f of list) {
      let n = lanesOne(f);
      if (n < 2) continue;
      const L = polyLen(f.pts);
      let room = 0;
      let seen = false;
      for (const t of [0.25, 0.5, 0.75]) {
        const p = pointAt(f.pts, L * t);
        let near = Infinity;
        for (const g of list) {
          if (g === f) continue;
          const h = nearOnDir(g.pts, p);
          if (!h || h.dir.x * p.d.x + h.dir.z * p.d.z > -0.7) continue;
          near = Math.min(near, h.d);
        }
        if (near < Infinity) seen = true;
        room = Math.max(room, near);
      }
      if (!seen || room === Infinity) continue;
      const other = 4;
      while (n > 1 && (n * (SIDE_LW[f.kind] || 3.25) + other) / 2 + 0.5 > room) n--;
      if (n === lanesOne(f)) continue;
      f.nl = f.ow < 0 ? [f.nl[0], n] : [n, f.nl[1]];
      cut++;
    }
  return cut;
}

export function medianSides(oriented) {
  const byName = new Map();
  oriented.forEach((f, i) => {
    if (f.ow && f.name && !BIG(f) && polyLen(f.pts) > 20)
      (byName.get(f.name) || byName.set(f.name, []).get(f.name)).push(i);
  });
  const out = [];
  for (const list of byName.values())
    for (const i of list) {
      const f = oriented[i];
      const L = polyLen(f.pts);
      const votes = new Map();
      for (const t of [0.25, 0.5, 0.75]) {
        const p = pointAt(f.pts, L * t);
        let best = null;
        for (const j of list) {
          if (j === i) continue;
          const h = nearOnDir(oriented[j].pts, p);
          if (!h || h.d > CITY.medianMax || h.dir.x * p.d.x + h.dir.z * p.d.z > -0.7) continue;
          if (!best || h.d < best.h.d) best = { j, h };
        }
        if (!best) continue;
        const side = Math.sign(-p.d.z * (best.h.q.x - p.x) + p.d.x * (best.h.q.z - p.z));
        const key = best.j + '|' + side;
        const v = votes.get(key) || { j: best.j, side, n: 0, d: 0 };
        v.n++;
        v.d += best.h.d;
        votes.set(key, v);
      }
      const v = [...votes.values()].sort((a, b) => b.n - a.n)[0];
      if (v && v.n >= 2) out.push([i, v.side, v.j, r1(v.d / v.n)]);
    }
  return out;
}

const JOG = { length: 4, aside: Math.PI / 3, same: Math.PI / 6 };

export function withoutJogs(pts) {
  const heading = pts.slice(1).map((p, k) => Math.atan2(p.z - pts[k].z, p.x - pts[k].x));
  const turned = (a, b) => Math.abs(wrapPi(heading[a] - heading[b]));
  for (let from = 0; from + 2 < heading.length; from++) {
    let length = 0;
    let aside = 0;
    for (let to = from + 2; to < heading.length; to++) {
      length += Math.hypot(pts[to].x - pts[to - 1].x, pts[to].z - pts[to - 1].z);
      if (length > JOG.length) break;
      aside = Math.max(aside, turned(to - 1, from));
      if (aside < JOG.aside || turned(to, from) > JOG.same) continue;
      const [a, b] = [pts[from + 1], pts[to]];
      const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      return withoutJogs([...pts.slice(0, from + 1), middle, ...pts.slice(to + 1)]);
    }
  }
  return pts;
}

function keepEnds(f, e) {
  const flipped = f !== e;
  const head = (flipped ? e.fixB : e.fixA) || 1;
  const tail = (flipped ? e.fixA : e.fixB) || 1;
  const pts = f.pts;
  if (head + tail >= pts.length) return pts;
  const mid = simplify(pts.slice(head - 1, pts.length - tail + 1), 0.8);
  return [...pts.slice(0, head - 1), ...withoutJogs(mid), ...pts.slice(pts.length - tail + 1)];
}

const EXIT_ON_STREET = 5;

export function drivableExits(junctions, edges) {
  const on = junctions.map((j) => edges.some(({ pts }) => nearOn(pts, j) <= EXIT_ON_STREET));
  const twin = (j) => junctions.some((o, i) => on[i] && o.name === j.name && o.ref === j.ref);
  return junctions.filter((j, i) => on[i] || !twin(j));
}

const byNumbers = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const Z30 = { z: 1, s: 2, b: 3, i: 4 };

export function cityOut(town, read, region, net, site, lone = [], bans = []) {
  const dx = town.shift.dx;
  const dz = town.shift.dz;
  const at = (p) => [r1(p.x + dx), r1(p.z + dz)];
  const flat = (pts) => pts.flatMap(at);
  const ids = new Map();
  const arms = net.incidence();
  const deadEnd = (n) => arms.get(n.id).length === 1 && arms.get(n.id)[0].dead;
  const nodes = [...net.nodes.values()].map((n, i) => {
    ids.set(n.id, i);
    return [...at(n), (n.sig ? 1 : 0) | (n.edge ? 2 : 0) | (deadEnd(n) || n.dead ? 4 : 0)];
  });
  const names = [];
  const nameAt = new Map();
  const nameIdx = (s) => {
    if (!nameAt.has(s)) nameAt.set(s, names.push(s) - 1);
    return nameAt.get(s);
  };
  const oriented = net.edges.map((e) => (e.ow < 0 ? flip(e) : e));
  fitHalves(oriented);
  const edges = oriented.map((f, i) => [
    ids.get(f.a),
    ids.get(f.b),
    f.kind,
    (f.ow ? 1 : 0) |
      (f.vb ? 2 : 0) |
      (f.dual ? 4 : 0) |
      (f.dead ? 8 : 0) |
      (f.exit ? 16 : 0) |
      (f.lot ? 32 : 0) |
      (f.apart ? 64 : 0) |
      (f.acc ? 128 : 0) |
      (f.link ? 256 : 0) |
      (f.pair ? 512 : 0) |
      (f.ring ? 1024 : 0),
    f.limit,
    nameIdx(f.name),
    filletCorners(keepEnds(f, net.edges[i]), ARC[f.kind]).slice(1, -1).flatMap(at),
  ]);
  const tag = (t, k) => t[k] || undefined;
  const bikes = oriented.flatMap((f, i) => (f.bl && !f.ow ? [i] : []));
  return {
    id: town.id,
    version: CITY.version,
    de: town.de,
    en: town.en,
    centre: town.centre,
    style: town.style,
    attribution: '© OpenStreetMap contributors, ODbL',
    relation: CITY.relation,
    geo: [town.lat, town.lon, dx, dz],
    start: at(site ? site.start : proj0(town)(town.start.lat, town.start.lon)),
    ...(town.areas ? { areas: town.areas } : {}),
    ...(site ? { gate: at(site.gate), site: siteOut(site, (p) => at(p)) } : {}),
    outline: region.outer.map((ring) => flat(simplify(ring, 2))),
    exits: Object.fromEntries(Object.entries(region.exits).map(([k, p]) => [k, at(p)])),
    junctions: drivableExits(
      read.junctions.filter((j) => region.inside(j.x, j.z)),
      net.edges,
    ).map((j) => [...at(j), j.ref, j.name]),
    lights: lone.filter((p) => region.inside(p.x, p.z)).map(at),
    schools: read.schools.filter((p) => region.inside(p.x, p.z)).map(at),
    names,
    nodes,
    edges,
    zones: net.edges.flatMap((e, i) => (Z30[e.z30] ? [[i, Z30[e.z30]]] : [])),
    noThrough: noThroughList(oriented),
    bans: bans.map((b) => [ids.get(b.node), net.edges.indexOf(b.from), net.edges.indexOf(b.to)]).sort(byNumbers),
    conds: net.edges.flatMap((e, i) => (e.cond ? [[i, e.cond.v, e.cond.plate, e.cond.late ? 1 : 0]] : [])),
    duals: net.edges.flatMap((e, i) => (!e.ow && e.gap ? [[i, r1(e.gap)]] : [])),
    medians: medianSides(oriented),
    lanes: oriented.flatMap((f, i) => {
      const nl = f.nl || [1, 1];
      const fwd = Math.max(1, nl[0]);
      const back = f.ow ? 1 : Math.max(1, nl[1]);
      return fwd === 1 && back === 1 ? [] : [[i, fwd, back, f.bl ? 1 : 0]];
    }),
    placements: lanePlacements(read.ways, oriented),
    lefts: oriented.flatMap((f, i) => {
      const own = (k) => !!(f.tu && f.tu[k] && f.tu[k].includes('L'));
      return [own(0) ? [i, 0] : null, !f.ow && own(1) ? [i, 1] : null].filter(Boolean);
    }),
    bikes,
    advisory: advisoryLanes(read.ways, oriented, bikes),
    markings: cityMarkings(read.ways, oriented),
    limits: edgeLimits(read.ways, read.townSigns, oriented),
    surfaces: edgeSurfaces(read.ways, oriented),
    lit: edgeLights(read.ways, oriented),
    bumps: speedBumps(read.ways, oriented, at),
    turns: oriented.flatMap((f, i) => {
      const nl = f.nl || [1, 1];
      const t = f.tu || [];
      const known = (k) => t[k]?.length === Math.max(1, nl[k]) && t[k].some((lane) => lane !== UNKNOWN);
      const [ahead, back] = [0, 1].map((k) => (known(k) && !(k && f.ow) ? openWays(t[k]).join('|') : ''));
      return ahead || back ? [[i, ahead, back]] : [];
    }),
    ways: read.levels
      .filter((w) => w.nodes.some((p) => region.inside(p.x, p.z)))
      .map((w) => ({
        id: w.id,
        on: net.edges.flatMap((e, i) => (e.ways?.includes(w.id) ? [i] : [])),
        c: w.tags.highway,
        ref: tag(w.tags, 'ref'),
        name: tag(w.tags, 'name'),
        ow: w.attr.ow,
        lanes: tag(w.tags, 'lanes'),
        turn: tag(w.tags, 'turn:lanes'),
        maxspeed: tag(w.tags, 'maxspeed'),
        dest: tag(w.tags, 'destination'),
        destRef: tag(w.tags, 'destination:ref'),
        layer: w.attr.lv,
        bridge: tag(w.tags, 'bridge'),
        tunnel: tag(w.tags, 'tunnel'),
        p: flat(w.nodes),
      })),
  };
}

const proj0 = (town) => projector(town.lat, town.lon).to;

export function cityStats(out) {
  let km = 0;
  for (const e of out.edges) {
    const a = out.nodes[e[0]];
    const b = out.nodes[e[1]];
    const pts = [a[0], a[1], ...e[6], b[0], b[1]];
    for (let i = 2; i + 1 < pts.length; i += 2) km += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]) / 1000;
  }
  return {
    nodes: out.nodes.length,
    edges: out.edges.length,
    km: Math.round(km * 10) / 10,
    bannedTurns: out.bans.length,
    ringEdges: out.edges.filter((e) => e[3] & 1024).length,
    unusedLights: out.lights.length,
  };
}

export function mappedSigns(net, proj, giveWay, log = console.log) {
  const { signs } = snapCitySigns(giveWay, proj, net);
  log(
    `  ${signs.filter((k) => k.node != null).length} of ${giveWay.length} mapped stop and give-way signs at a junction`,
  );
  return packSigns(signs);
}

export async function citySignStep(
  net,
  proj,
  { log = console.log, cache = defaultSignCache(), giveWay = [], box, offline = false, keep = () => true } = {},
) {
  if (!signCacheComplete(cache, box) && (offline || !(await fetchSigns(cache, log, box)))) {
    log('  no complete set of Mapillary signs: add a token (docs/CITIES.md) and build again to get the real signs');
    return null;
  }
  const isWanted = ({ geometry }) => {
    const [lon, lat] = geometry.coordinates;
    const { x, z } = proj(lat, lon);
    return keep(x, z);
  };
  const { signs, stats } = snapCitySigns([...loadSigns(cache, box).filter(isWanted), ...giveWay], proj, net);
  const packed = packSigns(signs);
  log(
    `  Mapillary: ${stats.features} features, ${stats.kept} signs on the graph (${stats.far} far from roads, ` +
      `${stats.dupes} duplicates, ${stats.old} old), ${packed.list.length} kept for the game`,
  );
  return { attribution: MAPILLARY_ATTRIBUTION, ...packed };
}

export async function cityFurniture({ data, region, town, proj }, cache, log = console.log, cachedOnly = false) {
  const { dx, dz } = town.shift;
  const ground = await loadGround(cache, region, town, log, null, cachedOnly);
  const nodes = new Map([...data.elements, ...ground].filter((el) => el.type === 'node').map((el) => [el.id, el]));
  const to = (lat, lon) => {
    const p = proj(lat, lon);
    return { x: p.x + dx, z: p.z + dz };
  };
  return streetFurniture([...nodes.values()], to, (x, z) => region.inside(x - dx, z - dz));
}

export const defaultCache = () => path.join(os.homedir(), '.cache', 'glowlane', 'osm-city');

async function main() {
  const cacheArg = process.argv.find((a) => a.startsWith('--cache='));
  const cache = cacheArg ? cacheArg.slice(8) : defaultCache();
  fs.mkdirSync(cache, { recursive: true });
  const { data, region, town, proj } = await loadCity(cache);
  console.log(`${data.elements.length} elements`);
  const read = readCity(data, proj);
  console.log(`${read.ways.length} drivable ways, ${read.signals.length} signal nodes`);
  const { net, site, lone, bans } = buildCityNet(read, region.inside, town, data, console.log);
  const out = cityOut(town, read, region, net, site, lone, bans);
  const msigns = await citySignStep(net, proj, { giveWay: read.giveWay });
  if (msigns) out.msigns = msigns;
  Object.assign(out, await cityFurniture({ data, region, town, proj }, cache));
  const outArg = process.argv.find((a) => a.startsWith('--out='));
  const dir = path.join(ROOT, 'public/towns', CITY.id, 'v' + CITY.version);
  fs.mkdirSync(dir, { recursive: true });
  const file = outArg ? path.resolve(outArg.slice(6)) : path.join(dir, 'graph.json');
  fs.writeFileSync(file, JSON.stringify(out) + '\n');
  const st = cityStats(out);
  console.log(st, path.relative(ROOT, file));
  if (outArg || !fs.existsSync(path.join(dir, 'index.json'))) return;
  const { writeHouseKinds } = await import('./build_house_kinds.js');
  const { cityRecord } = await import('./city_sources.js');
  console.log('building ages', await writeHouseKinds(dir, cityRecord(CITY.id)));
}

if (import.meta.url === 'file://' + process.argv[1]) await main();
