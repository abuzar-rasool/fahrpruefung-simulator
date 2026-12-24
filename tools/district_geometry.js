import clip from 'polygon-clipping';
import { clipRing, cutPart, sidesOf } from '../js/core/house-cuts.js';
import { offsetPts } from '../js/render/stream-mesh.js';
import { addAll } from '../js/core/util.js';

const cross = (a, b, p) => (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
function area(poly) {
  let total = 0;
  for (let i = 2; i < poly.length; i++) total += cross(poly[0], poly[i - 1], poly[i]);
  return Math.abs(total) * 0.5;
}
const polygon = (foot) => [foot.map((p) => [p.x, p.z])];
const points = (ring) => ring.slice(0, -1).map(([x, z]) => ({ x, z }));
const overlapArea = (polys) =>
  polys.reduce(
    (total, [outer, ...holes]) => total + area(points(outer)) - holes.reduce((n, h) => n + area(points(h)), 0),
    0,
  );
function surface(foot, item) {
  const x = foot.map((p) => p.x);
  const z = foot.map((p) => p.z);
  return { x0: Math.min(...x), x1: Math.max(...x), z0: Math.min(...z), z1: Math.max(...z), foot, item };
}
function grid() {
  const cells = new Map();
  function each(s, visit) {
    for (let i = Math.floor(s.x0 / 32); i <= Math.floor(s.x1 / 32); i++)
      for (let j = Math.floor(s.z0 / 32); j <= Math.floor(s.z1 / 32); j++) visit(i + ',' + j);
  }
  return {
    add(s) {
      each(s, (k) => {
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(s);
      });
    },
    overlaps(foot) {
      const s = surface(foot);
      const near = new Set();
      each(s, (k) => {
        for (const q of cells.get(k) || []) if (s.x1 > q.x0 && s.x0 < q.x1 && s.z1 > q.z0 && s.z0 < q.z1) near.add(q);
      });
      const result = [];
      if (!near.size) return result;
      const poly = polygon(foot);
      for (const q of near) {
        q.poly ??= polygon(q.foot);
        const region = clip.intersection(poly, q.poly);
        const m2 = overlapArea(region);
        if (m2 > 1e-6) result.push({ item: q.item, m2, region });
      }
      return result;
    },
  };
}

const round = (v) => Math.round(v * 100) / 100;
function height(g) {
  let top = 0;
  for (const ring of g.rec[3]) for (let i = 1; i < ring.length; i += 3) top = Math.max(top, ring[i]);
  return top / 10;
}

export function combineBuildings(osm, measured, { fillGaps = true } = {}) {
  const index = grid();
  const official = measured.filter((g) => !g.bridge);
  for (const g of measured) index.add(surface(g.foot, g));
  const facades = new Map();
  const fallback = [];
  const errors = {};
  let partial = 0;
  let matched = 0;
  for (const g of osm) {
    const all = index.overlaps(g.foot).sort((a, b) => b.m2 - a.m2);
    const hits = all.filter((h) => !h.item.bridge);
    const coverage = hits.reduce((s, h) => s + h.m2, 0);
    const size = area(g.foot);
    if (coverage <= Math.min(0.5, size * 0.02)) {
      const underBridge = all.reduce((s, h) => s + h.m2, 0) - coverage > size * 0.5;
      if (!underBridge || g.heightSource !== 'estimated') fallback.push(g);
      continue;
    }
    if (coverage < size * 0.7) {
      partial++;
      continue;
    }
    matched++;
    for (const { item, m2 } of hits) {
      if (m2 < 0.8 * area(item.foot)) continue;
      if (facades.has(item)) facades.set(item, 0);
      else facades.set(item, g.facade);
    }
    const best = hits[0];
    if (best.m2 < 0.7 * size || best.m2 < 0.7 * area(best.item.foot)) continue;
    (errors[g.heightSource] ??= []).push(Math.abs(height(best.item) - height(g)));
  }
  const heightDifferences = {};
  for (const [key, a] of Object.entries(errors)) {
    a.sort((x, y) => x - y);
    heightDifferences[key] = {
      samples: a.length,
      medianMetres: round(a[Math.floor(a.length * 0.5)]),
      p90Metres: round(a[Math.floor(a.length * 0.9)]),
    };
  }
  const parts = official
    .map((g) => (facades.get(g) ? { ...g, facade: facades.get(g) } : g))
    .concat(fillGaps ? fallback : []);
  return {
    parts,
    missing: fillGaps ? [] : fallback,
    summary: {
      osm: osm.length,
      officialParts: official.length,
      matched,
      partial,
      osmFallback: parts.length - official.length,
      heightDifferences,
    },
  };
}

export function roadSurvey(edges) {
  const index = grid();
  for (const e of edges) {
    const line = e.poly.p;
    const pad = (e.sw || 0) + 0.25;
    const left = offsetPts(line, -e.hw - pad);
    const right = offsetPts(line, e.hw + pad);
    for (const [kind, w] of [
      ['road', e.hw],
      ['walk', e.hw + (e.sw || 0)],
    ]) {
      if (kind === 'walk' && !e.sw) continue;
      const a = offsetPts(line, -w);
      const b = offsetPts(line, w);
      for (let i = 1; i < line.length; i++)
        index.add(
          surface([a[i - 1], a[i], b[i], b[i - 1]], {
            edge: e,
            street: e.street || e.id,
            kind,
            cut: polygon([left[i - 1], left[i], right[i], right[i - 1]]),
            strip: [line[i - 1].x, line[i - 1].z, line[i].x, line[i].z, e.hw + pad],
          }),
        );
    }
  }
  return (parts) => {
    const issues = [];
    let pavementOnly = 0;
    const blocks = {};
    for (const g of parts) {
      const foot = g.foot.map((p) => ({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 }));
      const hits = index.overlaps(foot);
      const road = hits.filter((h) => h.item.kind === 'road').sort((a, b) => b.m2 - a.m2);
      if (road.length)
        issues.push({
          id: g.id,
          x: round(g.c.x),
          z: round(g.c.z),
          street: road[0].item.street,
          m2: round(road.reduce((s, h) => s + h.m2, 0)),
          part: g,
          cuts: road.map((h) => h.item.cut),
          strips: road.map((h) => h.item.strip),
        });
      else if (hits.length) {
        pavementOnly++;
        for (const {
          item: { edge },
          region,
        } of hits) {
          for (const [ring] of region) {
            let from = Infinity;
            let to = -Infinity;
            let side = 0;
            for (const p of points(ring)) {
              const { s } = edge.poly.project(p.x, p.z);
              const q = edge.poly.at(s);
              side += (p.z - q.z) * q.dx - (p.x - q.x) * q.dz;
              from = Math.min(from, s);
              to = Math.max(to, s);
            }
            (blocks[edge.id] ??= []).push([Math.sign(side), round(from - 0.8), round(to + 0.8)]);
          }
        }
      }
    }
    return { issues: issues.sort((a, b) => b.m2 - a.m2), pavementOnly, blocks };
  };
}

function setback(g, cuts) {
  const base = polygon(g.foot);
  const rest = clip.difference(base, ...cuts);
  const [use, box, walls, roofs] = g.rec;
  const [x, z] = box;
  const pack = (p, h) => [Math.round((p.x - x) * 10), h, Math.round((p.z - z) * 10)];
  const bottom = 48;
  const high = roofs.length > 0 && roofs.every((r) => r.every((n, i) => i % 3 !== 1 || n > bottom));
  const results = [];
  for (const [ring, ...holes] of rest) {
    if (holes.length) return null;
    const foot = points(ring);
    if (area(foot) < 0.4) continue;
    const top = high ? bottom : Math.round(height(g) * 10);
    const lower = foot.map((a, i) => {
      const b = foot[(i + 1) % foot.length];
      return [...pack(a, -3), ...pack(a, top), ...pack(b, top), ...pack(b, -3)];
    });
    results.push({
      ...g,
      foot,
      rec: [
        use,
        box,
        lower,
        [
          foot
            .map((p) => pack(p, top))
            .reverse()
            .flat(),
        ],
      ],
    });
  }
  if (!high) return results;
  if (!results.length) return Math.min(box[2], box[3]) <= 0.5 ? [] : null;
  const upper = walls.map((r) => r.map((v, i) => (i % 3 === 1 && v < 0 ? bottom : v)));
  for (const [ring] of clip.intersection(base, clip.union(...cuts)))
    upper.push(points(ring).flatMap((p) => pack(p, bottom)));
  addAll(results[0].rec[2], upper);
  results[0].rec[3] = roofs;
  for (const g of results.slice(1)) g.rec[3] = [];
  return results;
}

export function fitBuildings(parts, survey) {
  const before = survey(parts);
  const changes = new Map();
  const adjustments = [];
  for (const { part, cuts, ...details } of before.issues) {
    const next = setback(part, cuts);
    if (next && !survey(next).issues.length) {
      changes.set(part, next);
      adjustments.push({ ...details, action: next.length ? 'setback' : 'omit' });
    }
  }
  const fitted = parts.flatMap((g) => changes.get(g) ?? [g]);
  const after = survey(fitted);
  const remaining = after.issues.map(({ id, x, z, street, m2 }) => ({ id, x, z, street, m2 }));
  return {
    parts: fitted,
    blocks: after.blocks,
    unresolved: new Set(after.issues.map((i) => i.part)),
    report: { before: before.issues.length, adjustments, remaining, pavementOnly: after.pavementOnly },
  };
}

const STRIPS = { most: 6, lost: 3, spare: 5 };

const outside = (feet, strip) =>
  feet
    .flatMap((foot) => sidesOf(strip).map((line) => clipRing(foot, line).ring))
    .filter((foot) => foot.length > 2 && area(foot) >= 0.4);

function stripsFor(part, survey) {
  const strips = [];
  let feet = [part.foot];
  let issues = survey([part]).issues;
  const limit = issues[0].m2 * STRIPS.lost + STRIPS.spare;
  while (issues.length && strips.length < STRIPS.most) {
    const strip = issues[0].strips[0].map((v) => Math.round(v * 10) / 10);
    strip[4] = Math.ceil(issues[0].strips[0][4] * 10) / 10;
    strips.push(strip);
    feet = outside(feet, strip);
    ({ issues } = survey(feet.map((foot) => ({ ...part, foot }))));
  }
  const left = feet.reduce((sum, foot) => sum + area(foot), 0);
  if (issues.length || area(part.foot) - left > limit) return null;
  if (!cutPart(part.rec, strips) && left > 1) return null;
  return { strips, feet };
}

export function stripBuildings(parts, survey) {
  const before = survey(parts);
  const strips = new Map();
  const pieces = new Map();
  const adjustments = [];
  for (const { part, id, x, z, street, m2 } of before.issues) {
    const made = stripsFor(part, survey);
    if (!made) continue;
    strips.set(part, made.strips);
    pieces.set(part, made.feet);
    adjustments.push({ id, x, z, street, m2, action: made.feet.length ? 'strip' : 'omit' });
  }
  const after = survey(parts.flatMap((g) => (pieces.has(g) ? pieces.get(g).map((foot) => ({ ...g, foot })) : [g])));
  return {
    strips,
    unresolved: new Set(after.issues.map((i) => i.part)),
    report: {
      before: before.issues.length,
      adjustments,
      remaining: after.issues.map(({ id, x, z, street, m2 }) => ({ id, x, z, street, m2 })),
      pavementOnly: after.pavementOnly,
    },
  };
}

export function gapsNearRoads(missing, edges, reach = 30) {
  const cells = new Set();
  const put = (x, z) => cells.add(Math.floor(x / reach) + ',' + Math.floor(z / reach));
  for (const e of edges) for (let s = 0; s <= e.len; s += reach / 3) put(...Object.values(e.poly.at(s)).slice(0, 2));
  const near = ({ x, z }) => {
    const [i, j] = [Math.floor(x / reach), Math.floor(z / reach)];
    return [-1, 0, 1].some((a) => [-1, 0, 1].some((b) => cells.has(i + a + ',' + (j + b))));
  };
  const houses = missing.filter((g) => area(g.foot) >= 30);
  return {
    parts: missing.length,
    houses: houses.length,
    nearRoads: houses.filter((g) => near(g.c)).length,
    largest: houses
      .filter((g) => near(g.c))
      .sort((a, b) => area(b.foot) - area(a.foot))
      .slice(0, 20)
      .map((g) => ({ way: g.id, x: Math.round(g.c.x), z: Math.round(g.c.z), m2: Math.round(area(g.foot)) })),
  };
}
