import { useAutobahn } from '../../js/core/autobahn.js';
import { placeBoxes } from '../../js/core/bays.js';
import { closuresOf } from '../../js/core/closures.js';
import { addDrive } from '../../js/core/kerbs.js';
import { MAP, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { OBST } from '../../js/sim/examiner.js';
import { TR } from '../../js/sim/traffic.js';
import { TRAMS } from '../../js/sim/trams.js';

export const SCENE_TOWN = 'scene-town';
const SEED = 1;
const FLAG = { oneway: 1, calm: 2, dead: 8, ring: 1024 };
const NODE = { light: 1, deadEnd: 4 };
const ZONE = { 30: 1, cycle: 3 };
const WAYS = { west: [-1, 0], east: [1, 0], north: [0, -1], south: [0, 1] };
const STOP_POLE = 6.6;
const BOTH_SIDES = 3;
const DICE_FOR_A_LONG_TRAM = 1;

const quiet = { kind: 'zone', limit: 30, zone: ZONE[30] };
const town = { kind: 'town', limit: 50 };
const main = { kind: 'main', limit: 50 };
const land = { kind: 'land', limit: 100 };

const all = (street) => ({ west: street, east: street, north: street, south: street });
const priority = { west: town, east: town, north: quiet, south: quiet };

const HOME = {
  ...Object.fromEntries(Array.from({ length: 12 }, (_, k) => ['home' + k, quiet])),
  homeTown: town,
};

const JUNCTIONS = {
  oneway: { arms: { ...all(quiet), north: { ...quiet, oneway: 'out' } } },
  rightBeforeLeft: { arms: all(quiet) },
  yield: { arms: priority, signs: { north: 'yield', south: 'yield' } },
  stop: { arms: priority, signs: { north: 'yield', south: 'stop' } },
  bend: {
    arms: { west: town, east: quiet, north: town, south: quiet },
    signs: { west: 'vorfahrt', north: 'vorfahrt', east: 'yield', south: 'yield' },
  },
  light: { arms: all(town), light: true },
  greenArrow: { arms: all(town), light: true, plate: 'south' },
  cycleLane: { arms: { ...all(town), west: { ...town, bike: true }, east: { ...town, bike: true } }, light: true },
  twoLanes: { arms: { ...all(main), west: { ...main, lanes: [2, 2] } }, light: true },
  leftArrow: { arms: { ...all(town), west: { ...main, dual: 6.5, left: true } }, light: true },
  ring: { arms: all(town), ring: 20 },
  tramRoad: {
    arms: { west: main, east: main, north: quiet, south: quiet },
    signs: { north: 'yield', south: 'yield' },
    tram: 1.8,
  },
};

const STREETS = {
  zebra: { ...town, crossing: true },
  bus: { ...town, bus: true },
  hatched: { ...main, dual: 6.5, crossing: true },
  busLane: { ...main, lanes: [2, 2], busLane: true },
  widening: { ...main, lanes: [2, 2] },
  cycleStreet: { ...quiet, zone: ZONE.cycle },
  calm: { ...quiet, calm: true },
  quietStreet: quiet,
  townStreet: town,
  deadEnd: { arms: { west: quiet, east: quiet, south: { ...quiet, dead: true, long: 120 } } },
  advisoryLane: { ...town, bike: true, advisory: true },
  bay: quiet,
  tramMain: { ...main, tram: 1.8 },
  tramStreet: { ...main, lanes: [2, 2], tram: 1.8 },
  narrowAdvisoryLane: { ...quiet, bike: true, advisory: true },
};

const DRIVEWAYS = { quietStreet: 200, 'rightBeforeLeft.west': 45 };

const COUNTRY = { country: land, countrySeventy: { ...land, limit: 70 } };

const LADDERS = [
  { rungs: HOME, centre: 0, half: 105, apart: 90 },
  { rungs: JUNCTIONS, centre: 3000, half: 230, apart: 460, crossed: true },
  { rungs: STREETS, centre: 4000, half: 230, apart: 200 },
  { rungs: COUNTRY, centre: 5500, half: 700, apart: 300 },
];
const AUTOBAHN = { z: 7000, from: -3000, entry: -1200, merge: -900, wide: 1500, exit: 1750, to: 3200, ramp: 400 };

function drawing() {
  const nodes = [];
  const edges = [];
  const seen = new Map();
  const index = new Map();
  const facts = {
    zones: [],
    lanes: [],
    bikes: [],
    advisory: [],
    duals: [],
    lefts: [],
    markings: [],
    streetPoints: [],
    ways: [],
    tram: [],
    exits: {},
  };
  const signs = [];
  const node = (x, z, flags = 0) => {
    const key = x + ' ' + z;
    if (!seen.has(key)) seen.set(key, nodes.push([x, z, 0]) - 1);
    nodes[seen.get(key)][2] |= flags;
    return seen.get(key);
  };
  const street = (name, a, b, about, shape = []) => {
    const flags = Object.keys(FLAG).reduce((sum, key) => sum | (about[key] ? FLAG[key] : 0), 0);
    const i = edges.push([a, b, about.kind, flags, about.limit, 0, shape]) - 1;
    if (name) index.set(name, 'q' + i);
    if (about.zone) facts.zones.push([i, about.zone]);
    if (about.lanes) facts.lanes.push([i, ...about.lanes, 0]);
    if (about.bike) facts.bikes.push(i);
    if (about.advisory) facts.advisory.push([i, 0, 10000, BOTH_SIDES]);
    if (about.dual) facts.duals.push([i, about.dual]);
    if (about.left) facts.lefts.push([i, 0]);
    if (about.busLane) facts.markings.push([i, 0, 0, 10000, '', '-|B', '-|B', '|', '|']);
    return i;
  };
  return { nodes, edges, index, facts, signs, node, street };
}

function drawTracks(D, aside, x, z, half) {
  D.facts.tram.push([x - half, z + aside, x + half, z + aside], [x + half, z - aside, x - half, z - aside]);
}

function drawJunction(D, name, { arms, light, ring, signs = {}, tram }, x, z, half) {
  const middle = ring ? null : D.node(x, z, light ? NODE.light : 0);
  const mouths = {};
  for (const [way, about] of Object.entries(arms)) {
    const [dx, dz] = WAYS[way];
    const long = about.long || half;
    const mouth = ring ? D.node(x + dx * ring, z + dz * ring) : middle;
    const out = D.node(x + dx * long, z + dz * long, about.dead ? NODE.deadEnd : 0);
    const [a, b] = about.oneway === 'out' ? [mouth, out] : [out, mouth];
    mouths[way] = mouth;
    const i = D.street(name + '.' + way, a, b, about);
    if (signs[way]) D.signs.push([signs[way], i, mouth]);
  }
  if (ring) drawRing(D, name, mouths, ring, x, z);
  if (tram) drawTracks(D, tram, x, z, half);
}

function drawRing(D, name, mouths, radius, x, z) {
  const round = ['east', 'north', 'west', 'south'];
  round.forEach((way, k) => {
    const next = round[(k + 1) % 4];
    const [ax, az] = WAYS[way];
    const [bx, bz] = WAYS[next];
    const shape = [1, 2, 3, 4, 5].flatMap((step) => {
      const turn = (step * Math.PI) / 12;
      return [
        x + radius * (ax * Math.cos(turn) + bx * Math.sin(turn)),
        z + radius * (az * Math.cos(turn) + bz * Math.sin(turn)),
      ];
    });
    D.street(`${name}.${way}-${next}`, mouths[way], mouths[next], { ...town, oneway: true, ring: true }, shape);
  });
}

function drawStreet(D, name, about, x, z, half) {
  D.street(name, D.node(x - half, z), D.node(x + half, z), about);
  if (about.crossing) D.facts.streetPoints.push(['crossing', x, z]);
  if (about.tram) drawTracks(D, about.tram, x, z, half);
  if (about.bus) D.facts.streetPoints.push(['bus', x + STOP_POLE, z + 5]);
}

function drawLadder(D, { rungs, centre, half, apart, crossed }) {
  const names = Object.keys(rungs);
  names.forEach((name, k) => {
    const draw = rungs[name].arms ? drawJunction : drawStreet;
    draw(D, name, rungs[name], centre, k * apart, half);
  });
  const rows = names.map((_, k) => k * apart);
  const ends = crossed ? [-half, rows.at(-1) + half] : [];
  for (const z of ends)
    for (const x of [centre - half, centre + half]) D.street('', D.node(centre, z), D.node(x, z), town);
  const levels = [...rows, ...ends].sort((a, b) => a - b);
  for (const x of [centre - half, centre + half])
    for (let k = 1; k < levels.length; k++) D.street('', D.node(x, levels[k - 1]), D.node(x, levels[k]), town);
}

function drawAutobahn(D) {
  const { z, from, entry, merge, wide, exit, to, ramp } = AUTOBAHN;
  const [start, onto, narrow, third, off, end] = [from, entry, merge, wide, exit, to].map((x) => D.node(x, z));
  const road = (lanes) => ({ kind: 'motorway', limit: 0, oneway: true, lanes: [lanes, 0] });
  D.street('autobahn.before', start, onto, road(2));
  D.street('autobahn.entry', onto, narrow, road(3));
  D.street('autobahn.main', narrow, third, road(2));
  D.street('autobahn.exit', third, off, road(3));
  D.street('autobahn.after', off, end, road(2));
  const slip = { kind: 'ramp', limit: 60, oneway: true };
  D.street('autobahn.on', D.node(entry - ramp, z + 60), onto, slip, [entry - ramp / 2, z + 14]);
  D.street('autobahn.off', off, D.node(exit + ramp, z + 60), slip, [exit + 60, z + 11, exit + 160, z + 30]);
  D.facts.exits = { 52: [entry, z], 53: [exit, z] };
}

export function sceneTownGraph() {
  const D = drawing();
  LADDERS.forEach((ladder, k) => {
    drawLadder(D, ladder);
    const before = LADDERS[k - 1];
    if (before) D.street('', D.node(before.centre + before.half, 0), D.node(ladder.centre - ladder.half, 0), land);
  });
  drawAutobahn(D);
  const types = [...new Set(D.signs.map(([type]) => type))];
  return {
    index: D.index,
    graph: {
      id: SCENE_TOWN,
      piece: true,
      style: 'vorstadt',
      names: ['Teststraße'],
      start: [0, 0],
      nodes: D.nodes,
      edges: D.edges,
      msigns: { types, list: D.signs.map(([type, i, node]) => [types.indexOf(type), i, 900, 1, 1, node, i, 1]) },
      ...D.facts,
    },
  };
}

const TOWN = { index: null, built: null };

const GIVEN = {
  start: () => MAP.role.start,
  parking: () => MAP.role.park,
  parkedCars: () => MAP.edgeList.find((e) => e.narrow && !e.narrow.van && !e.narrow.site).id,
};

export const streetId = (name) => {
  const id = MAP.town === SCENE_TOWN ? GIVEN[name]?.() || TOWN.index.get(name) : name;
  if (!id) throw new Error('No street called ' + name + ' in the test town');
  return id;
};
export const streetOf = (name) => MAP.edges[streetId(name)];

function drawBay() {
  const e = streetOf('bay');
  placeBoxes({ e, s: e.len / 2, side: 1, angle: 90 });
}

function drawDriveways() {
  const drawn = Object.entries(DRIVEWAYS).map(([name, beforeEnd]) => {
    const e = streetOf(name);
    return addDrive(MAP, e, e.len - e.trimB - beforeEnd, 1);
  });
  if (!drawn.every(Boolean)) throw new Error('No room for a driveway in the test town');
}

function undoRandomPlaces() {
  const closures = closuresOf(MAP);
  for (const c of MAP.nodeList.flatMap((n) => n.conns))
    if (c.closure) Object.assign(c, { closed: false, closure: null });
  for (const e of MAP.edgeList) if (e.closure) Object.assign(e, { closure: null, noAI: false });
  Object.assign(closures, { list: [], traps: {} });
  streetOf('parking').bay.side = 1;
  for (const e of MAP.edgeList) e.rail = null;
}

export function layRails(name) {
  const e = streetOf(name);
  e.rail = e.len / 2;
  const { x, z } = e.poly.at(e.rail);
  Object.assign(TR.train, { cx: x, z });
}

export function closeRoad(name) {
  const e = streetOf(name);
  for (const c of MAP.nodeList.flatMap((n) => n.conns))
    if (c.out === e) Object.assign(c, { closed: true, closure: { kind: 'works', edge: e.id } });
}

export function useSceneTown() {
  SIM.opt.townStyle = 'auto';
  OBST.length = 0;
  TRAMS.drives = DICE_FOR_A_LONG_TRAM;
  if (TOWN.built && MAP.edges === TOWN.built) {
    undoRandomPlaces();
    return useAutobahn(MAP, 'main');
  }
  const { graph, index } = sceneTownGraph();
  setCityGraph(graph);
  Object.assign(MAP, { town: SCENE_TOWN, city: true, cityOnly: false, built: false, seed: SEED });
  setRng(mulberry32(SEED * 7919));
  if (!buildPieceMap(SEED)) throw new Error('The test town could not be built');
  Object.assign(TOWN, { index, built: MAP.edges });
  undoRandomPlaces();
  drawBay();
  drawDriveways();
  for (const e of MAP.edgeList) {
    e.pk = 0;
    if (e.kind === 'motorway') e.noAI = false;
  }
  for (const [name, { plate }] of Object.entries(JUNCTIONS))
    if (plate) streetOf(name + '.' + plate).nb.gp = streetId(name + '.' + plate);
  return true;
}
