import { streetPoints } from './city_crossings.js';
import { stationEntrances } from './city_places.js';
import { FRANKFURT_TREES_ATTRIBUTION, loadFrankfurtTrees } from './city_trees.js';
import os from 'node:os';
import { Color } from 'three';
import { combineBuildings, roadSurvey, fitBuildings } from './district_geometry.js';
import { mergeData } from './osm_extract.js';
import { validateRoads } from './validate_roads.js';
import { fetchBulk } from './lod2_bulk.js';
export { mergeData };
import { MAP, buildPieceMap, setCityGraph } from '../js/core/map.js';
import { activitySites } from '../js/core/activities.js';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  buildCityNet,
  cityOut,
  cityStats,
  loadRestrictions,
  mappedSigns,
  overpassCached,
  projector,
  readCity,
} from './build_city.js';
import {
  BULK,
  cityGround,
  cityParts,
  partRecord,
  tileGround,
  tileParts,
  writeCityTiles,
} from './build_city_buildings.js';
import { boxOf } from './build_buildings.js';
import { BUILDING_TILE, ON_ROAD, facadeFlags, facadeLevels, facadeColour } from '../js/core/tiles.js';

const root = path.join(import.meta.dirname, '..');
const output = path.join(root, 'dev/generated');
const cache = path.join(root, '.district-cache');
const osm = '© OpenStreetMap contributors · ODbL 1.0';

export function districtRegion({ id, lat, lon, radius = 700 }) {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error('Use a lowercase district id');
  if (
    ![lat, lon, radius].every(Number.isFinite) ||
    Math.abs(lat) > 85 ||
    Math.abs(lon) > 180 ||
    radius < 100 ||
    radius > 10000
  )
    throw new Error('Expected latitude, longitude and a half-width of 100 to 10000 metres');
  const inside = (x, z) => Math.abs(x) <= radius && Math.abs(z) <= radius;
  const r = radius;
  const outer = [
    [
      { x: -r, z: -r },
      { x: r, z: -r },
      { x: r, z: r },
      { x: -r, z: r },
      { x: -r, z: -r },
    ],
  ];
  return { inside, outer, exits: {}, radius };
}

function query(proj, x, z, size) {
  const sw = proj.back(x, z + size);
  const ne = proj.back(x + size, z);
  const bbox = [sw.lat, sw.lon, ne.lat, ne.lon].map((n) => n.toFixed(6)).join(',');
  return `[out:json][timeout:90][bbox:${bbox}];(way["highway"];way["building"];way["landuse"];way["natural"];way["leisure"];way["barrier"];way["railway"="tram"];way["waterway"~"^(river|riverbank)$"];node["natural"="tree"];node["highway"];node["railway"~"^(station|halt|subway_entrance)$"];nwr["shop"];nwr["amenity"];);out geom;`;
}

async function source(conf, dir, proj, radius, offline) {
  if (conf.files) return conf.files.map((f) => JSON.parse(fs.readFileSync(path.resolve(dir, f), 'utf8')));
  const pages = [];
  const server = process.env.GLOWLANE_OVERPASS || 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';
  const count = Math.ceil(radius / 800);
  const size = (2 * radius) / count;
  for (let i = 0; i < count; i++)
    for (let j = 0; j < count; j++) {
      const q = query(proj, i * size - radius, j * size - radius, size);
      const hash = createHash('sha256').update(q).digest('hex');
      const file = path.join(cache, hash + '.json');
      if (offline && !fs.existsSync(file)) throw new Error('Missing local OSM extract for ' + conf.id);
      pages.push(await overpassCached(q, file, console.log, 0, [server]));
    }
  const key = createHash('sha256')
    .update(JSON.stringify([conf.lat, conf.lon, radius]))
    .digest('hex');
  const file = path.join(cache, 'restrictions-' + key.slice(0, 16) + '.json');
  if (offline && !fs.existsSync(file)) throw new Error('Missing local OSM turn restrictions for ' + conf.id);
  pages.push(await loadRestrictions(file, { x0: -radius, x1: radius, z0: -radius, z1: radius }, proj));
  return pages;
}

function wallColour(tag) {
  const name = String(tag || '')
    .trim()
    .toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(name)) return parseInt(name.slice(1), 16);
  return Object.hasOwn(Color.NAMES, name) ? Color.NAMES[name] : null;
}

export function osmPart(way, to) {
  const t = way.tags;
  if (
    way.type !== 'way' ||
    !t?.building ||
    ['no', 'roof', 'construction', 'ruins'].includes(t.building) ||
    way.nodes.length < 4 ||
    way.nodes[0] !== way.nodes.at(-1)
  )
    return null;
  const foot = way.geometry.slice(0, -1).map((p) => to(p.lat, p.lon));
  let area = 0;
  for (const [i, p] of foot.entries()) {
    const next = foot[(i + 1) % foot.length];
    area += p.x * next.z - p.z * next.x;
  }
  if (Math.abs(area) < 8) return null;
  if (area < 0) foot.reverse();
  const box = boxOf(foot);
  if (!box || box.hw < 0.5) return null;
  const low = /^(garage|garages|shed|hut|carport)$/.test(t.building);
  const metres = /^\d+(?:\.\d+)?\s*m?$/.test(t.height || '') ? parseFloat(t.height) : 0;
  const levels = Number(t['building:levels']);
  const heightSource = metres > 0 ? 'height' : levels > 0 ? 'levels' : 'estimated';
  const h = Math.min(500, Math.max(2, metres || (levels > 0 ? levels * 3.1 : low ? 2.8 : 9.3)));
  const walls = foot.map(({ x, z }, i) => {
    const b = foot[(i + 1) % foot.length];
    return [x, -0.3, z, x, h, z, b.x, h, b.z, b.x, -0.3, b.z];
  });
  const roofs = [
    foot
      .slice()
      .reverse()
      .flatMap((p) => [p.x, h, p.z]),
  ];
  const use = low || t.building === 'industrial' ? 'i' : /^(commercial|retail|office)$/.test(t.building) ? 'c' : 'r';
  const facade = facadeFlags(t['building:min_level'] || t.min_height ? 0 : levels, wallColour(t['building:colour']));
  return { id: way.id, foot, c: box, heightSource, facade, rec: partRecord({ box, use, walls, roofs }) };
}

export function tramTracks(elements, to, inside) {
  const lines = [];
  for (const el of elements) {
    if (el.type !== 'way' || el.tags?.railway !== 'tram' || !el.geometry || el.geometry.length < 2) continue;
    if (el.tags.tunnel === 'yes' || Number(el.tags.layer) < 0) continue;
    const pts = el.geometry.map((p) => to(p.lat, p.lon));
    let run = [];
    const flush = (part) => {
      if (run.length < 2) {
        run = [];
        return;
      }
      const flat = [];
      for (const p of run) flat.push(Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10);
      lines.push({ id: el.id, part, flat });
      run = [];
    };
    let part = 0;
    for (const p of pts) {
      if (inside(p.x, p.z)) run.push(p);
      else flush(part++);
    }
    flush(part);
  }
  lines.sort((a, b) => a.id - b.id || a.part - b.part);
  return lines.map((l) => l.flat);
}

export async function district(conf, dir, target = output, offline = false) {
  const { id, lat, lon, name = id, seed = 7 } = conf;
  if (!Number.isSafeInteger(seed) || seed <= 0) throw new Error('Use a positive integer seed');
  const region = districtRegion(conf);
  const proj = projector(lat, lon);
  const pages = await source(conf, dir, proj, region.radius, offline);
  const data = mergeData(pages);
  const town = {
    id,
    lat,
    lon,
    de: name,
    en: name,
    centre: name,
    style: 'vorstadt',
    shift: { dx: 0, dz: 0 },
    start: conf.start || { lat, lon },
  };
  const read = readCity(data, proj.to);
  const { net, site, lone, bans } = buildCityNet(read, region.inside, town, data, console.log);
  if (!net.edges.length) throw new Error('No drivable road network for ' + id);
  const graph = cityOut(town, read, region, net, site, lone, bans);
  delete graph.relation;
  graph.msigns = mappedSigns(net, proj.to, read.giveWay);
  graph.streetPoints = streetPoints(data.elements, proj.to, region.inside);
  graph.places = stationEntrances(data.elements, proj.to, region.inside);
  const tram = tramTracks(data.elements, proj.to, region.inside);
  if (tram.length) graph.tram = tram;
  setCityGraph(graph);
  Object.assign(MAP, { town: id, city: true, cityOnly: true });
  const sim = buildPieceMap(seed);
  const sites = sim && activitySites(sim.edgeList);
  if (!sites?.length) throw new Error('No playable lane for ' + id + '. Increase the radius.');
  const activities = {};
  for (const { tag, e } of sites) activities[tag] ??= e.street || e.id;
  const ground = cityGround(data.elements, proj.to);
  const keep = (p) => region.inside(p.x, p.z);
  for (const key of ['shops', 'stops', 'trees', 'lamps']) ground[key] = ground[key].filter(keep);
  const sources = [osm];
  if (conf.baumkataster === 'frankfurt') {
    const municipalTrees = await loadFrankfurtTrees(cache, proj.to, region.inside, ground.trees, offline, console.log);
    ground.trees.push(...municipalTrees);
    sources.push(FRANKFURT_TREES_ATTRIBUTION);
    graph.attribution += ' · ' + FRANKFURT_TREES_ATTRIBUTION;
  }
  const files = (conf.lod2 || []).map((f) => path.resolve(dir, f));
  for (const archiveName of conf.lod2Bulk || []) {
    const found = BULK.find(([, key]) => key === archiveName);
    const area = found ? found[0] : conf.lod2Area;
    if (!area) throw new Error('Unknown Hessen LoD2 archive ' + archiveName);
    const global = path.join(os.homedir(), '.cache', 'glowlane', 'lod2-bulk', archiveName + '.zip');
    const local = path.join(cache, 'lod2-bulk');
    if (fs.existsSync(global)) files.push(global);
    else if (offline && !fs.existsSync(path.join(local, archiveName + '.zip')))
      throw new Error('Missing local LoD2 archive ' + archiveName);
    else files.push(await fetchBulk(area, archiveName, local));
  }
  const footprints = data.elements.map((w) => osmPart(w, proj.to)).filter((g) => g && keep(g.c));
  const official = files.length
    ? await cityParts(files.sort(), proj.to, (p) => Math.max(Math.abs(p.x), Math.abs(p.z)) <= region.radius + 250)
    : [];
  const fused = combineBuildings(
    footprints,
    official.filter((g) => keep(g.c)),
  );
  if (files.length) {
    if (!fused.summary.officialParts) throw new Error('No LoD2 coverage in ' + id);
    sources.push('LoD2 · HVBG Hessen · dl-de/zero-2.0, bearbeitet');
    graph.attribution += ' · LoD2 HVBG Hessen';
  }
  if (!fused.parts.length) throw new Error('No usable building footprints for ' + id);
  const survey = roadSurvey(sim.edgeList);
  const original = survey(footprints);
  const { parts, blocks, unresolved, report: clearance } = fitBuildings(fused.parts, survey);
  graph.walkBlocks = blocks;
  const tiles = tileParts(parts, (g) => (g.facade || 0) + (unresolved.has(g) ? ON_ROAD : 0));
  const roads = validateRoads(graph, pages);
  const groundTiles = tileGround(ground);
  const size = BUILDING_TILE.size;
  const have = new Set(tiles.map((t) => t.i + ',' + t.j));
  for (const [key, { i, j }] of groundTiles) {
    if (!have.has(key) && Math.max(Math.abs(i + 0.5), Math.abs(j + 0.5)) * size < region.radius + size / 2)
      tiles.push({ i, j, list: [] });
  }
  tiles.sort((a, b) => a.i - b.i || a.j - b.j);
  const dest = path.join(target, id);
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'graph.json'), JSON.stringify(graph) + '\n');
  const index = writeCityTiles(dest, graph, tiles, groundTiles, ground.shops, sources);
  const heights = {};
  for (const p of parts) {
    const k = p.heightSource || 'lod2';
    heights[k] = (heights[k] || 0) + 1;
  }
  const hash = createHash('sha256');
  for (const name of ['graph.json', 'index.json', ...tiles.map((t) => 't_' + t.i + '_' + t.j + '.bin')]) {
    const bytes = fs.readFileSync(path.join(dest, name));
    hash.update(name + '|' + bytes.length + '|').update(bytes);
  }
  const audit = {
    roads,
    buildings: fused.summary,
    taggedParts: {
      levels: parts.filter((g) => facadeLevels(g.facade)).length,
      wallColour: parts.filter((g) => facadeColour(g.facade) != null).length,
    },
    osmOnly: { road: original.issues.length, pavementOnly: original.pavementOnly },
    clearance,
  };
  fs.writeFileSync(path.join(dest, 'validation.json'), JSON.stringify(audit, null, 2) + '\n');
  const report = {
    id,
    seed,
    sha256: hash.digest('hex'),
    ...cityStats(graph),
    buildings: parts.length,
    heights,
    roadConflicts: index.buildings.onRoad,
    pavementOnly: clearance.pavementOnly,
    alignmentP95m: roads.graphToOsm.p95M,
    validation: '/dev/generated/' + id + '/validation.json',
    tiles: tiles.length,
    namedShops: ground.shops.filter((s) => s.name).length,
    matchedShops: Object.values(index.storefronts).flat().length,
    activities,
    simulator: '/?district=' + id + '&seed=' + seed + '&nointro&mute&street',
    preview: '/dev/city.html?district=' + id + '&kmh=30&mute',
  };
  fs.writeFileSync(path.join(dest, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  return report;
}

export function fromCenter(value, options = {}) {
  const parts = value.split(',');
  if (parts.length !== 2 || parts.some((v) => !v.trim())) throw new Error('Use --center=latitude,longitude');
  const [lat, lon] = parts.map(Number);
  const radius = Number(options.radius ?? 700);
  const seed = Number(options.seed ?? 7);
  const digest = createHash('sha256')
    .update(JSON.stringify([lat, lon, radius]))
    .digest('hex')
    .slice(0, 12);
  const id = options.id ?? 'district-' + digest;
  const conf = {
    id,
    lat,
    lon,
    seed,
    radius,
    name: options.name ?? id,
    ...(options['lod2-bulk'] ? { lod2Bulk: options['lod2-bulk'].split(',') } : {}),
  };
  districtRegion(conf);
  return conf;
}

async function main() {
  const args = process.argv.slice(2);
  const input = args.find((x) => !x.startsWith('--')) ?? path.join(import.meta.dirname, 'districts.example.json');
  const options = Object.fromEntries(
    args
      .filter((x) => x.startsWith('--') && x.includes('='))
      .map((x) => [x.slice(2, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]),
  );
  const rows =
    options.center != null ? [fromCenter(options.center, options)] : JSON.parse(fs.readFileSync(input, 'utf8'));
  if (!Array.isArray(rows) || !rows.length || new Set(rows.map((r) => r.id)).size !== rows.length)
    throw new Error('Provide an array with unique district ids');
  for (const conf of rows) {
    try {
      const report = await district(conf, path.dirname(input), output, args.includes('--offline'));
      if (args.includes('--publish')) {
        const src = path.join(output, conf.id);
        const pub = path.join(root, 'public', 'towns', conf.id, 'v1');
        fs.rmSync(pub, { recursive: true, force: true });
        fs.mkdirSync(pub, { recursive: true });
        for (const name of fs.readdirSync(src)) {
          if (name === 'graph.json' || name === 'index.json' || /^t_-?\d+_-?\d+\.bin$/.test(name)) {
            fs.copyFileSync(path.join(src, name), path.join(pub, name));
          }
        }
        report.published = 'public/towns/' + conf.id + '/v1/';
      }
      console.log(report);
      console.log('Open http://127.0.0.1:5173' + report.simulator);
    } catch (error) {
      console.error(conf.id, error.message);
      process.exitCode = 1;
    }
  }
}

if (import.meta.url === 'file://' + process.argv[1]) await main();
