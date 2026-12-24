import { hyp } from '../js/core/util.js';
import { gridAdd, gridNear, makeGrid } from '../js/core/grid.js';
import { inBox, otherEnd } from './street_index.js';

const SNAP_REACH = 22;
const JUNCTION_REACH = 30;
const JOIN_LINK = 32;
const SIGNAL_LINK = 50;
const JOIN_SPAN = 60;
const SIGNALS = 1;
const STRETCH = 100;
export const HOTSPOT_MIN = 3;
export const HOTSPOT_FIELDS = [
  'x',
  'z',
  'count',
  'severe',
  'bike',
  'foot',
  'type',
  'typeCount',
  'typeBike',
  'typeFoot',
  'dark',
  'wet',
  'edge',
  's',
  'nodes',
];
export const SCENE_FIELDS = [
  'spot',
  'count',
  'bike',
  'foot',
  'motorbike',
  'lorry',
  'from',
  'to',
  'workdays',
  'winter',
  'dusk',
  'dark',
  'wet',
];

const degrees = (text) => Number(text.replace(',', '.').match(/^-?\d+(\.\d{1,9})?/)?.[0] ?? NaN);

export function parseAccidents(text, box) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const mark = lines[0].includes(';') ? ';' : ',';
  const names = lines[0].split(mark);
  const column = (...options) => names.findIndex((n) => options.includes(n.trim().toLowerCase()));
  const at = {
    lat: column('ygcswgs84', 'lat'),
    lon: column('xgcswgs84', 'lon'),
    year: column('ujahr'),
    harm: column('ukategorie'),
    type: column('utyp1'),
    kind: column('uart'),
    hour: column('ustunde'),
    weekday: column('uwochentag'),
    month: column('umonat'),
    light: column('ulichtverh'),
    motorbike: column('istkrad'),
    lorry: column('istgkfz'),
    bike: column('istrad'),
    car: column('istpkw'),
    foot: column('istfuss'),
    road: column('iststrassenzustand', 'ustrzustand', 'iststrasse', 'strzustand'),
  };
  const missing = Object.keys(at).filter((k) => at[k] < 0);
  if (missing.length) throw new Error('Accident table without ' + missing.join(', '));
  const out = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(mark);
    if (cells.length < names.length) continue;
    const lat = degrees(cells[at.lat]);
    const lon = degrees(cells[at.lon]);
    if (!inBox(box, lat, lon)) continue;
    out.push({
      lat,
      lon,
      year: +cells[at.year],
      severe: +cells[at.harm] <= 2,
      type: +cells[at.type],
      kind: +cells[at.kind],
      hour: +cells[at.hour],
      weekday: +cells[at.weekday],
      month: +cells[at.month],
      dusk: +cells[at.light] === 1,
      dark: +cells[at.light] === 2,
      wet: +cells[at.road] >= 1,
      bike: cells[at.bike] === '1',
      car: cells[at.car] === '1',
      foot: cells[at.foot] === '1',
      motorbike: cells[at.motorbike] === '1',
      lorry: cells[at.lorry] === '1',
    });
  }
  return out;
}

export function junctions(index) {
  const { nodes } = index.graph;
  const degree = (n) => index.arms(n).filter((e) => e.through).length;
  const group = new Map(nodes.map((_, n) => [n, [n]]).filter(([n]) => degree(n) >= 3));
  const span = (list) =>
    Math.max(...list.flatMap((p) => list.map((q) => hyp(nodes[p][0] - nodes[q][0], nodes[p][1] - nodes[q][1]))));
  const reach = (e) => (nodes[e.a][2] & nodes[e.b][2] & SIGNALS ? SIGNAL_LINK : JOIN_LINK);
  const links = index.edges
    .filter((e) => e.through && e.a !== e.b && e.poly.len <= reach(e) && group.has(e.a) && group.has(e.b))
    .sort((p, q) => p.poly.len - q.poly.len || p.i - q.i);
  for (const { a, b } of links) {
    const one = group.get(a);
    const two = group.get(b);
    if (one === two) continue;
    const all = one.concat(two).sort((p, q) => p - q);
    if (span(all) > JOIN_SPAN) continue;
    for (const n of all) group.set(n, all);
  }
  return group;
}

export function snapAccident(index, point) {
  const reach = SNAP_REACH;
  const slow = point.bike || point.foot;
  return index.near(point.x, point.z, reach, (e) => e.open && !(slow && e.kind === 'motorway'))[0] || null;
}

export function junctionAt(index, groups, hit) {
  const queue = [
    { node: hit.edge.a, left: JUNCTION_REACH - hit.s, via: hit.edge },
    { node: hit.edge.b, left: JUNCTION_REACH - (hit.edge.poly.len - hit.s), via: hit.edge },
  ];
  let best = null;
  while (queue.length) {
    const { node, left, via } = queue.shift();
    if (left < 0) continue;
    if (groups.has(node)) {
      if (!best || left > best.left) best = { left, nodes: groups.get(node) };
      continue;
    }
    const on = index.arms(node).filter((e) => e !== via && e.through);
    if (on.length === 1) queue.push({ node: otherEnd(on[0], node), left: left - on[0].poly.len, via: on[0] });
  }
  return best?.nodes || null;
}

export function pattern(list) {
  const counts = new Map();
  for (const a of list) counts.set(a.type, (counts.get(a.type) || 0) + 1);
  const severe = (type) => list.filter((a) => a.type === type && a.severe).length;
  const [type] = [...counts.keys()].sort((p, q) => counts.get(q) - counts.get(p) || severe(q) - severe(p) || p - q);
  const same = list.filter((a) => a.type === type);
  const number = (rows, key) => rows.filter((a) => a[key]).length;
  return {
    count: list.length,
    severe: number(list, 'severe'),
    bike: number(list, 'bike'),
    foot: number(list, 'foot'),
    type,
    typeCount: same.length,
    typeBike: number(same, 'bike'),
    typeFoot: number(same, 'foot'),
    dark: number(list, 'dark'),
    wet: number(list, 'wet'),
  };
}

const LIKE = {
  crossingBike: (a) => a.type === 3 && a.bike,
  crossingLight: (a) => a.type === 3,
  crossing: (a) => a.type === 3,
  turningBike: (a) => a.type === 2 && a.bike,
  turningFoot: (a) => a.type === 2 && a.foot,
  turning: (a) => a.type === 2,
  following: (a) => a.type === 6,
  pedestrian: (a) => a.foot,
};
const ENOUGH_FOR_HOURS = 4;
const SUNDAY = 1;
const SATURDAY = 7;

export function typicalHours(hours) {
  if (hours.length < ENOUGH_FOR_HOURS) return { from: -1, to: -1 };
  const wanted = Math.ceil((hours.length * 2) / 3);
  const sorted = [...hours].sort((p, q) => p - q);
  let best = null;
  for (let i = 0; i + wanted <= sorted.length; i++) {
    const from = sorted[i];
    const to = sorted[i + wanted - 1] + 1;
    const inside = sorted.filter((h) => h >= from && h < to).length;
    if (!best || to - from < best.to - best.from || (to - from === best.to - best.from && inside > best.inside))
      best = { from, to, inside };
  }
  return { from: best.from, to: best.to };
}

export function sceneOf(list, hint) {
  const same = list.filter(LIKE[hint]);
  const number = (test) => same.filter(test).length;
  return {
    count: same.length,
    bike: number((a) => a.bike),
    foot: number((a) => a.foot),
    motorbike: number((a) => a.motorbike),
    lorry: number((a) => a.lorry),
    ...typicalHours(same.map((a) => a.hour)),
    workdays: number((a) => a.weekday > SUNDAY && a.weekday < SATURDAY),
    winter: number((a) => a.month >= 10 || a.month <= 3),
    dusk: number((a) => a.dusk),
    dark: number((a) => a.dark),
    wet: number((a) => a.wet),
  };
}

export function junctionScenes(spots, trained, isTrained) {
  return trained.flatMap((junction) => {
    const spot = spots.findIndex((s) => isTrained({ kind: 'accidents', ...s }, junction));
    return spot < 0 ? [] : [{ spot, ...sceneOf(spots[spot].list, junction.hint) }];
  });
}

const mean = (list, key) => list.reduce((sum, p) => sum + p[key], 0) / list.length;

function stretches(list) {
  const out = [];
  let rest = list.slice().sort((p, q) => p.hit.s - q.hit.s);
  for (;;) {
    let best = [];
    for (const first of rest) {
      const run = rest.filter((p) => p.hit.s >= first.hit.s && p.hit.s <= first.hit.s + STRETCH);
      if (run.length > best.length) best = run;
    }
    if (best.length < HOTSPOT_MIN) return out;
    out.push(best);
    rest = rest.filter((p) => !best.includes(p));
  }
}

export function accidentHotspots(index, accidents) {
  const groups = junctions(index);
  const atJunction = new Map();
  const onEdge = new Map();
  const add = (map, key, item) => map.set(key, (map.get(key) || []).concat(item));
  let used = 0;
  for (const accident of accidents) {
    if (!accident.car) continue;
    const hit = snapAccident(index, accident);
    if (!hit) continue;
    used++;
    const nodes = junctionAt(index, groups, hit);
    const item = { ...accident, hit };
    if (nodes) add(atJunction, nodes, item);
    else add(onEdge, hit.edge, item);
  }
  const spots = [];
  for (const [nodes, list] of atJunction) {
    if (list.length < HOTSPOT_MIN) continue;
    const at = nodes.map((n) => ({ x: index.graph.nodes[n][0], z: index.graph.nodes[n][1] }));
    spots.push({ x: mean(at, 'x'), z: mean(at, 'z'), ...pattern(list), edge: -1, s: 0, nodes, list });
  }
  for (const [edge, list] of onEdge)
    for (const run of stretches(list)) {
      const s = run.reduce((sum, p) => sum + p.hit.s, 0) / run.length;
      const { x, z } = edge.poly.at(s);
      spots.push({ x, z, ...pattern(run), edge: edge.i, s, nodes: [], list: run });
    }
  spots.sort((p, q) => q.count - p.count || q.severe - p.severe || p.x - q.x || p.z - q.z);
  return { spots, used };
}

export function streetsAt(index, spot) {
  const edges = spot.nodes.length ? spot.nodes.flatMap((n) => index.arms(n)) : [index.edges[spot.edge]];
  const names = new Map();
  for (const e of edges) if (e.name) names.set(e.name, (names.get(e.name) || 0) + 1);
  return [...names].sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1)).map(([name]) => name);
}

export function pointGrid(points) {
  const grid = makeGrid();
  for (const p of points) gridAdd(grid, p, p.x, p.z);
  return (x, z, reach) =>
    gridNear(grid, x, z, reach)
      .map((k) => grid.items[k])
      .map((point) => ({ point, dist: hyp(point.x - x, point.z - z) }))
      .filter((hit) => hit.dist <= reach)
      .sort((p, q) => p.dist - q.dist);
}
