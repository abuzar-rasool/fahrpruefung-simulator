import { planTests, position, practiceBays, testCells } from './world_tests.js';
import { createHash } from 'node:crypto';
import { cityDetails } from '../js/render/city-details.js';
import { decodeCover } from '../js/core/cover.js';
import { edgeBox } from '../js/render/road-works.js';
import { portalReach } from '../js/render/road-geom.js';
import { detailCells, groundBlock } from './world_detail.js';
import { shopList, stationList, streetPull } from '../js/core/streetlife.js';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { KIND, MAP, START, buildPieceMap, setCityGraph } from '../js/core/map.js';
import { closuresOf } from '../js/core/closures.js';
import { addArea, areaFile, readFacts } from '../js/core/facts.js';
import { cornerFits, useFitTable } from '../js/core/kerbs.js';
import { useBayTable } from '../js/core/bays.js';
import { throughput } from '../js/sim/local-traffic.js';
import { blindRoads } from '../js/sim/traffic.js';
import { openRoads, waysOn } from '../js/core/open-roads.js';
import { ringsOf } from '../js/core/roundabouts.js';
import { packTrams } from '../js/core/tram-cells.js';
import { tramways } from '../js/core/tramways.js';
import { liesOnOtherRoad } from '../js/core/shared-lanes.js';
import { WORLD_SIZE, WORLD_VERSION, cellFile, testFile, worldKey, namePlate } from '../js/core/world-format.js';
import { roadProfiles } from '../js/render/road-height.js';
import { PIC_ONLY, streetProps } from '../js/render/streetprops.js';
import { SIGN_IMG } from '../js/data/signs.js';

function without(row, fields) {
  const rest = { ...row };
  for (const key of fields) delete rest[key];
  return rest;
}

function packEdge(e, k, roads, profile, ring, blind, original) {
  const { na, nb, lane, a } = e;
  const data = without(e, [
    'na',
    'nb',
    'poly',
    'core',
    'lane',
    'lanes',
    'blane',
    'shape',
    'len',
    'hw',
    'band',
    'mid',
    'bb',
    'vcap',
    'a',
    'b',
    'counterLane',
  ]);
  for (const [name, v] of Object.entries(KIND[e.kind])) if (data[name] === v) delete data[name];
  for (const name of ['drives', 'isl', 'lowered']) if (!data[name]?.length) delete data[name];
  if (!data.tl.some(Boolean)) delete data.tl;
  const throughputBySide = [throughput(e, 0), throughput(e, 1)];
  const shared = lane.map((line, i) => line && liesOnOtherRoad(MAP, e, i));
  return {
    ...data,
    path: original[6],
    reversed: a !== 'Q' + original[0] || undefined,
    profile,
    ringMember: ring || undefined,
    throughput: throughputBySide.some((q) => q !== 1) ? throughputBySide : undefined,
    blind: blind.some(Boolean) ? blind : undefined,
    onward: [nb, na].map((n, idx) => waysOn(MAP, e, idx).map((c) => n.connMap[e.id].indexOf(c))),
    shared: shared.some(Boolean) ? shared : undefined,
    loop: [roads.loop[k * 2], roads.loop[k * 2 + 1]],
    steps: [roads.steps[k * 2], roads.steps[k * 2 + 1]],
    ends: [na, nb].map(({ id, x, z, type }) => [id, x, z, type]),
  };
}

function packNode(n) {
  const { arms, conns, cr } = n;
  const data = without(n, [
    'x',
    'z',
    'type',
    'arms',
    'conns',
    'bconnMap',
    'cr',
    'armOf',
    'connMap',
    'kerbs',
    'kerbsLive',
  ]);
  const indices = new Map(conns.map((c, i) => [c.id, i]));
  return {
    ...data,
    fits: cornerFits(n).map((f) => (f.away || f.ea || f.eb || f.push ? f : null)),
    arms: arms.map((a) => [a.e.id, a.end]),
    conns: conns.map(
      ({
        node,
        ai,
        ao,
        in: from,
        out,
        poly,
        appr,
        lead,
        id,
        inIdx,
        outIdx,
        vmax,
        rmin,
        turn,
        turnsBack,
        sigTurn,
        bike,
        far,
        ...c
      }) => [arms.indexOf(ai), arms.indexOf(ao), bike ? 1 : far || 0, appr ? -1 : lead ? ai.leads.indexOf(lead) : 0, c],
    ),
    conflicts: Object.entries(cr).map(([key, v]) => [...key.split('|').map((id) => indices.get(id)), v]),
  };
}

export const CELL_FIELDS = {
  nodes: 'junctions and endpoints',
  edges: 'streets and lanes',
  names: 'street names',
  zones: 'street rules',
  noThrough: 'street rules',
  bans: 'closed turns',
  conds: 'conditional speed limits',
  duals: 'carriageway widths',
  medians: 'median widths',
  lanes: 'lane layout',
  placements: 'lanes left of the mapped motorway line',
  lefts: 'turn pockets',
  bikes: 'cycle lanes',
  advisory: 'dashed cycle lanes',
  markings: 'road markings',
  surfaces: 'street surface',
  lit: 'street with or without lamps',
  bumps: 'bumps along each street',
  turns: 'permitted turns',
  ways: 'heights and motorway names',
  msigns: 'placed signs and source',
  streetPoints: 'stops and crossings',
  signalCrossings: 'crossed junction arms',
  places: 'local places',
  tram: 'tracks with crossings, stops and speed',
  tramPoints: 'stops and crosses of the trams',
  walkBlocks: 'pavements',
};

export function metadata(graph) {
  const town = without(graph, Object.keys(CELL_FIELDS));
  if (graph.markings) town.markings = true;
  if (graph.msigns?.attribution) town.signSource = graph.msigns.attribution;
  return town;
}

const TEST_COUNT = 10;
const NOT_ON_THE_MAP = 8 | 32 | 128;

function boxOf(rings) {
  const [xs, zs] = [0, 1].map((side) => rings.flat().filter((_, i) => i % 2 === side));
  const [least, most] = [
    (list) => list.reduce((a, b) => Math.min(a, b)),
    (list) => list.reduce((a, b) => Math.max(a, b)),
  ];
  return [least(xs), most(xs), least(zs), most(zs)];
}

export function streetMap(graph) {
  const { id, geo, names, nodes, edges, areas, landmarks, water, green, starts = [] } = graph;
  const cities = graph.cities || (graph.outline ? [{ id: starts[0]?.city || id, outline: graph.outline }] : []);
  const round = (list) => list.map(Math.round);
  return {
    id,
    geo,
    names,
    nodes: nodes.map(([x, z]) => round([x, z])),
    edges: edges
      .filter((edge) => edge && !(edge[3] & NOT_ON_THE_MAP))
      .map(([a, b, kind, flags, , name, shape]) => [a, b, kind, flags, 0, name, round(shape)]),
    areas,
    landmarks,
    water,
    green,
    boxes: Object.fromEntries(cities.map((city) => [city.id, boxOf(city.outline)])),
  };
}
const HOUSES = 'houses.json';

export function bakeWorld(
  graph,
  {
    seed = 1,
    testCount = TEST_COUNT,
    facts = null,
    fits = null,
    bays = null,
    cover = null,
    index = null,
    fronts = null,
    shopNames = null,
    houses = false,
    stage = null,
    heights = roadProfiles,
  } = {},
) {
  if (!Number.isSafeInteger(testCount) || testCount < 1) throw new Error('Need at least one test per centre');
  setCityGraph({ ...graph, worldBake: true }, facts);
  useFitTable(fits);
  useBayTable({ id: graph.id, rows: bays?.rows || [] });
  Object.assign(MAP, {
    world: null,
    town: graph.id,
    city: true,
    cityOnly: true,
    styleChoice: graph.style,
    built: false,
    seed,
  });
  const M = buildPieceMap(seed, stage);
  if (!M?.built || !M.kerbPlan || !M.edgeList.length) throw new Error('Cannot build ' + graph.id);
  stage?.('map and kerbs');
  const tests = planTests(M, graph, testCount, stage);
  practiceBays(M, tests, [START, ...Object.values(M.info.centres)]);
  const closures = closuresOf(M, tests);
  stage?.('closures');
  const roads = openRoads(M);
  const rings = ringsOf(M);
  stage?.('components and roundabouts');
  const blind = blindRoads(M.edgeList);
  stage?.('blind roads');
  const profiles = heights(M);
  stage?.('height profiles');
  const props = streetProps(M, { has: (t) => !PIC_ONLY.test(t) || t in SIGN_IMG, lampProps: true });
  props.poles = props.poles.map((p) => (p.shared ? without(p, ['shared']) : p));
  stage?.('signs and lamps');
  const cells = new Map();
  function cell(key) {
    if (!cells.has(key))
      cells.set(key, {
        key,
        nodes: new Set(),
        edges: new Set(),
        signs: [],
        poles: [],
        lights: [],
        hazards: [],
        stops: [],
        closures: [],
        tram: new Set(),
        crosses: [],
      });
    return cells.get(key);
  }
  const at = (p) => cell(worldKey(p.x, p.z));
  const { places } = cityDetails(graph);
  for (const p of places) (at(p).places ??= []).push(p);
  const eachBox = ([x0, x1, z0, z1], add) => {
    for (let i = Math.floor(x0 / WORLD_SIZE); i <= Math.floor(x1 / WORLD_SIZE); i++)
      for (let j = Math.floor(z0 / WORLD_SIZE); j <= Math.floor(z1 / WORLD_SIZE); j++) add(cell(i + ',' + j));
  };
  for (const e of M.edgeList)
    eachBox(e.bb, (c) => {
      c.nodes.add(e.na);
      c.nodes.add(e.nb);
    });
  for (const test of tests) test.exam = testCells(M, test, eachBox);
  const reach = portalReach(M);
  for (const e of M.edgeList) {
    if (e.rail == null && e.na.type !== 'portal' && e.nb.type !== 'portal') continue;
    const [x0, z0, x1, z1] = edgeBox(e, reach);
    eachBox([x0, x1, z0, z1], (c) => {
      c.nodes.add(e.na);
      c.nodes.add(e.nb);
    });
  }
  for (const q of closures.list) at(M.nodes[q.node]).closures.push(q);
  const posts = new Map();
  props.poles.forEach((p, i) => {
    const place = p.x + '|' + p.z;
    if (p.kind === 'sign' && !posts.has(place)) posts.set(place, [i, p]);
    else if (p.kind === 'lamp') at(p).poles.push([i, p.x, p.z, p.y, p.lamp, p.edge]);
    else at(p).poles.push([i, p]);
  });
  props.signs.forEach((q, i) => {
    const local = at(q);
    const row = [i, q.type, q.x, q.z, q.h, q.w, q.hh, q.height, q.baseY];
    if (q.pole) {
      const place = q.x + Math.cos(q.h) * 0.05 + '|' + (q.z + Math.sin(q.h) * 0.05);
      const [k, post] = posts.get(place) || [];
      if (post && at(post) === local && post.y === q.baseY && post.h === q.height && post.type === q.type) {
        posts.delete(place);
        row.push(k, without(post, ['x', 'z', 'y', 'h', 'type', 'kind']));
      } else row.push(-1);
    }
    local.signs.push(row);
  });
  for (const [k, p] of posts.values()) at(p).poles.push([k, p]);
  for (const { n, left, heads } of props.lights)
    at(n).lights.push({ n: n.id, left, heads: heads.map((q) => ({ ...q, e: q.e.id })) });
  for (const kind of ['hazards', 'stops']) facts?.[kind].forEach((q, i) => at(q)[kind].push([i, q]));
  const trams = packTrams(M, tramways(M, facts));
  stage?.('trams');
  for (const line of trams.lines)
    for (let i = 0; i + 3 < line.track.length; i += 2) {
      const [x0, z0, x1, z1] = line.track.slice(i, i + 4);
      eachBox([Math.min(x0, x1), Math.max(x0, x1), Math.min(z0, z1), Math.max(z0, z1)], (c) => c.tram.add(line));
    }
  trams.crosses.forEach((q, i) => at(q).crosses.push([i, q]));
  stage?.('assign streets and props to cells');
  const details = detailCells(M, props, cover, cell, fronts?.fronts);
  stage?.('building and ground details');
  const shops = shopList(shopNames?.shops ?? index?.storefronts);
  const delivery = streetPull(M, shops);
  const walk = streetPull(M, [...shops, ...stationList(graph.places)]);
  stage?.('street activity');
  const headCount = new Map();
  let heads = 0;
  for (const { n, heads: list } of props.lights) {
    const [i, j] = worldKey(n.x, n.z).split(',').map(Number);
    for (let x = i - 1; x <= i + 1; x++)
      for (let z = j - 1; z <= j + 1; z++) {
        const key = x + ',' + z;
        const count = (headCount.get(key) || 0) + list.length;
        heads = Math.max(heads, count);
        headCount.set(key, count);
      }
  }
  const info = { ...M.info };
  delete info.worldBake;
  delete info.routeMs;
  const centres = Object.fromEntries(
    Object.entries(info.centres).map(([id, start]) => [id, { start, centre: position(M, start) }]),
  );
  delete info.centres;
  const counts = {};
  for (const test of tests) counts[test.id] = test.number;
  const world = {
    version: WORLD_VERSION,
    revision: undefined,
    size: WORLD_SIZE,
    graph: metadata(graph),
    ...(fronts ? { fronts: { ...index.fronts, version: fronts.version, attribution: fronts.attribution } } : {}),
    heads,
    detail: [...details.keys()],
    kinds: [...new Set(props.signs.map((q) => q.type).filter((t) => !namePlate(t)))],
    cover: cover && { cell: cover.cell, x0: cover.x0, z0: cover.z0, w: cover.w, h: cover.h },
    ...(houses ? { houses } : {}),
    seed,
    info,
    start: { ...START },
    centre: position(M, START),
    centres,
    tests: counts,
    testCount,
    keys: [...cells.keys()].sort(),
    sources: facts?.sources,
    trams: trams.lines.length > 0 || undefined,
  };
  const indices = new Map(M.edgeList.map((e, k) => [e, k]));
  stage?.('manifest');
  function* records(key) {
    const { nodes, edges, tram, ...local } = cells.get(key);
    if (cover) local.cover = groundBlock(cover, key, details.get(key)?.trees);
    const blocks = [];
    for (const kind of ['signs', 'poles', 'lights', 'hazards', 'stops', 'supports', 'cuts']) {
      const rows = local[kind];
      if (!rows || rows.length <= 32) continue;
      local[kind] = [];
      for (let i = 0; i < rows.length; i += 32) blocks.push({ kind, items: rows.slice(i, i + 32) });
    }
    yield { version: WORLD_VERSION, revision: world.revision, ...local, tram: [] };
    yield* blocks;
    for (const line of tram) yield { kind: 'tram', items: [line] };
    for (const n of nodes) for (const { e } of n.arms) edges.add(e);
    for (const e of edges)
      yield {
        ...packEdge(e, indices.get(e), roads, profiles.get(e), rings.has(e), blind.get(e), graph.edges[+e.id.slice(1)]),
        count: facts?.traffic?.get(e.id),
        reachA: reach.get(e.id + ':a'),
        reachB: reach.get(e.id + ':b'),
        walk: walk.get(e),
        delivery: delivery.get(e),
      };
    for (const n of nodes) yield packNode(n);
    yield { end: key };
  }
  const hash = createHash('sha256');
  const overview = streetMap(graph);
  for (const item of [world, tests, overview]) hash.update(encode(item));
  for (const key of world.keys) for (const item of records(key)) hash.update(encode(item) + '\n');
  world.revision = hash.digest('hex').slice(0, 24);
  for (const test of tests) Object.assign(test, { version: WORLD_VERSION, revision: world.revision });
  stage?.('revision');
  return { world, records, props, details, tests, overview };
}

function encode(item) {
  return JSON.stringify(item, (_, v) => (Object.is(v, -0) ? '\u0000-0' : v)).replaceAll('"\\u0000-0"', '-0');
}

export function cellText(records, key) {
  return Array.from(records(key), encode).join('\n');
}

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));

export function bakePack(path, seed = 1, stage = null, testCount = TEST_COUNT) {
  const graph = json(path);
  stage?.('read graph');
  const base = dirname(path);
  const optional = (name) => (existsSync(join(base, name)) ? json(join(base, name)) : null);
  const raw = optional('facts.json');
  const facts = raw && readFacts(raw, graph);
  if (facts?.problem) throw new Error(facts.problem);
  for (const area of facts?.areas?.left || [])
    if (!addArea(facts, json(join(base, areaFile(area))))) throw new Error(areaFile(area));
  const index = optional('index.json');
  const fronts = index?.fronts ? json(join(base, index.fronts.file)) : null;
  if (index?.fronts && !fronts?.fronts) throw new Error('Missing house fronts');
  const shopNames = index?.shopNames ? json(join(base, index.shopNames.file)) : null;
  const houses = existsSync(join(base, HOUSES));
  const coverPath = join(base, index?.cover?.file || 'cover.bin');
  stage?.('read facts, index and fronts');
  const cover = existsSync(coverPath) ? decodeCover(readFileSync(coverPath)) : null;
  const fits = optional('fits.json');
  const bays = optional('bays.json');
  stage?.('read cover, kerb fits and ' + (bays ? 'parking bays' : 'no parking bays'));
  return bakeWorld(graph, { seed, facts, fits, bays, cover, index, fronts, shopNames, houses, stage, testCount });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [path, out, seed = '1', testCount = TEST_COUNT] = process.argv.slice(2);
  if (!out || !Number.isSafeInteger(+seed) || resolve(out) === resolve(dirname(path)))
    throw new Error('node tools/split_world.js graph.json output-directory [seed] [tests per centre]');
  const began = performance.now();
  let last = began;
  const mib = (bytes) => Math.round(bytes / 1048576);
  function stage(name) {
    const now = performance.now();
    const { heapUsed, rss } = process.memoryUsage();
    console.log(
      name,
      Math.round(now - last),
      'ms, total',
      Math.round(now - began),
      'ms, heap',
      mib(heapUsed),
      'MiB, RSS',
      mib(rss),
      'MiB, peak',
      mib(process.resourceUsage().maxRSS * 1024),
      'MiB',
    );
    last = now;
  }
  const { world, records, tests, overview } = bakePack(path, +seed, stage, +testCount);
  mkdirSync(out, { recursive: true });
  let written = 0;
  for (const key of world.keys) {
    writeFileSync(join(out, cellFile(key)), cellText(records, key));
    if (++written % 100 === 0 || written === world.keys.length)
      stage('wrote ' + written + '/' + world.keys.length + ' cells');
  }
  for (const test of tests) writeFileSync(join(out, testFile(test.id, test.number)), encode(test));
  writeFileSync(join(out, 'map.json'), encode(overview));
  stage('write tests and map');
  if (world.houses) copyFileSync(join(dirname(path), HOUSES), join(out, HOUSES));
  writeFileSync(join(out, 'world.json'), JSON.stringify(world));
  stage('write manifest');
  console.log(world.graph.id, world.keys.length, 'cells', tests.length, 'tests');
  for (const [id, found] of Object.entries(world.tests))
    if (found < +testCount) {
      console.error(`PROBLEM ${id} has only ${found} of ${testCount} mock tests`);
      process.exitCode = 1;
    }
}
