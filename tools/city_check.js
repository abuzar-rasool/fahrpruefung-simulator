import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { decodeCover } from '../js/core/cover.js';
import { readFacts } from '../js/core/facts.js';
import { MAP, START, buildMap, buildPieceMap, setCityGraph, sigState, yieldsTo } from '../js/core/map.js';
import { DT } from '../js/core/state.js';
import { ON_ROAD, decodeBuildingTile } from '../js/core/tiles.js';
import { mulberry32, setRng } from '../js/core/util.js';
import { CITIES, CITY_BY_ID } from '../js/data/cities.js';
import { JUNCTIONS } from '../js/data/hotspots.js';
import { AP } from '../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../js/sim/drive.js';
import { EX } from '../js/sim/examiner.js';
import { JAM } from '../js/sim/jam.js';
import { P } from '../js/sim/player.js';
import { TR } from '../js/sim/traffic.js';
import { STATES, cityRecord, packDir, sourcesOf } from './city_sources.js';

export const DRIVE_SEEDS = [1, 2, 3];
const LIMITS = [5, 7, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130];
const CYCLE = 120;
const STANDSTILL = 150;
const CELL = 24;
const MEDIANS = 3;
const PICTURE = 110000;
const SHARE = { streets: 0.01, crossing: 0.15, bus: 0.25, trees: 0.05, walls: 0.001, lights: 0.05 };

const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const some = (list, n = 5) => list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '');
const place = (n) => `${n.id} (${[...new Set(n.arms.map((a) => a.e.street))].filter(Boolean).slice(0, 2).join(' / ')})`;

export function findings() {
  const problems = [];
  const notes = [];
  return {
    problems,
    notes,
    bad: (what, todo) => problems.push(`${what}. ${todo}`),
    note: (what) => notes.push(what),
    share(count, of, limit, what, todo) {
      if (!count) return;
      const text = `${count} of ${of} ${what}`;
      if (count > Math.max(1, of * limit)) this.bad(text, todo);
      else this.note(text);
    },
  };
}

function layOut(pack, seed = 7, cityOnly = true) {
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
  const lost = M.edgeList.filter((e) => open(e) && !usable.has(e));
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
  const avenues = new Set();
  const wallsOn = [];
  for (const [i, j] of pack.index.buildings.tiles) {
    const tile = decodeBuildingTile(new Uint8Array(fs.readFileSync(path.join(pack.dir, `t_${i}_${j}.bin`))));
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

export function checkExam(pack, out) {
  const { id, areas } = pack.graph;
  if (CITY_BY_ID[id]?.mockTest === false) {
    out.note('no mock test: the city is registered with mockTest: false');
    return;
  }
  for (const seed of DRIVE_SEEDS) {
    const M = layOut(pack, seed, !areas);
    if ((areas && !M.info.plan) || !M.route.length) {
      out.bad(
        `No exam route for seed ${seed}`,
        'Build the map again with a larger radius, or register the city with mockTest: false in js/data/cities.js',
      );
      continue;
    }
    const closed = M.route.filter((step) => {
      const e = M.edges[step.out];
      const conns = Object.values(M.nodes[step.node]?.connMap || {}).flat();
      return (
        !e || e.dead || e.private || e.cut || (!step.back && !step.ab && !conns.some((c) => c.out === e && !c.closed))
      );
    });
    if (closed.length)
      out.bad(
        `The exam route of seed ${seed} uses closed streets: ${some(closed.map((s) => M.edges[s.out]?.street || s.out))}`,
        'Check the plan in js/core/exam-route.js',
      );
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
  if (graph.msigns?.attribution === undefined)
    out.note('no real signs from Mapillary: only the signs of OpenStreetMap (docs/CITIES.md says how to add a token)');
  if (aerial && !index.cover) out.bad('No ground cover', 'Run npm run city:add again');
  if (index.cover) {
    if (size('cover.bin') !== index.cover.bytes) out.bad('cover.bin does not fit index.json', 'Build the city again');
    else decodeCover(new Uint8Array(fs.readFileSync(path.join(dir, 'cover.bin'))));
  }
  if (pack.facts.problem) out.bad(`facts.json: ${pack.facts.problem}`, `Run npm run city:facts -- ${record.id}`);
}

export function openPack(dir) {
  const graph = read(dir, 'graph.json');
  const facts = readFacts(fs.existsSync(path.join(dir, 'facts.json')) ? read(dir, 'facts.json') : null, graph);
  return { dir, graph, facts, index: read(dir, 'index.json') };
}

export function checkPack(dir, record) {
  const out = findings();
  const missing = ['graph.json', 'index.json', 'facts.json'].filter((name) => !fs.existsSync(path.join(dir, name)));
  if (missing.length) {
    out.bad(`${missing.join(' and ')} missing in ${dir}`, `Run npm run city:add -- ${record.id}`);
    return out;
  }
  const pack = openPack(dir);
  checkFiles(pack, record, out);
  if (out.problems.length) return out;
  checkExam(pack, out);
  const M = layOut(pack);
  checkStreets(M, out);
  checkJunctions(M, out);
  checkConflicts(M, out);
  checkLimits(M, out);
  checkSurroundings(M, pack, out);
  return out;
}

export function checkDrives(dir, { seeds = DRIVE_SEEDS, minutes = 5 } = {}) {
  const out = findings();
  const pack = openPack(dir);
  const faulty = [];
  for (const seed of seeds) {
    JAM.drives = 0;
    layOut(pack, seed, !pack.graph.areas);
    startSimDrive('demo');
    const waits = new Map();
    let stood = 0;
    let longest = 0;
    let jam = 0;
    for (let i = 0; i < (minutes * 60) / DT && EX.phase === 'drive' && !EX.crash && AP.on; i++) {
      driveStep(DT, {}, null);
      stood = P.v < 0.3 ? stood + DT : 0;
      longest = Math.max(longest, stood);
      if (i % 60) continue;
      for (const v of TR.veh) {
        waits.set(v, v.v < 0.3 ? (waits.get(v) || 0) + 1 : 0);
        jam = Math.max(jam, waits.get(v));
      }
    }
    const where = `seed ${seed}, minute ${(EX.t / 60).toFixed(1)}, ${P.e?.street || P.e?.id || 'off the road'}`;
    const again = `Drive ?town=${pack.graph.id}&city=1&seed=${seed} as a demo and look at the place`;
    const faults = EX.faults.filter((f) => f.sev > 1);
    if (EX.crash) out.bad(`The demo drive crashed (${where}): ${EX.crash.en}`, again);
    if (faults.length) faulty.push(`${some(faults.map((f) => `${f.code} on ${f.road}`))} (seed ${seed})`);
    if (longest > STANDSTILL) out.bad(`The demo car stood for ${Math.round(longest)} s (${where})`, again);
    if (jam > STANDSTILL) out.bad(`Other cars stood for ${jam} s (seed ${seed}): the traffic is stuck`, again);
    if (!AP.on && !EX.crash)
      out.note(`the demo drive of seed ${seed} left the area after ${(EX.t / 60).toFixed(1)} min`);
  }
  if (faulty.length > 1)
    out.bad(
      `${faulty.length} of ${seeds.length} demo drives got a serious fault: ${faulty.join('; ')}`,
      `Drive ?town=${pack.graph.id}&city=1&seed=${seeds[0]} as a demo and look at the places`,
    );
  else if (faulty.length) out.note(`one demo drive got a serious fault: ${faulty[0]}. Look at the place once`);
  return out;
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
  for (const key of ['city', 'pick', 'version', 'de', 'en', 'areaDe', 'areaEn', 'lineDe', 'lineEn'])
    if (!city[key]) out.bad(`${id} has no "${key}"`, 'Complete its record in js/data/cities.js');
  if ((city.profile === 'exam') !== !!graph.areas)
    out.bad(
      `${id} is registered with the profile "${city.profile}", but its map ${graph.areas ? 'has' : 'has no'} exam routes`,
      `Write profile: '${graph.areas ? 'exam' : 'district'}' in js/data/cities.js`,
    );
  if (!!city.fits !== fs.existsSync(path.join(dir, 'fits.json')))
    out.bad(`${id}: "fits" does not say if fits.json exists`, 'Correct "fits" in js/data/cities.js');
  const spots = JUNCTIONS[id]?.length || 0;
  if (spots < 3 || spots > 5)
    out.bad(`${id} has ${spots} practice junctions`, 'Add three to five to js/data/hotspots.js');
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
