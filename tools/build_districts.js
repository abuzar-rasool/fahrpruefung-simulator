import { streetFurniture } from './city_crossings.js';
import { stationEntrances } from './city_places.js';
import { tramPoints, tramTracks } from './city_trams.js';
import { fetchTreeCsv, municipalTrees } from './city_trees.js';
import {
  CACHE as cache,
  OSM_CREDIT as osm,
  ROOT as root,
  bulkArchives,
  fetchExtract,
  packDir,
  relationsOf,
  sourcesOf,
  tileFolder,
} from './city_sources.js';
import { startFrom } from '../js/core/starts.js';
import { packOutlines } from '../js/core/pavement-houses.js';
import { storefrontsOf } from './city_shops.js';
import { landmarksIn, skylineOf, towersOf } from './build_skyline.js';
import { withKnownTowers } from './known_towers.js';
import { cityLimits } from './limit_signs.js';
import { NAMED_REACH, droppedAreas } from './city_check.js';
import {
  cityList,
  addFrontages,
  groupsOf,
  handChecked,
  joinedPlaces,
  markFullTests,
  siteTest,
  startList,
} from './joined_city.js';
import { joinedRegion, outerRoadTest, signRegion } from './joined_region.js';
import { cityRegion, motorwayChoices, motorwayExits, movedRegion, openRegion } from './city_region.js';
import { download, fetchTiles, tileNames } from './lod2_bulk.js';
import { landmarksOf, withSuburbs } from './landmarks.js';
import { readExtract } from './osm_pbf.js';
import { signGrid } from './mapillary_signs.js';
import os from 'node:os';
import { Color } from 'three';
import { combineBuildings, fitBuildings, gapsNearRoads, roadSurvey, stripBuildings } from './district_geometry.js';
import { mergeData } from './osm_extract.js';
import { streetIndex } from './street_index.js';
import { validateRoads } from './validate_roads.js';
export { mergeData };
import { realAutobahn } from '../js/core/autobahn.js';
import { reach, roadNet } from '../js/core/exam-route.js';
import { MAP, START, buildMap, buildPieceMap, setCityGraph } from '../js/core/map.js';
import { activitySites } from '../js/core/activities.js';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import {
  DRIVABLE,
  buildCityNet,
  cityOut,
  citySignStep,
  cityStats,
  loadRestrictions,
  mappedSigns,
  overpassCached,
  projector,
  readCity,
} from './build_city.js';
import {
  cityGround,
  cityParts,
  partRecord,
  tileGround,
  tileParts,
  writeCityTiles,
  graphFile,
} from './build_city_buildings.js';
import { boxOf } from './build_buildings.js';
import { writeHouseKinds } from './build_house_kinds.js';
import {
  BUILDING_TILE,
  ON_ROAD,
  decodeBuildingTile,
  facadeColour,
  facadeFlags,
  facadeLevels,
  withGround,
} from '../js/core/tiles.js';
import { addAll } from '../js/core/util.js';

const PLACES = /^(village|town|suburb|quarter|neighbourhood)$/;
const EXAM_SEEDS = [1, 2, 3];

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
  const { size } = BUILDING_TILE;
  const touches = (i, j) => Math.max(Math.abs(i + 0.5), Math.abs(j + 0.5)) * size < radius + size / 2;
  return { inside, outer, exits: {}, bounds: { x0: -r, x1: r, z0: -r, z1: r }, touches };
}

function query(proj, x, z, size) {
  const sw = proj.back(x, z + size);
  const ne = proj.back(x + size, z);
  const bbox = [sw.lat, sw.lon, ne.lat, ne.lon].map((n) => n.toFixed(6)).join(',');
  return `[out:json][timeout:90][bbox:${bbox}];(way["highway"];way["building"];way["landuse"];way["natural"];way["leisure"];way["barrier"];way["railway"="tram"];way["waterway"~"^(river|riverbank)$"];node["natural"="tree"];node["highway"];node["railway"~"^(station|halt|subway_entrance)$"];nwr["shop"];nwr["amenity"];);out geom;`;
}

const servers = process.env.GLOWLANE_OVERPASS ? [process.env.GLOWLANE_OVERPASS] : undefined;

async function squareSource(conf, proj, offline) {
  const { radius = 700 } = conf;
  const pages = [];
  const count = Math.ceil(radius / 800);
  const size = (2 * radius) / count;
  for (let i = 0; i < count; i++)
    for (let j = 0; j < count; j++) {
      const q = query(proj, i * size - radius, j * size - radius, size);
      const hash = createHash('sha256').update(q).digest('hex');
      const file = path.join(cache, hash + '.json');
      if (offline && !fs.existsSync(file)) throw new Error('Missing local OSM extract for ' + conf.id);
      pages.push(await overpassCached(q, file, console.log, 0, servers));
    }
  const key = createHash('sha256')
    .update(JSON.stringify([conf.lat, conf.lon, radius]))
    .digest('hex');
  const file = path.join(cache, 'restrictions-' + key.slice(0, 16) + '.json');
  if (offline && !fs.existsSync(file)) throw new Error('Missing local OSM turn restrictions for ' + conf.id);
  pages.push(await loadRestrictions(file, { x0: -radius, x1: radius, z0: -radius, z1: radius }, proj));
  return pages;
}

const wholeCity = (conf) => !!(conf.relation || conf.cities);

const movedTo = (to, { dx, dz }) => {
  if (!dx && !dz) return to;
  return (lat, lon) => {
    const p = to(lat, lon);
    return { x: p.x + dx, z: p.z + dz };
  };
};

const SIGN_NEAR = 30;
const LIGHT_NEAR = 20;

const widened = (inside, by) => (x, z) => [0, -by, by].some((dx) => [0, -by, by].some((dz) => inside(x + dx, z + dz)));

function lightsAtStreets(graph) {
  const streets = streetIndex(graph);
  return graph.lights.filter(([x, z]) => streets.near(x, z, LIGHT_NEAR, () => true).length);
}

const isRoad = (tags) => new RegExp(DRIVABLE).test(tags.highway || '');

async function citySource(conf, proj, offline) {
  const { cities, autobahn } = conf;
  let region;
  let signArea;
  const isOuterRoad = cities ? outerRoadTest(conf) : null;
  const page = readExtract(await fetchExtract(conf, offline), relationsOf(conf), extractRegion, isRoad, isOuterRoad);
  function extractRegion(boundary, outerRoads) {
    region = cities ? joinedRegion(conf, boundary, outerRoads, proj.to) : cityRegion(boundary, proj.to);
    signArea = conf.mapillary?.cities && signRegion(conf, boundary, outerRoads, proj.to);
    return (lat, lon) => {
      const p = proj.to(lat, lon);
      return region.inside(p.x, p.z);
    };
  }
  const { elements } = page;
  region = openRegion(region, elements, proj.to);
  if (signArea) region.hasSigns = widened(openRegion(signArea, elements, proj.to).inside, SIGN_NEAR);
  if (autobahn) region.exits = motorwayExits(autobahn, elements, proj.to);
  return { region, pages: [page], data: { elements } };
}

async function source(conf, proj, offline) {
  if (wholeCity(conf)) return citySource(conf, proj, offline);
  const region = districtRegion(conf);
  const pages = await squareSource(conf, proj, offline);
  return { region, pages, data: mergeData(pages) };
}

function boxAround(proj, { x0, x1, z0, z1 }) {
  const sw = proj.back(x0, z1);
  const ne = proj.back(x1, z0);
  return { s: sw.lat, w: sw.lon, n: ne.lat, e: ne.lon };
}

function placeList(elements, proj, inside) {
  return elements
    .map((el) => ({ name: el.tags.name, ...proj.to(el.lat, el.lon) }))
    .filter((p) => inside(p.x, p.z))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
    .map((p) => [p.name, Math.round(p.x), Math.round(p.z)]);
}

async function namedPlaces(conf, proj, region, data, offline) {
  if (wholeCity(conf))
    return placeList(
      data.elements.filter((el) => el.type === 'node' && PLACES.test(el.tags?.place || '') && el.tags.name),
      proj,
      region.inside,
    );
  const { s, w, n, e } = boxAround(proj, region.bounds);
  const bbox = [s, w, n, e].map((v) => v.toFixed(6)).join(',');
  const q = `[out:json][timeout:60][bbox:${bbox}];node["place"~"${PLACES.source}"]["name"];out;`;
  const file = path.join(cache, 'places-' + createHash('sha256').update(q).digest('hex').slice(0, 16) + '.json');
  if (offline && !fs.existsSync(file)) return [];
  const { elements } = await overpassCached(q, file, console.log, 0, servers);
  return placeList(elements, proj, () => true);
}

function failedSeed(graph) {
  setCityGraph(graph);
  return EXAM_SEEDS.find((seed) => {
    Object.assign(MAP, { town: graph.id, city: true, cityOnly: false, seed, built: false, route: [] });
    buildMap();
    return !MAP.info.plan || !MAP.route.length;
  });
}

const hasRoutes = (graph) => !failedSeed(graph);

export function examAreas(graph, areas) {
  const failed = failedSeed({ ...graph, areas });
  return failed ? { dropped: areas.length, seed: failed } : { areas };
}

const AUTOBAHN = { tries: 4, leadsOn: 200 };

export function drivableChoices(graph, choices, exitsOf) {
  setCityGraph(graph);
  Object.assign(MAP, { town: graph.id, city: true, cityOnly: true, built: false, route: [] });
  buildPieceMap(EXAM_SEEDS[0]);
  const net = roadNet(MAP);
  const there = reach(net, net.state(START.edge, 0)).secs;
  const leadsOn = (ramp) =>
    reach(net, net.state(ramp, 0)).secs.reduce((sum, v) => sum + (v < Infinity ? 1 : 0), 0) > AUTOBAHN.leadsOn;
  return choices
    .map((choice) => ({ ...choice, points: exitsOf(choice) }))
    .filter(({ points }) => {
      const roles = realAutobahn(MAP, { ...graph, exits: points });
      return roles && there[net.state(roles.abEntryRamp, 0)] < Infinity && leadsOn(roles.exitRamp);
    });
}

export function pickAutobahn(graph, areas, choices, exitsOf) {
  for (const choice of drivableChoices(graph, choices, exitsOf).slice(0, AUTOBAHN.tries)) {
    setCityGraph({ ...graph, areas, exits: choice.points });
    const used = EXAM_SEEDS.some((seed) => {
      Object.assign(MAP, { town: graph.id, city: true, cityOnly: false, seed, built: false, route: [] });
      buildMap();
      return MAP.route.length && MAP.info.route?.tags.includes('autobahn');
    });
    if (used) return choice;
  }
  return null;
}

function chooseAutobahn(graph, areas, elements, to, inside, start, name = 'the mock test') {
  const exits = (choice) =>
    Object.fromEntries(
      Object.entries(motorwayExits(choice, elements, to)).map(([k, p]) => [
        k,
        [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, choice.exits.indexOf(k)],
      ]),
    );
  const choices = motorwayChoices(elements, to, inside, start);
  const picked = pickAutobahn(graph, areas, choices, exits);
  console.log(
    picked
      ? `  Autobahn of ${name}: ${picked.ref}, exits ${picked.exits.join(', ')}`
      : `  note     no Autobahn for ${name}: ${choices.length} pairs of exits near the start, none can be driven`,
  );
  return picked?.points || {};
}

const oldOrigin = (id) => {
  const file = path.join(packDir(id), 'graph.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).geo : null;
};

function describeJoined(conf, graph, { region, hand, places, elements, to }) {
  graph.cities = cityList(conf, region, ({ x, z }) => [x, z].map((v) => Math.round(v * 10) / 10));
  const townAt = (x, z) => region.parts.find((part) => part.inCity(x, z))?.name || null;
  graph.limits = { ...graph.limits, ...cityLimits(graph, elements, to, townAt) };
  const home = hand && townAt(...graph.start);
  const byHand = hand ? withSuburbs(hand.town.areas, elements, to, (x, z) => townAt(x, z) === home) : [];
  if (conf.testArea) graph.testArea = conf.testArea;
  graph.areas = [...byHand, ...places.filter(([, x, z]) => !home || townAt(x, z) !== home)];
  if (hand) graph.places = joinedPlaces(hand, graph.places);
  graph.starts = startList(conf, graph.cities, graph, hand, to, {
    geoOf: oldOrigin,
    exitsOf: (autobahn) => motorwayExits(autobahn, elements, to),
  });
  for (const start of graph.starts) {
    if (!start.test || conf.starts.find(({ id }) => id === start.id).autobahn) continue;
    const view = startFrom({ ...graph, starts: [{ ...start, exam: false }] }, start.id);
    const [x, z] = start.at;
    start.exits = chooseAutobahn(view, graph.areas, elements, to, region.inside, { x, z }, start.name);
  }
  graph.exits = graph.starts.find(({ id }) => id === hand?.start)?.exits || graph.starts[0].exits;
  markFullTests(graph, hasRoutes);
}

async function officialFiles(conf, buildings, offline, region, proj, zone) {
  if (buildings.tile && !conf.lod2)
    return fetchTiles(
      buildings,
      tileNames(region, proj.back, zone, { km: buildings.tileKm, from: buildings.tileFrom }),
      tileFolder(conf),
      {
        offline,
      },
    );
  if (buildings.archive && !conf.lod2) {
    const file = path.join(tileFolder(conf), path.basename(buildings.archive));
    if (fs.existsSync(file)) return [file];
    if (offline) throw new Error('Missing local LoD2 archive ' + file);
    return [await download(buildings.archive, file)];
  }
  const files = (conf.lod2 || []).map((f) => path.resolve(root, f));
  for (const [area, name] of bulkArchives(conf)) {
    const shared = path.join(os.homedir(), '.cache', 'glowlane', 'lod2-bulk', name + '.zip');
    const local = path.join(cache, 'lod2-bulk');
    if (fs.existsSync(shared)) files.push(shared);
    else if (offline && !fs.existsSync(path.join(local, name + '.zip')))
      throw new Error('Missing local LoD2 archive ' + name);
    else files.push(await buildings.fetch(area, name, local));
  }
  return files.sort();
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
    ['no', 'roof', 'bridge', 'construction', 'ruins'].includes(t.building) ||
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

async function cityGraph(conf, offline) {
  const { id, lat, lon, name = id, seed = 7, shift = { dx: 0, dz: 0 } } = conf;
  if (!Number.isSafeInteger(seed) || seed <= 0) throw new Error('Use a positive integer seed');
  const proj = projector(lat, lon);
  const { region: plain, pages, data } = await source(conf, proj, offline);
  const hand = handChecked(conf);
  const region = movedRegion(plain, shift);
  const to = movedTo(proj.to, shift);
  const town = {
    id,
    lat,
    lon,
    de: name,
    en: name,
    centre: name,
    style: 'vorstadt',
    shift,
    start: conf.start || conf.starts?.[0] || { lat, lon },
    ...(hand ? { keep: hand.town.keep, lights: hand.town.lights, site: hand.town.site } : {}),
  };
  const read = readCity(data, proj.to);
  const { net, site, lone, bans } = buildCityNet(read, plain.inside, town, data, console.log);
  if (!net.edges.length) throw new Error('No drivable road network for ' + id);
  const graph = cityOut(town, read, plain, net, site, lone, bans);
  if (wholeCity(conf)) graph.lights = lightsAtStreets(graph);
  if (conf.relation) graph.relation = conf.relation;
  else delete graph.relation;
  const box = conf.mapillary || signGrid(boxAround(proj, plain.bounds));
  graph.msigns =
    (conf.mapillary !== false &&
      (await citySignStep(net, proj.to, { giveWay: read.giveWay, box, offline, keep: plain.hasSigns }))) ||
    mappedSigns(net, proj.to, read.giveWay);
  Object.assign(graph, streetFurniture(data.elements, to, region.inside, isRoad));
  const streets = streetIndex(graph);
  graph.places = stationEntrances(data.elements, to, region.inside).filter(
    ({ x, z }) => streets.near(x, z, NAMED_REACH.places, () => true).length,
  );
  const tram = tramTracks(data.elements, to, region.inside);
  if (tram.length) {
    graph.tram = tram;
    const points = tramPoints(data.elements, to, region.inside, isRoad);
    if (points.length) graph.tramPoints = points;
  }
  if (wholeCity(conf)) graph.landmarks = landmarksOf(data.elements, to, region.inside);
  const places = await namedPlaces(conf, { ...proj, to }, region, data, offline);
  if (conf.cities) {
    describeJoined(conf, graph, { region, hand, places, elements: data.elements, to });
    return { graph, region, pages, data, proj, hand, to, exam: { areas: graph.areas } };
  }
  const districts = places.length ? places : [[name, 0, 0]];
  if (conf.relation && !conf.autobahn) {
    const { lat: atLat, lon: atLon } = town.start;
    const points = chooseAutobahn(graph, districts, data.elements, to, region.inside, to(atLat, atLon));
    if (Object.keys(points).length) graph.exits = points;
  }
  const exam = examAreas(graph, districts);
  if (exam.areas) graph.areas = exam.areas;
  else console.log(`  note     ${droppedAreas(exam)}`);
  return { graph, region, pages, data, proj, hand, to, exam };
}

const WITH_BUILDINGS = ['attribution', 'walkBlocks', 'skyline'];

export function takeOver(old, fresh) {
  const same = (key) => JSON.stringify(old[key]) === JSON.stringify(fresh[key]);
  const moved = ['geo', 'nodes', 'edges'].filter((key) => !same(key));
  if (moved.length)
    throw new Error(`The streets of ${old.id} changed (${moved.join(', ')}), so its buildings need a full build`);
  const graph = JSON.parse(JSON.stringify(fresh));
  for (const key of WITH_BUILDINGS) if (key in old) graph[key] = old[key];
  const keys = [...new Set([...Object.keys(old), ...Object.keys(graph)])].filter(
    (key) => !WITH_BUILDINGS.includes(key),
  );
  return { graph, added: keys.filter((key) => !(key in old)), changed: keys.filter((key) => key in old && !same(key)) };
}

function riversAgain(dir, index, ground) {
  let changed = 0;
  for (const row of index.buildings.tiles) {
    const [i, j] = row;
    const file = path.join(dir, `t_${i}_${j}.bin`);
    const bytes = new Uint8Array(fs.readFileSync(file));
    const old = decodeBuildingTile(bytes).ground;
    if (!old) continue;
    const { water = [], decks } = ground.get(i + ',' + j)?.g || {};
    const body = withGround(bytes, { ...old, water, decks });
    if (Buffer.compare(body, bytes) === 0) continue;
    fs.writeFileSync(file, body);
    row.splice(3, 2, body.length, zlib.gzipSync(body, { level: 9 }).length);
    changed++;
  }
  return changed;
}

export async function graphAgain(conf, dir, offline = false) {
  const file = path.join(dir, 'graph.json');
  const old = JSON.parse(fs.readFileSync(file, 'utf8'));
  const fresh = await cityGraph(conf, offline);
  const { graph, added, changed } = takeOver(old, fresh.graph);
  const indexFile = path.join(dir, 'index.json');
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  const rivers = riversAgain(dir, index, tileGround(cityGround(fresh.data.elements, fresh.to)));
  fs.writeFileSync(file, JSON.stringify(graph) + '\n');
  index.graph = graphFile(dir);
  fs.writeFileSync(indexFile, JSON.stringify(index) + '\n');
  return { added, changed, rivers };
}

async function writeMap(conf, target, offline) {
  const { id, seed = 7 } = conf;
  const { buildings, trees, utmZone, holder } = sourcesOf(conf);
  const apart = !!buildings?.apart;
  const { graph, region, pages, data, proj, hand, to, exam } = await cityGraph(conf, offline);
  setCityGraph(graph);
  Object.assign(MAP, { town: id, city: true, cityOnly: true, built: false, route: [] });
  const sim = buildPieceMap(seed);
  const sites = sim && activitySites(sim.edgeList);
  if (!sites?.length) throw new Error('No playable lane for ' + id + '. Increase the radius.');
  const activities = {};
  for (const { tag, e } of sites) activities[tag] ??= e.street || e.id;
  const ground = cityGround(data.elements, to);
  const keep = (p) => region.inside(p.x, p.z);
  for (const key of ['shops', 'stops', 'trees', 'lamps']) ground[key] = ground[key].filter(keep);
  if (hand)
    addAll(
      ground.trees,
      hand.trees.map(([x, z]) => ({ x, z })),
    );
  const sources = [osm];
  if (trees) {
    const file = await fetchTreeCsv(trees, cache, offline);
    ground.trees = ground.trees.concat(municipalTrees(file, to, region.inside, ground.trees, utmZone));
    sources.push(trees.credit);
    graph.attribution += ' · ' + trees.credit;
  }
  const { x0, x1, z0, z1 } = region.bounds;
  const near = (p) => p.x >= x0 - 250 && p.x <= x1 + 250 && p.z >= z0 - 250 && p.z <= z1 + 250;
  const files = buildings ? await officialFiles(conf, buildings, offline, region, proj, utmZone) : [];
  const { onSite, outdated } = hand ? siteTest(hand.town, to) : { onSite: () => false, outdated: () => false };
  const stands = (g) => g && keep(g.c) && !outdated(g.c);
  const footprints = data.elements.map((w) => osmPart(w, to)).filter(stands);
  const official = files.length ? await cityParts(files, to, near, undefined, utmZone) : [];
  const fused = combineBuildings(footprints, withKnownTowers(official.filter(stands), to, region.inside), {
    fillGaps: !apart,
  });
  const missing = apart ? gapsNearRoads(fused.missing, sim.edgeList) : null;
  if (missing)
    console.log(
      `  note     ${missing.houses} houses of OpenStreetMap are not in the official data and stay out, ` +
        `${missing.nearRoads} of them near a street`,
    );
  for (const g of fused.parts) if (onSite(g.c)) g.rec[0] = 's';
  if (files.length) {
    if (!fused.summary.officialParts) throw new Error('No LoD2 coverage in ' + id + ': check lod2Bulk in its record');
    sources.push(buildings.credit);
    graph.attribution += ' · LoD2 ' + holder;
  }
  if (!fused.parts.length) throw new Error('No usable building footprints for ' + id);
  const survey = roadSurvey(sim.edgeList);
  const original = survey(footprints);
  const fit = (apart ? stripBuildings : fitBuildings)(fused.parts, survey);
  const { parts = fused.parts, strips, blocks, unresolved, report: clearance } = fit;
  if (!apart) graph.walkBlocks = blocks;
  const groupOf = conf.cities ? groupsOf(parts) : () => 0;
  const tiles = tileParts(
    parts,
    (g) => (g.facade || 0) + groupOf(g) + (unresolved.has(g) ? ON_ROAD : 0),
    (g) => strips?.get(g),
  );
  const skyline =
    wholeCity(conf) &&
    skylineOf(
      towersOf(
        parts.map((p) => p.rec),
        graph.geo,
      ),
      landmarksIn((la, lo) => region.inside(...Object.values(to(la, lo)))),
    );
  if (skyline && !apart) graph.skyline = skyline;
  const roads = validateRoads(graph, pages, wholeCity(conf) ? { data, inside: region.inside } : {});
  const groundTiles = tileGround(ground);
  const have = new Set(tiles.map((t) => t.i + ',' + t.j));
  for (const [key, { i, j }] of groundTiles) {
    if (!have.has(key) && region.touches(i, j)) tiles.push({ i, j, list: [] });
  }
  tiles.sort((a, b) => a.i - b.i || a.j - b.j);
  const dest = path.join(target, id);
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'graph.json'), JSON.stringify(graph) + '\n');
  if (apart)
    fs.writeFileSync(
      path.join(dest, 'houses.json'),
      JSON.stringify({
        id,
        version: 1,
        source: buildings.credit,
        ...(skyline ? { skyline } : {}),
        outlines: packOutlines(parts.map((g) => g.foot)),
      }) + '\n',
    );
  const index = writeCityTiles(dest, graph, tiles, groundTiles, ground.shops, sources, {
    apart: apart && [
      ['houses', buildings.credit],
      ['ground, floors, colours and cuts', osm],
    ],
  });
  if (hand) addFrontages(dest, index, hand);
  const heights = {};
  for (const p of parts) {
    const k = p.heightSource || 'lod2';
    heights[k] = (heights[k] || 0) + 1;
  }
  const audit = {
    roads,
    ...(exam.areas ? {} : { areas: exam }),
    buildings: { ...fused.summary, ...(missing ? { missing } : {}) },
    taggedParts: {
      levels: parts.filter((g) => facadeLevels(g.facade)).length,
      wallColour: parts.filter((g) => facadeColour(g.facade) != null).length,
    },
    osmOnly: { road: original.issues.length, pavementOnly: original.pavementOnly },
    clearance,
  };
  fs.writeFileSync(path.join(dest, 'validation.json'), JSON.stringify(audit, null, 2) + '\n');
  return {
    index,
    names: [
      ...['graph.json', 'index.json'],
      ...(apart ? ['houses.json', index.shopNames.file, 'old-places.json'] : []),
      ...tiles.map((t) => 't_' + t.i + '_' + t.j + '.bin'),
    ],
    facts: {
      ...cityStats(graph),
      buildings: parts.length,
      heights,
      roadConflicts: index.buildings.onRoad,
      pavementOnly: clearance.pavementOnly,
      alignmentP95m: roads.graphToOsm.p95M,
      tiles: tiles.length,
      namedShops: ground.shops.filter((s) => s.name).length,
      activities,
    },
  };
}

export async function district(conf, target, offline = false) {
  const { id, seed = 7 } = conf;
  const dest = path.join(target, id);
  const { index, names, facts } = await writeMap(conf, target, offline);
  const houses = await writeHouseKinds(dest, conf, { offline });
  const hash = createHash('sha256');
  for (const name of names) {
    const bytes = fs.readFileSync(path.join(dest, name));
    hash.update(name + '|' + bytes.length + '|').update(bytes);
  }
  const report = {
    id,
    seed,
    sha256: hash.digest('hex'),
    ...facts,
    houses,
    validation: '/dev/generated/' + id + '/validation.json',
    matchedShops: Object.values(storefrontsOf(dest, index)).flat().length,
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
    ...(options.state ? { state: options.state } : {}),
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
