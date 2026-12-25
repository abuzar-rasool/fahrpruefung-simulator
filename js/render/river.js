import { BUILDING_TILE } from '../core/tiles.js';
import { Poly, hyp } from '../core/util.js';
import { GeoB, fill, wallSeed } from './lod2mesh.js';
import { clipPolygon, pairs } from './stream-detail.js';

export const RIVER = { deep: -1.9, shallow: -0.7, lid: -0.03, pond: 4000, piece: 2.5, houses: 22, quay: 12 };
export const RIVER_ORDER = { car: -3, bed: -2, lid: -1 };
const FOOT = 0.4;
const PROBE = 0.25;
const EXACT = 0.02;
const SQUARE = 256;
const STONE = { inset: 0.18, colours: [0xb0a898, 0x968f80, 0x59594c, 0x24261f] };
const GRASS = { inset: 1.7, colours: [0x5f7a3c, 0x55693a, 0x5d5342, 0x23211b] };
const PROFILE = [
  { out: 0, down: 0 },
  { out: 0.28, down: 0.3 },
  { out: 0.78, down: 0.86 },
  { out: 1, down: 1.2 },
];
const SEAM = { unknown: 0.5, grass: 1 };
const COPING = { width: 0.42, height: 0.14, colour: 0xc2bbac };
const UNDER_BRIDGE = 0x5c5c5c;
const DECK = { around: 40, y: -0.05, down: 0.75, near: 12, step: 4, colour: 0x77746c, side: 0xaaa598 };

const cross = (ax, az, bx, bz) => ax * bz - az * bx;

export function pointIn(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[i];
    const [bx, bz] = p[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

const sizeOf = (p) => p.reduce((sum, [x, z], i) => sum + cross(x, z, ...p[(i + 1) % p.length]), 0) / 2;
const onLine = (v, size = SQUARE) => Math.abs(v - Math.round(v / size) * size) < EXACT;
export const onBorder = ([ax, az], [bx, bz]) =>
  (onLine(ax) && Math.abs(ax - bx) < EXACT) || (onLine(az) && Math.abs(az - bz) < EXACT);

export function riverPieces(water) {
  const pieces = [];
  for (const flat of water || []) {
    let p = [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const last = p.at(-1);
      if (!last || hyp(flat[i] - last[0], flat[i + 1] - last[1]) > 0.05) p.push([flat[i], flat[i + 1]]);
    }
    if (p.length > 1 && hyp(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) <= 0.05) p.pop();
    if (p.length < 3) continue;
    const size = sizeOf(p);
    if (size < 0) p = p.reverse();
    const xs = p.map((q) => q[0]);
    const zs = p.map((q) => q[1]);
    pieces.push({
      p,
      box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)],
      deep: Math.abs(size) > RIVER.pond || p.some((q, i) => onBorder(q, p[(i + 1) % p.length])),
      size: Math.abs(size),
    });
  }
  const near = (x, z, piece) =>
    x > piece.box[0] && x < piece.box[2] && z > piece.box[1] && z < piece.box[3] && pointIn(x, z, piece.p);
  const beside = (piece, other) =>
    piece.p.some(([ax, az], i) => {
      const [bx, bz] = piece.p[(i + 1) % piece.p.length];
      const L = hyp(bx - ax, bz - az);
      return near((ax + bx) / 2 + ((bz - az) / L) * PROBE, (az + bz) / 2 - ((bx - ax) / L) * PROBE, other);
    });
  const touching = pieces.map((piece) => pieces.filter((o) => o !== piece && (beside(piece, o) || beside(o, piece))));
  const spread = pieces.filter((piece) => piece.deep);
  while (spread.length)
    for (const other of touching[pieces.indexOf(spread.pop())])
      if (!other.deep) {
        other.deep = true;
        spread.push(other);
      }
  return {
    pieces,
    inWater: (x, z) => pieces.some((piece) => near(x, z, piece)),
    levelAt: (x, z) => {
      const piece = pieces.find((o) => near(x, z, o));
      return piece ? (piece.deep ? RIVER.deep : RIVER.shallow) : null;
    },
  };
}

function acrossFrom(shore, x, z, nx, nz) {
  let nearest = Infinity;
  for (const { a, b, land } of shore) {
    if (!land) continue;
    const [ax, az] = a;
    const [bx, bz] = b;
    const ex = bx - ax;
    const ez = bz - az;
    const den = cross(nx, nz, ex, ez);
    if (Math.abs(den) < 1e-9) continue;
    const t = cross(ax - x, az - z, ex, ez) / den;
    const u = cross(ax - x, az - z, nx, nz) / den;
    if (t > 0.05 && t < nearest && u >= 0 && u <= 1) nearest = t;
  }
  return nearest;
}

const place = ([x, z]) => Math.round(x * 5) + ',' + Math.round(z * 5);

function shoreOf({ p }, inWater) {
  return p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    const L = hyp(b[0] - a[0], b[1] - a[1]) || 1;
    const normal = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    const [x, z] = [(a[0] + b[0]) / 2 - normal[0] * PROBE, (a[1] + b[1]) / 2 - normal[1] * PROBE];
    return { a, b, L, normal, land: !onBorder(a, b) && !inWater(x, z) };
  });
}

function shoreCorners(shores) {
  const ends = new Map();
  for (const edge of shores.flat())
    if (edge.land)
      for (const at of [edge.a, edge.b]) {
        const key = place(at);
        if (!ends.has(key)) ends.set(key, []);
        ends.get(key).push(edge);
      }
  return (at) => {
    const [one, two = one] = ends.get(place(at)) || [];
    if (!one) return null;
    const [a, b] = [one.normal, two.normal];
    const half = Math.sqrt(Math.max(0.02, (1 + a[0] * b[0] + a[1] * b[1]) / 2));
    const bend = Math.sqrt(1 - half * half) / half;
    return {
      normal: [(a[0] + b[0]) / (2 * half * half), (a[1] + b[1]) / (2 * half * half)],
      most: (0.45 * Math.min(one.L, two.L)) / Math.max(bend, 0.01),
    };
  };
}

function insetAt(x, z, stone) {
  if (onLine(x, BUILDING_TILE.size) || onLine(z, BUILDING_TILE.size)) return SEAM.unknown;
  if (stone) return STONE.inset;
  return onLine(x) || onLine(z) ? SEAM.grass : GRASS.inset;
}

function bankLine({ p }, shore, cornerAt, inWater, stoneAt) {
  const parts = [];
  for (let i = 0; i < p.length; i++) {
    const { a, b, L, normal: own } = shore[i];
    if (onBorder(a, b)) continue;
    const [nx, nz] = own;
    const n = Math.max(1, Math.round(L / RIVER.piece));
    const straight = { normal: own, most: Infinity };
    const [from, to] = [cornerAt(a) || straight, cornerAt(b) || straight];
    const point = (t) => {
      const x = a[0] + (b[0] - a[0]) * t;
      const z = a[1] + (b[1] - a[1]) * t;
      const { normal, most } = t === 0 ? from : t === 1 ? to : straight;
      const stone = stoneAt(x, z) ? 1 : 0;
      return {
        x,
        z,
        normal,
        stone,
        inset: Math.min(most, insetAt(x, z, stone), acrossFrom(shore, x, z, normal[0], normal[1]) * 0.3),
      };
    };
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (inWater(x - nx * PROBE, z - nz * PROBE)) continue;
      parts.push([point(k / n), point((k + 1) / n)]);
    }
  }
  return parts;
}

function bank(g, [a, b], level, tint) {
  const at = ({ x, z, normal, inset }, { out, down }) => [
    x + normal[0] * inset * out,
    -0.02 + (level - 0.02) * down,
    z + normal[1] * inset * out,
  ];
  const corner = (q, row) => {
    g.color((q.stone ? STONE : GRASS).colours[row], tint);
    return g.v(at(q, PROFILE[row]), 0, 0);
  };
  for (let k = 1; k < PROFILE.length; k++) {
    const [p0, p1, p2, p3] = [corner(a, k - 1), corner(a, k), corner(b, k), corner(b, k - 1)];
    g.idx.push(p0, p1, p2, p0, p2, p3);
  }
}

function wallBehind(g, a, b, normal, level) {
  const at = ([x, z], y) => [x - normal[0] * 0.05, y, z - normal[1] * 0.05];
  g.color(GRASS.colours[1]);
  g.quad(at(a, -0.2), at(b, -0.2), at(b, level - FOOT), at(a, level - FOOT));
}

function keepLongQuays(parts) {
  let run = [];
  const close = () => {
    if (run.reduce((sum, [a, b]) => sum + hyp(b.x - a.x, b.z - a.z), 0) < RIVER.quay)
      for (const part of run) part.plain = true;
    run = [];
  };
  for (const part of parts) {
    const last = run.at(-1)?.[1];
    const stone = part[0].stone && part[1].stone;
    if (run.length && (!stone || last.x !== part[0].x || last.z !== part[0].z)) close();
    if (stone) run.push(part);
  }
  close();
}

function coping(g, part, tint) {
  const [a, b] = part;
  if (part.plain || !a.stone || !b.stone) return;
  const out = (q, d, y) => [q.x - q.normal[0] * d, y, q.z - q.normal[1] * d];
  const { width, height, colour } = COPING;
  g.color(colour, tint);
  g.quad(out(a, -0.05, height), out(b, -0.05, height), out(b, width, height), out(a, width, height));
  g.quad(out(a, width, height), out(b, width, height), out(b, width, -0.05), out(a, width, -0.05));
  g.quad(out(a, -0.05, height), out(a, -0.05, -0.05), out(b, -0.05, -0.05), out(b, -0.05, height));
}

const AROUND = [
  [0, 0],
  ...Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]),
];

function footings(g, parts, { levelAt }) {
  for (const [use, [x, z, hl, hw], walls] of parts) {
    if (use === 's') continue;
    const reach = hyp(hl, hw);
    if (AROUND.every(([ax, az]) => levelAt(x + ax * reach, z + az * reach) === null)) continue;
    g.color(STONE.colours[1]);
    for (const wall of walls)
      for (let i = 0; i + 2 < wall.length; i += 3) {
        const j = (i + 3) % wall.length;
        if (wall[i + 1] > 1 || wall[j + 1] > 1) continue;
        const a = [x + wall[i] / 10, z + wall[i + 2] / 10];
        const b = [x + wall[j] / 10, z + wall[j + 2] / 10];
        const level = [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]
          .map(([px, pz]) => levelAt(px, pz))
          .find((y) => y !== null);
        if (level === undefined) continue;
        g.quad([a[0], 0.02, a[1]], [b[0], 0.02, b[1]], [b[0], level - FOOT, b[1]], [a[0], level - FOOT, a[1]]);
      }
  }
}

function bridgeOver(bed, water, road, { levelAt }, inTile) {
  const reach = road.hw + road.sw + 0.34;
  for (const [from, to] of road.flat) {
    const n = Math.max(1, Math.ceil((to - from) / 2));
    const at = (k, side, y) => {
      const q = road.poly.at(from + ((to - from) * k) / n);
      return [q.x - q.dz * side * reach, y, q.z + q.dx * side * reach];
    };
    for (let k = 0; k < n; k++) {
      const q = road.poly.at(from + ((to - from) * (k + 0.5)) / n);
      if (!inTile(q.x, q.z)) continue;
      const level = levelAt(q.x, q.z);
      if (level === null) continue;
      bed.color(DECK.side);
      for (const side of [-1, 1])
        bed.quad(at(k, side, 0.05), at(k + 1, side, 0.05), at(k + 1, side, -DECK.down), at(k, side, -DECK.down));
      const y = level + 0.02;
      const corner = (along, side) => {
        water.color(Math.abs(side) === 1 ? 0xffffff : UNDER_BRIDGE);
        return water.v(at(along, side, y), 0, 0);
      };
      const across = [-1, -0.7, 0.7, 1];
      for (let i = 1; i < across.length; i++) {
        const [left, right] = [across[i - 1], across[i]];
        const [a, b, c, d] = [corner(k, left), corner(k + 1, left), corner(k + 1, right), corner(k, right)];
        water.idx.push(a, b, c, a, c, d);
      }
    }
  }
}

const roadLines = new WeakMap();
export function roadLine(road) {
  if (!roadLines.has(road)) {
    const poly = new Poly(road.pts);
    const [xs, zs] = [poly.p.map((q) => q.x), poly.p.map((q) => q.z)];
    roadLines.set(road, { poly, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] });
  }
  return roadLines.get(road);
}

export const overlap = (a, b, pad = 0) =>
  a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;

function besideRoad(deck, box, roads, partsOf) {
  return roads.some((road) => {
    const line = roadLine(road);
    return (
      overlap(line.box, box, DECK.near) &&
      partsOf(road)?.some(([from, to]) => {
        for (let s = from; s <= to; s += DECK.step) {
          const { x, z } = line.poly.at(s);
          if (overlap([x, z, x, z], box, DECK.near) && closeTo(x, z, deck)) return true;
        }
        return false;
      })
    );
  });
}

export function boxOf(p) {
  const [xs, zs] = [0, 1].map((k) => p.map((q) => q[k]));
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

function closeTo(x, z, p) {
  return (
    pointIn(x, z, p) ||
    p.some(([ax, az], i) => {
      const [bx, bz] = p[(i + 1) % p.length];
      const [ex, ez] = [bx - ax, bz - az];
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      return hyp(ax + ex * t - x, az + ez * t - z) < DECK.near;
    })
  );
}

export function decksOf(decoded, roads, square) {
  const decks = decoded
    .flatMap(({ ground }) => ground?.decks || [])
    .map(pairs)
    .filter((deck) => overlap(boxOf(deck), square, DECK.around));
  if (!decks.length) return [];
  const flat = roads.filter((road) => road.flat);
  const raised = roads.filter((road) => road.sections?.length);
  return decks.filter((deck) => {
    const box = boxOf(deck);
    return (
      besideRoad(deck, box, flat, (road) => road.flat) ||
      !besideRoad(deck, box, raised, (road) => road.sections.map(({ s0, s1 }) => [s0, s1]))
    );
  });
}

export const bridgeDecks = (decks, square) =>
  decks
    .map((deck) => clipPolygon(deck, ...square))
    .filter((piece) => piece.length > 2)
    .map((piece) => piece.flat());

function deckOver(bed, water, { p, box }, { pieces, levelAt }, onDeck) {
  const wet = pieces.filter((o) => o.box[0] < box[2] && o.box[2] > box[0] && o.box[1] < box[3] && o.box[3] > box[1]);
  if (!wet.length) return;
  const level = wet.some((o) => o.deep) ? RIVER.deep : RIVER.shallow;
  for (const [g, y, colour] of [
    [bed, DECK.y, DECK.colour],
    [water, level + 0.04, UNDER_BRIDGE],
  ]) {
    g.color(colour);
    fill(
      g,
      p.map(([x, z]) => [x, y, z]),
      p,
      p.map(() => [0, 0]),
    );
  }
  bed.color(DECK.side);
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    if (onBorder(a, b)) return;
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const L = hyp(ex, ez);
    const n = Math.max(1, Math.ceil(L / RIVER.piece));
    const at = (k, y) => [a[0] + (ex * k) / n, y, a[1] + (ez * k) / n];
    for (let k = 0; k < n; k++) {
      const [x, , z] = at(k + 0.5, 0);
      const [ox, oz] = [x + (ez / L) * PROBE, z - (ex / L) * PROBE];
      if (levelAt(ox, oz) === null || onDeck(ox, oz)) continue;
      bed.quad(at(k, DECK.y), at(k + 1, DECK.y), at(k + 1, -DECK.down), at(k, -DECK.down));
    }
  });
}

export function riverMeshes(
  river,
  { plain, parts = [], around = parts, roads = [], onRoad = null, inTile, decks = [] },
) {
  const { pieces, inWater } = river;
  if (!pieces.length) return [];
  const [bed, water, lid] = [new GeoB(), new GeoB(), new GeoB()];
  water.color(0xffffff);
  const whole = [0, 1, 2, 3].map((k) =>
    pieces.map(({ box }) => box[k]).reduce((a, b) => (k < 2 ? Math.min(a, b) : Math.max(a, b))),
  );
  const houses = around
    .map(([, [x, z, hl, hw]]) => [x, z, hyp(hl, hw) + RIVER.houses])
    .filter(([x, z, r]) => x + r > whole[0] && z + r > whole[1] && x - r < whole[2] && z - r < whole[3]);
  const stoneAt = (x, z) => houses.some(([hx, hz, r]) => hyp(hx - x, hz - z) < r);
  const shores = pieces.map((piece) => shoreOf(piece, inWater));
  const cornerAt = shoreCorners(shores);
  const over = riverPieces(decks);
  const covered = ({ x, z, normal }) => onRoad?.(x, z) || over.inWater(x + normal[0] * PROBE, z + normal[1] * PROBE);
  pieces.forEach((piece, k) => {
    const level = piece.deep ? RIVER.deep : RIVER.shallow;
    const flat = piece.p;
    for (const [g, y] of [
      [water, level],
      [lid, RIVER.lid],
    ])
      fill(
        g,
        flat.map(([x, z]) => [x, y, z]),
        flat,
        flat.map(() => [0, 0]),
      );
    const parts = bankLine(piece, shores[k], cornerAt, inWater, stoneAt);
    keepLongQuays(parts);
    for (const part of parts) {
      const [a, b] = part;
      const tint = 0.9 + 0.2 * wallSeed({ x: Math.round(a.x), z: Math.round(a.z) }, 3, 1);
      bank(bed, part, level, tint);
      if (!covered(a) && !covered(b)) coping(plain, part, tint);
    }
    for (const { a, b, normal, land } of shores[k]) if (land) wallBehind(bed, a, b, normal, level);
  });
  footings(bed, parts, river);
  for (const deck of over.pieces) deckOver(bed, water, deck, river, over.inWater);
  for (const road of roads) if (road.flat) bridgeOver(bed, water, road, river, inTile);
  return [
    { mat: 'plain', g: bed, order: RIVER_ORDER.bed },
    { mat: 'water', g: water, order: RIVER_ORDER.bed },
    { mat: 'lid', g: lid, order: RIVER_ORDER.lid },
  ];
}
