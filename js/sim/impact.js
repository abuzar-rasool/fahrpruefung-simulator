import { clamp, hyp } from '../core/util.js';

const GRAVITY = 9.81;
const TOUCH = 0.16;
const TYRE_CREEP = 0.35;
const BUMPER = 0.025;
const DEEPEST = 0.75;
const CONTACT = { least: 0.35, full: 1.2 };
const FRICTION = 0.5;
const ENGINE = 0.2;

export const restitution = (closing) => 0.08 + 0.3 * Math.exp(-closing / 2.2);

export function newBodyOf({ x, z, h, len, wid, mass, stiff }) {
  return {
    x,
    z,
    h,
    vx: 0,
    vz: 0,
    w: 0,
    hl: len / 2,
    hw: wid / 2,
    mass,
    stiff,
    inv: mass ? 1 / mass : 0,
    turn: mass ? 12 / (mass * (len * len + wid * wid)) : 0,
    wheels: [len * 0.31, wid * 0.42],
    dents: [],
  };
}

const corners = (b, grow) => {
  const c = Math.cos(b.h);
  const s = Math.sin(b.h);
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([u, v]) => {
    const l = u * (b.hl + grow);
    const w = v * (b.hw + grow);
    return [b.x + c * l - s * w, b.z + s * l + c * w];
  });
};
export const toLocal = (b, x, z) => {
  const c = Math.cos(b.h);
  const s = Math.sin(b.h);
  const dx = x - b.x;
  const dz = z - b.z;
  return [dx * c + dz * s, dz * c - dx * s];
};
const holds = (b, [x, z], grow) => {
  const [l, w] = toLocal(b, x, z);
  return Math.abs(l) <= b.hl + grow && Math.abs(w) <= b.hw + grow;
};
const edges = (list) => list.flatMap((p, i) => cut(p, list[(i + 1) % 4]));
const cut = (p, q) => {
  const points = [];
  for (let k = 0; k < 8; k++) points.push([p[0] + ((q[0] - p[0]) * k) / 8, p[1] + ((q[1] - p[1]) * k) / 8]);
  return points;
};

export function touching(a, b, grow = 0) {
  let least = Infinity;
  let normal = null;
  for (const [body, turned] of [
    [a, 0],
    [a, 1],
    [b, 0],
    [b, 1],
  ]) {
    let nx = turned ? -Math.sin(body.h) : Math.cos(body.h);
    let nz = turned ? Math.cos(body.h) : Math.sin(body.h);
    const reach = (o) =>
      o.hl * Math.abs(Math.cos(o.h) * nx + Math.sin(o.h) * nz) +
      o.hw * Math.abs(Math.cos(o.h) * nz - Math.sin(o.h) * nx);
    const apart = (a.x - b.x) * nx + (a.z - b.z) * nz;
    const over = reach(a) + reach(b) - Math.abs(apart);
    if (over < -grow) return null;
    if (over >= least) continue;
    if (apart < 0) {
      nx = -nx;
      nz = -nz;
    }
    least = over;
    normal = [nx, nz];
  }
  return { nx: normal[0], nz: normal[1], over: least };
}

export function contactOf(a, b) {
  const side = touching(a, b, TOUCH);
  if (!side) return null;
  const points = [
    ...edges(corners(a, 0)).filter((p) => holds(b, p, TOUCH)),
    ...edges(corners(b, 0)).filter((p) => holds(a, p, TOUCH)),
  ];
  if (!points.length) return null;
  let x = 0;
  let z = 0;
  let from = Infinity;
  let to = -Infinity;
  for (const p of points) {
    x += p[0] / points.length;
    z += p[1] / points.length;
    const along = p[1] * side.nx - p[0] * side.nz;
    from = Math.min(from, along);
    to = Math.max(to, along);
  }
  const middle = (from + to) / 2 - (z * side.nx - x * side.nz);
  return { ...side, x: x - side.nz * middle, z: z + side.nx * middle, width: Math.max(0.1, to - from) };
}

export function nearestContact(a, b) {
  const known = contactOf(a, b);
  if (known) return known;
  const far = hyp(a.x - b.x, a.z - b.z) || 1;
  const nx = (a.x - b.x) / far;
  const nz = (a.z - b.z) / far;
  const [l, w] = toLocal(b, a.x, a.z);
  const u = clamp(l, -b.hl, b.hl);
  const v = clamp(w, -b.hw, b.hw);
  const c = Math.cos(b.h);
  const s = Math.sin(b.h);
  return { nx, nz, over: 0, x: b.x + c * u - s * v, z: b.z + s * u + c * v, width: 0.3 };
}

const speedAt = (b, rx, rz) => [b.vx - b.w * rz, b.vz + b.w * rx];

export function closingSpeed(a, b, { x, z, nx, nz }) {
  const va = speedAt(a, x - a.x, z - a.z);
  const vb = speedAt(b, x - b.x, z - b.z);
  return -((va[0] - vb[0]) * nx + (va[1] - vb[1]) * nz);
}

export function strike(a, b, contact) {
  const { x, z, nx, nz } = contact;
  const tx = -nz;
  const tz = nx;
  const ra = [x - a.x, z - a.z];
  const rb = [x - b.x, z - b.z];
  const va = speedAt(a, ...ra);
  const vb = speedAt(b, ...rb);
  const vn = (va[0] - vb[0]) * nx + (va[1] - vb[1]) * nz;
  if (vn >= 0) return null;
  const vt = (va[0] - vb[0]) * tx + (va[1] - vb[1]) * tz;
  const cross = (r, dx, dz) => r[0] * dz - r[1] * dx;
  const an = cross(ra, nx, nz);
  const at = cross(ra, tx, tz);
  const bn = cross(rb, nx, nz);
  const bt = cross(rb, tx, tz);
  const light = a.inv + b.inv;
  const knn = light + an * an * a.turn + bn * bn * b.turn;
  const ktt = light + at * at * a.turn + bt * bt * b.turn;
  const knt = an * at * a.turn + bn * bt * b.turn;
  const bounce = restitution(-vn);
  const wanted = -(1 + bounce) * vn;
  const det = knn * ktt - knt * knt;
  let jn = (wanted * ktt + vt * knt) / det;
  let jt = (-vt * knn - wanted * knt) / det;
  if (!(jn > 0) || Math.abs(jt) > FRICTION * jn) {
    const slide = vt > 0 ? -FRICTION : FRICTION;
    jn = wanted / Math.max(knn + slide * knt, knn * 0.3);
    jt = slide * jn;
  }
  const after = { n: vn + knn * jn + knt * jt, t: vt + knt * jn + ktt * jt };
  const energy = Math.max(0, -(jn * (vn + after.n) + jt * (vt + after.t)) / 2);
  const stiff = 1 / (1 / a.stiff + 1 / b.stiff);
  const moved = jn / (-vn * (1 + bounce));
  return {
    a,
    b,
    ...contact,
    closing: -vn,
    energy,
    jx: jn * nx + jt * tx,
    jz: jn * nz + jt * tz,
    time: clamp((Math.PI / 2) * Math.sqrt(moved / stiff), 0.03, 0.15),
    share: 0,
    age: 0,
  };
}

function push(b, jx, jz, x, z) {
  b.vx += jx * b.inv;
  b.vz += jz * b.inv;
  b.w += ((x - b.x) * jz - (z - b.z) * jx) * b.turn;
}

export function strikeStep(hit, dt) {
  hit.age += dt;
  const share = hit.age >= hit.time ? 1 : Math.sin((Math.PI / 2) * (hit.age / hit.time));
  const part = share - hit.share;
  hit.share = share;
  push(hit.a, hit.jx * part, hit.jz * part, hit.x, hit.z);
  push(hit.b, -hit.jx * part, -hit.jz * part, hit.x, hit.z);
  return share < 1;
}

export function dentOf(body, hit) {
  const away = body === hit.a ? 1 : -1;
  const other = body === hit.a ? hit.b : hit.a;
  if (!body.inv) return null;
  const energy = hit.energy / (1 + body.stiff / other.stiff);
  const narrow = clamp(hit.width / CONTACT.full, CONTACT.least, 1);
  const depth = Math.min(DEEPEST, Math.sqrt((2 * energy) / (body.stiff * narrow)) - BUMPER);
  if (!(depth > 0)) return null;
  const [l, w] = toLocal(body, hit.x, hit.z);
  const c = Math.cos(body.h);
  const s = Math.sin(body.h);
  const nx = hit.nx * away;
  const nz = hit.nz * away;
  return {
    x: clamp(l, -body.hl, body.hl),
    z: clamp(w, -body.hw, body.hw),
    nx: nx * c + nz * s,
    nz: nz * c - nx * s,
    depth,
    width: Math.max(0.4, hit.width),
    energy,
  };
}

export function slideStep(b, dt, grip) {
  const c = Math.cos(b.h);
  const s = Math.sin(b.h);
  const [along, side] = b.wheels;
  const load = (b.mass * GRAVITY) / 4;
  let fx = 0;
  let fz = 0;
  let moment = 0;
  for (const u of [along, -along])
    for (const v of [side, -side]) {
      const rx = c * u - s * v;
      const rz = s * u + c * v;
      const [vx, vz] = speedAt(b, rx, rz);
      const speed = hyp(vx, vz);
      const force = (-grip * load) / Math.max(speed, TYRE_CREEP);
      fx += force * vx;
      fz += force * vz;
      moment += rx * force * vz - rz * force * vx;
    }
  b.vx += fx * b.inv * dt;
  b.vz += fz * b.inv * dt;
  b.w += moment * b.turn * dt;
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  b.h += b.w * dt;
}

export const engineHit = (dent) => dent.x > 0 && dent.nx < -0.5 && dent.depth > ENGINE;
