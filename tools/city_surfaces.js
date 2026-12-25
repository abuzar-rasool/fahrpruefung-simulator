import { Poly } from '../js/core/util.js';

export const SURFACES = {
  asphalt: ['asphalt', 'concrete', 'chipseal'],
  paving: ['paving_stones', 'paving_stones:lanes', 'bricks', 'brick', 'grass_paver'],
  cobbles: ['sett', 'cobblestone', 'unhewn_cobblestone', 'cobblestone:flattened'],
  poor: [
    'concrete:plates',
    'concrete:lanes',
    'unpaved',
    'compacted',
    'fine_gravel',
    'gravel',
    'pebblestone',
    'ground',
    'dirt',
    'earth',
    'grass',
    'mud',
    'sand',
  ],
};
const ROUGH = ['bad', 'very_bad', 'horrible', 'very_horrible', 'impassable'];
export const BUMP_KINDS = ['bump', 'hump', 'table', 'cushion'];

const NAME_OF = new Map(Object.entries(SURFACES).flatMap(([name, values]) => values.map((v) => [v, name])));
const STEP = 4;
const REACH = 15;
const RAISED_STRETCH = 30;
const SAME_BUMP = 8;

export function surfaceName(tags) {
  const name = NAME_OF.get(tags.surface);
  return name !== 'cobbles' && ROUGH.includes(tags.smoothness) ? 'poor' : name;
}

const LIT = { yes: ['yes', 'automatic', 'limited', 'interval', 'sunset-sunrise', '24/7'], no: ['no', 'disused'] };
export const litName = (tags) => Object.keys(LIT).find((name) => LIT[name].includes(tags.lit));

export const bumpKind = (tags) => BUMP_KINDS.find((kind) => tags?.traffic_calming === kind);

function edgesByName(ways, edges, nameOf) {
  const lines = new Map(ways.map((way) => [way.id, way]));
  const polys = new Map();
  const polyOf = (id) => polys.get(id) || polys.set(id, new Poly(lines.get(id).nodes)).get(id);
  const out = {};
  edges.forEach((edge, i) => {
    const ids = (edge.ways || []).filter((id) => lines.has(id));
    if (!ids.some((id) => nameOf(lines.get(id).tags))) return;
    const line = new Poly(edge.pts);
    const count = Math.max(1, Math.ceil(line.len / STEP));
    const share = new Map();
    for (let k = 0; k < count; k++) {
      const p = line.at((line.len * (k + 0.5)) / count);
      const gaps = ids.map((id) => polyOf(id).project(p.x, p.z).dist);
      const name = nameOf(lines.get(ids[gaps.indexOf(Math.min(...gaps))]).tags);
      share.set(name, (share.get(name) || 0) + 1);
    }
    const [name, most] = [...share].sort((a, b) => b[1] - a[1])[0];
    if (name && most > count / 2) (out[name] ??= []).push(i);
  });
  return out;
}

export const edgeLights = (ways, edges) => {
  const { yes = [], no = [] } = edgesByName(ways, edges, litName);
  return { yes, no };
};

export function edgeSurfaces(ways, edges) {
  const out = edgesByName(ways, edges, surfaceName);
  delete out.asphalt;
  return Object.fromEntries(Object.keys(SURFACES).flatMap((name) => (out[name] ? [[name, out[name]]] : [])));
}

export function speedBumps(ways, edges, at = (p) => [p.x, p.z]) {
  const onWay = new Map();
  edges.forEach((edge, i) => {
    for (const id of edge.ways || []) onWay.set(id, [...(onWay.get(id) || []), i]);
  });
  const polys = new Map();
  const polyOf = (i) => polys.get(i) || polys.set(i, new Poly(edges[i].pts)).get(i);
  const found = [];
  const place = (way, p, kind) => {
    let best = null;
    for (const i of onWay.get(way.id) || []) {
      const { s, dist } = polyOf(i).project(p.x, p.z);
      if (dist <= REACH && !(best?.dist <= dist)) best = { i, s, dist, kind };
    }
    if (best) found.push(best);
  };
  const done = new Set();
  for (const way of ways) {
    for (const p of way.nodes)
      if (p.bump && !done.has(p.id)) {
        done.add(p.id);
        place(way, p, p.bump);
      }
    const kind = bumpKind(way.tags);
    const line = kind && new Poly(way.nodes);
    if (kind && line.len <= RAISED_STRETCH) place(way, line.at(line.len / 2), kind);
  }
  found.sort((a, b) => a.i - b.i || a.s - b.s || BUMP_KINDS.indexOf(a.kind) - BUMP_KINDS.indexOf(b.kind));
  const kept = [];
  for (const b of found) {
    const last = kept.at(-1);
    if (last?.i !== b.i || last.kind !== b.kind || b.s - last.s > SAME_BUMP) kept.push(b);
  }
  return kept.map(({ i, s, kind }) => [i, kind, ...at(polyOf(i).at(s))]);
}
