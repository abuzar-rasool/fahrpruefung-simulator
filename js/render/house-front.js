import { FACADE_ROWS, styleRow } from './facades.js';

const PITCH = 1.55;
const SHOWN = 0.62;
const APART = 0.7;
const WIDE = 0.31;
const TRIM_STEPS = 12;

export const isHouse = (facts) => facts?.floors > 0;

export function trimCode(hex) {
  if (hex == null) return 0;
  const step = (shift) => Math.round((((hex >> shift) & 255) / 255) * (TRIM_STEPS - 1));
  return 2 + (step(16) * TRIM_STEPS + step(8)) * TRIM_STEPS + step(0);
}

export function houseLook(look, facts) {
  const upper = styleRow(facts.style) ?? look.upper;
  return {
    ...look,
    upper,
    ground: styleRow(facts.ground) ?? upper,
    colour: facts.wall ?? look.colour,
    garage: false,
    bay: facts.bay ?? look.bay,
    big: false,
  };
}

export function windowAxes(width, groups) {
  const count = groups.reduce((sum, n) => sum + n, 0);
  const slots = count + APART * groups.length;
  const pitch = Math.min(PITCH, width / slots);
  const at = [];
  let slot = 0;
  for (const n of groups) {
    const middle = ((slot + (n + APART) / 2) / slots) * width;
    for (let k = 0; k < n; k++) at.push(middle + (k - (n - 1) / 2) * pitch);
    slot += n + APART;
  }
  return { at, pitch, cell: pitch / SHOWN };
}

export function windowStrips(width, { at, pitch }) {
  const strips = [];
  let from = 0;
  const wall = (to, u) => {
    if (to - from > 0.01) strips.push({ from, to, u0: u, u1: u });
  };
  at.forEach((middle, k) => {
    wall(middle - pitch / 2, k);
    strips.push({
      from: middle - pitch / 2,
      to: middle + pitch / 2,
      u0: k + 0.5 - SHOWN / 2,
      u1: k + 0.5 + SHOWN / 2,
    });
    from = middle + pitch / 2;
  });
  wall(width, at.length);
  return strips;
}

export function between(points, key, low, high) {
  const cut = (list, inside, edge) => {
    const out = [];
    list.forEach((a, i) => {
      const b = list[(i + 1) % list.length];
      const [ka, kb] = [key(a), key(b)];
      if (inside(ka)) out.push(a);
      if (inside(ka) !== inside(kb)) {
        const f = (edge - ka) / (kb - ka);
        out.push(a.map((v, q) => v + (b[q] - v) * f));
      }
    });
    return out;
  };
  const above = cut(points, (k) => k >= low, low);
  return above.length ? cut(above, (k) => k <= high, high) : above;
}

export function frontBands(look, facts, top, fh) {
  const { floors } = facts;
  const foot = 0.3 + fh;
  const loft = 0.3 + (floors - 1) * fh;
  const open = FACADE_ROWS[look.ground * 4][0] > WIDE;
  const bands = [];
  let from = -Infinity;
  if (open || facts.base != null) {
    bands.push({ from, to: foot, colour: facts.base ?? look.colour, open });
    from = foot;
  }
  if (facts.attic != null && floors > 1) {
    bands.push({ from, to: loft, colour: look.colour });
    from = loft;
  }
  bands.push({ from, to: Infinity, colour: facts.attic ?? look.colour });
  return bands;
}

export function gableOutline({ width, height, round = false }) {
  const half = width / 2;
  if (!round)
    return [
      [-half, 0],
      [-half, height * 0.42],
      [0, height],
      [half, height * 0.42],
      [half, 0],
    ];
  const side = height * 0.5;
  const arc = [1, 0.75, 0.5, 0.25, 0].map((k) => {
    const turn = k * Math.PI;
    return [half * Math.cos(turn), side + (height - side) * Math.sin(turn)];
  });
  return [[-half, 0], ...arc, [half, 0]];
}
