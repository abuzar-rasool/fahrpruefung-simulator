import { decodeCoverSteps } from './cover.js';
import { CELL_JUNCTION_FIELDS, CELL_STREET_FIELDS, withFields } from './fields.js';
import { Poly, addAll } from './util.js';
import { gridAdd, makeGrid, prepareMapGrids } from './grid.js';
import { applyArmFits } from './kerbs.js';
import { joinTrams, unpackTrams } from './tram-cells.js';
import { WORLD_SIZE, WORLD_VERSION } from './world-format.js';

import { buildLanes, cityShape, KIND, makeConn, setArm, streetDimensions } from './map.js';

function* decodeEdge({ path, reversed, ends, steps, shifts, ...data }, worker) {
  const [na, nb] = ends.map(([id, x, z, type]) => ({ id, x, z, type }));
  const shape = reversed ? cityShape(nb, na, data.kind, path).reverse() : cityShape(na, nb, data.kind, path);
  const poly = new Poly([{ x: na.x, z: na.z }, ...shape, { x: nb.x, z: nb.z }]);
  const e = withFields(CELL_STREET_FIELDS, {
    ...KIND[data.kind],
    drives: [],
    isl: [],
    lowered: [],
    tl: [null, null],
    throughput: [1, 1],
    blind: [false, false],
    shared: [false, false],
    ...data,
    ends: [na, nb],
    a: na.id,
    b: nb.id,
    shape,
    poly,

    steps: steps.map((s) => s ?? Infinity),
  });
  streetDimensions(e);
  if (!worker) yield* buildLanes(e, true, shifts);
  return e;
}

function* propsOf(local) {
  const signs = [];
  const poles = [];
  for (const row of local.poles) {
    const [index, x, z, y, lamp, edge] = row;
    poles.push(row.length === 2 ? row : [index, { x, z, y, lamp, edge, h: 7.5, r: 2.2, kind: 'lamp' }]);
    if (poles.length % 64 === 0) yield;
  }
  for (const [index, type, x, z, h, w, hh, height, baseY, post, tag] of local.signs) {
    signs.push([index, { type, x, z, h, w, hh, height, baseY, pole: post != null }]);
    if (post >= 0)
      poles.push([
        post,
        { x: x + Math.cos(h) * 0.05, z: z + Math.sin(h) * 0.05, y: baseY, h: height, type, kind: 'sign', ...tag },
      ]);
    if (signs.length % 32 === 0) yield;
  }
  Object.assign(local, { signs, poles: poles.sort(byIndex) });
}

export function* decodeCell(key, text, shared = null, worker = false, revision = null) {
  const edges = [];
  const nodes = [];
  let at = 0;
  let local = null;
  while (at < text.length) {
    const next = text.indexOf('\n', at);
    const item = JSON.parse(text.slice(at, next < 0 ? text.length : next));
    if (!local) {
      if (item.key !== key) throw new Error('Wrong world cell ' + key);
      if (item.version !== WORLD_VERSION || !item.revision || (revision && item.revision !== revision))
        throw new Error('Wrong world version ' + key);
      local = item;
      if (!worker) delete local.detail;
      if (local.cover) {
        const bytes = atob(local.cover);
        const buf = new Uint8Array(bytes.length);
        for (let i = 0; i < buf.length; i++) {
          buf[i] = bytes.charCodeAt(i);
          if (i % 4096 === 4095) yield;
        }
        const raster = yield* decodeCoverSteps(buf);
        if (!worker) delete raster.trees;
        local.cover = { ...raster, i0: raster.x0, j0: raster.z0 };
      }
    } else if (item.end === key) {
      yield* propsOf(local);
      return { local, edges, nodes };
    } else if (item.path) {
      const row =
        shared?.edges.get(item.id) ||
        (shared?.previous?.edges[item.id] ? { id: item.id } : yield* decodeEdge(item, worker));
      shared?.edges.set(item.id, row);
      edges.push(row);
    } else if (item.arms) {
      const old = shared?.previous?.nodes[item.id];
      const row = shared?.nodes.get(item.id) || (old && !old.rim ? { id: item.id } : item);
      shared?.nodes.set(item.id, row);
      nodes.push(row);
    } else if (item.items && Array.isArray(local[item.kind])) addAll(local[item.kind], item.items);
    else throw new Error('Unknown world record in ' + key);
    if (next < 0) break;
    at = next + 1;
    yield;
  }
  throw new Error('Incomplete world cell ' + key);
}

function* junction(n, row, edges) {
  const { conflicts, ...info } = row;
  const arms = row.arms.map(([id, end]) => {
    const e = edges[id];
    const a = { e, end, trim: end ? e.trimB : e.trimA };
    setArm(n, a);
    return a;
  });
  const fits = row.fits.map((f) => f || { ea: 0, eb: 0, push: 0, away: null });
  applyArmFits(arms, fits);
  const armOf = Object.fromEntries(arms.map((a) => [a.e.id, a]));
  const connMap = {};
  const bconnMap = {};
  const conns = [];
  const cr = {};
  const next = {
    ...info,
    x: n.x,
    z: n.z,
    type: n.type,
    fits,
    kerbs: null,
    kerbsLive: null,
    arms,
    armOf,
    connMap,
    bconnMap,
    conns,
    cr,
    rim: false,
  };
  for (const [from, to, kind, lead, fields] of row.conns) {
    const c = makeConn(next, arms[from], arms[to], kind === 1, typeof kind === 'string' ? kind : null, {
      appr: lead === -1,
      lead: Math.max(0, lead),
    });
    Object.assign(c, fields, { node: n });
    if (c.bike) bconnMap[c.in.id] = c;
    else (connMap[c.in.id] ??= []).push(c);
    conns.push(c);
    if (conns.length % 4 === 0) yield;
  }
  for (const [a, b, v] of conflicts) cr[conns[a].id + '|' + conns[b].id] = v;
  return next;
}

const rim = () => ({
  kerbs: null,
  kerbsLive: null,
  arms: [],
  armOf: {},
  conns: [],
  connMap: {},
  bconnMap: {},
  prio: [],
  stop: [],
  fits: null,
  rim: true,
});
const byId = (a, b) => +a.id.slice(1) - +b.id.slice(1);
const byIndex = (a, b) => a[0] - b[0];
const value = (entry) => entry[1];

function* localObjects(world, cells, nodes, edges, known) {
  const profiles = new Map();
  const rings = new Set();
  const closures = { list: [], traps: {} };
  const signs = [];
  const poles = [];
  const lights = [];
  const hazards = [];
  const stops = [];
  const tram = new Map();
  const crosses = [];
  const traffic = new Map();
  for (const { local } of cells.values()) {
    addAll(signs, local.signs);
    addAll(poles, local.poles);
    addAll(hazards, local.hazards);
    addAll(stops, local.stops);
    for (const row of local.tram) tram.set(row.id, row);
    addAll(crosses, local.crosses);
    for (const cl of local.closures) {
      closures.list.push(cl);
      if (cl.trap) closures.traps[cl.node + '|' + cl.inEdge] = cl;
    }
    for (const light of local.lights)
      lights.push({ ...light, n: nodes[light.n], heads: light.heads.map((q) => ({ ...q, e: edges[q.e] })) });
    yield;
  }
  const orderedSigns = signs.sort(byIndex).map(value);
  yield;
  const orderedPoles = poles.sort(byIndex).map(value);
  yield;
  const props = {
    signs: orderedSigns,
    poles: orderedPoles,
    lights: lights.sort((a, b) => byId(a.n, b.n)),
  };
  const facts = world.sources && {
    sources: world.sources,
    hazards: hazards.sort(byIndex).map(value),
    stops: stops.sort(byIndex).map(value),
    traffic,
    hazardGrid: makeGrid(),
    stopGrid: makeGrid(),
    problem: null,
  };
  if (facts) {
    for (const h of facts.hazards) gridAdd(facts.hazardGrid, h, h.x, h.z);
    for (const s of facts.stops) gridAdd(facts.stopGrid, s, s.x, s.z);
  }
  const lines = [...tram.values()].sort((a, b) => a.id - b.id);
  const trams = yield* unpackTrams(lines, crosses.sort(byIndex).map(value), known);
  return {
    id: world.graph.id,
    graph: world.graph,
    manifest: world,
    walk: new Map(),
    delivery: new Map(),
    reach: new Map(),
    cells,
    profiles,
    rings,
    props,
    facts,
    closures,
    trams,
  };
}

export function* prepareView(world, previous, requested) {
  if (world.version !== WORLD_VERSION || world.size !== WORLD_SIZE) throw new Error('Unsupported world format');
  const cells = new Map();
  const edges = {};
  const nodes = {};
  const edgeList = [];
  const nodeList = [];
  const complete = new Map();
  const streets = new Map();
  const changes = [];
  const endpoint = (q) =>
    (nodes[q.id] ??= previous?.nodes[q.id] || withFields(CELL_JUNCTION_FIELDS, { ...q, ...rim() }));
  for (const [key, cell] of requested) {
    const { local } = cell;
    if (local.key !== key) throw new Error('Missing world cell ' + key);
    if (local.version !== world.version || local.revision !== world.revision)
      throw new Error('Wrong world version ' + key);
    const members = { local, edges: [], nodes: [] };
    for (const row of cell.edges) {
      const id = row.id;
      members.edges.push(row.ends ? { id } : row);
      if (edges[id]) continue;
      const e = previous?.edges[id] || { ...row, na: endpoint(row.ends[0]), nb: endpoint(row.ends[1]) };
      nodes[e.a] = e.na;
      nodes[e.b] = e.nb;
      streets.set(id, key);
      edges[id] = e;
      edgeList.push(e);
      if (edgeList.length % 32 === 0) yield;
    }
    cells.set(key, members);
    yield;
  }
  for (const [key, cell] of requested) {
    const members = cells.get(key);
    for (const row of cell.nodes) {
      const id = row.id;
      members.nodes.push(row.arms ? { id } : row);
      if (complete.has(id)) continue;
      complete.set(id, key);
      const n = nodes[id];
      if (n.rim) {
        const fields = yield* junction(n, row, edges);
        if (previous?.nodes[id]) changes.push([n, fields]);
        else Object.assign(n, fields);
      }
      yield;
    }
  }
  for (const n of Object.values(nodes)) {
    if (!complete.has(n.id) && !n.rim) changes.push([n, rim()]);
    nodeList.push(n);
    if (nodeList.length % 128 === 0) yield;
  }
  edgeList.sort(byId);
  yield;
  nodeList.sort(byId);
  const data = yield* localObjects(world, cells, nodes, edges, previous?.world.trams);
  for (const [k, e] of edgeList.entries()) {
    if (k % 128 === 127) yield;
    if (e.count && data.facts) data.facts.traffic.set(e.id, e.count);
    if (e.profile) data.profiles.set(e, e.profile);
    if (e.walk) data.walk.set(e, e.walk);
    if (e.delivery) data.delivery.set(e, e.delivery);
    if (e.reachA != null) data.reach.set(e.id + ':a', e.reachA);
    if (e.reachB != null) data.reach.set(e.id + ':b', e.reachB);
    if (e.ringMember) data.rings.add(e);
  }
  yield* prepareMapGrids(edgeList);
  const view = {
    edges,
    nodes,
    edgeList,
    nodeList,
    world: { ...data, owners: { streets, junctions: complete } },
    turnBans: data.closures.list.filter((c) => c.id.startsWith('ban')),
  };
  return () => {
    for (const [n, fields] of changes) Object.assign(n, fields);
    joinTrams(data.trams, edges);
    return view;
  };
}

export function runSlice(job, more) {
  let result;
  do result = job.next();
  while (!result.done && more());
  return result;
}

export function retainCells(view, streets) {
  const keep = new Set();
  const owners = view.world.owners;
  for (const id of streets) {
    const e = view.edges[id];
    if (!e) continue;
    keep.add(owners.streets.get(id));
    for (const node of [e.a, e.b]) if (owners.junctions.has(node)) keep.add(owners.junctions.get(node));
  }
  return keep;
}
