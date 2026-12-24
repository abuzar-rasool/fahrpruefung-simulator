const row = (window, trim, wall, room) => [window, trim, wall, room];

const FINISH = { plaster: 0, brick: 1, smooth: 2, sheet: 3 };
const RELIEF = { none: 0, joints: 1, historic: 2, panels: 3, spandrel: 4, arched: 5 };
export const ROOM = { home: 0, office: 1, lobby: 2, door: 3 };

const { plaster, brick, smooth, sheet } = FINISH;
const { none, joints, historic, panels, spandrel, arched } = RELIEF;
const { home, office, lobby, door } = ROOM;
const white = 0;
const dark = 1;
const wood = 2;

export const FACADES = {
  blank: row([0, 0.3, 0.7, 0], [0, 1, 0, white], [0, 0, none, plaster], [home, 0, 0, 0]),
  period: row([0.2, 0.25, 0.79, 0.2], [0.05, 2, 0.15, white], [0, 0, historic, plaster], [home, 0.08, 1, 0]),
  periodBase: row([0.2, 0.25, 0.77, 0.24], [0.02, 2, 0.15, white], [0, 0, joints, plaster], [home, 0.22, 0, 0]),
  periodStone: row([0.205, 0.25, 0.8, 0.22], [0.06, 2, 0.16, wood], [0, 0, historic, plaster], [home, 0.05, 1, 0]),
  flats: row([0.215, 0.27, 0.73, 0.14], [0, 2, 0, white], [0, 0.55, none, plaster], [home, 0.34, 0, 0]),
  flatsWide: row([0.3, 0.27, 0.74, 0.14], [0, 3, 0, white], [0, 0.4, none, plaster], [home, 0.3, 0, 0]),
  flatsBase: row([0.215, 0.29, 0.72, 0.14], [0, 2, 0, white], [0, 0.55, none, plaster], [home, 0.45, 0, 0]),
  framed: row([0.2, 0.26, 0.75, 0.16], [0.035, 2, 0, white], [0, 0.2, none, plaster], [home, 0.25, 0, 0]),
  cottage: row([0.17, 0.27, 0.72, 0.16], [0.012, 2, 0, white], [1, 0, none, plaster], [home, 0, 0, 0]),
  house: row([0.2, 0.27, 0.73, 0.15], [0, 2, 0, wood], [0, 0.25, none, plaster], [home, 0.4, 0, 0]),
  modern: row([0.225, 0.25, 0.84, 0.2], [0, 2, 0, dark], [0, 0.35, none, plaster], [home, 0.18, 0, 0]),
  clinker: row([0.2, 0.26, 0.76, 0.16], [0, 2, 0, white], [0, 0.2, none, brick], [home, 0.24, 0, 0]),
  clinkerOld: row([0.18, 0.25, 0.79, 0.2], [0.035, 2, 0.15, white], [0, 0, historic, brick], [home, 0.06, 1, 0]),
  ribbon: row([0.5, 0.27, 0.74, 0.1], [0, 2, 0, dark], [0, 0, spandrel, smooth], [office, 0, 0, 0]),
  grid: row([0.37, 0.25, 0.84, 0.28], [0, 2, 0, dark], [0, 0, panels, smooth], [office, 0, 0, 0]),
  punched: row([0.27, 0.25, 0.8, 0.18], [0, 2, 0, dark], [0, 0, none, plaster], [office, 0, 0, 0]),
  school: row([0.43, 0.26, 0.82, 0.14], [0, 3, 0.14, white], [0, 0, spandrel, plaster], [office, 0, 0, 0]),
  lobby: row([0.44, 0, 0.82, 0.22], [0, 2, 0.2, dark], [0, 0, panels, smooth], [lobby, 0, 0, 0]),
  gates: row([0.37, -0.2, 0.8, 0.14], [0.012, 1, 0, dark], [0, 0, none, sheet], [door, 0, 0, 0.45]),
  strip: row([0.5, 0.42, 0.72, 0.06], [0, 3, 0, dark], [0, 0, none, sheet], [office, 0, 0, 0]),
  sheds: row([0.24, 0.42, 0.68, 0.1], [0, 2, 0, dark], [0, 0.6, none, sheet], [office, 0, 0, 0.6]),
  garage: row([0.4, -0.2, 0.72, 0.14], [0.012, 1, 0, white], [0, 0, none, plaster], [door, 0, 0, 0]),
  church: row([0.11, 0.24, 0.86, 0.12], [0.03, 2, 0, dark], [0, 0, arched, plaster], [office, 0, 0, 0]),
  panelled: row([0.29, 0.27, 0.78, 0.14], [0, 1, 0, white], [0, 0, spandrel, plaster], [home, 0.2, 0, 0]),
};

export const FACADE_ROWS = Object.values(FACADES).flat();
const ID = Object.fromEntries(Object.keys(FACADES).map((name, i) => [name, i]));
export const styleRow = (name) => ID[name];

export const PLASTER = [
  0xe9e2d0, 0xd3b27a, 0xc9c8c1, 0xd6a793, 0xe3d3ad, 0xaebaa0, 0xefebe1, 0xcfb58c, 0xb9c2c4, 0xe6cf9b, 0xc98f72,
  0xdcd6c6, 0xbfae97, 0xe8dcc0, 0xc3cdb9, 0xd9c3a6, 0xb3b1ab, 0xe5c4b0, 0xddbd78, 0xe4e3de, 0xa9907c, 0xdccba2,
  0x9fabb0,
];
const PERIOD = [
  0xe2cfa4, 0xc9947c, 0xd9d2c1, 0xc99f5c, 0xb4b99f, 0xe9dfc6, 0xb8a183, 0xd8ac95, 0xcfc7b4, 0xdcc083, 0xa9b0ab,
  0xe3d6b8, 0xb98468, 0xcdb68c, 0xe8e2d4, 0xa7a28c, 0xdfc6b0,
];
const CONTEMPORARY = [
  0xeceae4, 0x8d8b86, 0xd8cfbf, 0xb5a390, 0xe3e1da, 0x73777a, 0xcfd2cf, 0xc7b79d, 0xa3a9a6, 0xe9e0cd, 0x9a7f6b,
];
const CLINKER = [0x86492f, 0x6f4032, 0x985840, 0x7d5442, 0x914c3a, 0x64423a, 0xa06d4d];
const OFFICE = [
  0xb7b6af, 0x7d8488, 0xcfc9bb, 0x9c9384, 0xdad8d1, 0x666b6e, 0xb3a58d, 0xa3aaac, 0x8a7567, 0xc4c6c3, 0x54595d,
];
const HALL = [0xb9bdbd, 0x8f989c, 0xcbc6b8, 0x7f8f98, 0xa3a59c, 0xd2d3cf, 0x6f7a80, 0x9aa390, 0xb2a790];
export const TILED = [
  0x8a4433, 0x5b4136, 0x3b3f44, 0x9c5038, 0x6e4132, 0x4a4643, 0x7c3a2d, 0x50545a, 0x945a41, 0x33363b, 0x6b4a3b,
];
const NEUTRAL = [0xd6d1c4, 0xcdc8bb, 0xdcd8ce];
const TIMBER = [0x86715c, 0x6c5e50, 0x968c7e, 0x7a6a5c];
export const FLAT = [0x77797b, 0x6d7074, 0x85878a, 0x7c7b76];

const wrap = (v, n) => ((v % n) + n) % n;

export function neighbourTone(list, x, z) {
  return list[wrap(Math.floor(x / 9) * 5 + Math.floor(z / 9) * 7, list.length)];
}

function quarterAge(x, z) {
  const s = Math.sin(Math.floor(x / 170) * 41.3 + Math.floor(z / 170) * 289.1) * 9371.7;
  return s - Math.floor(s);
}

export function mutedPaint(hex) {
  const c = [hex >> 16, (hex >> 8) & 255, hex & 255];
  const high = Math.max(...c);
  const low = Math.min(...c);
  const spread = high - low;
  if (spread <= 110) return hex;
  const keep = 0.42;
  const mean = (c[0] * 2 + c[1] * 5 + c[2]) / 8;
  const base = 70 + mean * 0.5;
  const [r, g, b] = c.map((v) => Math.round(base + (v - mean) * keep));
  return (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.max(0, b);
}

const look = (upper, ground, colour, extra = {}) => ({
  upper: ID[upper],
  ground: ID[ground],
  colour,
  big: false,
  ...extra,
});

export function facadeLook({
  use,
  x,
  z,
  area,
  width,
  top,
  pitched,
  hash,
  observed = null,
  walls = null,
  grouped = false,
}) {
  const paint = (list) => (observed == null ? neighbourTone(grouped ? PLASTER : list, x, z) : mutedPaint(observed));
  const pick = hash(5);
  const age = quarterAge(x, z) * 0.55 + hash(7) * 0.45;
  if (use !== 'r' && area > 440) return { ...bigBuilding(use, top, pick, paint), big: true };
  if (observed == null && width < 3.4 && top > 6) return look('house', 'house', neighbourTone(NEUTRAL, x, z));
  if (area < 15 && top < 3.7) return look('blank', 'blank', paint(TIMBER));
  if (area < 46 && top < 3.7) return look('blank', 'garage', paint(walls || PLASTER), { garage: true });
  if (use === 'i') return look('sheds', 'sheds', paint(HALL));
  if (use !== 'r' && use !== 'o') {
    if (top < 5) return look('punched', use === 'c' ? 'lobby' : 'punched', paint(walls || CONTEMPORARY));
    if (pick < 0.24) return look('grid', 'lobby', paint(OFFICE));
    if (pick < 0.4) return look('ribbon', 'lobby', paint(OFFICE));
    if (pick < 0.55) return look('punched', 'lobby', paint(CONTEMPORARY));
  }
  const clinker = observed == null && hash(9) < 0.11;
  if (top >= 9.5 && top < 24 && (pitched ? age < 0.62 : age < 0.3)) {
    if (clinker) return look('clinkerOld', 'clinkerOld', neighbourTone(CLINKER, x, z));
    return look(pick < 0.72 ? 'period' : 'periodStone', 'periodBase', paint(walls || PERIOD));
  }
  if (clinker) return look('clinker', 'clinker', neighbourTone(CLINKER, x, z));
  if (top < 7.6) {
    if (pick < 0.24 && pitched) return look('cottage', 'cottage', paint(walls || PLASTER));
    if (pick < 0.62) return look('house', 'house', paint(walls || PLASTER));
    if (pick > 0.86) return look('modern', 'modern', paint(walls || CONTEMPORARY));
    return look('framed', 'framed', paint(walls || PLASTER));
  }
  if (!pitched && pick > 0.7) return look('modern', 'modern', paint(walls || CONTEMPORARY));
  if (pick < 0.4) return look('flats', 'flatsBase', paint(walls || PLASTER));
  if (pick < 0.62) return look('flatsWide', 'flatsBase', paint(walls || PLASTER));
  return look('framed', 'flatsBase', paint(walls || PLASTER));
}

function bigBuilding(use, top, pick, paint) {
  if (use === 'i' || (use === 'c' && top < 8 && pick < 0.6))
    return look('strip', 'gates', paint(HALL), { bay: 4.6, storey: top > 6.5 ? 4.4 : 9 });
  if (use === 'p') return look(pick < 0.6 ? 'school' : 'punched', pick < 0.6 ? 'school' : 'punched', paint(PLASTER));
  if (use !== 'c') return look('punched', 'gates', paint(OFFICE));
  if (pick < 0.38) return look('ribbon', 'lobby', paint(OFFICE));
  if (pick < 0.75) return look('grid', 'lobby', paint(OFFICE));
  return look('punched', 'lobby', paint(CONTEMPORARY));
}

const GABLE = 64;
const ATTIC = 128;

export function facadeBytes(style, floors, bays, { gable = false, attic = false } = {}) {
  const storeys = Math.min(63, floors) + (gable ? GABLE : 0) + (attic ? ATTIC : 0);
  return [style.ground, style.upper, storeys, Math.min(255, bays)];
}
