import { STONES } from '../../js/core/paving.js';
import { surfaceKind } from '../../js/render/road-works.js';
import { GeomBatch, RoadMask, edgeSurface, junctionSurface, portalReach } from '../../js/render/road-geom.js';
import { armKerb, hasCorner } from '../../js/core/kerbs.js';

const CELL = 4;
const ROAD = ['asph', 'zone', 'ab', 'bay', ...STONES];
const WALK = ['walk', 'kerb', 'kwalk', 'kkerb', 'kbay'];

class TagBatch extends GeomBatch {
  constructor(name, wear) {
    super(wear);
    this.name = name;
    this.tags = [];
    this.tag = null;
  }
  mark() {
    while (this.tags.length * 3 < this.idx.length) this.tags.push(this.tag);
  }
}

const raised = (e) => (e.levels || []).some((l) => l[2] !== 0) || e.kind === 'motorway' || e.kind === 'ramp';

export function surfaceOf(M) {
  const B = {};
  for (const k of ['asph', 'zone']) B[k] = new TagBatch(k, []);
  for (const k of [...STONES, 'ab', 'gravel', 'white', 'walk', 'kerb', 'kerbV', 'iron', 'red', 'green', 'bay', 'rail'])
    B[k] = new TagBatch(k);
  const K = {
    walk: new TagBatch('kwalk'),
    kerb: new TagBatch('kkerb'),
    kerbV: new TagBatch('kkerbV'),
    bay: new TagBatch('kbay'),
  };
  const all = [...Object.values(B), ...Object.values(K)];
  const tagAll = (tag) => {
    for (const b of all) {
      b.mark();
      b.tag = tag;
    }
  };
  const surf = (e) => B[surfaceKind(e)];
  const reach = portalReach(M);
  const mask = new RoadMask();
  const kerbJobs = [];
  const nodeJobs = [];
  for (const e of M.edgeList) {
    if (e.lot) continue;
    const tag = { kind: 'edge', id: e.id, e, raised: raised(e) };
    tagAll(tag);
    edgeSurface(
      B,
      K,
      e,
      e.core,
      surf(e),
      (job) => kerbJobs.push([tag, job]),
      () => {},
      reach,
      mask,
    );
  }
  for (const n of M.nodeList) {
    if (n.type === 'portal' || n.type === 'rampend') continue;
    const tag = { kind: 'node', id: n.id, n, raised: n.arms.some((a) => raised(a.e)) };
    tagAll(tag);
    junctionSurface(B, n, surf, mask, (job) => nodeJobs.push([tag, job]));
  }
  for (const [tag, job] of [...nodeJobs, ...kerbJobs]) {
    tagAll(tag);
    job();
  }
  tagAll(null);
  mask.cells.clear();
  for (const b of all) b.uv = [];
  return { B, K, all };
}

function triangles(batches, names) {
  const out = [];
  for (const b of batches) {
    if (!names.includes(b.name)) continue;
    for (let t = 0; t < b.idx.length; t += 3) {
      const tag = b.tags[t / 3];
      const pt = (i) => ({
        x: b.pos[b.idx[t + i] * 3],
        y: b.pos[b.idx[t + i] * 3 + 1],
        z: b.pos[b.idx[t + i] * 3 + 2],
      });
      const a = pt(0);
      const c = pt(1);
      const d = pt(2);
      const area = ((c.x - a.x) * (d.z - a.z) - (c.z - a.z) * (d.x - a.x)) / 2;
      if (Math.abs(area) < 1e-6) continue;
      out.push({
        a,
        b: c,
        c: d,
        area,
        tag,
        mat: b.name,
        x0: Math.min(a.x, c.x, d.x),
        x1: Math.max(a.x, c.x, d.x),
        z0: Math.min(a.z, c.z, d.z),
        z1: Math.max(a.z, c.z, d.z),
      });
    }
  }
  return out;
}

function grid(tris) {
  const g = new Map();
  for (const t of tris) {
    const x0 = Math.floor(t.x0 / CELL);
    const x1 = Math.floor(t.x1 / CELL);
    const z0 = Math.floor(t.z0 / CELL);
    const z1 = Math.floor(t.z1 / CELL);
    if ((x1 - x0) * (z1 - z0) > 40000) continue;
    for (let i = x0; i <= x1; i++)
      for (let j = z0; j <= z1; j++) {
        const k = i * 100003 + j;
        if (!g.has(k)) g.set(k, []);
        g.get(k).push(t);
      }
  }
  return (x, z) => g.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)) || [];
}

function depth(t, x, z) {
  let m = Infinity;
  for (const [p, q] of [
    [t.a, t.b],
    [t.b, t.c],
    [t.c, t.a],
  ]) {
    const ex = q.x - p.x;
    const ez = q.z - p.z;
    const L = Math.hypot(ex, ez);
    const s = ((x - p.x) * ez - (z - p.z) * ex) / L;
    m = Math.min(m, t.area > 0 ? -s : s);
  }
  return m;
}

function samples(t, step) {
  const pts = [];
  const sides = [
    [t.a, t.b, t.c],
    [t.b, t.c, t.a],
    [t.c, t.a, t.b],
  ];
  const len = ([p, q]) => Math.hypot(q.x - p.x, q.z - p.z);
  const [p, q, r] = sides.reduce((m, s) => (len(s) > len(m) ? s : m));
  const la = len([p, q]);
  const h = (2 * Math.abs(t.area)) / la;
  const nu = Math.max(1, Math.round(la / step));
  const nv = Math.max(1, Math.round(h / step));
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const u = (i + 0.5) / nu;
      const v = (j + 0.5) / nv;
      if (u + v >= 1) continue;
      pts.push({ x: p.x + (q.x - p.x) * u + (r.x - p.x) * v, z: p.z + (q.z - p.z) * u + (r.z - p.z) * v });
    }
  return pts;
}

const same = (p, q) => p && q && p.kind === q.kind && p.id === q.id;
function clusters(step) {
  const by = new Map();
  return {
    add(key, x, z, d, w = 1) {
      if (!by.has(key)) by.set(key, { key, area: 0, x, z, depth: 0 });
      const c = by.get(key);
      c.area += step * step * w;
      if (d > c.depth) Object.assign(c, { depth: d, x, z });
    },
    list: () => [...by.values()].sort((a, b) => b.area - a.area),
  };
}

export function roadCheck(M, opt = {}) {
  const step = opt.step || 0.5;
  const tol = opt.tol ?? 0.1;
  const minArea = opt.minArea ?? 0.25;
  const { all } = surfaceOf(M);
  const road = triangles(all, ROAD).filter((t) => t.tag && !t.tag.raised);
  const walk = triangles(all, WALK).filter((t) => t.tag && !t.tag.raised);
  const log = opt.log || (() => {});
  log(`road ${road.length} walk ${walk.length}`);
  const roadAt = grid(road);
  const walkAt = grid(walk);
  const inside = (at, x, z, pick) => {
    let best = null;
    for (const t of at(x, z)) {
      if (x < t.x0 || x > t.x1 || z < t.z0 || z > t.z1) continue;
      if (pick && !pick(t)) continue;
      const d = depth(t, x, z);
      if (d > (best ? best.d : -Infinity)) best = { t, d };
    }
    return best;
  };

  const walkHits = clusters(step);
  for (const w of walk) {
    if (w.tag.kind === 'node' && w.tag.n.type === 'deadend') continue;
    for (const p of samples(w, step)) {
      const r = inside(
        roadAt,
        p.x,
        p.z,
        (t) => !(t.mat === 'bay' && w.mat === 'kbay') && !(t.tag.kind === 'node' && t.tag.n.type === 'deadend'),
      );
      if (!r || r.d <= tol) continue;
      walkHits.add(`${w.tag.id}/${w.mat}>${r.t.tag.id}/${r.t.mat}`, p.x, p.z, r.d);
    }
  }
  log('walk');
  const walkOver = walkHits.list().filter((c) => c.area >= minArea);

  const overlapHits = clusters(step);
  const edgeAt = grid(road.filter((t) => t.tag.kind === 'edge'));
  for (const r of road) {
    if (r.tag.kind !== 'edge') continue;
    for (const p of samples(r, 2 * step)) {
      for (const t of edgeAt(p.x, p.z)) {
        if (p.x < t.x0 || p.x > t.x1 || p.z < t.z0 || p.z > t.z1) continue;
        if (same(t.tag, r.tag) || t.a.y !== r.a.y) continue;
        if (t.tag.id < r.tag.id) continue;
        const d = Math.min(depth(t, p.x, p.z), depth(r, p.x, p.z));
        if (d <= tol) continue;
        overlapHits.add(`${r.tag.id}=${t.tag.id}`, p.x, p.z, d, 4);
        break;
      }
    }
  }
  log('overlap');
  const overlaps = overlapHits.list().filter((c) => c.area >= minArea);

  const holes = [];
  const walkGaps = [];
  const folds = [];
  for (const n of M.nodeList) {
    if (n.type === 'portal' || n.type === 'rampend' || n.type === 'deadend') continue;
    if (n.arms.some((a) => raised(a.e) || a.e.lot)) continue;
    for (const a of n.arms) {
      const hw = a.e.hw;
      for (const ext of [-0.25, 0.25]) {
        let miss = 0;
        let at = null;
        for (let w = -hw + 0.3; w <= hw - 0.3; w += 0.5) {
          const p = armKerb(a, w, 1, ext);
          if (!inside(roadAt, p.x, p.z) || inside(roadAt, p.x, p.z).d < -0.05) {
            miss++;
            at = p;
          }
        }
        if (miss) holes.push({ key: `${n.id}:${a.e.id}`, x: at.x, z: at.z, area: miss * 0.5, depth: ext });
      }
    }
    if (n.type === 'roundabout') continue;
    const Kn = n.arms.length;
    for (let i = 0; i < Kn; i++) {
      const a = n.arms[i];
      const b = n.arms[(i + 1) % Kn];
      if (!a.e.sw || !b.e.sw) continue;
      if (Kn === 2 ? hasCorner(n, i) : !hasCorner(n, i)) continue;
      const P = armKerb(a, a.e.hw + a.e.sw / 2, 1, 0.3);
      const Q = armKerb(b, b.e.hw + b.e.sw / 2, -1, 0.3);
      const L = Math.hypot(Q.x - P.x, Q.z - P.z);
      if (L > 30) continue;
      let miss = 0;
      let at = null;
      for (let s = 0; s <= L; s += 0.5) {
        const x = P.x + ((Q.x - P.x) * s) / Math.max(L, 1e-9);
        const z = P.z + ((Q.z - P.z) * s) / Math.max(L, 1e-9);
        if (!inside(walkAt, x, z) && !inside(roadAt, x, z, (t) => t.tag.kind === 'edge')) {
          miss++;
          at = { x, z };
        }
      }
      if (miss) walkGaps.push({ key: `${n.id}:${a.e.id}|${b.e.id}`, x: at.x, z: at.z, area: miss * 0.5 });
    }
  }
  const fans = road.filter((t) => t.tag.kind === 'node' && t.tag.n.type !== 'deadend' && t.tag.n.type !== 'roundabout');
  const byNode = new Map();
  for (const t of fans) {
    if (!byNode.has(t.tag.id)) byNode.set(t.tag.id, []);
    byNode.get(t.tag.id).push(t);
  }
  for (const [id, list] of byNode) {
    const pos = list.filter((t) => t.area > 0).reduce((s, t) => s + t.area, 0);
    const neg = -list.filter((t) => t.area < 0).reduce((s, t) => s + t.area, 0);
    const bad = Math.min(pos, neg);
    if (bad < 0.5) continue;
    const t = list.find((q) => Math.sign(q.area) === (pos < neg ? 1 : -1));
    folds.push({ key: id, x: (t.a.x + t.b.x + t.c.x) / 3, z: (t.a.z + t.b.z + t.c.z) / 3, area: bad });
  }
  folds.sort((a, b) => b.area - a.area);

  const jumps = [];
  for (const n of M.nodeList) {
    if (n.arms.length !== 2) continue;
    const [a, b] = n.arms;
    if (Math.abs(a.d.x * b.d.x + a.d.z * b.d.z) < 0.95 || raised(a.e) || raised(b.e)) continue;
    const dh = Math.abs(a.e.hw - b.e.hw);
    const gap = Math.hypot(...['x', 'z'].map((k) => armKerb(a, 0, 1)[k] - armKerb(b, 0, 1)[k]));
    if (dh > 0.2 && dh / Math.max(gap, 0.1) > 0.5)
      jumps.push({ key: `${n.id}:${a.e.id}|${b.e.id}`, x: n.x, z: n.z, area: dh, gap });
  }
  jumps.sort((a, b) => b.area - a.area);
  return { walkOver, overlaps, holes, walkGaps, folds, jumps };
}

export function summary(r) {
  return Object.fromEntries(
    Object.entries(r)
      .filter(([, v]) => Array.isArray(v))
      .map(([k, v]) => [k, v.length]),
  );
}
