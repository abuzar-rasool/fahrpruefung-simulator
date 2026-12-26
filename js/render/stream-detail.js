import { Poly, TAU, addAll, hyp, mulberry32 } from '../core/util.js';
import { STOP_POLE } from '../core/activities.js';
import { GROUND } from '../core/tiles.js';
import { VERGE, barrierAt } from '../core/motorway.js';
import { FROM_PHOTO, measuredTree, rowModel, treeKey } from '../core/cover.js';
import { cutGroundAreas, tunnelCuts } from './tunnel-ground.js';
import { GeoB, groundAreas, groundLines, wallSeed } from './lod2mesh.js';
import { commercialFronts, realFronts } from './fronts.js';
import { siteModel } from './site.js';
import { partBoxes } from './placement.js';
import { BRIDGE } from './bridges.js';
import { CROWNS, usualWidth } from './crown.js';

const DECK_EDGE = 0.6;
const OTHER_LEVEL = 2;
const COVERED = new Set(['tunnel', 'over']);
const COVER_EDGE = 2;
const DOOR_COLOURS = [0x5a3d2b, 0x2f4a3a, 0x7a2a22, 0x2d3b55, 0xe9e6df];
const BIN_COLOURS = [0x3a3d40, 0x3a3d40, 0x2c5fa8, 0x6b4a2e, 0xe8c516];
const BALCONY_COLOURS = [0xe9e5dc, 0xc9d6dc, 0xd7c3a0, 0xb8c7b0, 0xf0f0ec, 0xc96f4a, 0x8aa1b5];
export const PROP_FIELDS = 8;
export const TREE_FIELDS = 10;
export const LAMP_TOPS = { lamp_led: 8.3, lamp_peitsche: 8.8, lamp_post: 5.2 };

export function clipPolygon(pts, x0, z0, x1, z1) {
  let poly = pts;
  for (const [axis, v, above] of [
    [0, x0, true],
    [0, x1, false],
    [1, z0, true],
    [1, z1, false],
  ]) {
    const out = [];
    const ok = (p) => (above ? p[axis] >= v : p[axis] <= v);
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k];
      const b = poly[(k + 1) % poly.length];
      if (ok(a)) out.push(a);
      if (ok(a) !== ok(b)) {
        const t = (v - a[axis]) / (b[axis] - a[axis]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    poly = out;
    if (poly.length < 3) return [];
  }
  return poly;
}

export const pairs = (flat) => {
  const out = [];
  for (let k = 0; k + 1 < flat.length; k += 2) out.push([flat[k], flat[k + 1]]);
  return out;
};

export function tileGround(decoded, x0, z0, x1, z1) {
  const g = { shops: [] };
  for (const k of [...GROUND.polys, ...GROUND.lines]) g[k] = [];
  for (const k of GROUND.points) g[k] = [];
  const inside = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1;
  for (const tile of decoded) {
    const src = tile.ground;
    if (!src) continue;
    for (const k of GROUND.polys)
      for (const flat of src[k]) {
        const piece = clipPolygon(pairs(flat), x0, z0, x1, z1);
        if (piece.length >= 3) g[k].push(piece.flat());
      }
    for (const k of GROUND.lines)
      for (const flat of src[k]) {
        const p = pairs(flat);
        if (p.some(([x, z]) => x >= x0 - 30 && x < x1 + 30 && z >= z0 - 30 && z < z1 + 30)) g[k].push(flat);
      }
    for (const k of GROUND.points)
      for (let i = 0; i + 1 < src[k].length; i += 2)
        if (inside(src[k][i], src[k][i + 1])) g[k].push(src[k][i], src[k][i + 1]);
    for (let i = 0; i + 2 < src.shops.length; i += 3)
      if (inside(src.shops[i], src.shops[i + 1])) g.shops.push(src.shops[i], src.shops[i + 1], src.shops[i + 2]);
  }
  return g;
}

const streetCache = new WeakMap();

export function streetOf(roads, ri) {
  const r = roads[ri];
  if (streetCache.has(r)) return streetCache.get(r);
  const poly = new Poly(r.pts);
  const xs = r.pts.map((p) => p.x);
  const zs = r.pts.map((p) => p.z);
  const e = {
    ri,
    street: r.street,
    poly,
    bb: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)],
    hw: r.hw,
    sw: r.sw,
    med: r.med || 0,
    len: poly.len,
    trimA: r.trimA,
    trimB: r.trimB,
    kind: r.kind,
    zone: r.kind === 'zone',
    town: r.kind === 'zone' || r.kind === 'town' || r.kind === 'main',
    lot: r.lot,
    lit: r.lit,
    sections: r.sections || [],
    oneway: r.oneway,
    bay: r.bay || null,
    bus: r.bus,
    zebra: r.zebra,
    flat: r.flat,
    barrier: r.barrier,
  };
  streetCache.set(r, e);
  return e;
}

function nearRoadOf(streets) {
  return (x, z, r) => {
    for (const e of streets) {
      const b = e.bb;
      const m = e.hw + (e.sw || 0) + r;
      const far = m + (e.barrier ? VERGE : 0);
      if (x < b[0] - far || x > b[1] + far || z < b[2] - far || z > b[3] + far) continue;
      const { s, d, dist } = e.poly.project(x, z);
      if (dist < m || (d < 0 && e.barrier && dist < m + barrierAt(e, s).room)) return true;
    }
    return false;
  };
}

export function carriagewayOf(streets) {
  return (x, z) =>
    streets.some((e) => {
      const m = e.hw + TRUNK;
      const [x0, x1, z0, z1] = e.bb;
      return x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m && e.poly.project(x, z).dist < m;
    });
}

const TREE_REACH = 15;
const SIGN_SPACE = 1.5;
const UNKNOWN_TREE = { usual: 0.85, less: -0.1, more: 0.25 };
const WOOD_KINDS = [7, 7, 1, 0, 2];
const raisedCache = new WeakMap();

function raisedRoads(roads) {
  if (!raisedCache.has(roads)) {
    const raised = [];
    roads.forEach((r, ri) => {
      if (!r.pts.some((p) => p.y > BRIDGE.flat)) return;
      const e = streetOf(roads, ri);
      raised.push({ e, boxes: e.poly.boxes(), room: e.hw + (e.sw || 0) + TREE_REACH });
    });
    raisedCache.set(roads, raised);
  }
  return raisedCache.get(roads);
}

const meets = ({ e: { bb }, room }, x0, z0, x1, z1) =>
  x1 > bb[0] - room && x0 < bb[1] + room && z1 > bb[2] - room && z0 < bb[3] + room;

function crownInRoad(e, { s, dist }, { v, k, width }) {
  const { low, top, radius } = CROWNS[v];
  const reach = radius * k * width;
  const deck = streetHeight(e, s);
  if (deck > BRIDGE.flat && dist <= e.hw + (e.sw || 0) + DECK_EDGE) return top * k > deck - BRIDGE.deck;
  if (dist >= e.hw + SIGN_SPACE + reach) return false;
  const heights = [deck, streetHeight(e, Math.max(0, s - reach)), streetHeight(e, Math.min(e.len, s + reach))];
  const highest = Math.max(...heights);
  return highest > BRIDGE.flat && low * k < highest + BRIDGE.clear && top * k > Math.min(...heights);
}

export function roomForCrowns(roads, x0, z0, x1, z1) {
  const raised = raisedRoads(roads).filter((road) => meets(road, x0, z0, x1, z1));
  return (x, z, sizesOf) => {
    let sizes = null;
    return !raised.some((road) => {
      if (!meets(road, x, z, x, z)) return false;
      const { e, boxes, room } = road;
      const at = e.poly.project(x, z, boxes, room);
      if (at.dist >= room) return false;
      sizes ??= sizesOf().map((size) => ({ ...size, width: size.width || usualWidth(x, z) }));
      return sizes.some((size) => crownInRoad(e, at, size));
    });
  };
}

const ROW = 6;

export function rowOf(streets) {
  return (x, z) => {
    let best = null;
    let gap = ROW;
    for (const e of streets) {
      const m = e.hw + gap;
      const [x0, x1, z0, z1] = e.bb;
      if (x < x0 - m || x > x1 + m || z < z0 - m || z > z1 + m) continue;
      const g = e.poly.project(x, z).dist - e.hw;
      if (g < gap) [gap, best] = [g, e];
    }
    return best && rowModel(best.street);
  };
}

function mappedSizes(known, model) {
  if (known) {
    const [kind, height, crown] = known;
    return [false, true].map((half) => measuredTree(kind % FROM_PHOTO, height, crown, half));
  }
  const k = UNKNOWN_TREE.usual + UNKNOWN_TREE.more;
  return (model == null ? [0, 1, 2, 3, 4, 5] : [model]).map((v) => ({ v, k, width: 0 }));
}

function woodTree(x, z) {
  const k = 0.7 + wallSeed({ x, z }, 3, 3) * 0.4;
  const kind = WOOD_KINDS[Math.floor(wallSeed({ x, z }, 4, 4) * WOOD_KINDS.length)];
  return { k, kind, sizes: () => (kind === 7 ? [7, 8] : [kind * 2, kind * 2 + 1]).map((v) => ({ v, k, width: 0 })) };
}

const KERB_OFF = 0.9;
export const DRIVE_WIDTH = { service: 4.6, lane: 3.2 };
const TRUNK = 0.5;
const footprint = (x, z, ax, az, w, dp) => ({ x, z, ax, az, hw: w / 2, hd: dp / 2 });
const reach = (f, lx, lz) => f.hw * Math.abs(f.ax * lx + f.az * lz) + f.hd * Math.abs(-f.az * lx + f.ax * lz);
const apart = (a, b) =>
  [
    [a.ax, a.az],
    [-a.az, a.ax],
    [b.ax, b.az],
    [-b.az, b.ax],
  ].some(([lx, lz]) => Math.abs((b.x - a.x) * lx + (b.z - a.z) * lz) > reach(a, lx, lz) + reach(b, lx, lz) + 0.25);

function clampS(v, a, b) {
  if (a > b) return null;
  return Math.max(a, Math.min(b, v));
}

export function driveways(streets, ground, x0, z0, x1, z1) {
  const out = [];
  for (const [kind, w] of Object.entries(DRIVE_WIDTH))
    for (const flat of ground[kind]) {
      const p = pairs(flat);
      for (const [x, z] of [p[0], p[p.length - 1]]) {
        if (!(x >= x0 - 20 && x < x1 + 20 && z >= z0 - 20 && z < z1 + 20)) continue;
        let best = null;
        for (const e of streets) {
          if (!e.sw) continue;
          const pr = e.poly.project(x, z);
          const gap = pr.dist - e.hw;
          if (gap > -1 && gap < e.sw + 4 && (!best || pr.dist < best.pr.dist)) best = { e, pr };
        }
        if (best)
          out.push({
            ri: best.e.ri,
            s0: best.pr.s - w / 2 - 0.6,
            s1: best.pr.s + w / 2 + 0.6,
            side: best.pr.d > 0 ? 1 : -1,
          });
      }
    }
  return out;
}

export function tileAreas(G, ground, roads, keys, shell) {
  const start = G.plain.n;
  const groundStart = G.plain.idx.length;
  groundAreas(() => G, { ...ground, water: [] });
  if (keys) cutGroundAreas(G.plain, groundStart, tunnelCuts([...keys.roads].map((ri) => roads[ri])));
  if (!shell) return;
  shell.append(G.plain, start, groundStart);
  const farWater = new GeoB();
  groundAreas(() => ({ plain: farWater }), { water: ground.water });
  shell.append(farWater);
}

export function tileDetail(job) {
  const { i, j, size, G, sign, parts, realParts, ground, roads, keys, look, site, worldLamps, river } = job;
  const x0 = i * size;
  const z0 = j * size;
  const x1 = x0 + size;
  const z1 = z0 + size;
  const inTile = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1;
  const near = streetsNear(roads, keys);
  const streets = near.filter((e) => e.town && !e.lot && e.sw);
  const nearRoad = nearRoadOf(near);
  const R2 = mulberry32(((i * 73856093) ^ (j * 19349663)) >>> 0);
  const rr = (a, b) => a + (b - a) * R2();
  const pick = (arr) => arr[Math.floor(R2() * arr.length)];
  const props = {};
  const put = (name, x, z, ry, o) => {
    const q = o || {};
    if (LAMP_TOPS[name] && !lampFits(near, name, x, z, q.y)) return;
    const s = Array.isArray(q.s) ? q.s : [q.s || 1, q.s || 1, q.s || 1];
    (props[name] || (props[name] = [])).push(x, z, ry || 0, q.y || 0, s[0], s[1], s[2], q.c == null ? 0xffffff : q.c);
  };
  const footprints = parts.map((rec) => {
    const [, [x, z, hl, hw, ang]] = rec;
    const hall = commercialFronts(rec, job.storefronts);
    if (hall) realParts.push(hall);
    return footprint(x, z, Math.cos(ang), Math.sin(ang), hl * 2, hw * 2);
  });
  const footprintFree = (f) => footprints.every((o) => apart(o, f));
  const Gof = () => G;
  groundLines(Gof, ground, (width) => (x, z) => !river.inWater(x, z) && !nearRoad(x, z, width / 2 + 0.15));
  const gardenTrees = [];
  realFronts(
    {
      streets,
      realParts,
      Gof,
      sign,
      put,
      footprint,
      footprintFree,
      footprints,
      apart,
      nearRoad,
      rows: [],
      look,
      doorC: DOOR_COLOURS,
      balC: BALCONY_COLOURS,
      binC: BIN_COLOURS,
      R2,
      rr,
      pick,
      gardenTrees,
      clampS,
      storefronts: job.storefronts,
      detailed: job.detailed,
      labels: job.labels,
      shops: look.shopCount || 16,
    },
    { ground },
  );
  let yardSign = null;
  if (site && site.at && inTile(site.at[0], site.at[1])) {
    const lotRoad = near.find((e) => e.lot);
    const lot = lotRoad ? { ...lotRoad, hw: roads[lotRoad.ri].hw } : null;
    const parkTrees = [];
    yardSign = siteModel(
      {
        g: G.plain,
        shared: G,
        blds: [],
        footprints,
        footprint,
        obst: [],
        parkTrees,
        M: { edgeList: near },
        realBoxes: partBoxes(parts),
        footprintFree,
        put,
      },
      site,
      lot,
    );
    for (const t of parkTrees) gardenTrees.push(t);
  }
  const drives = driveways(near, ground, x0, z0, x1, z1);
  const kerbFree = (e, s, sd) =>
    sd !== e.med &&
    !(e.bus?.side === sd && Math.abs(e.bus.s - s) < 12) &&
    !(e.zebra != null && Math.abs(e.zebra - s) < 6) &&
    !drives.some((d) => d.ri === e.ri && d.side === sd && s > d.s0 - 1 && s < d.s1 + 1);
  const trees = [];
  const trunks = [];
  for (let k = 0; k + 1 < ground.trees.length; k += 2) trunks.push({ x: ground.trees[k], z: ground.trees[k + 1] });
  const lamps = [];
  for (const l of worldLamps || [])
    if (inTile(l.x, l.z)) {
      lamps.push({ x: l.x, z: l.z });
      put('lamp_led', l.x, l.z, Math.atan2(Math.cos(l.h), Math.sin(l.h)), { y: l.y });
    }
  furniture(streets, near, inTile, put, kerbFree, footprintFree, R2, rr, pick, trunks);
  for (let k = 0; k + 1 < ground.lamps.length; k += 2) {
    let x = ground.lamps[k];
    let z = ground.lamps[k + 1];
    let best = null;
    for (const e of near) {
      const pr = e.poly.project(x, z);
      if (pr.dist < e.hw + (e.sw || 0) + 4 && (!best || pr.dist < best.pr.dist)) best = { e, pr };
    }
    if (best && Math.abs(best.pr.d) < best.e.hw + KERB_OFF && best.pr.s > 0 && best.pr.s < best.e.len) continue;
    const q = best ? best.e.poly.at(best.pr.s) : null;
    const sd = best && best.pr.d > 0 ? 1 : -1;
    if (river.inWater(x, z)) {
      if (!best) continue;
      const parapet = (best.e.hw + best.e.sw + BRIDGE.beside) * sd;
      x = q.x - q.dz * parapet;
      z = q.z + q.dx * parapet;
    }
    lamps.push({ x, z });
    put(best && best.e.kind === 'zone' ? 'lamp_post' : 'lamp_led', x, z, q ? Math.atan2(q.dz * sd, -q.dx * sd) : 0, {
      y: best ? streetHeight(best.e, best.pr.s) : 0,
    });
  }
  const nextDoor = (job.houses || [])
    .filter(
      ([, [x, z, hl, hw]]) =>
        !inTile(x, z) && x > x0 - hl - hw && x < x1 + hl + hw && z > z0 - hl - hw && z < z1 + hl + hw,
    )
    .map(([, [x, z, hl, hw, ang]]) => footprint(x, z, Math.cos(ang), Math.sin(ang), hl * 2, hw * 2));
  const noHouse = (f) => footprintFree(f) && nextDoor.every((o) => apart(o, f));
  streetLamps({ near, ground, inTile, put, kerbFree, lamps, noHouse, trunks, mainLamps: !!worldLamps, river });
  const blocked = (x, z, r) =>
    nearRoad(x, z, r) || footprints.some((f) => hyp(f.x - x, f.z - z) < Math.hypot(f.hw, f.hd) * 0.8 + r);
  const onCarriageway = carriagewayOf(near);
  const inRow = rowOf(near);
  const inHouse = (x, z) => !footprintFree(footprint(x, z, 1, 0, TRUNK, TRUNK));
  const sp2v = (sp) => (sp === 6 ? 6 : sp >= 7 ? 7 + Math.floor(R2() * 2) : sp * 2 + Math.floor(R2() * 2));
  const crownFits = roomForCrowns(roads, x0, z0, x1, z1);
  const tree = (x, z, k, v, { width = 0, plain = 0, sizes = () => [{ v, k, width }] } = {}) => {
    if (river.inWater(x, z)) return;
    const conifer = v >= 7;
    const row = [
      x,
      z,
      k,
      v,
      R2() * TAU,
      (conifer ? 0.3 : 0.23) + rr(-0.03, 0.04),
      rr(0.12, 0.32),
      rr(0.78, 0.98),
      width,
      plain,
    ];
    if (crownFits(x, z, sizes)) addAll(trees, row);
  };
  for (let k = 0; k + 1 < ground.trees.length; k += 2) {
    const x = ground.trees[k];
    const z = ground.trees[k + 1];
    if (onCarriageway(x, z) || inHouse(x, z)) continue;
    const known = job.species?.[treeKey(x, z)];
    const model = inRow(x, z);
    const sizes = () => mappedSizes(known, model);
    if (known) {
      const half = R2() < 0.5;
      const [kind, height, crown] = known;
      const real = measuredTree(kind % FROM_PHOTO, height, crown, model == null ? half : model % 2 === 1);
      tree(x, z, real.k, real.v, { width: real.width, plain: kind >= FROM_PHOTO ? 1 : 0, sizes });
    } else {
      const k = UNKNOWN_TREE.usual + rr(UNKNOWN_TREE.less, UNKNOWN_TREE.more);
      const v = sp2v(Math.floor(R2() * 3));
      tree(x, z, k, model ?? v, { sizes });
    }
  }
  for (const t of gardenTrees) if (inTile(t.x, t.z)) tree(t.x, t.z, t.k, sp2v(t.sp));
  for (const flat of ground.wood) {
    const poly = pairs(flat);
    const xs = poly.map((q) => q[0]);
    const zs = poly.map((q) => q[1]);
    for (let x = Math.floor(Math.min(...xs) / 9) * 9 + 4; x < Math.max(...xs); x += 9)
      for (let z = Math.floor(Math.min(...zs) / 9) * 9 + 4; z < Math.max(...zs); z += 9) {
        const jx = x + (wallSeed({ x, z }, 1, 2) - 0.5) * 6;
        const jz = z + (wallSeed({ x, z }, 2, 1) - 0.5) * 6;
        if (!inPolygon(jx, jz, poly) || !nearRoad(jx, jz, 60) || blocked(jx, jz, 1.5)) continue;
        const { k, kind, sizes } = woodTree(x, z);
        tree(jx, jz, k, sp2v(kind), { sizes });
      }
  }
  for (const flat of ground.green) {
    const poly = pairs(flat);
    if (trunks.some((t) => inPolygon(t.x, t.z, poly))) continue;
    const xs = poly.map((q) => q[0]);
    const zs = poly.map((q) => q[1]);
    for (let x = Math.floor(Math.min(...xs) / 23) * 23 + 11; x < Math.max(...xs); x += 23)
      for (let z = Math.floor(Math.min(...zs) / 23) * 23 + 11; z < Math.max(...zs); z += 23) {
        const jx = x + (wallSeed({ x, z }, 5, 2) - 0.5) * 12;
        const jz = z + (wallSeed({ x, z }, 6, 1) - 0.5) * 12;
        if (wallSeed({ x, z }, 7, 7) < 0.45 || !inPolygon(jx, jz, poly) || blocked(jx, jz, 2.5)) continue;
        tree(jx, jz, 0.8 + wallSeed({ x, z }, 8, 3) * 0.5, sp2v(Math.floor(wallSeed({ x, z }, 9, 4) * 4)));
      }
  }
  const packed = {};
  for (const [name, list] of Object.entries(props)) packed[name] = new Float32Array(list);
  return { props: packed, trees: new Float32Array(trees), drives, yardSign };
}

function streetHeight(e, s) {
  const i = e.poly.seg(s);
  const a = e.poly.p[i].y || 0;
  const b = e.poly.p[i + 1].y || 0;
  const t = (s - e.poly.cum[i]) / (e.poly.cum[i + 1] - e.poly.cum[i]);
  return a + (b - a) * t;
}

const inTunnel = (e, s) => e.sections.some(({ kind, s0, s1 }) => COVERED.has(kind) && s >= s0 && s <= s1);

export function lampFits(streets, name, x, z, foot = 0) {
  return !streets.some((e) => {
    const edge = e.hw + (e.sw || 0);
    const reach = edge + COVER_EDGE;
    if (x < e.bb[0] - reach || x > e.bb[1] + reach || z < e.bb[2] - reach || z > e.bb[3] + reach) return false;
    const at = e.poly.project(x, z);
    if (at.dist > reach) return false;
    const deck = streetHeight(e, at.s);
    if (Math.abs(deck - foot) < OTHER_LEVEL && inTunnel(e, at.s)) return true;
    return at.dist <= edge + DECK_EDGE && deck > foot + OTHER_LEVEL && deck - BRIDGE.deck < foot + LAMP_TOPS[name];
  });
}

const inOtherRoad = (roads, own, q, height = 0) =>
  roads.some((o) => {
    if (o === own || q.x < o.bb[0] - o.hw || q.x > o.bb[1] + o.hw || q.z < o.bb[2] - o.hw || q.z > o.bb[3] + o.hw)
      return false;
    const at = o.poly.project(q.x, q.z);
    return at.dist < o.hw && Math.abs(streetHeight(o, at.s) - height) < OTHER_LEVEL;
  });

function onSide(e, s, sd, o) {
  const p = e.poly.at(s);
  return { x: p.x - p.dz * sd * o, z: p.z + p.dx * sd * o, ry: Math.atan2(p.dz * sd, -p.dx * sd), s };
}

const lineOf = (flat) => new Poly(pairs(flat).map(([x, z]) => ({ x, z })));

const onRoadway = (roads, q, height) =>
  roads.some((e) => {
    const reach = e.hw + LAMP.room;
    if (q.x < e.bb[0] - reach || q.x > e.bb[1] + reach || q.z < e.bb[2] - reach || q.z > e.bb[3] + reach) return false;
    const at = e.poly.project(q.x, q.z);
    return at.dist < reach && Math.abs(streetHeight(e, at.s) - height) < OTHER_LEVEL;
  });

function furniture(streets, near, inTile, put, kerbFree, footprintFree, R2, rr, pick, trunks) {
  for (const e of streets) {
    const free = (q, r) =>
      footprintFree({ x: q.x, z: q.z, ax: 1, az: 0, hw: r, hd: r }) &&
      !inOtherRoad(near, e, q, streetHeight(e, q.s)) &&
      !trunks.some((t) => hyp(t.x - q.x, t.z - q.z) < r + TRUNK);
    const s0 = e.trimA + 6;
    const s1 = e.len - e.trimB - 6;
    const here = (q) => inTile(q.x, q.z);
    if (e.bus) {
      const { s, side } = e.bus;
      const offset = e.hw + 3.1 + Math.max(0.9, e.sw - 0.8);
      const stop = onSide(e, s + side * STOP_POLE, side, e.hw + 3.55);
      const opts = { y: streetHeight(e, s) + 0.145 };
      if (here(stop)) put('haltestelle', stop.x, stop.z, stop.ry + Math.PI / 2, opts);
      const shelter = onSide(e, s - side * 3.8, side, offset);
      if (here(shelter) && e.sw >= 1.55 && free(shelter, 1.2)) {
        for (const name of ['shelter', 'shelter_lit', 'shelter_glass'])
          put(name, shelter.x, shelter.z, shelter.ry, opts);
      }
      const bin = onSide(e, s - side * 7.5, side, e.hw + 3.64);
      if (here(bin) && free(bin, 0.4)) put('bin', bin.x, bin.z, bin.ry, opts);
    }
    if (e.kind === 'main') {
      for (let s = s0 + 4; s < s1; s += rr(26, 40)) {
        const sd = R2() < 0.5 ? 1 : -1;
        if (!kerbFree(e, s, sd) || !kerbFree(e, s + 2, sd) || !kerbFree(e, s - 1, sd)) continue;
        const what = R2();
        const q = onSide(e, s, sd, e.hw + KERB_OFF);
        if (!here(q) || Math.abs(streetHeight(e, s)) > 0.15 || !free(q, 0.5)) continue;
        const y = streetHeight(e, s) + 0.13;
        if (what < 0.3) put('bin', q.x, q.z, q.ry + Math.PI, { y });
        else if (what < 0.5) {
          const q2 = onSide(e, s, sd, e.hw + Math.max(KERB_OFF, e.sw - 0.93));
          if (e.sw < 2 || !free(q2, 1.36)) continue;
          put('bikerack', q2.x, q2.z, q2.ry, { y });
          for (let k = 0; k < 3; k++)
            if (R2() < 0.55) {
              const q3 = onSide(e, s - 1 + k + 0.145, sd, e.hw + Math.max(KERB_OFF, e.sw - 0.93));
              put('bicycle', q3.x, q3.z, q3.ry + Math.PI / 2, {
                y,
                c: pick([0xffc7ba, 0xc3deff, 0xa2adae, 0xffffff, 0xadffbc, 0xffe7be]),
              });
            }
        } else if (what < 0.62) {
          const q2 = onSide(e, s, sd, e.hw + Math.max(2.3, e.sw - 0.25));
          if (e.sw >= 2.2 && free(q2, 0.55)) put(R2() < 0.65 ? 'stromkasten' : 'cabinet', q2.x, q2.z, q2.ry, { y });
        } else if (what < 0.7) put('postbox', q.x, q.z, q.ry + Math.PI);
        else if (what < 0.8 && e.sw >= 2.4) {
          const seat = onSide(e, s, sd, e.hw + e.sw - 0.35);
          if (free(seat, 1.1)) put(R2() < 0.55 ? 'parkbench' : 'bench', seat.x, seat.z, seat.ry, { y });
        } else if (what < 0.88 && e.sw >= 2.3) {
          const sc = onSide(e, s, sd, e.hw + e.sw - 0.38);
          if (free(sc, 0.6)) put('scooter', sc.x, sc.z, sc.ry + rr(-0.4, 0.4), { y });
        } else if (what < 0.94 && e.sw >= 2.4) {
          const af = onSide(e, s, sd, e.hw + e.sw - 0.45);
          if (free(af, 0.6)) put('aframe', af.x, af.z, af.ry + rr(-0.25, 0.25), { y });
        } else if (e.sw >= 2.6) {
          const cf = onSide(e, s, sd, e.hw + e.sw - 0.62);
          if (free(cf, 1.1)) put('cafe', cf.x, cf.z, cf.ry, { y });
        }
      }
    }
    if (e.kind === 'town' && e.sw >= 2.3) {
      for (let s = s0 + 22; s < s1 - 12; s += rr(42, 60)) {
        const sd = R2() < 0.5 ? 1 : -1;
        if (!kerbFree(e, s, sd)) continue;
        const q = onSide(e, s, sd, e.hw + e.sw - 0.32);
        if (!here(q) || Math.abs(streetHeight(e, s)) > 0.15 || !free(q, 0.6)) continue;
        const y = streetHeight(e, s) + 0.13;
        const pickItem = R2();
        if (pickItem < 0.35) put('stromkasten', q.x, q.z, q.ry, { y });
        else if (pickItem < 0.7) put('scooter', q.x, q.z, q.ry + rr(-0.5, 0.5), { y });
        else put('citybike', q.x, q.z, q.ry + Math.PI / 2, { y });
      }
    }
  }
}

const LAMP_PLACES = [1, -1].flatMap((side) => [0, 4, -4].map((along) => [side, along]));
const LAMP = { mouth: 3, apart: 35, beside: 14, room: 0.4, foot: 0.3 };
const FILL_EDGE = 0.32;

function lampSpot(e, s, sd) {
  const y = streetHeight(e, s);
  const section = e.sections.find(({ s0, s1 }) => s >= s0 && s <= s1);
  const flat = e.flat?.some(([a, b]) => s >= a && s <= b);
  const beside = { off: e.hw + KERB_OFF, y };
  if (e.sw) return { ...beside, bridge: flat || section?.kind === 'deck' };
  if (flat) return null;
  if (!section) return beside;
  if (section.kind === 'deck') return { off: e.hw + BRIDGE.beside, y, bridge: true };
  const slope = section.kind === 'fill' ? Math.min(...(sd > 0 ? section.wr : section.wl)) : 0;
  const out = KERB_OFF - FILL_EDGE;
  return slope ? { ...beside, y: y * (1 - Math.min(1, out / slope)) } : null;
}

function streetLamps({ near, ground, inTile, put, kerbFree, lamps, noHouse, trunks, mainLamps, river }) {
  const drives = Object.entries(DRIVE_WIDTH).flatMap(([kind, width]) =>
    ground[kind].map((flat) => ({ poly: lineOf(flat), reach: width / 2 + LAMP.foot })),
  );
  const inBay = ({ bay }, s, sd) => bay?.side === sd && s > bay.s0 - 1 && s < bay.s1 + 1;
  const lampNear = (q) => lamps.some((l) => hyp(l.x - q.x, l.z - q.z) < LAMP.beside);
  const free = (roads, q, y) =>
    noHouse(footprint(q.x, q.z, 1, 0, LAMP.foot * 2, LAMP.foot * 2)) &&
    !onRoadway(roads, q, y) &&
    !drives.some(({ poly, reach }) => poly.project(q.x, q.z).dist < reach) &&
    !trunks.some((t) => hyp(t.x - q.x, t.z - q.z) < LAMP.foot + TRUNK);
  for (const e of near) {
    if (!e.lit || e.lot || (mainLamps && e.kind === 'main')) continue;
    const zone = e.kind === 'zone';
    const name = zone ? 'lamp_post' : e.kind === 'main' ? 'lamp_led' : 'lamp_peitsche';
    const first = e.trimA + LAMP.mouth;
    const length = e.len - e.trimB - LAMP.mouth - first;
    if (length < 0) continue;
    const inJunction = (s) => s < first || s > first + length;
    const count = Math.ceil(length / LAMP.apart);
    for (let k = 0; k <= count; k++) {
      const s = first + (count ? (length * k) / count : 0);
      const sd = e.oneway || (k < count && k % 2 === 0) ? 1 : -1;
      const wanted = onSide(e, s, sd, e.hw + KERB_OFF);
      if (!inTile(wanted.x, wanted.z) || lampNear(wanted)) continue;
      for (const [side, along] of LAMP_PLACES) {
        const at = s + along;
        const spot = lampSpot(e, at, sd * side);
        if (!spot || inJunction(at) || !kerbFree(e, at, sd * side) || inBay(e, at, sd * side)) continue;
        const { off, y, bridge } = spot;
        const q = onSide(e, at, sd * side, off);
        const roads = bridge ? near.filter((o) => o !== e) : near;
        if (!inTile(q.x, q.z) || !free(roads, q, y) || (!bridge && river.inWater(q.x, q.z))) continue;
        put(name, q.x, q.z, q.ry, { y });
        lamps.push(q);
        break;
      }
    }
  }
}

function inPolygon(x, z, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c;
  }
  return c;
}

export function farTrees({ ground, streets, roads, species, square }) {
  const nearRoad = nearRoadOf(streets);
  const onCarriageway = carriagewayOf(streets);
  const crownFits = roomForCrowns(roads, ...square);
  const inRow = rowOf(streets);
  const out = [];
  for (let k = 0; k + 1 < ground.trees.length; k += 2) {
    const x = ground.trees[k];
    const z = ground.trees[k + 1];
    const sizes = () => mappedSizes(species?.[treeKey(x, z)], inRow(x, z));
    if (!onCarriageway(x, z) && crownFits(x, z, sizes)) out.push(x, z, 1);
  }
  for (const flat of ground.wood) {
    const poly = pairs(flat);
    const xs = poly.map((q) => q[0]);
    const zs = poly.map((q) => q[1]);
    for (let x = Math.floor(Math.min(...xs) / 9) * 9 + 4; x < Math.max(...xs); x += 9)
      for (let z = Math.floor(Math.min(...zs) / 9) * 9 + 4; z < Math.max(...zs); z += 9) {
        const jx = x + (wallSeed({ x, z }, 1, 2) - 0.5) * 6;
        const jz = z + (wallSeed({ x, z }, 2, 1) - 0.5) * 6;
        if (!inPolygon(jx, jz, poly) || !nearRoad(jx, jz, 60) || nearRoad(jx, jz, 1.5)) continue;
        if (crownFits(jx, jz, woodTree(x, z).sizes)) out.push(jx, jz, 0.9);
      }
  }
  return out;
}

export const streetsNear = (roads, keys) => (keys ? [...keys.roads].map((ri) => streetOf(roads, ri)) : []);
