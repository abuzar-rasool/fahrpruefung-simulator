export const KIND = {
  none: 0,
  old: 1,
  interwar: 2,
  postwar: 3,
  late: 4,
  recent: 5,
  church: 6,
  copper: 7,
  tiled: 8,
  palace: 9,
  palaceCopper: 10,
  palaceTiled: 11,
};
const KINDS = 16;
const STEP = [4 / 13, 7 / 13, 0.03];

export const houseCode = (kind, wall = 0) => kind + KINDS * wall;
export const houseKind = (code) => code % KINDS;
export const houseWall = (code) => Math.floor(code / KINDS);
export const isChurch = (kind) => kind >= KIND.church && kind <= KIND.tiled;
export const isPalace = (kind) => kind >= KIND.palace && kind <= KIND.palaceTiled;

const SLATE = [0x3b3f44, 0x43474c, 0x4a4643];
const RED = [0x8a4433, 0x7c3a2d, 0x9c5038, 0x84412f];
const BROWN = [0x5b4136, 0x6b4a3b, 0x6e4132];
const COPPER = [0x6f9a88, 0x7aa391];

const OLD = {
  storey: 3.7,
  walls: [
    [15, 0xe6e4dc],
    [13, 0xead9b4],
    [10, 0xcdbd9f],
    [10, 0xe9d98e],
    [7, 0xd6b36c],
    [9, 0xc4c5c3],
    [8, 0xdcb9ac],
    [7, 0xa8946a],
    [5, 0xc98f72],
    [2, 0xa9b3b9],
    [2, 0xadb39e],
    [3, 0x8a4a3c],
    [8, 0xa9714a, 'clinkerOld'],
  ],
  trims: [
    [22, 0x8a4a35],
    [12, 0x7b5a48],
    [16, 0x9a9da2],
    [18, 0xb59a86],
    [22, 0xe2dfd6],
    [10, 0x6b5344],
  ],
  roofs: [
    [58, SLATE],
    [30, RED],
    [12, BROWN],
  ],
  styles: [
    [75, 'period'],
    [25, 'periodStone'],
  ],
  gable: 0.3,
  dormers: 0.5,
  balconies: 0.05,
};

const INTERWAR = {
  storey: 3.1,
  walls: [
    [9, 0xd9b8a4],
    [12, 0xd9c79a],
    [11, 0x985840, 'clinker'],
    [6, 0xc08a6e],
    [12, 0xead690],
    [4, 0xbabfb2],
    [11, 0xc9cbc9],
    [8, 0xc29f70],
    [16, 0xe8e4d8],
    [11, 0xc3b69c],
  ],
  trims: [
    [30, 0xc9c3b6],
    [20, 0xa9a394],
    [15, 0x9a9ca0],
    [15, 0x8a6563],
    [20, 0xe6e3da],
  ],
  roofs: [
    [60, RED],
    [25, BROWN],
    [15, SLATE],
  ],
  styles: [
    [70, 'framed'],
    [30, 'house'],
  ],
  gable: 0,
  dormers: 0.4,
  balconies: 0.1,
};

const POSTWAR = {
  storey: 2.85,
  walls: [
    [19, 0xe6e3da],
    [16, 0xe8d9a8],
    [12, 0xc8cac8],
    [12, 0xd8bf92],
    [9, 0xc9b59c],
    [5, 0xbcc4b7],
    [9, 0xe2b99e],
    [4, 0xb3bfc6],
    [8, 0xdccfb8],
    [6, 0xa06d4d, 'clinker'],
  ],
  trims: [
    [60, 0xd9d6cc],
    [40, 0xb5b2a9],
  ],
  roofs: [
    [45, RED],
    [35, BROWN],
    [20, SLATE],
  ],
  styles: [
    [60, 'flats'],
    [25, 'flatsWide'],
    [15, 'framed'],
  ],
  gable: 0,
  dormers: 0.1,
  balconies: 0.35,
};

const LATE = {
  storey: 2.85,
  walls: [
    [23, 0xebe9e1],
    [14, 0xead48f],
    [10, 0xd3a37c],
    [16, 0xdfc4a0],
    [6, 0xbdc5bf],
    [11, 0xc2bcb0],
    [9, 0xdfae9c],
    [3, 0xb6bfc7],
    [8, 0x914c3a, 'clinker'],
  ],
  trims: [
    [50, 0xc9c5ba],
    [50, 0x8d857a],
  ],
  roofs: [
    [50, RED],
    [25, BROWN],
    [25, SLATE],
  ],
  styles: [
    [50, 'flatsWide'],
    [50, 'flats'],
  ],
  gable: 0,
  dormers: 0.25,
  balconies: 0.55,
};

const RECENT = {
  storey: 2.95,
  walls: [
    [25, 0xf2f1ec],
    [16, 0xd0d1cf],
    [17, 0xe4d6bd],
    [11, 0xaba69c],
    [9, 0x7f8386],
    [10, 0xd8b98c],
    [4, 0xbac3c8],
    [8, 0x7d5442, 'clinker'],
  ],
  trims: [
    [60, 0x6f7477],
    [40, 0xd9d6cc],
  ],
  roofs: [
    [68, SLATE],
    [32, RED],
  ],
  styles: [[1, 'modern']],
  gable: 0,
  dormers: 0,
  balconies: 0.6,
};

const AGES = [null, OLD, INTERWAR, POSTWAR, LATE, RECENT];

const CHURCH_WALLS = [
  [30, 0xe6e0d0],
  [20, 0xe2d3a6],
  [20, 0xd6d3cb],
  [15, 0xb08a72],
  [15, 0xa89f90],
];

const PALACE_WALLS = [
  [25, 0xd9cba6],
  [20, 0xe6dcc0],
  [20, 0xcfc4ae],
  [15, 0xc7ad82],
  [10, 0xdcd9d0],
  [10, 0xd8b48e],
];
const PALACE_TRIMS = [
  [50, 0xb8a88a],
  [30, 0xa9a398],
  [20, 0xb59a86],
];
const PALACE_BAY = 3.6;
const HIGH = 13;

function weighted(list, chance) {
  let left = chance * list.reduce((sum, [weight]) => sum + weight, 0);
  for (const entry of list) {
    left -= entry[0];
    if (left < 0) return entry;
  }
  return list.at(-1);
}

const share = (v) => v - Math.floor(v);

const paintStep = (x, z, chance) =>
  share(Math.floor(x / 9) * STEP[0] + Math.floor(z / 9) * STEP[1] + (chance - 0.5) * STEP[2]);

const one = (list, chance) => list[Math.min(list.length - 1, Math.floor(chance * list.length))];

function church(kind, { hash, observed }) {
  const roofs = kind === KIND.copper ? COPPER : kind === KIND.tiled ? RED : SLATE;
  return {
    church: true,
    floors: 1,
    bay: 5.4,
    wall: observed ?? weighted(CHURCH_WALLS, hash(21))[1],
    trim: 0x9a9184,
    style: 'church',
    ground: 'church',
    roof: one(roofs, hash(23)),
  };
}

export const churchRows = (top) => Math.max(1, Math.round(top / 13));

function palace(kind, { top, width, hash, observed, levels }) {
  const roofs = kind === KIND.palaceCopper ? COPPER : kind === KIND.palaceTiled ? RED : SLATE;
  return {
    floors: levels || Math.max(1, Math.round((top - 0.3) / (top > HIGH ? 5.2 : 4.3))),
    bay: PALACE_BAY,
    wall: observed ?? weighted(PALACE_WALLS, hash(21))[1],
    trim: weighted(PALACE_TRIMS, hash(24))[1],
    style: 'periodStone',
    ground: 'periodBase',
    roof: one(roofs, hash(23)),
    ...(width && { axes: Math.max(1, Math.round(width / PALACE_BAY)) }),
  };
}

const WIDE = 18;

function oldAxes(width, chance) {
  if (width >= WIDE) return Math.round(width / 3);
  if (width >= 13) return [2, 1, 1, 2];
  if (width >= 9.5)
    return one(
      [
        [1, 3, 1],
        [1, 2, 1],
        [2, 2, 2],
      ],
      chance,
    );
  return Math.max(1, Math.round(width / 2.6));
}

export function agedFront(kind, { x, z, width, top, fall, hash, observed = null, levels = 0 }) {
  if (isChurch(kind)) return church(kind, { hash, observed });
  if (isPalace(kind)) return palace(kind, { top, width, hash, observed, levels });
  const age = AGES[kind];
  if (!age) return null;
  const small = top < 7.5;
  const [, paint, brick] = weighted(age.walls, paintStep(x, z, hash(21)));
  const style =
    (observed == null && brick) || (small && kind === KIND.old ? 'cottage' : weighted(age.styles, hash(22))[1]);
  const floors = levels || Math.max(1, Math.round((top - 0.3) / (small ? 2.8 : age.storey)));
  const plain = small || kind !== KIND.old;
  const front = {
    floors,
    wall: observed ?? paint,
    trim: weighted(age.trims, hash(24))[1],
    roof: one(weighted(age.roofs, hash(23))[1], hash(25)),
    style,
    ground: plain ? style : style === 'clinkerOld' || hash(26) < 0.4 ? style : 'periodBase',
  };
  if (!width) return front;
  front.axes = plain ? Math.max(1, Math.round(width / (kind === KIND.postwar ? 3 : 2.9))) : oldAxes(width, hash(27));
  if (!small && floors > 2 && width > 7 && hash(28) < age.balconies)
    front.balconies = [Array.isArray(front.axes) ? 0 : Math.floor(hash(29) * front.axes)];
  if (!(fall > 0.4)) return front;
  if (!small && width > 10 && hash(30) < age.gable)
    front.gable = { width: 5.2, height: 3.2, windows: 2, round: hash(31) < 0.3 };
  else if (width > 5.5 && hash(32) < age.dormers) front.dormers = Math.min(4, Math.max(1, Math.round(width / 4)));
  return front;
}
