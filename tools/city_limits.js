import { OpenList } from '../js/core/open-list.js';
import { Poly } from '../js/core/util.js';

const RULE_TAGS = ['maxspeed', 'maxspeed:type', 'source:maxspeed', 'zone:traffic', 'zone:maxspeed'];
const TOWN_RULE = /^DE:(urban|living_street|zone:?\d+)$/;
const COUNTRY_RULE = /^DE:(rural|motorway|trunk)$/;
const WALK_TAGS = ['sidewalk', 'sidewalk:both', 'sidewalk:right', 'sidewalk:left'];
const HOMES = /^(residential|living_street)$/;
const THROUGH = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$/;
const SIGN = /(^|[^\d])31[01](?!\d)|city_limit/;
const BESIDE = 15;
const SAME_PLACE = 60;
const CLEAR = 3;
const TOWN = 0;
const COUNTRY = 1;

export const isTownSign = (tags) => SIGN.test(tags?.traffic_sign || '');

export function ruleOf(tags) {
  const rules = RULE_TAGS.map((key) => tags[key] || '');
  if (rules.some((rule) => COUNTRY_RULE.test(rule))) return 'country';
  if (rules.some((rule) => TOWN_RULE.test(rule))) return 'town';
  return null;
}

const walkOf = (tags) => {
  const known = WALK_TAGS.map((key) => tags[key]).filter(Boolean);
  return known.length ? known.some((value) => !/^(no|none)$/.test(value)) : null;
};

export function evidenceOf(tags) {
  const rule = ruleOf(tags);
  if (rule) return rule;
  const limit = tags.maxspeed === 'none' ? 130 : Number(tags.maxspeed) || 0;
  const [lit, dark, walk] = [tags.lit === 'yes', tags.lit === 'no', walkOf(tags)];
  if (/^motorway/.test(tags.highway) || limit >= 80) return 'country';
  if (limit === 70 && (dark || !walk)) return 'country';
  if (HOMES.test(tags.highway)) return limit > 50 ? null : 'town';
  if (!limit && dark && /^(trunk|primary|secondary|tertiary)$/.test(tags.highway)) return 'country';
  return limit > 0 && limit <= 50 && lit && walk ? 'town' : null;
}

function streetPieces(ways, signs) {
  const roads = ways.filter((way) => THROUGH.test(way.tags.highway || ''));
  const cells = new Map();
  const cell = (x, z) => `${Math.floor(x / 100)}|${Math.floor(z / 100)}`;
  const onWay = new Set(roads.flatMap((way) => way.nodes.map((p) => p.id)));
  const beside = signs.filter((sign) => !onWay.has(sign.id));
  const pieces = [];
  if (beside.length)
    for (const way of roads)
      for (let i = 1; i < way.nodes.length; i++) {
        const [a, b] = [way.nodes[i - 1], way.nodes[i]];
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 50) || 1;
        const met = new Set();
        for (let s = 0; s <= steps; s++)
          for (const dx of [-BESIDE, BESIDE])
            for (const dz of [-BESIDE, BESIDE])
              met.add(cell(a.x + ((b.x - a.x) * s) / steps + dx, a.z + ((b.z - a.z) * s) / steps + dz));
        for (const key of met) cells.set(key, [...(cells.get(key) || []), { way, i, a, b }]);
      }
  const added = new Map();
  for (const sign of beside) {
    let best = null;
    for (const seg of cells.get(cell(sign.x, sign.z)) || []) {
      const dx = seg.b.x - seg.a.x;
      const dz = seg.b.z - seg.a.z;
      const t = ((sign.x - seg.a.x) * dx + (sign.z - seg.a.z) * dz) / (dx * dx + dz * dz || 1);
      if (t <= 0 || t >= 1) continue;
      const at = { id: sign.id, x: seg.a.x + dx * t, z: seg.a.z + dz * t };
      const gap = Math.hypot(at.x - sign.x, at.z - sign.z);
      if (gap <= BESIDE && !(best?.gap <= gap)) best = { gap, seg, t, at };
    }
    if (!best) continue;
    const list = added.get(best.seg.way) || added.set(best.seg.way, []).get(best.seg.way);
    list.push(best);
    onWay.add(sign.id);
  }
  for (const way of roads) {
    const extra = (added.get(way) || []).sort((p, q) => p.seg.i - q.seg.i || p.t - q.t);
    const line = way.nodes.flatMap((p, i) => [...extra.filter((q) => q.seg.i === i).map((q) => q.at), p]);
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      pieces.push({ way, a, b, len: Math.hypot(b.x - a.x, b.z - a.z) });
    }
  }
  const at = new Map();
  pieces.forEach((piece, k) => {
    for (const p of [piece.a, piece.b]) at.set(p.id, [...(at.get(p.id) || []), k]);
  });
  return { pieces, at, signs: signs.map((sign) => sign.id).filter((id) => onWay.has(id)) };
}

function borders({ pieces, at, signs }) {
  const all = new Set(signs);
  const kept = new Set();
  const dropped = new Set();
  for (const id of [...all].sort()) {
    if (dropped.has(id) || at.get(id)?.length !== 2) continue;
    kept.add(id);
    for (const start of at.get(id)) {
      let [here, piece, gone] = [id, start, 0];
      while (gone < SAME_PLACE) {
        gone += pieces[piece].len;
        here = pieces[piece].a.id === here ? pieces[piece].b.id : pieces[piece].a.id;
        const next = at.get(here).filter((k) => k !== piece);
        if (gone <= SAME_PLACE && all.has(here) && !kept.has(here)) dropped.add(here);
        if (next.length !== 1) break;
        [piece] = next;
      }
    }
  }
  return kept;
}

export function townLimits(ways, signs, { evidence = evidenceOf } = {}) {
  const net = streetPieces(ways, signs);
  const { pieces, at } = net;
  const cut = borders(net);
  const dist = new Float64Array(pieces.length * 2).fill(Infinity);
  const open = new OpenList();
  const relax = (state, d) => {
    if (d >= dist[state]) return;
    dist[state] = d;
    open.push(state, d);
  };
  pieces.forEach(({ way }, k) => {
    const side = evidence(way.tags, way);
    if (side) relax(k * 2 + (side === 'country' ? COUNTRY : TOWN), 0);
  });
  while (open.size) {
    const state = open.pop();
    const { d } = open;
    if (d > dist[state]) continue;
    const k = state >> 1;
    const side = state & 1;
    for (const p of [pieces[k].a, pieces[k].b]) {
      const next = cut.has(p.id) ? 1 - side : side;
      for (const other of at.get(p.id))
        if (other !== k) relax(other * 2 + next, d + (pieces[k].len + pieces[other].len) / 2);
    }
  }
  const found = new Map();
  pieces.forEach(({ way, a, b, len }, k) => {
    const town = dist[k * 2 + TOWN];
    const country = dist[k * 2 + COUNTRY];
    const outside = country < town;
    const sure = Math.max(town, country) > CLEAR * Math.min(town, country) || Math.min(town, country) === 0;
    if (!found.has(way.id)) found.set(way.id, []);
    found.get(way.id).push({ a, b, len, outside, sure });
  });
  return { found, borders: cut.size };
}

export function edgeLimits(ways, signs, edges) {
  const { found } = townLimits(ways, signs);
  const lines = new Map();
  const lineOf = (id) => {
    if (!lines.has(id)) {
      const pieces = found.get(id);
      const ends = [];
      pieces.reduce((sum, { len }) => (ends.push(sum + len), sum + len), 0);
      lines.set(id, { poly: new Poly([pieces[0].a, ...pieces.map((piece) => piece.b)]), pieces, ends });
    }
    return lines.get(id);
  };
  const out = { outside: [], unsure: [] };
  edges.forEach((edge, i) => {
    const ids = (edge.ways || []).filter((id) => found.has(id));
    if (!ids.length) return;
    const line = new Poly(edge.pts);
    const count = Math.max(1, Math.ceil(line.len / 10));
    let [outside, sure] = [0, 0];
    for (let k = 0; k < count; k++) {
      const p = line.at((line.len * (k + 0.5)) / count);
      let best = null;
      for (const id of ids) {
        const way = lineOf(id);
        const { s, dist } = way.poly.project(p.x, p.z);
        if (!(best?.dist <= dist)) best = { s, dist, way };
      }
      const at = best.way.ends.findIndex((end) => best.s <= end);
      const piece = best.way.pieces.at(at);
      outside += piece.outside ? 1 : 0;
      sure += piece.sure ? 1 : 0;
    }
    if (outside > count / 2) out.outside.push(i);
    if (sure <= count / 2) out.unsure.push(i);
  });
  return out;
}
