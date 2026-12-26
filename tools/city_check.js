import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { decodeCover } from '../js/core/cover.js';
import { openFacts } from './facts_files.js';
import { MAP, START, buildMap, buildPieceMap, setCityGraph, sigState, yieldsTo } from '../js/core/map.js';
import { CW } from '../js/core/carriageway.js';
import { ROOM_BESIDE } from '../js/core/forks.js';
import { autobahnSeconds, planSeconds } from '../js/core/exam-route.js';
import { levelAt } from '../js/core/levels.js';
import { VERGE, barrierAt, motorwaysOf, oncoming } from '../js/core/motorway.js';
import { DT } from '../js/core/state.js';
import { startFrom } from '../js/core/starts.js';
import { ON_ROAD, decodeBuildingTile } from '../js/core/tiles.js';
import { mulberry32, setRng } from '../js/core/util.js';
import { WINDOW } from '../js/core/world-window.js';
import { CITIES, CITY_BY_ID } from '../js/data/cities.js';
import { PLACES } from '../js/data/places.js';
import { JUNCTIONS } from '../js/data/hotspots.js';
import { namePlate } from '../js/core/world-format.js';
import { SIGN_ATLAS_MAX, signAtlas } from '../js/render/sign-atlas.js';
import { NAME_BACK } from '../js/render/sign-tiles.js';
import { SIGN_IMG } from '../js/data/signs.js';
import { PIC_ONLY, streetProps } from '../js/render/streetprops.js';
import { AP } from '../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../js/sim/drive.js';
import { EX } from '../js/sim/examiner.js';
import { P } from '../js/sim/player.js';
import { junctionSpots } from '../js/sim/spots.js';
import { TR } from '../js/sim/traffic.js';
import { cityLook, describeLook } from './city_look.js';
import { STATES, cityRecord, packDir, sourcesOf } from './city_sources.js';
import { checkApart } from './check_apart.js';
import { compareHand, frontsWithoutWall, handLayers } from './kept_data.js';
import { closeOncoming, meetingsInJunctions, waysToGiveWay } from './lane_room.js';
import { streetIndex } from './street_index.js';

export const DRIVE_SEEDS = [1, 2, 3];
const LIMITS = [5, 7, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130];
const CYCLE = 120;
const STANDSTILL = 150;
const CELL = 24;
const MEDIANS = 3;
const PICTURE = 110000;
const MOTORWAY = { step: 5, rail: 0.1 };
const TOUCH = 0.2;
const SHARE = {
  streets: 0.01,
  crossing: 0.15,
  bus: 0.25,
  trees: 0.05,
  walls: 0.001,
  lights: 0.05,
  ages: 0.5,
  veryShort: 0.015,
  short: 0.08,
  touch: 0.003,
  meetings: 0.015,
};

const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const some = (list, n = 5) => list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '');
const place = (n) => `${n.id} (${[...new Set(n.arms.map((a) => a.e.street))].filter(Boolean).slice(0, 2).join(' / ')})`;

export function findings() {
  const problems = [];
  const notes = [];
  const faults = [];
  const looks = [];
  return {
    problems,
    notes,
    faults,
    looks,
    bad: (what, todo) => {
      faults.push({ what, todo });
      problems.push(`${what}. ${todo}`);
    },
    note: (what) => notes.push(what),
    look: (what, todo) => looks.push({ what, todo }),
    share(count, of, limit, what, todo) {
      if (!count) return;
      const text = `${count} of ${of} ${what}`;
      if (count > Math.max(1, of * limit)) this.bad(text, todo);
      else this.note(text);
    },
  };
}

export const NAMED_REACH = { lights: 20, exits: 5, places: 120 };

export const viewsOf = (pack) =>
  pack.graph.starts?.map(({ id }) => ({ ...pack, graph: startFrom(pack.graph, id) })) || [pack];
const fromStart = ({ from }) => (from ? ` from ${from}` : '');

export function layOut(pack, seed = 7, cityOnly = true) {
  setCityGraph(pack.graph, pack.facts);
  setRng(mulberry32(seed * 7919));
  Object.assign(MAP, { town: pack.graph.id, city: true, cityOnly, seed, built: false, route: [] });
  if (cityOnly) buildPieceMap(seed);
  else buildMap();
  return MAP;
}

function walk(links, from) {
  const seen = new Set(from);
  const queue = [...from];
  while (queue.length)
    for (const next of links.get(queue.pop()) || [])
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
  return seen;
}

export function checkStreets(M, out) {
  const lanes = M.edgeList.flatMap((e) =>
    [0, 1].filter((i) => e.lane?.[i]).map((i) => ({ e, i, key: e.id + '|' + i })),
  );
  const end = ({ e, i }) => (i === 0 ? e.nb : e.na);
  const start = ({ e, i }) => (i === 0 ? e.na : e.nb);
  const next = new Map();
  const back = new Map();
  for (const lane of lanes) {
    const conns = (end(lane).connMap?.[lane.e.id] || []).filter((c) => !c.bike && !c.closed);
    const keys = conns.map((c) => c.out.id + '|' + c.outIdx);
    next.set(lane.key, keys);
    for (const key of keys) back.set(key, [...(back.get(key) || []), lane.key]);
  }
  const home = START.edge + '|0';
  const enter = lanes.filter((l) => start(l).type === 'portal').map((l) => l.key);
  const leave = lanes.filter((l) => ['portal', 'deadend'].includes(end(l).type)).map((l) => l.key);
  const traps = lanes.filter((l) => back.has(l.key) && !leave.includes(l.key) && !next.get(l.key).length);
  if (traps.length)
    out.bad(
      `${traps.length} streets lead cars into a dead end: ${some(traps.map(({ e }) => `${e.street || 'no name'} (${e.id})`))}`,
      'Check the turn bans of the junction and closeTraps in js/core/closures.js',
    );
  const there = walk(next, [home, ...enter]);
  const away = walk(back, [home, ...leave]);
  const usable = new Set(lanes.filter((l) => there.has(l.key) && away.has(l.key)).map((l) => l.e));
  const open = (e) => !e.dead && !e.private && !e.cut && e.noThrough == null;
  const byKey = new Map(lanes.map((l) => [l.key, l]));
  const single = (e) => !e.lane[0] || !e.lane[1];
  const leadsOut = (e) => {
    const own = lanes.filter((l) => l.e === e);
    if (own.length !== 1 || there.has(own[0].key) || !away.has(own[0].key)) return false;
    const before = [...walk(back, [own[0].key])].map((key) => byKey.get(key));
    return (
      before.some((l) => l.e.dead && start(l).type === 'deadend') &&
      before.every((l) => l.e.dead || usable.has(l.e) || (single(l.e) && away.has(l.key)))
    );
  };
  const lost = M.edgeList.filter((e) => open(e) && !usable.has(e) && !leadsOut(e));
  out.share(
    lost.length,
    M.edgeList.length,
    SHARE.streets,
    `streets cannot be reached or left: ${some(lost.map((e) => `${e.street || 'no name'} (${e.id})`))}`,
    'Look at one-way tags, turn bans and the cut at the edge of the area in tools/build_city.js, or choose another radius',
  );
  if (usable.size < 0.8 * M.edgeList.length)
    out.bad(
      `Only ${usable.size} of ${M.edgeList.length} streets are connected to the start`,
      'Move "start" or "lat" and "lon" of the record to the main network',
    );
}

const green = (n, conn, t) => sigState(n, conn.in.id, t, conn.turn) === 'g';
const cycle = Array.from({ length: CYCLE }, (_, t) => t);

export function checkJunctions(M, out) {
  const red = [];
  const clash = [];
  const priority = [];
  const lights = M.nodeList.filter((n) => n.type === 'light');
  for (const n of lights) {
    const conns = n.conns.filter((c) => !c.bike && !c.closed);
    if (conns.some((c) => !cycle.some((t) => green(n, c, t)))) red.push(place(n));
    const ahead = conns.filter((c) => c.turn === 'straight');
    const both = (a, b) => cycle.some((t) => green(n, a, t) && green(n, b, t));
    const across = (a, b) => Math.abs(a.ai.d.x * b.ai.d.z - a.ai.d.z * b.ai.d.x) > 0.7;
    const unsafe = (a, b) =>
      a.in !== b.in && across(a, b) && n.cr[a.id + '|' + b.id] && !yieldsTo(a, b) && !yieldsTo(b, a) && both(a, b);
    if (ahead.some((a, i) => ahead.slice(i + 1).some((b) => unsafe(a, b)))) clash.push(place(n));
  }
  for (const n of M.nodeList) {
    if (n.type === 'prio' && (!n.prio.length || (n.arms.length > 2 && n.prio.length >= n.arms.length)))
      priority.push(place(n));
    if ((n.stop || []).some((id) => n.prio?.includes(id))) priority.push(place(n));
  }
  if (red.length)
    out.bad(
      `Lights that never turn green for an allowed way: ${some(red)}`,
      'Check the light groups in js/core/map.js',
    );
  out.share(
    clash.length,
    lights.length,
    SHARE.lights,
    `lights show green to two crossing streets at once, for example ${some(clash, 3)}`,
    'Check pairLights in js/core/map.js',
  );
  if (priority.length)
    out.bad(
      `Junctions with contradicting signs: ${some(priority)}`,
      'Check the priority_road, stop and give_way tags in OpenStreetMap and packSigns in tools/build_city.js',
    );
}

function crosses(a, b) {
  const side = (p, q, r) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
  for (let u = 1; u < a.length; u++)
    for (let v = 1; v < b.length; v++) {
      const [p, q, r, s] = [a[u - 1], a[u], b[v - 1], b[v]];
      if (side(p, q, r) !== side(p, q, s) && side(r, s, p) !== side(r, s, q)) return true;
    }
  return false;
}

export function checkMotorways(M, out) {
  const roads = motorwaysOf(M.edgeList);
  const found = { overlap: [], barrier: [], hole: [] };
  for (const e of roads) {
    const beside = oncoming(e, roads);
    for (let s = 0; s <= e.len; s += MOTORWAY.step) {
      const other = beside(s);
      if (!other || levelAt(e, s) !== levelAt(other.o, other.s)) continue;
      const { x, z } = e.poly.at(s);
      const own = barrierAt(e, s);
      const theirs = barrierAt(other.o, other.s);
      const at = `${Math.round(x)}, ${Math.round(z)}`;
      if (other.gap < 0) found.overlap.push(at);
      else if (own.stands && Math.min(own.room, other.gap - own.room) < MOTORWAY.rail) found.barrier.push(at);
      else if (other.gap < 2 * VERGE && !own.ended && !theirs.ended && !own.stands && !theirs.stands)
        found.hole.push(at);
    }
  }
  const todo = 'Look at the tag placement of these ways and at spreadPairs in tools/city_pairs.js';
  if (found.overlap.length)
    out.bad(`The two sides of the Autobahn lie over each other at ${some(found.overlap, 3)}`, todo);
  if (found.barrier.length) out.bad(`The central barrier stands in a lane at ${some(found.barrier, 3)}`, todo);
  if (found.hole.length)
    out.bad(`The central barrier has a hole at ${some(found.hole, 3)}`, 'Look at placeBarriers in js/core/motorway.js');
}

export function checkConflicts(M, out) {
  const missing = [];
  for (const n of M.nodeList) {
    const conns = n.conns || [];
    const unknown = (a, b) => !n.cr[a.id + '|' + b.id] || !n.cr[b.id + '|' + a.id];
    const apart = (a, b) => a.in !== b.in && a.in !== b.out && b.in !== a.out;
    if (
      conns.some((a, i) => conns.slice(i + 1).some((b) => apart(a, b) && unknown(a, b) && crosses(a.poly.p, b.poly.p)))
    )
      missing.push(place(n));
  }
  if (missing.length)
    out.bad(
      `Crossing ways without a conflict, so traffic drives through each other: ${some(missing)}`,
      'Check the conflict table (cr) in js/core/map.js',
    );
}

export function checkOneLine(graph, out) {
  const { edges, near } = streetIndex(graph);
  const against = (e, s) => {
    const p = e.poly.at(s);
    return near(p.x, p.z, 0.6, (o) => o.oneway && o !== e).some(({ edge, s: at }) => {
      const q = edge.poly.at(at);
      return p.dx * q.dx + p.dz * q.dz < -0.9;
    });
  };
  const blocked = edges.filter((e) => e.oneway && [0.1, 0.3, 0.5, 0.7, 0.9].every((f) => against(e, e.poly.len * f)));
  if (blocked.length)
    out.note(
      `${blocked.length} one-way pieces lie on the line of the opposite direction, so cars can meet head-on: ` +
        `${some(blocked.map((e) => `q${e.i} ${e.name}`.trim()))}. The next build joins them into one street`,
    );
}

export function checkShortWays(M, out) {
  const ways = waysToGiveWay(M);
  const names = (list) =>
    some(list.map(({ e, metres }) => `${e.street || 'no name'} (${e.id}, ${metres.toFixed(1)} m)`));
  for (const [least, limit] of [
    [3, SHARE.veryShort],
    [6, SHARE.short],
  ]) {
    const short = ways.filter(({ metres }) => metres < least - 0.01);
    out.share(
      short.length,
      ways.length,
      limit,
      `ways to a give-way line are shorter than ${least} m: ${names(short)}`,
      'Join the two junctions in OpenStreetMap, or check fitShortTrims in js/core/map.js',
    );
  }
}

export function checkOncoming(M, out) {
  const close = closeOncoming(M);
  const names = (list) =>
    some(
      list.map(({ a, b, room }) => `${a.street || b.street || 'no name'} (${a.id} and ${b.id}, ${room.toFixed(2)} m)`),
    );
  const touch = close.filter(({ room }) => room < -TOUCH);
  out.share(
    touch.length,
    M.edgeList.length,
    SHARE.touch,
    `streets where oncoming cars can touch: ${names(touch)}`,
    'Look at the lines of both streets in OpenStreetMap, or check roomAtForks in js/core/forks.js',
  );
  const narrow = close.length - touch.length;
  if (narrow) out.note(`${narrow} more places leave less than ${ROOM_BESIDE} m between oncoming cars`);
}

export function checkMeetings(M, out) {
  const { count, noRoom } = meetingsInJunctions(M);
  out.share(
    noRoom.length,
    count,
    SHARE.meetings,
    `meetings in a junction have no room for two oncoming cars, and no place to wait: ${some([...new Set(noRoom.map(place))])}`,
    'Look at the lines of these streets in OpenStreetMap, or check js/sim/side-room.js',
  );
}

export function checkLimits(M, out) {
  const wrong = M.edgeList.filter(
    (e) => !LIMITS.includes(e.limit) || (['zone', 'town', 'main'].includes(e.kind) && !e.vb && e.limit > 100),
  );
  if (wrong.length)
    out.bad(
      `Implausible speed limits: ${some(wrong.map((e) => `${e.street || e.id} ${e.limit}`))}`,
      'Correct maxspeed in OpenStreetMap or limitOf in tools/build_city.js',
    );
  const town = M.edgeList.filter((e) => e.kind === 'zone' || e.kind === 'town');
  if (town.length && town.every((e) => e.limit > 30))
    out.note('no street has a limit of 30 or less: a test needs a 30 zone');
}

function nearestRoad(M) {
  const cells = new Map();
  for (const e of M.edgeList)
    for (let s = 0; ; s += CELL / 2) {
      const p = e.poly.at(Math.min(s, e.len));
      const key = Math.floor(p.x / CELL) + ',' + Math.floor(p.z / CELL);
      cells.set(key, (cells.get(key) || new Set()).add(e));
      if (s >= e.len) break;
    }
  return (x, z, keep = () => true) => {
    let best = { gap: Infinity };
    const near = new Set();
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const e of cells.get(Math.floor(x / CELL) + i + ',' + (Math.floor(z / CELL) + j)) || []) near.add(e);
    for (const e of near) {
      const gap = keep(e) ? e.poly.project(x, z).dist - e.hw : Infinity;
      if (gap < best.gap) best = { gap, e };
    }
    return best;
  };
}

function footSamples([, [cx, cz], walls]) {
  const points = [];
  for (const wall of walls)
    for (let k = 0; k + 2 < wall.length; k += 3) {
      const m = (k + 3) % wall.length;
      if (wall[k + 1] > 5 || wall[m + 1] > 5) continue;
      const [ax, az, bx, bz] = [wall[k], wall[k + 2], wall[m], wall[m + 2]].map((v) => v / 10);
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let q = 0; q <= n; q++) points.push([cx + ax + ((bx - ax) * q) / n, cz + az + ((bz - az) * q) / n]);
    }
  return points;
}

export function describeLimits(M) {
  const km = (wanted) => M.edgeList.reduce((sum, e) => sum + (wanted(e) ? e.len / 1000 : 0), 0);
  const known = km((e) => e.outside != null);
  if (!known) return 'town limits: not in the data of this city';
  const outside = km((e) => e.outside);
  const maybe = km((e) => e.maybeOutside);
  return (
    `town limits: ${outside.toFixed(1)} of ${known.toFixed(1)} km outside town; ` +
    `${maybe.toFixed(1)} km more may lie outside and count as town`
  );
}

export function checkSurroundings(M, pack, out) {
  const road = nearestRoad(M);
  for (const [kind, gap, name] of [
    ['crossing', 1, 'zebras and crossings'],
    ['bus', 12, 'bus stops'],
  ]) {
    const list = (pack.graph.streetPoints || []).filter((p) => p[0] === kind);
    const off = list.filter((p) => road(p[1], p[2]).gap > gap);
    out.share(
      off.length,
      list.length,
      SHARE[kind],
      `${name} are away from every road`,
      'The map and the points do not fit together: build the map again',
    );
  }
  const ground = (e) => e.kind !== 'motorway' && !(e.levels || []).some((l) => l[2]);
  let trees = 0;
  let parts = 0;
  let treesOn = 0;
  let known = 0;
  const avenues = new Set();
  const wallsOn = [];
  for (const [i, j] of pack.index.buildings.tiles) {
    const bytes = new Uint8Array(fs.readFileSync(path.join(pack.dir, `t_${i}_${j}.bin`)));
    const tile = decodeBuildingTile(bytes);
    const stored = tile.whole ? decodeBuildingTile(bytes, { looks: false }) : tile;
    known += stored.parts.filter((part) => part[4]).length;
    const list = tile.ground?.trees || [];
    for (let k = 0; k + 1 < list.length; k += 2) {
      trees++;
      const { gap, e } = road(list[k], list[k + 1], ground);
      if (gap > -0.5) continue;
      treesOn++;
      avenues.add(e.street || e.id);
    }
    tile.parts.forEach((part, k) => {
      parts++;
      if (tile.flags[k] & ON_ROAD) return;
      const hits = footSamples(part).filter(([x, z]) => road(x, z, ground).gap < -0.5).length;
      if (hits > 2) wallsOn.push(part[1].slice(0, 2).map(Math.round).join('/'));
    });
  }
  const { kinds } = pack.index.buildings;
  const written = kinds && kinds.aged + kinds.church + (kinds.palace || 0);
  if (kinds && known !== written)
    out.bad(
      `The tiles hold ${known} building ages, but index.json says ${written}`,
      `Run node tools/build_house_kinds.js ${pack.graph.id}`,
    );
  out.share(
    treesOn,
    trees,
    avenues.size > MEDIANS ? SHARE.trees : 1,
    `trees stand on a carriageway, on ${some([...avenues], 3)} (the game leaves them out)`,
    'The tree positions are shifted: check utmZone in tools/city_sources.js',
  );
  out.share(
    wallsOn.length,
    parts,
    SHARE.walls,
    `buildings stand on a carriageway, for example at ${some(wallsOn, 3)}`,
    'The buildings are shifted or not fitted: check utmZone in tools/city_sources.js and fitBuildings in tools/district_geometry.js',
  );
}

export function signNames(M, square = 0) {
  const { signs } = streetProps(M, { has: (t) => !PIC_ONLY.test(t) || t in SIGN_IMG });
  if (!square) return [...new Set(signs.map((q) => q.type))];
  const views = new Map();
  for (const { x, z, type } of signs)
    for (const i of [-1, 0, 1])
      for (const j of [-1, 0, 1]) {
        const key = Math.floor(x / square) + i + ',' + (Math.floor(z / square) + j);
        (views.get(key) || views.set(key, new Set()).get(key)).add(type);
      }
  return [...views.values()].reduce((most, names) => (names.size > most.length ? [...names] : most), []);
}

export function describeSurfaces(M) {
  const km = new Map();
  const bumps = new Map();
  for (const e of M.edgeList) {
    const name = e.surface || 'asphalt or no data';
    km.set(name, (km.get(name) || 0) + e.len / 1000);
    for (const { kind } of e.bumps || []) bumps.set(kind, (bumps.get(kind) || 0) + 1);
  }
  const list = (counts, text) => [...counts].sort((a, b) => b[1] - a[1]).map(text);
  const total = [...bumps.values()].reduce((a, b) => a + b, 0);
  const kinds = list(bumps, ([kind, n]) => `${n} ${kind}`).join(', ');
  return (
    `road surface: ${list(km, ([name, n]) => `${name} ${n.toFixed(1)} km`).join(', ')}; ` +
    `${total} speed bumps and raised crossings${total ? ` (${kinds})` : ''}`
  );
}

export function checkSigns(names, out) {
  const faces = names.filter((type) => !namePlate(type));
  const { width, height } = signAtlas([...faces, NAME_BACK]);
  const count = `${names.length} different signs, ${names.length - faces.length} of them street names`;
  const size = `${count}. The other signs need a picture of ${width} x ${height}`;
  if (Math.max(width, height) > SIGN_ATLAS_MAX)
    out.bad(
      `${size}, and graphics cards allow ${SIGN_ATLAS_MAX}: the game would stay black`,
      'Look for signs that are made for one place only, and load them in parts like the street names',
    );
  else out.note(size);
}

const OUTSIDE = /^(land|motorway|ramp)$/;
const LITTLE_OUTSIDE = 0.1;

function startNames({ name, starts = [], startSource }) {
  const centres = starts.filter(({ test }) => test).map((start) => start.name);
  return `${centres.join(' and ') || `the start in ${name}`}${startSource ? ` (${startSource})` : ''}`;
}

export function outsideShare(M, start = M.edges[START.edge], autobahn = autobahnSeconds(CW)) {
  const secs = (route) => planSeconds(M, start, start.len, route, autobahn);
  let before = secs([]);
  let outside = OUTSIDE.test(start.kind) ? before : 0;
  for (const [i, step] of M.route.entries()) {
    const now = secs(M.route.slice(0, i + 1));
    if (step.ab || OUTSIDE.test(M.edges[step.out]?.kind)) outside += now - before;
    before = now;
  }
  return outside / before;
}

export function checkExam(pack, out) {
  const { id, areas } = pack.graph;
  if (CITY_BY_ID[id]?.mockTest === false) {
    out.note('no mock test: the city is registered with mockTest: false');
    return;
  }
  const shares = [];
  for (const seed of DRIVE_SEEDS) {
    const M = layOut(pack, seed, !areas);
    if ((areas && !M.info.plan) || !M.route.length) {
      out.bad(
        `No exam route for seed ${seed}${fromStart(pack.graph)}`,
        'Build the map again with a larger radius, or register the city with mockTest: false in js/data/cities.js',
      );
      continue;
    }
    shares.push(outsideShare(M));
    const closed = M.route.filter((step) => {
      const e = M.edges[step.out];
      const conns = Object.values(M.nodes[step.node]?.connMap || {}).flat();
      return (
        !e || e.dead || e.private || e.cut || (!step.back && !step.ab && !conns.some((c) => c.out === e && !c.closed))
      );
    });
    if (closed.length)
      out.bad(
        `The exam route of seed ${seed}${fromStart(pack.graph)} uses closed streets: ${some(closed.map((s) => M.edges[s.out]?.street || s.out))}`,
        'Check the plan in js/core/exam-route.js',
      );
  }
  if (!shares.length) return;
  const text = `planned driving time outside town${fromStart(pack.graph)}: ${shares.map((v) => Math.round(v * 100) + ' %').join(', ')}`;
  const test = !pack.graph.from || pack.graph.starts.find((start) => start.id === pack.graph.from)?.test;
  if (test && shares.every((v) => v < LITTLE_OUTSIDE))
    out.look(
      `Little ${text}`,
      'FeV annex 7, 2.4 asks for about half where possible: look if country roads or an Autobahn are near this start',
    );
  else out.note(`${text} (FeV annex 7, 2.4 asks for about half where possible)`);
}

export function checkStarts({ starts = [] }, out) {
  const partial = starts.filter((start) => start.test && !start.exam);
  if (partial.length)
    out.bad(
      `No full mock test from ${some(partial.map(({ name }) => name))}`,
      'Every test centre needs a light within 1.5 km by road, a road of 70 km/h or more and parts of town in reach: see docs/CITIES.md',
    );
}

export function checkNamed(M, pack, out) {
  const { graph } = pack;
  const streets = streetIndex(graph);
  const spot = ({ x, z, name }) => `${name ? name + ' ' : ''}${Math.round(x)}/${Math.round(z)}`;
  const missing = (list, what) => {
    if (list.length)
      out.bad(
        `${list.length} ${what}: ${some(list, 3)}`,
        'What the data names must be on the map: build the map again, or correct its source',
      );
  };
  const { list: signs = [], types = [] } = graph.msigns || {};
  const drawn = new Map(M.edgeList.map((e) => [e.id, e.msigns?.length || 0]));
  const named = new Map();
  for (const [, edge] of signs) named.set('q' + edge, (named.get('q' + edge) || 0) + 1);
  const offMap = [...named].filter(([id, count]) => drawn.get(id) !== count);
  missing(
    offMap.map(([id]) => id),
    'streets do not have all their signs',
  );
  missing(
    signs.filter(([type]) => !types[type]).map(([type, edge]) => `${type} on q${edge}`),
    'signs have no kind',
  );
  const limits = (graph.limits?.rows || []).filter(([edge]) => !graph.edges[edge]);
  missing(
    limits.map(([edge]) => 'q' + edge),
    'town signs stand on no street',
  );
  const hand = handLayers(pack);
  missing(frontsWithoutWall(hand).map(spot), 'house fronts belong to no building');
  const points = {
    lights: (graph.lights || []).map(([x, z]) => ({ x, z })),
    exits: (graph.junctions || []).map(([x, z, , name]) => ({ x, z, name })),
    places: hand.places,
  };
  for (const [kind, rows] of Object.entries(points))
    missing(
      rows.filter(({ x, z }) => !streets.near(x, z, NAMED_REACH[kind], () => true).length).map(spot),
      `${kind} lie at no street`,
    );
}

export const oldPacks = ({ starts = [] }) => starts.flatMap(({ pack }) => pack || []);

export function checkKept(pack, out, packs = oldPacks(pack.graph).map(packDir)) {
  const now = handLayers(pack);
  for (const dir of packs.filter((d) => fs.existsSync(path.join(d, 'graph.json')))) {
    const old = openPack(dir);
    for (const [name, { before, lost, shifted }] of Object.entries(compareHand(old, pack, now))) {
      const at = ({ name: what, x, z }) => `${what ? what + ' ' : ''}${Math.round(x)}/${Math.round(z)}`;
      const gone = lost.filter(({ reason }) => !reason);
      const spare = lost.filter(({ reason }) => reason);
      if (spare.length)
        out.note(
          `${spare.length} of ${before} ${name} of ${old.graph.id} left out, ${spare[0].reason}: ${some(spare.map(at), 3)}`,
        );
      if (gone.length)
        out.bad(
          `${gone.length} of ${before} ${name} of ${old.graph.id} are missing: ${some(gone.map(at), 3)}`,
          'Run node tools/compare_packs.js and look at the places',
        );
      const unexplained = shifted.filter(({ reason }) => !reason);
      for (const reason of new Set(shifted.map((p) => p.reason).filter(Boolean))) {
        const rows = shifted.filter((p) => p.reason === reason);
        const most = rows.reduce((far, { by }) => Math.max(far, by), 0).toFixed(1);
        out.note(
          `${rows.length} of ${before} ${name} of ${old.graph.id} moved by at most ${most} m, ${reason}: ${some(rows.map(at), 3)}`,
        );
      }
      if (unexplained.length)
        out.bad(
          `${unexplained.length} of ${before} ${name} of ${old.graph.id} moved: ${some(
            unexplained.map((p) => `${at(p)} by ${p.by.toFixed(1)} m`),
            3,
          )}`,
          'Run node tools/compare_packs.js and look at the places',
        );
    }
  }
}

export function checkFiles(pack, record, out) {
  const { dir, graph, index } = pack;
  const size = (name) => (fs.existsSync(path.join(dir, name)) ? fs.statSync(path.join(dir, name)).size : -1);
  if (graph.id !== record.id || index.id !== record.id)
    out.bad(`The pack belongs to "${graph.id}"`, 'Build the city again with npm run city:add');
  const broken = index.buildings.tiles.filter(([i, j, , bytes]) => size(`t_${i}_${j}.bin`) !== bytes);
  if (broken.length)
    out.bad(`${broken.length} tiles are missing or have another size than index.json says`, 'Build the city again');
  if (index.graph && index.graph.bytes !== size('graph.json'))
    out.bad('graph.json has another size than index.json says', 'Build the city again');
  const { buildings, aerial, trees, holder } = sourcesOf(record);
  const credits = index.attribution || [];
  const credit = (needed, test, name) => {
    const found = credits.some(test);
    if (needed && !found) out.bad(`The credit for ${name} is missing in index.json`, 'Build the city again');
    if (!needed && found) out.bad(`index.json credits ${name}, but the city does not use it`, 'Build the city again');
  };
  credit(true, (c) => c.includes('OpenStreetMap'), 'OpenStreetMap');
  credit(!!buildings, (c) => c.includes('LoD2'), 'the LoD2 buildings');
  credit(!!aerial, (c) => c.startsWith('Ground cover'), 'the aerial photographs');
  credit(!!trees, (c) => c.includes(trees?.credit || 'Baumkataster'), 'the tree register');
  for (const other of Object.values(STATES))
    if (other.holder !== holder && credits.some((c) => c.includes(other.holder)))
      out.bad(`index.json credits ${other.holder}, but the city is in ${record.state}`, 'Check "state" in its record');
  if (record.startConfirmed === false)
    out.look(
      `Nobody has confirmed that driving tests begin at ${startNames(record)}`,
      'Find a page of TÜV or DEKRA, or ask a driving school. Then see "startConfirmed" in docs/CITIES.md',
    );
  if (graph.msigns?.attribution === undefined)
    out.note('no real signs from Mapillary: only the signs of OpenStreetMap (docs/CITIES.md says how to add a token)');
  if (aerial && !index.cover) out.bad('No ground cover', 'Run npm run city:add again');
  if (index.cover) {
    if (size('cover.bin') !== index.cover.bytes) out.bad('cover.bin does not fit index.json', 'Build the city again');
    else decodeCover(new Uint8Array(fs.readFileSync(path.join(dir, 'cover.bin'))));
  }
  if (index.fronts && size(index.fronts.file) !== index.fronts.bytes)
    out.bad(`${index.fronts.file} does not fit index.json`, 'Build the city again');
  const { kinds } = index.buildings;
  const agesTool = `node tools/build_house_kinds.js ${record.id}`;
  if (!kinds) {
    if (index.buildings.parts)
      out.bad('The houses have no building age', `Run ${agesTool}. Every tool that writes a map does this at the end`);
  } else {
    if (kinds.aged < SHARE.ages * kinds.homes)
      out.bad(
        `The building age is known for only ${kinds.aged} of ${kinds.homes} homes`,
        `Run ${agesTool} and compare the place of the city with the census cells`,
      );
    const { fronts = {} } = index.fronts ? read(dir, 'fronts.json') : {};
    const seen = Object.keys(fronts).length;
    out.note(
      `houses: the building age is known for ${Math.round((100 * kinds.aged) / Math.max(1, kinds.homes))} % of ` +
        `${kinds.homes} homes, ${seen} fronts are recorded from the street, ${kinds.church} parts belong to churches and ${kinds.palace || 0} to palaces or monasteries`,
    );
  }
  if (pack.facts.problem) out.bad(`facts.json: ${pack.facts.problem}`, `Run npm run city:facts -- ${record.id}`);
}

export function openPack(dir) {
  const graph = read(dir, 'graph.json');
  const facts = openFacts(dir, graph);
  if (fs.existsSync(path.join(dir, 'houses.json'))) graph.houses = read(dir, 'houses.json');
  return { dir, graph, facts, index: read(dir, 'index.json') };
}

export const droppedAreas = ({ dropped, seed }) =>
  `the list of ${dropped} districts is not used: test ${seed} found no route from the start over a traffic light and a ` +
  `country road to one of them. The city gets the test without districts: profile 'district' in js/data/cities.js`;

export function checkPack(dir, record) {
  const out = findings();
  const missing = ['graph.json', 'index.json', 'facts.json'].filter((name) => !fs.existsSync(path.join(dir, name)));
  if (missing.length) {
    out.bad(`${missing.join(' and ')} missing in ${dir}`, `Run npm run city:add -- ${record.id}`);
    return out;
  }
  const pack = openPack(dir);
  checkFiles(pack, record, out);
  checkApart(dir, sourcesOf(record).buildings, out);
  if (out.problems.length) return out;
  const audit = path.join(dir, 'validation.json');
  const lost = fs.existsSync(audit) && read(dir, 'validation.json').areas;
  if (lost) out.note(droppedAreas(lost));
  checkStarts(pack.graph, out);
  if (pack.graph.starts) checkKept(pack, out);
  for (const view of viewsOf(pack)) checkExam(view, out);
  const M = layOut(pack);
  checkStreets(M, out);
  checkMotorways(M, out);
  checkOneLine(pack.graph, out);
  checkJunctions(M, out);
  checkConflicts(M, out);
  checkShortWays(M, out);
  checkOncoming(M, out);
  checkMeetings(M, out);
  checkLimits(M, out);
  checkSigns(signNames(M, record.cities ? WINDOW.drop : 0), out);
  checkSurroundings(M, pack, out);
  out.note(describeLimits(M));
  checkNamed(M, pack, out);
  out.note(describeSurfaces(M));
  for (const line of describeLook(cityLook(dir))) out.note(line);
  return out;
}

export function checkDrives(dir, { seeds = DRIVE_SEEDS, minutes = 5 } = {}) {
  const out = findings();
  for (const view of viewsOf(openPack(dir))) checkDrivesOf(view, seeds, minutes, out);
  return out;
}

function checkDrivesOf(pack, seeds, minutes, out) {
  const from = fromStart(pack.graph);
  const faulty = [];
  for (const seed of seeds) {
    layOut(pack, seed, !pack.graph.areas);
    startSimDrive('demo');
    const waits = new Map();
    let stood = 0;
    let longest = 0;
    let jam = 0;
    const places = new Map();
    for (let i = 0; i < (minutes * 60) / DT && EX.phase === 'drive' && !EX.crash && AP.on; i++) {
      driveStep(DT, {}, null);
      for (const f of EX.faults) if (!places.has(f)) places.set(f, `${Math.round(P.x)}/${Math.round(P.z)}`);
      stood = P.v < 0.3 ? stood + DT : 0;
      longest = Math.max(longest, stood);
      if (i % 60) continue;
      for (const v of TR.veh) {
        waits.set(v, v.v < 0.3 ? (waits.get(v) || 0) + 1 : 0);
        jam = Math.max(jam, waits.get(v));
      }
    }
    const where = `seed ${seed}${from}, minute ${(EX.t / 60).toFixed(1)}, ${P.e?.street || P.e?.id || 'off the road'}`;
    const again = `Drive ?town=${pack.graph.id}&city=1&seed=${seed} as a demo and look at the place`;
    const faults = EX.faults.filter((f) => f.sev > 1);
    if (EX.crash) out.bad(`The demo drive crashed (${where}): ${EX.crash.en}`, again);
    if (faults.length)
      faulty.push(
        `${some(faults.map((f) => `${f.code} on ${f.road} ${places.get(f) || ''}`.trim()))} (seed ${seed}${from})`,
      );
    if (longest > STANDSTILL) out.bad(`The demo car stood for ${Math.round(longest)} s (${where})`, again);
    if (jam > STANDSTILL) out.bad(`Other cars stood for ${jam} s (seed ${seed}${from}): the traffic is stuck`, again);
    if (!AP.on && !EX.crash)
      out.note(`the demo drive of seed ${seed}${from} left the area after ${(EX.t / 60).toFixed(1)} min`);
  }
  if (faulty.length > 1)
    out.bad(
      `${faulty.length} of ${seeds.length} demo drives got a serious fault: ${faulty.join('; ')}`,
      `Drive ?town=${pack.graph.id}&city=1&seed=${seeds[0]} as a demo and look at the places`,
    );
  else if (faulty.length)
    out.look(
      `One demo drive got a serious fault: ${faulty[0]}`,
      'Look at the place once: is the street in the map as it is in reality?',
    );
}

function foundJunctions(id) {
  const { graph, facts } = openPack(packDir(id));
  setCityGraph(graph, facts);
  Object.assign(MAP, { town: id, city: true, cityOnly: true, built: false, builtKey: null });
  buildPieceMap(DRIVE_SEEDS[0]);
  return junctionSpots(MAP, facts.hazards || [], JUNCTIONS[id] || []).length;
}

export function checkRegistration(id, city = CITIES.find((c) => c.id === id)) {
  const out = findings();
  if (!city) {
    out.bad(`"${id}" is not in CITIES`, 'Add its record to js/data/cities.js');
    return out;
  }
  const at = (...names) => path.join(import.meta.dirname, '..', ...names);
  const dir = packDir(id);
  const graph = fs.existsSync(path.join(dir, 'graph.json')) ? read(dir, 'graph.json') : {};
  for (const key of ['city', 'pick', 'version', 'de', 'en'])
    if (!city[key]) out.bad(`${id} has no "${key}"`, 'Complete its record in js/data/cities.js');
  if (!city.plates?.length || !city.plates.every((letters) => /^[A-ZÄÖÜ]{1,3}$/.test(letters)))
    out.bad(
      `${id} has no letters for its number plates`,
      `Write "plates" in js/data/cities.js: first the letters of ${city.de || id}, then those of the areas around it`,
    );
  if (!PLACES.some((place) => place.pack === id))
    out.bad(`${id} has no place to start`, 'Add at least one to js/data/places.js');
  if ((city.profile === 'exam') !== !!graph.areas)
    out.bad(
      `${id} is registered with the profile "${city.profile}", but its map ${graph.areas ? 'has' : 'has no'} exam routes`,
      `Write profile: '${graph.areas ? 'exam' : 'district'}' in js/data/cities.js`,
    );
  if (!!city.fits !== fs.existsSync(path.join(dir, 'fits.json')))
    out.bad(`${id}: "fits" does not say if fits.json exists`, 'Correct "fits" in js/data/cities.js');
  if (!!city.houses !== fs.existsSync(path.join(dir, 'houses.json')))
    out.bad(`${id}: "houses" does not say if houses.json exists`, 'Correct "houses" in js/data/cities.js');
  const spots = graph.nodes ? foundJunctions(id) : 0;
  if (spots < 3 || spots > 5)
    out.bad(
      `The map of ${id} has ${spots} practice junctions`,
      `Three to five are needed in js/data/hotspots.js: npm run city:register -- ${id}`,
    );
  const boot = fs.readFileSync(at('public', 'boot.js'), 'utf8').match(/const REAL = \{([^}]*)\}/)?.[1] || '';
  if (!new RegExp(`^\\s*'?${id}'?:`, 'm').test(boot))
    out.bad(`The loading screen does not know ${id}`, 'Add the name to REAL in public/boot.js');
  const picture = at('public', 'brand', `place-${id}.webp`);
  if (!fs.existsSync(picture)) out.bad(`${id} has no picture`, `Run npm run place-pics -- --only ${id}`);
  else if (fs.statSync(picture).size > PICTURE)
    out.bad(`The picture of ${id} is larger than ${PICTURE / 1000} kB`, `Run npm run place-pics -- --only ${id}`);
  const credits = fs.readFileSync(at('docs', 'CREDITS.md'), 'utf8');
  if (!credits.includes(`public/towns/${id}/v`))
    out.bad(`docs/CREDITS.md does not name public/towns/${id}/`, 'Add its data sources there');
  return out;
}

export function report(id, results) {
  const problems = results.flatMap((r) => r.problems);
  for (const note of results.flatMap((r) => r.notes)) console.log(`  note     ${note}`);
  for (const { what, todo } of results.flatMap((r) => r.looks || [])) console.log(`  look     ${what}. ${todo}`);
  for (const problem of problems) console.log(`  PROBLEM  ${problem}`);
  console.log(problems.length ? `${id}: ${problems.length} problems` : `${id}: all checks passed`);
  return problems.length === 0;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { dir: { type: 'string' }, manifest: { type: 'string' }, minutes: { type: 'string', default: '5' } },
  });
  const ids = positionals.length ? positionals : CITIES.map((c) => c.id);
  for (const id of ids) {
    console.log(id);
    const dir = values.dir ? path.resolve(values.dir) : packDir(id);
    const results = [checkPack(dir, cityRecord(id, values.manifest))];
    if (!values.dir) results.push(checkRegistration(id));
    if (!results[0].problems.length) results.push(checkDrives(dir, { minutes: Number(values.minutes) }));
    if (!report(id, results)) process.exitCode = 1;
  }
}
