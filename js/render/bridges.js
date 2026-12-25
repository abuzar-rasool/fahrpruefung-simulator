import { heightAt } from '../core/levels.js';
import { Poly } from '../core/util.js';

export const BRIDGE = {
  deck: 1.1,
  slope: 1.5,
  wall: 0.5,
  clear: 4.7,
  over: 1.3,
  lower: 2,
  pierGap: 32,
  pier: 0.9,
  margin: 0.3,
  rail: 1,
  post: 4,
  parapet: 1.1,
  low: 0.15,
  piece: 0.5,
  cap: 0.3,
  flat: 0.5,
  walk: 0.13,
  gap: 2,
  shortest: 2,
  beside: 0.2,
};
const COLOUR = {
  fascia: 0xbdb9b0,
  under: 0xaab3c6,
  abutment: 0xb3afa6,
  wall: 0xb8b4ab,
  slope: 0x6a8a43,
  ballast: 0x8d867b,
  parapet: 0xcfccc4,
  pier: 0xc2beb5,
  rail: 0x8f959b,
  post: 0x6f757b,
};

export function flatBridges(edge, profile) {
  const from = edge.na.arms.length > 2 ? edge.trimA || 0 : 0;
  const to = edge.len - (edge.nb.arms.length > 2 ? edge.trimB || 0 : 0);
  return (edge.levels || [])
    .filter(([a, b, level]) => level > 0 && [a, (a + b) / 2, b].every((s) => heightAt(profile, s) < BRIDGE.flat))
    .map(([a, b]) => [Math.max(a, from), Math.min(b, to)])
    .filter(([a, b]) => b - a >= BRIDGE.shortest);
}

const within = (s, runs) => runs.find(([a, b]) => s > a && s < b);

function kindOf(span, covered, a, b) {
  if (covered) return 'over';
  if (span) return span[2] > 0 ? 'deck' : 'tunnel';
  return (a.y || 0) + (b.y || 0) > 0 ? 'fill' : 'cut';
}

export function bridgeSections(edge, line, profile, spans = [], over = []) {
  const width = edge.hw + (edge.sw || 0) + 0.32;
  const left = line.offset(-width).p;
  const right = line.offset(width).p;
  const sections = [];
  for (let k = 1; k < line.p.length; k++) {
    const s0 = line.cum[k - 1];
    const s1 = line.cum[k];
    const s = (s0 + s1) / 2;
    const a = profile[k - 1];
    const b = profile[k];
    const span = within(s, spans);
    const covered = !span && !!within(s, over);
    if (Math.max(Math.abs(a.y || 0), Math.abs(b.y || 0)) < 0.02 && !covered) continue;
    const point = (p, y) => [p.x, y || 0, p.z];
    sections.push({
      s,
      s0,
      s1,
      kind: kindOf(span, covered, a, b),
      level: span ? span[2] : 0,
      junction: (edge.na.arms.length > 2 && s < edge.trimA) || (edge.nb.arms.length > 2 && s > edge.len - edge.trimB),
      ring: [point(left[k - 1], a.y), point(left[k], b.y), point(right[k], b.y), point(right[k - 1], a.y)],
      wl: [0, 0],
      wr: [0, 0],
    });
  }
  sections.forEach((sec, i) => {
    const prev = sections[i - 1];
    const next = sections[i + 1];
    sec.startA = !prev || prev.s1 < sec.s0 - 0.01 || prev.kind !== sec.kind;
    sec.endB = !next || next.s0 > sec.s1 + 0.01 || next.kind !== sec.kind;
  });
  return sections;
}

export function heightLine(road) {
  const cum = [0];
  for (let k = 1; k < road.pts.length; k++)
    cum.push(cum[k - 1] + Math.hypot(road.pts[k].x - road.pts[k - 1].x, road.pts[k].z - road.pts[k - 1].z));
  return (s) => {
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (cum[m] <= s) lo = m;
      else hi = m;
    }
    const t = Math.min(1, Math.max(0, (s - cum[lo]) / (cum[hi] - cum[lo] || 1)));
    return (road.pts[lo].y || 0) * (1 - t) + (road.pts[hi].y || 0) * t;
  };
}

const HAIR = 1e-6;

export function lowerRoads(roads, index, size) {
  const lines = new Map();
  const lineOf = (i) => {
    if (!lines.has(i)) {
      const road = roads[i];
      const poly = new Poly(road.pts);
      const low = Math.min(...road.pts.map((p) => p.y || 0)) - HAIR;
      lines.set(i, { road, poly, boxes: poly.boxes(), y: heightLine(road), low, reach: road.hw + (road.sw || 0) });
    }
    return lines.get(i);
  };
  const near = { gap: Infinity, dx: 1, dz: 0 };
  let tile = [NaN, NaN];
  let nearby = [];
  const check = (self, x, z, y, pad) => {
    near.gap = Infinity;
    const i = Math.floor(x / size);
    const j = Math.floor(z / size);
    if (i !== tile[0] || j !== tile[1]) {
      tile = [i, j];
      nearby = [...(index.get(i + ',' + j)?.roads || [])].filter((k) => !roads[k].lot).map(lineOf);
    }
    for (const line of nearby) {
      if (line.low > y - BRIDGE.lower || line.road === self) continue;
      const { reach } = line;
      const at = line.poly.project(x, z, line.boxes, reach + Math.min(pad + 20, near.gap) + HAIR);
      if (at.dist > reach + pad + 20) continue;
      if (line.y(at.s) > y - BRIDGE.lower) continue;
      if (at.dist - reach < near.gap) {
        const q = line.poly.at(at.s);
        near.gap = at.dist - reach;
        near.dx = q.dx;
        near.dz = q.dz;
      }
    }
    return near.gap;
  };
  check.near = near;
  return check;
}

function slopeWidths(road, lower) {
  for (const sec of road.sections) {
    if (sec.kind !== 'fill') continue;
    const [l0, l1, r1, r0] = sec.ring;
    const width = (p) => {
      const y = p[1];
      const want = y * BRIDGE.slope;
      const w = Math.min(want, lower(road, p[0], p[2], y + BRIDGE.lower, want) - 0.4);
      return w < y * BRIDGE.wall ? 0 : w;
    };
    sec.wl = [width(l0), width(l1)];
    sec.wr = [width(r0), width(r1)];
  }
  road.sections.forEach((sec, i) => {
    if (sec.kind !== 'deck') return;
    const prev = road.sections[i - 1];
    const next = road.sections[i + 1];
    const near = (other, s) => other && other.kind === 'fill' && Math.abs(s) < 0.01;
    sec.wings = [
      near(prev, prev && prev.s1 - sec.s0) ? [prev.wl[1], prev.wr[1]] : null,
      near(next, next && next.s0 - sec.s1) ? [next.wl[0], next.wr[0]] : null,
    ];
  });
}

function insideRing(ring, x, z) {
  const sides = ring.map(([ax, , az], k) => {
    const [bx, , bz] = ring[(k + 1) % ring.length];
    return (bx - ax) * (z - az) - (bz - az) * (x - ax);
  });
  return sides.every((v) => v >= -0.01) || sides.every((v) => v <= 0.01);
}

function openEdges(sec, others) {
  const [a, b, c, d] = sec.ring;
  const mix = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t);
  const open = [];
  for (const [p, q] of [[a, b], [c, d], ...(sec.startA ? [[d, a]] : []), ...(sec.endB ? [[b, c]] : [])]) {
    const parts = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[2] - p[2]) / BRIDGE.piece));
    let from = null;
    for (let k = 0; k <= parts; k++) {
      const [x, , z] = mix(p, q, (k + 0.5) / parts);
      const free = k < parts && !others.some((other) => insideRing(other.ring, x, z));
      if (free) from ??= k;
      else if (from !== null) {
        open.push([mix(p, q, from / parts), mix(p, q, k / parts)]);
        from = null;
      }
    }
  }
  return open;
}

function lowJunctionEdges(roads, nodes) {
  for (const n of nodes) {
    if (n.arms.length < 3) continue;
    const near = n.arms.flatMap(({ r, end }) => {
      const road = roads[r];
      return (road.sections || []).filter(
        (sec) => sec.kind === 'cut' && (end ? sec.s1 > road.len - road.trimB - 5 : sec.s0 < road.trimA + 5),
      );
    });
    for (const sec of near)
      if (sec.junction && Math.min(...sec.ring.map((p) => p[1])) < -BRIDGE.low)
        sec.open = openEdges(
          sec,
          near.filter((other) => other !== sec),
        );
  }
}

export function embankments(roads, nodes, index, size) {
  const lower = lowerRoads(roads, index, size);
  for (const road of roads) if (road.sections) slopeWidths(road, lower);
  lowJunctionEdges(roads, nodes);
  const deckEnd = (road, end) => {
    const list = road.sections || [];
    const sec = end ? list.at(-1) : list[0];
    if (!sec || sec.kind !== 'deck') return null;
    if (end ? sec.s1 < road.len - 0.5 : sec.s0 > 0.5) return null;
    return sec;
  };
  for (const n of nodes) {
    const decks = n.arms.map(({ r, end }) => deckEnd(roads[r], end));
    n.arms.forEach(({ end }, k) => {
      const sec = decks[k];
      if (!sec || !decks.some((d, m) => d && m !== k)) return;
      if (end) sec.endB = false;
      else sec.startA = false;
    });
  }
}

function outward(inner, outer, d) {
  const dx = outer[0] - inner[0];
  const dz = outer[2] - inner[2];
  const L = Math.hypot(dx, dz) || 1;
  return (p, y) => [p[0] + (dx / L) * d, y, p[2] + (dz / L) * d];
}

const at = (p, y) => [p[0], y, p[2]];
const rim = (p) => at(p, p[1] - 0.09);

function abutment(g, l, r, wings) {
  const y = Math.min(l[1], r[1]);
  const bottom = y - BRIDGE.deck;
  const [wl, wr] = wings || [l[1] * BRIDGE.slope, r[1] * BRIDGE.slope];
  g.color(COLOUR.abutment);
  g.quad(at(l, -0.1), at(r, -0.1), at(r, bottom), at(l, bottom));
  if (wl > 0) g.tri(at(l, -0.1), outward(r, l, wl)(l, -0.1), rim(l));
  if (wr > 0) g.tri(at(r, -0.1), rim(r), outward(l, r, wr)(r, -0.1));
}

function deckFaces(g, sec) {
  const [a, b, c, d] = sec.ring;
  const down = (p) => at(p, p[1] - BRIDGE.deck);
  g.color(COLOUR.fascia);
  g.quad(rim(a), rim(d), rim(c), rim(b));
  if (!sec.junction) {
    g.quad(at(a, a[1] + 0.02), at(b, b[1] + 0.02), down(b), down(a));
    g.quad(at(c, c[1] + 0.02), at(d, d[1] + 0.02), down(d), down(c));
  }
  g.color(COLOUR.under);
  g.quad(down(d), down(c), down(b), down(a));
  if (sec.startA) abutment(g, a, d, sec.wings?.[0]);
  if (sec.endB) abutment(g, b, c, sec.wings?.[1]);
}

function fillFaces(g, sec) {
  const [a, b, c, d] = sec.ring;
  g.color(COLOUR.wall);
  g.quad(rim(a), rim(d), rim(c), rim(b));
  if (sec.junction) return;
  for (const [p0, p1, q0, q1, w] of [
    [a, b, d, c, sec.wl],
    [d, c, a, b, sec.wr],
  ]) {
    if (w[0] > 0 && w[1] > 0) {
      g.color(COLOUR.slope);
      g.quad(rim(p0), rim(p1), outward(q1, p1, w[1])(p1, -0.04), outward(q0, p0, w[0])(p0, -0.04));
    } else {
      g.color(COLOUR.wall);
      g.quad(rim(p0), rim(p1), at(p1, -0.12), at(p0, -0.12));
    }
  }
}

function cutFaces(g, sec) {
  const [a, b, c, d] = sec.ring;
  g.color(COLOUR.wall);
  g.quad(rim(a), rim(d), rim(c), rim(b));
  for (const [p, q] of sec.open || []) g.quad(rim(p), rim(q), at(q, 0.2), at(p, 0.2));
  if (sec.junction) return;
  g.quad(rim(a), rim(b), at(b, 0.2), at(a, 0.2));
  g.quad(rim(c), rim(d), at(d, 0.2), at(c, 0.2));
}

function tunnelFaces(g, sec) {
  const [a, b, c, d] = sec.ring;
  g.color(COLOUR.wall);
  g.quad(rim(a), rim(d), rim(c), rim(b));
  g.quad(rim(a), rim(b), at(b, -0.07), at(a, -0.07));
  g.quad(rim(c), rim(d), at(d, -0.07), at(c, -0.07));
  g.color(0x858580);
  g.quad(at(a, -0.45), at(b, -0.45), at(c, -0.45), at(d, -0.45));
  if (sec.startA) g.quad(at(a, -0.06), at(d, -0.06), at(d, -0.45), at(a, -0.45));
  if (sec.endB) g.quad(at(b, -0.06), at(c, -0.06), at(c, -0.45), at(b, -0.45));
}

function overFaces(g, sec) {
  const [a, b, c, d] = sec.ring;
  const lo = BRIDGE.clear;
  const hi = lo + BRIDGE.over;
  const wall = [outward(d, a, 0.6)(a, 0), outward(c, b, 0.6)(b, 0), outward(b, c, 0.6)(c, 0), outward(a, d, 0.6)(d, 0)];
  const edge = [outward(d, a, 1.6)(a, 0), outward(c, b, 1.6)(b, 0), outward(b, c, 1.6)(c, 0), outward(a, d, 1.6)(d, 0)];
  const ground = [a, b, c, d].map((p) => at(p, 0));
  g.color(COLOUR.wall);
  for (const [p, q] of [
    [0, 1],
    [3, 2],
  ]) {
    g.quad(ground[p], ground[q], at(ground[q], lo), at(ground[p], lo));
    g.quad(wall[p], wall[q], at(wall[q], lo), at(wall[p], lo));
  }
  for (const [flag, p, q] of [
    [sec.startA, 0, 3],
    [sec.endB, 1, 2],
  ]) {
    if (!flag) continue;
    for (const k of [p, q]) g.quad(ground[k], wall[k], at(wall[k], lo), at(ground[k], lo));
    g.color(COLOUR.fascia);
    g.quad(at(edge[p], lo), at(edge[q], lo), at(edge[q], hi), at(edge[p], hi));
    g.color(COLOUR.wall);
  }
  g.color(COLOUR.fascia);
  g.quad(at(edge[0], lo), at(edge[1], lo), at(edge[1], hi), at(edge[0], hi));
  g.quad(at(edge[3], lo), at(edge[2], lo), at(edge[2], hi), at(edge[3], hi));
  g.color(COLOUR.under);
  g.quad(at(edge[0], lo), at(edge[3], lo), at(edge[2], lo), at(edge[1], lo));
  g.color(COLOUR.ballast);
  g.quad(at(edge[0], hi), at(edge[1], hi), at(edge[2], hi), at(edge[3], hi));
}

const FACES = { deck: deckFaces, fill: fillFaces, cut: cutFaces, tunnel: tunnelFaces, over: overFaces };

export function bridgeFaces(g, sections, inTile) {
  for (const sec of sections) {
    const [a, b, c, d] = sec.ring;
    if (inTile((a[0] + b[0] + c[0] + d[0]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4)) FACES[sec.kind](g, sec);
  }
}

function motorwayRail(road, rail) {
  const line = new Poly(road.pts);
  const y = heightLine(road);
  const side = line.offset(-(road.hw + 0.45));
  const deck = (s) => road.sections?.some((sec) => sec.kind === 'deck' && s >= sec.s0 && s <= sec.s1);
  for (let k = 1; k < side.p.length; k++) {
    const s0 = line.cum[k - 1];
    const s1 = line.cum[k];
    if (s1 < road.trimA || s0 > road.len - road.trimB || deck((s0 + s1) / 2)) continue;
    const a = side.p[k - 1];
    const b = side.p[k];
    rail(road.i + 'm', [a.x, 0, a.z], [b.x, 0, b.z], y(s0), y(s1));
  }
}

function besideRoads(roads, index, size) {
  const lines = new Map();
  const lineOf = (i) => {
    if (!lines.has(i)) lines.set(i, new Poly(roads[i].pts));
    return lines.get(i);
  };
  return (self, { x, z }) => {
    const nearby = index.get(Math.floor(x / size) + ',' + Math.floor(z / size))?.roads || [];
    for (const i of nearby) {
      const other = roads[i];
      if (other !== self && lineOf(i).project(x, z).dist < other.hw + other.sw + BRIDGE.gap) return true;
    }
    return false;
  };
}

function flatRails(road, taken, draw) {
  const line = new Poly(road.pts);
  const reach = road.hw + road.sw + BRIDGE.beside;
  for (const [a, b] of road.flat)
    for (const side of road.kind === 'motorway' && road.oneway ? [1] : [-1, 1]) {
      const point = (s) => {
        const q = line.at(s);
        return { s, x: q.x - q.dz * side * reach, z: q.z + q.dx * side * reach };
      };
      const parts = Math.ceil((b - a) / BRIDGE.piece);
      let open = [];
      for (let k = 0; k <= parts; k++) {
        const p = point(a + ((b - a) * k) / parts);
        const free = !taken(road, p);
        if (free) open.push(p);
        if (free && k < parts) continue;
        if (open.length > 1 && open.at(-1).s - open[0].s >= BRIDGE.shortest) draw(open);
        open = [];
      }
    }
}

export function piers(road, lower) {
  const out = [];
  if (!road.spans?.some((span) => span[2] > 0)) return out;
  const line = new Poly(road.pts);
  const height = heightLine(road);
  const reach = road.hw + (road.sw || 0);
  const need = BRIDGE.margin + BRIDGE.pier / 2;
  const layout = (s) => {
    const q = line.at(s);
    const y = height(s);
    const dirs = [{ x: -q.dz, z: q.dx }];
    lower(road, q.x, q.z, y, 20);
    if (lower.near.gap < 20) dirs.push({ x: lower.near.dx, z: lower.near.dz });
    for (const u of dirs) {
      const sin = Math.abs(u.x * q.dz - u.z * q.dx);
      if (sin < 0.35) continue;
      const half = Math.min(reach / sin, reach * 2.2);
      let ok = true;
      for (let k = 0; k <= 6 && ok; k++) {
        const t = -half + (k * 2 * half) / 6;
        ok = lower(road, q.x + u.x * t, q.z + u.z * t, y, BRIDGE.margin) >= need;
      }
      if (ok) return { q, y, u, half };
    }
    return null;
  };
  for (const [start, end, level] of road.spans) {
    if (level <= 0) continue;
    const a = Math.max(start, road.trimA);
    const b = Math.min(end, road.len - road.trimB);
    if (b - a < 6) continue;
    const free = [];
    let open = null;
    for (let s = a + 2; s <= b - 2; s += 0.5) {
      const ok = !!layout(s);
      if (ok && open == null) open = s;
      if (!ok && open != null) {
        free.push([open, s - 0.5]);
        open = null;
      }
    }
    if (open != null) free.push([open, b - 2]);
    const spots = [];
    for (const [f0, f1] of free) {
      const atStart = f0 <= a + 2.01;
      const atEnd = f1 >= b - 2.01;
      const length = f1 - f0;
      if (atStart && atEnd) {
        const bays = Math.round((b - a) / BRIDGE.pierGap);
        for (let k = 1; k < bays; k++) spots.push(a + (k * (b - a)) / bays);
      } else if (atStart || atEnd) {
        const bays = Math.floor(length / BRIDGE.pierGap);
        for (let k = 1; k <= bays; k++)
          spots.push(atStart ? f1 - (k - 0.5) * BRIDGE.pierGap : f0 + (k - 0.5) * BRIDGE.pierGap);
      } else {
        const bays = Math.max(1, Math.round(length / BRIDGE.pierGap));
        for (let k = 0; k < bays; k++) spots.push(f0 + ((k + 0.5) * length) / bays);
      }
    }
    for (const s of spots) {
      const pier = layout(s);
      if (!pier) continue;
      const { q, y, u, half } = pier;
      const bottom = y - BRIDGE.deck;
      if (bottom < 1.5) continue;
      const angle = -Math.atan2(u.z, u.x);
      out.push([q.x, bottom - 0.4, q.z, angle, 2 * half, 0.8, 1.2, COLOUR.pier]);
      const columns = half > 9 ? 3 : half > 4.5 ? 2 : 1;
      for (let k = 0; k < columns; k++) {
        const t = columns === 1 ? 0 : -half + 1.4 + (k * (2 * half - 2.8)) / (columns - 1);
        out.push([
          q.x + u.x * t,
          (bottom - 0.8) / 2,
          q.z + u.z * t,
          angle,
          BRIDGE.pier,
          bottom - 0.8,
          BRIDGE.pier,
          COLOUR.pier,
        ]);
      }
    }
  }
  return out;
}

export function bridgeInstances(roads, index, size) {
  const steps = bridgeSteps(roads, index, size);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

export function* bridgeSteps(roads, index, size) {
  const groups = new Map();
  function box(x, y, z, angle, length, height, width, colour) {
    const key = Math.floor(x / (size * 4)) + ',' + Math.floor(z / (size * 4));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push([x, y, z, angle, length, height, width, colour]);
  }
  function along(a, b, y0, y1, lift, h, w, colour) {
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const L = Math.hypot(dx, dz);
    if (L < 0.05) return;
    box(
      (a[0] + b[0]) / 2,
      (y0 + y1) / 2 + lift + h / 2,
      (a[2] + b[2]) / 2,
      -Math.atan2(dz, dx),
      L + 0.03,
      h,
      w,
      colour,
    );
  }
  const carry = new Map();
  function posts(key, a, b, y0, y1, h, w) {
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const L = Math.hypot(dx, dz);
    let s = carry.get(key) ?? 0;
    for (; s < L; s += BRIDGE.post) {
      const t = s / L;
      box(a[0] + dx * t, y0 + (y1 - y0) * t + h / 2, a[2] + dz * t, -Math.atan2(dz, dx), w, h, w, COLOUR.post);
    }
    carry.set(key, s - L);
  }
  function rail(key, a, b, y0, y1) {
    along(a, b, y0, y1, 0.45, 0.32, 0.1, COLOUR.rail);
    posts(key, a, b, y0, y1, 0.8, 0.12);
  }
  const taken = besideRoads(roads, index, size);
  function parapet(points, lift) {
    const corners = points.filter((p, k) => {
      const [before, after] = [points[k - 1], points[k + 1]];
      if (!before || !after) return true;
      const turn = (p.x - before.x) * (after.z - p.z) - (p.z - before.z) * (after.x - p.x);
      return Math.abs(turn) > 0.002;
    });
    for (let k = 1; k < corners.length; k++) {
      const [p, q] = [corners[k - 1], corners[k]].map(({ x, z }) => [x, 0, z]);
      along(p, q, 0, 0, -0.05, lift + 0.15, 0.3, COLOUR.parapet);
      along(p, q, lift, lift, BRIDGE.parapet - 0.06, 0.06, 0.08, COLOUR.post);
      for (const height of [0.4, 0.72]) along(p, q, lift, lift, height, 0.04, 0.04, COLOUR.rail);
    }
    const first = points[0].s;
    const spans = Math.max(1, Math.round((points.at(-1).s - first) / BRIDGE.gap));
    for (let k = 0; k <= spans; k++) {
      const p = points[Math.round((k * (points.length - 1)) / spans)];
      const next = points[Math.min(points.length - 1, points.indexOf(p) + 1)];
      const back = next === p ? points.at(-2) : p;
      box(
        p.x,
        lift + BRIDGE.parapet / 2,
        p.z,
        -Math.atan2(next.z - back.z, next.x - back.x),
        0.06,
        BRIDGE.parapet,
        0.06,
        COLOUR.post,
      );
    }
  }
  const inset = (p, q, d) => outward(p, q, d)(p, p[1]);
  const lower = lowerRoads(roads, index, size);
  for (const road of roads) {
    yield;
    if (road.kind === 'motorway' && road.oneway) motorwayRail(road, rail);
    if (road.flat) flatRails(road, taken, (points) => parapet(points, road.sw ? BRIDGE.walk : 0));
    if (!road.sections) continue;
    for (const sec of road.sections) {
      const [l0, l1, r1, r0] = sec.ring;
      for (const [k, [p, q]] of (sec.open || []).entries()) rail(`${road.i} ${sec.s0} ${k}`, p, q, 0, 0);
      if (sec.junction) continue;
      if (sec.kind === 'deck') {
        for (const [key, p0, p1, q0, q1] of [
          ['l', l0, l1, r0, r1],
          ['r', r0, r1, l0, l1],
        ]) {
          along(inset(p0, q0, 0.12), inset(p1, q1, 0.12), p0[1], p1[1], -0.05, BRIDGE.cap, 0.62, COLOUR.parapet);
          rail(
            road.i + key,
            inset(p0, q0, 0.38),
            inset(p1, q1, 0.38),
            p0[1] + BRIDGE.cap - 0.1,
            p1[1] + BRIDGE.cap - 0.1,
          );
          along(p0, p1, p0[1], p1[1], BRIDGE.parapet, 0.06, 0.08, COLOUR.post);
          posts(road.i + key + 'g', p0, p1, p0[1] + BRIDGE.cap, p1[1] + BRIDGE.cap, BRIDGE.parapet - BRIDGE.cap, 0.05);
        }
      } else if (sec.kind === 'fill' && Math.max(l0[1], l1[1]) > BRIDGE.rail) {
        rail(road.i + 'l', inset(l0, r0, 0.3), inset(l1, r1, 0.3), l0[1], l1[1]);
        rail(road.i + 'r', inset(r0, l0, 0.3), inset(r1, l1, 0.3), r0[1], r1[1]);
      } else if (sec.kind === 'cut') {
        rail(road.i + 'l', l0, l1, 0, 0);
        rail(road.i + 'r', r0, r1, 0, 0);
      } else if (sec.kind === 'over') {
        const top = BRIDGE.clear + BRIDGE.over;
        const edge = (p, q) => outward(q, p, 1.4)(p, 0);
        along(edge(l0, r0), edge(l1, r1), top, top, 0, 1, 0.2, COLOUR.rail);
        along(edge(r0, l0), edge(r1, l1), top, top, 0, 1, 0.2, COLOUR.rail);
      }
    }
    for (const pier of piers(road, lower)) box(...pier);
  }
  return groups;
}

export function pierFootings(boxes) {
  const under = 3;
  return boxes
    .filter(([, y, , , , height, , colour]) => colour === COLOUR.pier && height > 1 && y - height / 2 < 0.05)
    .map(([x, , z, angle, length, , width, colour]) => [x, -under / 2, z, angle, length, under, width, colour]);
}
