import { Poly, addAll } from '../core/util.js';
import { heightAt } from '../core/levels.js';
import { pocketLine } from '../core/road-lines.js';
import { RB as STANDARD_RING } from '../core/map.js';
import { STONES, stonesOf } from '../core/paving.js';
import { bumpHeight } from '../sim/bumps.js';
import { junctionHeight, profileLine, roadProfiles, trackHeight } from './road-height.js';
import {
  GeomBatch,
  RoadMask,
  TEXTURE_SCALE,
  dashes,
  edgeSurface,
  junctionSurface,
  layBump,
  layRails,
  portalReach,
  ribbon,
  wallStrip,
  wideOf,
} from './road-geom.js';
import {
  paintArrows,
  paintCycleLanes,
  paintJunction,
  paintJunctionLines,
  paintRoadLines,
  roadGlyph,
} from './road-markings.js';

const RAIL_REACH = 700;
const NOTHING = () => {};

function gravelVerge(batch, edge, side) {
  const inside = edge.core.offset(side * (edge.hw - 0.03)).p;
  const outside = edge.core.offset(side * (edge.hw + 0.98)).p;
  const count = Math.min(inside.length, outside.length);
  for (let i = 0; i < count; i++) {
    const v = edge.core.cum[i] / 1.65;
    const a = batch.v(inside[i].x, -0.019, inside[i].z, 0, v);
    batch.v(outside[i].x, -0.028, outside[i].z, 1, v);
    if (i && side > 0) batch.quad(a - 2, a - 1, a + 1, a);
    if (i && side < 0) batch.quad(a - 1, a - 2, a, a + 1);
  }
}

function turnArrows(batch, e) {
  e.lanes.forEach((list, idx) => {
    const spec = e.turns[idx];
    if (!spec || spec.length !== list.length || spec.every((t) => t === 'S')) return;
    list.forEach((ln, k) => {
      for (const d of [6, 24, 48]) {
        if (d > ln.len - 8 || (d === 48 && ln.len < 90)) continue;
        const p = ln.at(ln.len - d);
        roadGlyph(batch, p.x, p.z, p.dx, p.dz, spec[k]);
      }
    });
  });
}

function centreStrip(B, e, painted) {
  const core = e.core;
  const L = core.len;
  const c2 = e.cs / 2;
  const y = 0.02;
  const z0 = [null, null];
  for (const idx of [0, 1]) {
    const tl = e.tl[idx];
    const sg = idx === 0 ? 1 : -1;
    const o = sg * c2;
    const S = (a, b2) => (idx === 0 ? core.slice(L - b2, L - a) : core.slice(a, b2));
    if (!tl) {
      ribbon(B.white, core.slice(idx === 0 ? L / 2 : 0, idx === 0 ? L : L / 2), o - 0.06, o + 0.06, y);
      z0[idx] = 0;
      continue;
    }
    const T = tl.len + tl.taper;
    z0[idx] = T;
    const { off, half, from, to } = pocketLine(e, idx);
    ribbon(B.white, core.slice(from, to), off - half, off + half, y);
    dashes(B.white, S(Math.min(20, tl.len), T), o, 0.12, y, 1.5, 1.5);
    ribbon(B.white, S(T, L / 2), o - 0.06, o + 0.06, y);
    ribbon(B.white, S(0.8, T), -o - 0.06, -o + 0.06, y);
    const n = idx === 0 ? e.nb : e.na;
    const right = (n.connMap[e.id] || []).some((c) => c.turn === 'right' && !c.bike);
    for (const d of [5, 21]) {
      if (painted) break;
      if (d > tl.len - 4) continue;
      const p = core.at(idx === 0 ? L - d - 5 : d + 5);
      const fx = p.dx * sg;
      const fz = p.dz * sg;
      roadGlyph(B.white, p.x, p.z, fx, fz, 'L');
      const through = e.nl ? e.nl[idx] : 1;
      for (let k = 0; k < through; k++) {
        const w = c2 + e.lw / 2 + e.lw * (wideOf(e) - through + k);
        roadGlyph(B.white, p.x - fz * w, p.z + fx * w, fx, fz, right && k === through - 1 ? 'SR' : 'S');
      }
    }
    const c = (n.connMap[e.id] || []).find((q) => q.appr);
    if (c) dashes(B.white, c.poly, -1.55, 0.12, y, 0.7, 0.9, 1, c.poly.len - 1);
  }
  const zb = e.zebra != null ? e.zebra - e.trimA : null;
  for (let q = z0[1] + 1; q < L - z0[0] - 2; q += 2.4) {
    if (zb != null && Math.abs(q + 0.8 - zb) < 8.5) continue;
    const a = core.at(q);
    const b2 = core.at(q + 1.6);
    const w = c2 - 0.12;
    const bt = B.white;
    bt.quad(
      bt.v(a.x + a.dz * w, y, a.z - a.dx * w),
      bt.v(a.x + a.dx * 0.3 + a.dz * w, y, a.z + a.dz * 0.3 - a.dx * w),
      bt.v(b2.x + b2.dx * 0.3 - b2.dz * w, y, b2.z + b2.dz * 0.3 + b2.dx * w),
      bt.v(b2.x - b2.dz * w, y, b2.z + b2.dx * w),
    );
  }
  for (const [a, b2] of e.isl) {
    const sl = core.slice(a - e.trimA, b2 - e.trimA);
    ribbon(B.kerb, sl, -c2 + 0.25, c2 - 0.25, 0.14);
    wallStrip(B.kerbV, sl, -c2 + 0.25, 0, 0.14);
    wallStrip(B.kerbV, sl, c2 - 0.25, 0, 0.14);
    ribbon(B.walk, sl.slice(0.3, sl.len - 0.3), -c2 + 0.45, c2 - 0.45, 0.145);
  }
}

function paintEdge(B, e, painted) {
  const { core, hw } = e;
  if (e.kind === 'ramp') {
    ribbon(B.white, core, -hw + 0.2, -hw + 0.38, 0.02);
    ribbon(B.white, core, hw - 0.38, hw - 0.2, 0.02);
    return;
  }
  if (e.cs) centreStrip(B, e, painted);
  paintRoadLines(B, e, core);
  if (painted) paintArrows(e, (x, z, dx, dz, kind) => roadGlyph(B.white, x, z, dx, dz, kind));
  else if (e.turns && e.lanes) turnArrows(B.white, e);
  if (e.edgeLine) {
    ribbon(B.white, core, -hw + 0.2, -hw + 0.34, 0.02);
    ribbon(B.white, core, hw - 0.34, hw - 0.2, 0.02);
  }
  if (e.bike) paintCycleLanes(B, e, core);
  paintJunction(B, e, core);
  if (e.zebra != null) {
    const z = core.slice(e.zebra - e.trimA - 2, e.zebra - e.trimA + 2);
    for (let o = -hw + 0.3; o < hw - 0.5; o += 1) ribbon(B.white, z, o, o + 0.5, 0.02);
  }
  if (e.bus) busBay(B, e);
  if (e.rail != null) railTrack(B, e);
}

function busBay(B, e) {
  const { core, hw } = e;
  const sd = e.bus.side;
  const sl = core.slice(e.bus.s - e.trimA - 10, e.bus.s - e.trimA + 10);
  const o0 = sd * hw;
  const o1 = sd * (hw + 3.1);
  const o2 = sd * (hw + 3.1 + e.sw);
  ribbon(B.bay, sl, Math.min(o0, o1), Math.max(o0, o1), 0.14);
  ribbon(B.walk, sl, Math.min(o1, o2), Math.max(o1, o2), 0.145);
}

const railLine = (e) => {
  const p = e.poly.at(e.rail);
  return [-RAIL_REACH, RAIL_REACH].map((d) => ({ x: p.x - p.dz * d, z: p.z + p.dx * d }));
};

function railTrack(B, e) {
  const track = new Poly(railLine(e));
  B.ballast.height = B.steel.height = null;
  ribbon(B.ballast, track, -1.9, 1.9, 0.004);
  layRails(B.steel, track, 0.035);
  const { core } = e;
  const at = e.rail - e.trimA;
  const lanes = e.lw * wideOf(e) - 0.1;
  ribbon(B.white, core.slice(at - 5.2, at - 4.7), 0.15, lanes, 0.02);
  ribbon(B.white, core.slice(at + 4.7, at + 5.2), -lanes, -0.15, 0.02);
}

const PLAIN = 'ab gravel white walk kerb kerbV gutter iron red green bay rail ballast steel'.split(' ');
function laidBatch(batch) {
  const place = batch.v;
  batch.v = (x, y, z, u = x * TEXTURE_SCALE, w = z * TEXTURE_SCALE) => place.call(batch, x, y, z, u, w);
  return batch;
}
export function roadBatches(make = (wear) => new GeomBatch(wear)) {
  const B = { asph: make([]), zone: make([]) };
  for (const kind of PLAIN) B[kind] = make();
  for (const kind of STONES) B[kind] = laidBatch(make());
  return { B, K: { walk: make(), kerb: make(), kerbV: make(), bay: make() } };
}

function boxOf(points, pad) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) {
    box[0] = Math.min(box[0], p.x - pad);
    box[1] = Math.min(box[1], p.z - pad);
    box[2] = Math.max(box[2], p.x + pad);
    box[3] = Math.max(box[3], p.z + pad);
  }
  return box;
}

const SIDE_ROOM = 6;
const roomBeside = (e) => 2 * (e.hw + (e.sw || 0) + SIDE_ROOM);

export function edgeBox(e, reach) {
  const points = [...e.poly.p];
  for (const [n, end, sg] of [
    [e.na, 'a', -1],
    [e.nb, 'b', 1],
  ]) {
    if (n.type !== 'portal') continue;
    const p = e.poly.at(sg > 0 ? e.len : 0);
    const far = reach.get(e.id + ':' + end) ?? 500;
    points.push({ x: p.x + p.dx * sg * far, z: p.z + p.dz * sg * far });
  }
  if (e.rail != null) addAll(points, railLine(e));
  return boxOf(points, roomBeside(e));
}

function nodeBox(n) {
  const ring = n.type === 'roundabout' ? (n.rb || STANDARD_RING).outer : 0;
  return boxOf([n], ring + Math.max(...n.arms.map(({ e, trim }) => (trim || 0) + roomBeside(e))));
}

export const surfaceKind = (e) => stonesOf(e) ?? (e.vb ? 'bay' : e.zone ? 'zone' : e.kind === 'ramp' ? 'ab' : 'asph');
function usedKinds(edges, nodes, tram) {
  const kinds = new Set(['asph', 'zone', 'bay', 'white', 'walk', 'kerb', 'kerbV', 'gutter', 'iron']);
  const when = (used, ...names) => used && names.forEach((name) => kinds.add(name));
  when(
    edges.some((e) => e.kind === 'land' && !e.sw),
    'gravel',
  );
  when(
    edges.some((e) => surfaceKind(e) === 'ab'),
    'ab',
  );
  for (const kind of STONES)
    when(
      edges.some((e) => stonesOf(e) === kind || (kind === 'paving' && e.bumps)),
      kind,
    );
  when(
    edges.some((e) => e.bike),
    'red',
  );
  when(
    edges.some((e) => e.rail != null),
    'ballast',
    'steel',
  );
  when(tram.length > 0, 'steel');
  when(
    nodes.some((n) => n.type === 'roundabout' && !(n.rb || STANDARD_RING).mini),
    'green',
  );
  return kinds;
}

const known = (mask) => ({ mark: NOTHING, add: NOTHING, depth: (x, z, skip) => mask.depth(x, z, skip) });

export function roadWorks(M, { painted = false, tram = [], batches = roadBatches() } = {}) {
  const { B, K } = batches;
  const all = [...Object.values(B), ...Object.values(K)];
  const profiles = roadProfiles(M);
  const reach = portalReach(M);
  let mask = new RoadMask();
  let paved = new Set();
  const surf = (e) => B[surfaceKind(e)];

  function edgePart(edge) {
    const profile = profiles?.get(edge);
    const e = profile ? { ...edge, core: profileLine(edge, profile).slice(edge.trimA, edge.len - edge.trimB) } : edge;
    return {
      box: edgeBox(edge, reach),
      height: profile ? (x, z) => heightAt(profile, edge.poly.project(x, z).s) : null,
      before() {
        if (e.kind !== 'land' || e.sw) return;
        gravelVerge(B.gravel, e, -1);
        gravelVerge(B.gravel, e, 1);
      },
      surface: (over, later) =>
        edgeSurface(B, K, e, e.core, surf(e), (job) => later('kerb', job), NOTHING, reach, over),
      after() {
        if (!e.bumps) return void paintEdge(B, e, painted);
        for (const bump of e.bumps) layBump(B.paving, e, bump);
        const { height } = B.white;
        B.white.height = (x, z) => (height ? height(x, z) : 0) + bumpHeight(edge, edge.poly.project(x, z).s);
        paintEdge(B, e, painted);
        B.white.height = height;
      },
    };
  }

  function nodePart(n) {
    const raised = profiles && n.arms.some(({ e }) => profiles.has(e));
    return {
      box: nodeBox(n),
      height: raised ? (x, z) => junctionHeight(n.arms, profiles, x, z) : null,
      surface: (over, later) => junctionSurface(B, n, surf, over, (job) => later('node', job)),
      after: () => paintJunctionLines(B, n),
    };
  }

  function tramPart(flat) {
    const points = [];
    for (let i = 0; i + 1 < flat.length; i += 2) points.push({ x: flat[i], z: flat[i + 1] });
    if (points.length < 2) return null;
    const track = new Poly(points);
    const height = (x, z) => {
      const a = track.at(track.project(x, z).s);
      return trackHeight(M, x, z, a.dx, a.dz);
    };
    return {
      box: boxOf(points, 3),
      height: profiles && points.some((p) => height(p.x, p.z) > 0) ? height : null,
      after() {
        layRails(B.steel, track, 0.016);
      },
    };
  }

  const edges = M.edgeList.filter((e) => !e.lot);
  const nodes = M.nodeList.filter((n) => n.type !== 'portal' && n.type !== 'rampend');
  const parts = [...edges.map(edgePart), ...nodes.map(nodePart), ...tram.map(tramPart).filter(Boolean)];

  const setHeight = (height) => {
    if (profiles) for (const batch of all) batch.height = height;
  };
  function surface(part, later) {
    if (!part.surface) return null;
    const over = paved.has(part) ? known(mask) : mask;
    paved.add(part);
    return part.surface(over, (when, run) => later?.({ when, height: part.height, run }));
  }

  return {
    parts,
    batches,
    kinds: usedKinds(edges, nodes, tram),
    isPaved: (part) => !part.surface || paved.has(part),
    pave(part) {
      setHeight(part.height);
      surface(part);
    },
    lay(part, later) {
      setHeight(part.height);
      part.before?.();
      const tree = surface(part, later);
      part.after?.();
      return tree;
    },
    finish({ height, run }) {
      setHeight(height);
      run();
      setHeight(null);
    },
    forget() {
      mask = new RoadMask();
      paved = new Set();
    },
  };
}
