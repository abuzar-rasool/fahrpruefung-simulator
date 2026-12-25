import { BUILDING_TILE } from '../core/tiles.js';
import { Poly, addAll, hyp } from '../core/util.js';
import { BRIDGE, COLOUR } from './bridges.js';
import { GeoB } from './lod2mesh.js';
import { onBorder, pointIn } from './river.js';
import { DRIVE_WIDTH, pairs } from './stream-detail.js';

const RAIL = {
  reach: 30,
  step: 0.5,
  probe: 0.25,
  seam: 0.02,
  bank: 2.5,
  edge: 0.1,
  posts: 4,
  room: 0.3,
  lead: 1,
  wide: 2.5,
  square: 5,
  town: 60,
  same: 0.4,
};
const HOUSE_ROOM = 0.2;
const POST = 0.06;

const boxOf = (p) => {
  const [xs, zs] = [0, 1].map((k) => p.map((q) => q[k]));
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
};
function inBox(box, x, z, pad = 0) {
  const [x0, z0, x1, z1] = box;
  return x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad;
}
const areasOf = (polygons) => polygons.map((p) => ({ p, box: boxOf(p) }));
const areaAt = (areas, x, z) => areas.find(({ p, box }) => inBox(box, x, z) && pointIn(x, z, p));

function insideHouse(decoded) {
  const houses = decoded.flatMap(({ parts }) => parts.map(([, at]) => at));
  return ({ x, z }) =>
    houses.some(([hx, hz, hl, hw, turn = 0]) => {
      const [dx, dz, c, s] = [x - hx, z - hz, Math.cos(turn), Math.sin(turn)];
      return Math.abs(dx * c + dz * s) < hl + HOUSE_ROOM && Math.abs(dz * c - dx * s) < hw + HOUSE_ROOM;
    });
}

function besideRoads(roads) {
  const lines = roads.map((road) => ({ road, poly: new Poly(road.pts), box: boxOf(road.pts.map((p) => [p.x, p.z])) }));
  return ({ x, z }, gap, self) =>
    lines.some(({ road, poly, box }) => {
      const reach = road.hw + road.sw + gap;
      return road !== self && inBox(box, x, z, reach) && poly.project(x, z).dist < reach;
    });
}

function deckEdge(at, decks, water) {
  const area = (d) => {
    const { x, z } = at(d);
    return areaAt(decks, x, z);
  };
  let [on, off] = [0, 0];
  while (area(off)) {
    [on, off] = [off, off + RAIL.step];
    if (off > RAIL.reach) return null;
  }
  if (!off) return null;
  while (off - on > 0.02) {
    const middle = (on + off) / 2;
    if (area(middle)) on = middle;
    else off = middle;
  }
  const { x, z } = at(on + RAIL.probe);
  return areaAt(water, x, z) ? on : null;
}

function filled(edges) {
  const known = edges.flatMap((edge, k) => (edge === null ? [] : [k]));
  return edges.map((edge, k) => {
    if (edge !== null || !known.length) return edge;
    const after = known.find((n) => n > k) ?? known.at(-1);
    const before = known.findLast((n) => n < k) ?? after;
    return before === after || k > after
      ? edges[after]
      : edges[before] + ((edges[after] - edges[before]) * (k - before)) / (after - before);
  });
}

const atSeam = ({ x, z }) => onBorder([x, z], [x, z]);
const longEnough = (run) =>
  run.length > 1 && (lengthOf(run) >= BRIDGE.shortest || atSeam(run[0]) || atSeam(run.at(-1)));

function freeRuns(points, free) {
  const runs = [];
  let run = [];
  for (const p of points) {
    if (free(p)) run.push(p);
    else {
      runs.push(run);
      run = [];
    }
  }
  return [...runs, run].filter(longEnough);
}

const lengthOf = (points) =>
  points.reduce((sum, p, k) => (k ? sum + hyp(p.x - points[k - 1].x, p.z - points[k - 1].z) : 0), 0);

function roadRails(road, decks, water, taken, inHouse) {
  const line = new Poly(road.pts);
  const usual = road.hw + road.sw + BRIDGE.beside;
  const runs = [];
  for (const [a, b] of road.flat)
    for (const side of road.kind === 'motorway' && road.oneway ? [1] : [-1, 1]) {
      const parts = Math.ceil((b - a) / BRIDGE.piece);
      const across = Array.from({ length: parts + 1 }, (_, k) => {
        const q = line.at(a + ((b - a) * k) / parts);
        return (d) => ({ x: q.x - q.dz * side * d, z: q.z + q.dx * side * d });
      });
      const known = across.map((at) => deckEdge(at, decks, water));
      const edges = filled(known);
      const lead = RAIL.square / BRIDGE.piece;
      const first = known.findIndex((edge) => edge !== null) - lead;
      const last = known.findLastIndex((edge) => edge !== null) + lead;
      const row = across.map((at, k) => {
        const out = Math.max(usual, (edges[k] ?? 0) - RAIL.edge);
        const onSquare = out > usual + RAIL.wide && (k < first || k > last);
        return { ...at(out), post: k % RAIL.posts === 0, at, out, onSquare };
      });
      const free = ({ x, z, at, out, onSquare }) => {
        if (onSquare) return false;
        for (let d = usual; d < out; d++) if (taken(at(d), BRIDGE.gap, road)) return false;
        return !taken({ x, z }, BRIDGE.gap, road) && (out === usual || !inHouse({ x, z }));
      };
      for (const points of freeRuns(row, free)) runs.push({ points, lift: road.sw ? BRIDGE.walk : 0 });
    }
  return runs;
}

function outwardOf(a, b, p) {
  const L = hyp(b[0] - a[0], b[1] - a[1]) || 1;
  const [nx, nz] = [(b[1] - a[1]) / L, (a[0] - b[0]) / L];
  const inward = pointIn((a[0] + b[0]) / 2 + nx * 0.02, (a[1] + b[1]) / 2 + nz * 0.02, p);
  return inward ? [-nx, -nz] : [nx, nz];
}

function deckRails({ p }, decks, water, file, blocked) {
  const pieces = p.flatMap((a, i) => {
    const b = p[(i + 1) % p.length];
    const [ox, oz] = outwardOf(a, b, p);
    const parts = Math.max(1, Math.ceil(hyp(b[0] - a[0], b[1] - a[1]) / BRIDGE.piece));
    const at = (t) => ({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t });
    const out = ({ x, z }, d) => [x + ox * d, z + oz * d];
    const isWet = (q, d) => {
      const probe = out(q, d);
      return !!areaAt(water, ...probe) && !areaAt(decks, ...probe);
    };
    const middles = Array.from({ length: parts }, (_, k) => at((k + 0.5) / parts));
    const isEnd = middles.filter((q) => inBox(file, ...out(q, RAIL.bank)) && !isWet(q, RAIL.bank)).length > parts / 2;
    return middles.map((q, k) => {
      const seam = !inBox(file, ...out(q, RAIL.probe));
      const open = !onBorder(a, b) && !isEnd && isWet(q, seam ? RAIL.seam : RAIL.probe) && !blocked(q);
      return { from: at(k / parts), to: at((k + 1) / parts), open };
    });
  });
  const start = pieces.findIndex(({ open }) => !open) + 1;
  const runs = [[]];
  for (const { from, to, open } of [...pieces.slice(start), ...pieces.slice(0, start)]) {
    const run = runs.at(-1);
    if (!open) runs.push([]);
    else addAll(run, run.length ? [to] : [from, to]);
  }
  return runs
    .filter(longEnough)
    .map((run) => ({ points: run.map((q, k) => ({ ...q, post: k % RAIL.posts === 0 })), lift: 0 }));
}

function waysOverWater(decoded, decks, water) {
  return Object.entries(DRIVE_WIDTH).flatMap(([kind, width]) =>
    decoded
      .flatMap(({ ground }) => ground?.[kind] || [])
      .map((flat) => {
        const line = new Poly(pairs(flat).map(([x, z]) => ({ x, z })));
        const parts = Math.max(1, Math.ceil(line.len / BRIDGE.piece));
        const stations = Array.from({ length: parts + 1 }, (_, k) => line.at((line.len * k) / parts));
        const wet = stations.map(({ x, z }) => !!areaAt(water, x, z) && !areaAt(decks, x, z));
        return { line, width, stations, wet };
      })
      .filter(({ wet }) => wet.some(Boolean)),
  );
}

function wayRails({ stations, wet, width }, blocked) {
  const lead = Math.round(RAIL.lead / BRIDGE.piece);
  const over = wet.map((_, k) => wet.slice(Math.max(0, k - lead), k + lead + 1).some(Boolean));
  return [-1, 1].flatMap((side) => {
    const reach = (width / 2 + BRIDGE.beside) * side;
    const points = stations.map((q, k) => ({
      x: q.x - q.dz * reach,
      z: q.z + q.dx * reach,
      over: over[k],
      post: k % RAIL.posts === 0,
    }));
    return freeRuns(points, (q) => q.over && !blocked(q)).map((list) => ({ points: list, lift: 0 }));
  });
}

function nearFile({ pts }, file) {
  const [x0, z0, x1, z1] = file;
  const [left, top, right, bottom] = boxOf(pts.map(({ x, z }) => [x, z]));
  return left < x1 + RAIL.town && right > x0 - RAIL.town && top < z1 + RAIL.town && bottom > z0 - RAIL.town;
}

export function bridgeRails({ roads, near, decoded, decks, square }) {
  const size = BUILDING_TILE.size;
  const [i, j] = [Math.floor(square[0] / size), Math.floor(square[1] / size)];
  const file = [i * size, j * size, (i + 1) * size, (j + 1) * size];
  const flat = roads.filter((road) => road.flat && nearFile(road, file));
  const water = areasOf(decoded.flatMap(({ ground }) => ground?.water || []).map(pairs));
  if (!flat.length && !water.length) return [];
  const areas = areasOf(decks);
  const taken = besideRoads([...near].map((i) => roads[i]));
  const inHouse = insideHouse(decoded);
  const runs = flat.flatMap((road) => roadRails(road, areas, water, taken, inHouse));
  const beside = runs.flatMap(({ points }) => points);
  const railed = (q) => beside.some((p) => hyp(p.x - q.x, p.z - q.z) < RAIL.same);
  const blocked = (q) => taken(q, RAIL.room) || inHouse(q);
  for (const deck of areas)
    addAll(
      runs,
      deckRails(deck, areas, water, file, (q) => blocked(q) || railed(q)),
    );
  const ways = waysOverWater(decoded, areas, water);
  const onOther = (self, { x, z }) => ways.some((way) => way !== self && way.line.project(x, z).dist < way.width / 2);
  for (const way of ways)
    addAll(
      runs,
      wayRails(way, (q) => blocked(q) || onOther(way, q)),
    );
  return runs;
}

function inside([x0, z0, x1, z1], a, b) {
  let [from, to] = [0, 1];
  for (const [d, low, high] of [
    [b.x - a.x, x0 - a.x, x1 - a.x],
    [b.z - a.z, z0 - a.z, z1 - a.z],
  ]) {
    if (!d && (low > 0 || high <= 0)) return null;
    if (!d) continue;
    from = Math.max(from, Math.min(low / d, high / d));
    to = Math.min(to, Math.max(low / d, high / d));
  }
  return from < to ? [from, to] : null;
}

const isCorner = (p, k, points) => {
  const [before, after] = [points[k - 1], points[k + 1]];
  if (!before || !after) return true;
  return Math.abs((p.x - before.x) * (after.z - p.z) - (p.z - before.z) * (after.x - p.x)) > 0.002;
};

export function railMesh(runs, square) {
  const g = new GeoB();
  const [x0, z0, x1, z1] = square;
  const bar = (H, L, lift, y, height, width, colour) => {
    g.color(colour);
    g.box(H, 0, L, -width / 2, width / 2, lift + y, lift + y + height);
  };
  for (const { points, lift } of runs) {
    const corners = points.filter(isCorner);
    for (let k = 1; k < corners.length; k++) {
      const [a, b] = [corners[k - 1], corners[k]];
      const part = inside(square, a, b);
      if (!part) continue;
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const L = hyp(dx, dz);
      const [x, z] = [a.x + dx * part[0], a.z + dz * part[0]];
      const H = (u, f, y) => [x + (dx * u - dz * f) / L, y, z + (dz * u + dx * f) / L];
      const length = L * (part[1] - part[0]);
      bar(H, length, 0, -0.05, lift + 0.15, 0.3, COLOUR.parapet);
      bar(H, length, lift, BRIDGE.parapet - 0.06, 0.06, 0.08, COLOUR.post);
      for (const y of [0.4, 0.72]) bar(H, length, lift, y, 0.04, 0.04, COLOUR.rail);
    }
    points.forEach((p, k) => {
      const toEnd = Math.min(k, points.length - 1 - k);
      if (!(toEnd === 0 || (p.post && toEnd > 1)) || p.x < x0 || p.x >= x1 || p.z < z0 || p.z >= z1) return;
      const [a, b] = [points[Math.max(0, k - 1)], points[Math.min(points.length - 1, k + 1)]];
      const L = hyp(b.x - a.x, b.z - a.z) || 1;
      const [dx, dz] = [(b.x - a.x) / L, (b.z - a.z) / L];
      const H = (u, f, y) => [p.x + dx * u - dz * f, y, p.z + dz * u + dx * f];
      bar((u, f, y) => H(u - POST / 2, f, y), POST, lift, 0, BRIDGE.parapet, POST, COLOUR.post);
    });
  }
  return g;
}
