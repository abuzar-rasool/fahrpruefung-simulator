import { BUILDING_TILE } from '../core/tiles.js';
import { Poly, addAll, hyp } from '../core/util.js';
import { BRIDGE, COLOUR } from './bridges.js';
import { GeoB } from './lod2mesh.js';
import { boxOf, onBorder, overlap, pointIn, roadLine } from './river.js';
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
  around: 40,
  seen: 4,
  same: 0.4,
  bend: 0.03,
};
const HOUSE_ROOM = 0.2;
const POST = 0.06;
const ROW = 8;

function inBox(box, x, z, pad = 0) {
  const [x0, z0, x1, z1] = box;
  return x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad;
}
const areasOf = (polygons) => polygons.map((p) => ({ p, box: boxOf(p), rows: null }));

function rowsOf({ p, box }) {
  const rows = Array.from({ length: Math.floor((box[3] - box[1]) / ROW) + 1 }, () => []);
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    const [low, high] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])].map((z) => Math.floor((z - box[1]) / ROW));
    for (let row = low; row <= high; row++) rows[row].push([a, b]);
  });
  return rows;
}

function areaAt(areas, x, z) {
  for (const area of areas) {
    if (!inBox(area.box, x, z)) continue;
    area.rows ??= rowsOf(area);
    let inside = false;
    for (const [[ax, az], [bx, bz]] of area.rows[Math.floor((z - area.box[1]) / ROW)])
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    if (inside) return area;
  }
  return null;
}

function housesNear(decoded, square) {
  const houses = [];
  for (const { parts } of decoded)
    for (const [, [x, z, hl, hw, turn = 0]] of parts) {
      const r = hyp(hl, hw) + HOUSE_ROOM;
      if (inBox(square, x, z, RAIL.around + r))
        houses.push({ x, z, hl, hw, c: Math.cos(turn), s: Math.sin(turn), box: [x - r, z - r, x + r, z + r] });
    }
  return houses;
}

const inHouse = (houses, { x, z }) =>
  houses.some((house) => {
    if (!inBox(house.box, x, z)) return false;
    const { hl, hw, c, s } = house;
    const [dx, dz] = [x - house.x, z - house.z];
    return Math.abs(dx * c + dz * s) < hl + HOUSE_ROOM && Math.abs(dz * c - dx * s) < hw + HOUSE_ROOM;
  });

const onRoad = (roads, { x, z }, gap) =>
  roads.some((road) => {
    const reach = road.hw + road.sw + gap;
    const { box, poly } = roadLine(road);
    return inBox(box, x, z, reach) && poly.project(x, z).dist < reach;
  });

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

const nearBox = (areas, box, pad) => areas.filter((area) => overlap(area.box, box, pad));

function roadRails(road, allDecks, allWater, square, roads, allHouses) {
  const { poly: line, box } = roadLine(road);
  const decks = nearBox(allDecks, box, 0);
  const water = decks.length ? nearBox(allWater, box, RAIL.reach) : [];
  const others = roads.filter((other) => other !== road && overlap(roadLine(other).box, box, RAIL.around));
  const houses = nearBox(allHouses, box, RAIL.reach);
  const usual = road.hw + road.sw + BRIDGE.beside;
  const runs = [];
  for (const [a, b] of road.flat)
    for (const side of road.kind === 'motorway' && road.oneway ? [1] : [-1, 1]) {
      const parts = Math.ceil((b - a) / BRIDGE.piece);
      const across = Array.from({ length: parts + 1 }, (_, k) => {
        const q = line.at(a + ((b - a) * k) / parts);
        return (d) => ({ x: q.x - q.dz * side * d, z: q.z + q.dx * side * d });
      });
      const known = across.map((at) => (decks.length ? deckEdge(at, decks, water) : null));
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
        if (onSquare || !inBox(square, x, z, RAIL.seen)) return false;
        for (let d = usual; d < out; d++) if (onRoad(others, at(d), BRIDGE.gap)) return false;
        return !onRoad(others, { x, z }, BRIDGE.gap) && (out === usual || !inHouse(houses, { x, z }));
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

function deckRails({ p, box }, allDecks, allWater, { file, square }, blocked) {
  if (!overlap(box, square, RAIL.seen)) return [];
  const [decks, water] = [allDecks, allWater].map((areas) => nearBox(areas, box, RAIL.bank));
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
    const inSight = middles.map((q) => inBox(square, q.x, q.z, RAIL.seen));
    if (onBorder(a, b) || !inSight.some(Boolean)) return middles.map(() => ({ open: false }));
    const every = Math.ceil(parts / 8);
    const samples = middles.filter((q, k) => k % every === every >> 1);
    const dry = samples.filter((q) => inBox(file, ...out(q, RAIL.bank)) && !isWet(q, RAIL.bank));
    const isEnd = dry.length > samples.length / 2;
    return middles.map((q, k) => {
      const seam = !inBox(file, ...out(q, RAIL.probe));
      const open = inSight[k] && !isEnd && isWet(q, seam ? RAIL.seam : RAIL.probe) && !blocked(q);
      return { from: at(k / parts), to: at((k + 1) / parts), open };
    });
  });
  const start = pieces.findIndex(({ open }) => !open) + 1;
  const runs = [[]];
  for (let k = 0; k < pieces.length; k++) {
    const n = (start + k) % pieces.length;
    const { from, to, open } = pieces[n];
    const run = runs.at(-1);
    if (open && !run.length) run.push({ ...from, post: n % RAIL.posts === 0 });
    if (!open) runs.push([]);
    else run.push({ ...to, post: (n + 1) % RAIL.posts === 0 });
  }
  return runs.filter(longEnough).map((points) => ({ points, lift: 0 }));
}

function waysOverWater(decoded, decks, water, square) {
  if (!water.length) return [];
  return Object.entries(DRIVE_WIDTH).flatMap(([kind, width]) =>
    decoded
      .flatMap(({ ground }) => (ground?.[kind] || []).map(pairs))
      .map((way) => ({ way, box: boxOf(way) }))
      .filter(({ box }) => overlap(box, square, RAIL.seen) && water.some((area) => overlap(box, area.box)))
      .map(({ way, box }) => {
        const line = new Poly(way.map(([x, z]) => ({ x, z })));
        const parts = Math.max(1, Math.ceil(line.len / BRIDGE.piece));
        const stations = Array.from({ length: parts + 1 }, (_, k) => line.at((line.len * k) / parts));
        const wet = stations.map(({ x, z }) => !!areaAt(water, x, z) && !areaAt(decks, x, z));
        return { line, box, width, stations, wet };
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

export function bridgeRails({ roads, near, decoded, decks, square }) {
  const size = BUILDING_TILE.size;
  const [i, j] = [Math.floor(square[0] / size), Math.floor(square[1] / size)];
  const file = [i * size, j * size, (i + 1) * size, (j + 1) * size];
  const flat = roads.filter((road) => road.flat && overlap(roadLine(road).box, square, RAIL.around));
  const water = areasOf(decoded.flatMap(({ ground }) => ground?.water || []).map(pairs)).filter(({ box }) =>
    overlap(box, square, RAIL.around),
  );
  if (!flat.length && !water.length) return [];
  const areas = areasOf(decks);
  const others = near.map((i) => roads[i]);
  const houses = housesNear(decoded, square);
  const runs = flat.flatMap((road) => roadRails(road, areas, water, square, others, houses));
  const beside = runs.flatMap(({ points }) => points.filter(({ x, z }) => inBox(square, x, z, 2 * RAIL.seen)));
  const railed = ({ x, z }) => beside.some((p) => Math.abs(p.x - x) < RAIL.same && Math.abs(p.z - z) < RAIL.same);
  const blockedIn = (box) => {
    const [streets, walls] = [
      others.filter((road) => overlap(roadLine(road).box, box, RAIL.around)),
      nearBox(houses, box, RAIL.seen),
    ];
    return (q) => onRoad(streets, q, RAIL.room) || inHouse(walls, q);
  };
  for (const deck of areas) {
    const blocked = blockedIn(deck.box);
    addAll(
      runs,
      deckRails(deck, areas, water, { file, square }, (q) => railed(q) || blocked(q)),
    );
  }
  const ways = waysOverWater(decoded, areas, water, square);
  const onOther = (self, { x, z }) => ways.some((way) => way !== self && way.line.project(x, z).dist < way.width / 2);
  for (const way of ways) {
    const blocked = blockedIn(way.box);
    addAll(
      runs,
      wayRails(way, (q) => blocked(q) || onOther(way, q)),
    );
  }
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

const awayFrom = (a, b, p) =>
  Math.abs((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / (hyp(b.x - a.x, b.z - a.z) || 1);

function cornersOf(points) {
  const corners = [points[0]];
  let from = 0;
  for (let k = 2; k < points.length; k++) {
    let straight = true;
    for (let n = from + 1; n < k && straight; n++) straight = awayFrom(points[from], points[k], points[n]) < RAIL.bend;
    if (straight) continue;
    from = k - 1;
    corners.push(points[from]);
  }
  return [...corners, points.at(-1)];
}

export function railMesh(runs, square) {
  const g = new GeoB();
  const [x0, z0, x1, z1] = square;
  const bar = (H, L, y, height, width, colour) => {
    const [side, top] = [width / 2, y + height];
    g.color(colour);
    g.quad(H(0, side, y), H(L, side, y), H(L, side, top), H(0, side, top));
    g.quad(H(L, -side, y), H(0, -side, y), H(0, -side, top), H(L, -side, top));
    g.quad(H(0, side, top), H(L, side, top), H(L, -side, top), H(0, -side, top));
  };
  for (const { points, lift } of runs) {
    const corners = cornersOf(points);
    for (let k = 1; k < corners.length; k++) {
      const [a, b] = [corners[k - 1], corners[k]];
      const part = inside(square, a, b);
      if (!part) continue;
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const L = hyp(dx, dz);
      const [x, z] = [a.x + dx * part[0], a.z + dz * part[0]];
      const H = (u, f, y) => [x + (dx * u - dz * f) / L, y, z + (dz * u + dx * f) / L];
      const length = L * (part[1] - part[0]);
      g.color(COLOUR.parapet);
      g.box(H, 0, length, -0.15, 0.15, -0.05, lift + 0.1);
      bar(H, length, lift + BRIDGE.parapet - 0.06, 0.06, 0.08, COLOUR.post);
      for (const y of [0.4, 0.72]) bar(H, length, lift + y, 0.04, 0.04, COLOUR.rail);
    }
    points.forEach((p, k) => {
      const toEnd = Math.min(k, points.length - 1 - k);
      if (!(toEnd === 0 || (p.post && toEnd > 1)) || p.x < x0 || p.x >= x1 || p.z < z0 || p.z >= z1) return;
      const [a, b] = [points[Math.max(0, k - 1)], points[Math.min(points.length - 1, k + 1)]];
      const L = hyp(b.x - a.x, b.z - a.z) || 1;
      const [dx, dz] = [(b.x - a.x) / L, (b.z - a.z) / L];
      const H = (u, f, y) => [p.x + dx * u - dz * f, y, p.z + dz * u + dx * f];
      const [r, foot, top] = [POST / 2, lift, lift + BRIDGE.parapet - 0.05];
      const corners = [H(-r, r, 0), H(r, r, 0), H(r, -r, 0), H(-r, -r, 0)];
      const at = (q, y) => [q[0], y, q[2]];
      g.color(COLOUR.post);
      corners.forEach((q, n) => {
        const next = corners[(n + 1) % 4];
        g.quad(at(q, foot), at(next, foot), at(next, top), at(q, top));
      });
    });
  }
  return g;
}
