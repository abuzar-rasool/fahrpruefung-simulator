import { TAU } from '../core/util.js';
import { RATE, add, filter, levelled, noise, noiseSource, peakOf, pluck, resonate, scaled } from './waves.js';

export const REFERENCE_SPEED = 30 / 3.6;
export const TEXTURE_LEVEL = 0.1;
const WHEELBASE = 2.63;
const CIRCUMFERENCE = 1.95;

const samplesFor = (seconds) => Math.round(seconds * RATE);
const silence = (seconds) => new Float32Array(samplesFor(seconds));

function burst(seconds, seed, shape) {
  const out = noise(samplesFor(seconds), seed);
  for (let i = 0; i < out.length; i++) out[i] *= shape(i / RATE);
  return out;
}
const swell = (rise, decay) => (t) => Math.min(1, t / rise) * Math.exp(-Math.max(0, t - rise) / decay);

function stones({ seconds, spacing, spread, depth, seed, modes, hiss, hissTone }) {
  const length = samplesFor(seconds);
  const next = noiseSource(seed);
  const knocks = new Float32Array(length);
  const way = seconds * REFERENCE_SPEED;
  const count = Math.round(way / spacing);
  const contact = RATE * 0.0035;
  for (let k = 0; k < count; k++) {
    const at = (k + spread * next()) * (way / count);
    const strength = 1 - depth + depth * next();
    for (const axle of [0, WHEELBASE]) {
      const start = Math.round(((at + axle) / way) * length) + length;
      const share = axle ? 0.75 : 1;
      for (let i = 0; i < contact * 6; i++) {
        const x = i / contact;
        knocks[(start + i) % length] += share * strength * x * Math.exp(1 - x) * (1 - 0.5 * x);
      }
    }
  }
  const out = resonate(knocks, modes, 0.15, true);
  add(out, filter(noise(length, seed + 5), 'band', hissTone, 0.7, true), hiss);
  return levelled(filter(filter(out, 'high', 30, 0.7, true), 'low', 2600, 0.6, true), TEXTURE_LEVEL, true);
}

const UNDER_THE_FLOOR = [
  [46, 2, 1],
  [78, 2.5, 1],
  [118, 3, 0.8],
  [218, 6, 0.9],
  [340, 3, 0.7],
  [620, 2, 0.6],
  [1150, 1.5, 0.4],
];
const SOFT_FLOOR = [
  [60, 2, 0.8],
  [110, 2.5, 0.8],
  [218, 6, 0.7],
  [480, 2, 0.4],
];
const bothSides = (make) => [make(11), make(29)];

const cobbles = (seed) =>
  stones({
    seconds: 3,
    spacing: 0.11,
    spread: 0.32,
    depth: 0.45,
    seed,
    modes: UNDER_THE_FLOOR,
    hiss: 0.1,
    hissTone: 500,
  });
const paving = (seed) =>
  stones({ seconds: 3, spacing: 0.2, spread: 0.06, depth: 0.25, seed, modes: SOFT_FLOOR, hiss: 0.35, hissTone: 420 });
const poor = (seed) =>
  stones({
    seconds: 4,
    spacing: 0.9,
    spread: 0.5,
    depth: 0.7,
    seed,
    modes: UNDER_THE_FLOOR,
    hiss: 0.55,
    hissTone: 260,
  });

function asphalt(seed) {
  const length = samplesFor(4);
  const base = noise(length, seed);
  const out = resonate(
    base,
    [
      [68, 1, 1.3],
      [125, 1.2, 1.2],
      [218, 4, 0.5],
      [310, 1, 0.38],
      [620, 0.8, 0.13],
    ],
    0.004,
    true,
  );
  return levelled(filter(out, 'low', 1100, 0.6, true), TEXTURE_LEVEL, true);
}

function grass(seed) {
  const length = samplesFor(3);
  const next = noiseSource(seed);
  const rustle = filter(noise(length, seed), 'band', 1700, 0.6, true);
  const lumps = new Float32Array(length);
  for (let k = 0; k < 26; k++) {
    const start = Math.floor((0.5 + 0.5 * next()) * length);
    const strength = 0.5 + 0.5 * next();
    for (let i = 0; i < RATE * 0.06; i++)
      lumps[(start + i) % length] += strength * Math.sin((Math.PI * i) / (RATE * 0.06)) ** 2;
  }
  for (let i = 0; i < length; i++) rustle[i] *= 0.12 + 0.2 * Math.abs(lumps[i]);
  add(rustle, filter(lumps, 'band', 48, 1, true), 0.5);
  add(rustle, filter(noise(length, seed + 3), 'band', 90, 0.8, true), 0.5);
  return levelled(rustle, TEXTURE_LEVEL, true);
}

function passing() {
  const length = samplesFor(3.2);
  const base = noise(length, 41);
  const next = noiseSource(43);
  const out = resonate(
    base,
    [
      [130, 1, 0.5],
      [420, 1, 0.6],
      [920, 1.1, 1.1],
      [1900, 1, 0.4],
    ],
    0.03,
    true,
  );
  const sway = [2, 5, 9].map((times) => [times, 3 * next()]);
  for (let i = 0; i < length; i++)
    out[i] *= 1 + sway.reduce((sum, [times, at]) => sum + 0.07 * Math.sin(TAU * times * (i / length) + at), 0);
  return levelled(out, TEXTURE_LEVEL, true);
}

function brakePads() {
  const turns = 8;
  const length = samplesFor((turns * CIRCUMFERENCE) / REFERENCE_SPEED);
  const rub = resonate(
    noise(length, 53),
    [
      [240, 2, 0.8],
      [520, 3, 1],
      [980, 4, 0.5],
    ],
    0.02,
    true,
  );
  for (let i = 0; i < length; i++) rub[i] *= 0.7 + 0.3 * Math.sin((TAU * turns * i) / length);
  return levelled(filter(rub, 'low', 1500, 0.7, true), TEXTURE_LEVEL, true);
}

function skid() {
  const length = samplesFor(2.4);
  const out = new Float32Array(length);
  for (const [tone, gain] of [
    [690, 0.5],
    [905, 1],
    [1130, 0.6],
    [1810, 0.2],
  ]) {
    const turns = Math.round((tone * length) / RATE);
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const wobble = 1.6 * Math.sin(TAU * 11 * t + tone) + 0.8 * Math.sin(TAU * 29 * t);
      out[i] += gain * (0.7 + 0.3 * Math.sin(TAU * 7 * t + tone)) * Math.sin(TAU * turns * t + wobble);
    }
  }
  add(out, filter(noise(length, 61), 'band', 1000, 1.5, true), 2.2);
  return levelled(out, TEXTURE_LEVEL, true);
}

export const TEXTURES = {
  asphalt: () => bothSides(asphalt),
  poor: () => bothSides(poor),
  paving: () => bothSides(paving),
  cobbles: () => bothSides(cobbles),
  grass: () => bothSides(grass),
  brake: () => [brakePads()],
  skid: () => [skid()],
  passing: () => [passing()],
};

function thud(seconds, seed, partials, rustle = 0, tone = 300) {
  const out = pluck(silence(seconds), 0, partials);
  return add(out, filter(burst(seconds, seed, swell(0.002, 0.03)), 'low', tone, 0.7), rustle);
}

function click(out, at, tones, strength = 1) {
  return pluck(
    out,
    at,
    tones.map(([tone, decay, gain]) => [tone, decay, gain * strength]),
  );
}

function handbrake(clicks, gap) {
  const out = silence(clicks * gap + 0.2);
  for (let k = 0; k < clicks; k++)
    click(
      out,
      k * gap * (1 - 0.03 * k),
      [
        [1750 + 60 * k, 0.004, 0.5],
        [2950 + 90 * k, 0.0025, 0.35],
        [390, 0.009, 0.4],
      ],
      0.7 + 0.06 * k,
    );
  return click(out, clicks * gap, [
    [150, 0.03, 0.9],
    [420, 0.012, 0.4],
  ]);
}

function lever() {
  const out = silence(0.3);
  click(out, 0, [
    [170, 0.018, 0.8],
    [880, 0.006, 0.3],
    [2150, 0.003, 0.18],
  ]);
  return click(out, 0.095, [
    [130, 0.028, 1],
    [640, 0.008, 0.4],
    [1700, 0.004, 0.2],
  ]);
}

function grind() {
  const out = burst(
    0.42,
    71,
    (t) => Math.min(1, t / 0.02) * Math.min(1, (0.42 - t) / 0.1) * (((t * 118) % 1) ** 2 + 0.1),
  );
  return resonate(
    out,
    [
      [410, 4, 0.6],
      [1120, 6, 1],
      [2350, 6, 0.5],
    ],
    0.03,
  );
}

function relay(high) {
  const tones = [
    [2350 * high, 0.0016, 0.5],
    [3900 * high, 0.001, 0.25],
    [1150 * high, 0.004, 0.35],
    [430, 0.008, 0.3],
  ];
  const out = click(silence(0.09), 0, tones);
  return click(out, 0.0045, tones, 0.35);
}

function door() {
  const out = thud(
    0.7,
    83,
    [
      [68, 0.07, 1, 0.3],
      [112, 0.05, 0.7],
      [205, 0.03, 0.35],
      [390, 0.018, 0.2],
    ],
    1.2,
    420,
  );
  click(out, 0.012, [
    [1300, 0.006, 0.16],
    [2300, 0.004, 0.1],
  ]);
  return click(out, 0.055, [
    [980, 0.007, 0.12],
    [165, 0.03, 0.25],
  ]);
}

export const STARTER_SECONDS = 0.72;
function starter() {
  const length = samplesFor(STARTER_SECONDS + 0.12);
  const out = new Float32Array(length);
  let phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / RATE;
    const squeeze = 0.5 + 0.5 * Math.sin(TAU * 7.2 * t - 1);
    const speed = Math.min(1, t / 0.07) * (1 - 0.13 * squeeze);
    phase += (TAU * 330 * speed) / RATE;
    const open = Math.min(1, t / 0.015) * Math.min(1, Math.max(0, (STARTER_SECONDS + 0.1 - t) / 0.1));
    const gears =
      Math.sin(phase) + 0.6 * Math.sin(2 * phase + 0.4) + 0.4 * Math.sin(3.02 * phase) + 0.25 * Math.sin(5 * phase);
    out[i] = open * ((0.35 + 0.5 * squeeze) * gears + 1.1 * squeeze ** 3 * Math.sin(TAU * 58 * t));
  }
  click(out, 0, [
    [240, 0.012, 1.2],
    [1500, 0.003, 0.5],
  ]);
  return filter(out, 'low', 1500, 0.6);
}

function stall() {
  const out = silence(0.75);
  let at = 0;
  for (let k = 0; k < 5; k++) {
    const strength = 1 - 0.15 * k;
    pluck(out, at, [
      [44, 0.05, strength],
      [96, 0.03, 0.6 * strength],
      [210, 0.015, 0.25 * strength],
    ]);
    at += 0.075 + 0.022 * k;
  }
  return out;
}

function wipe() {
  const span = 0.6;
  const rubber = burst(span + 0.1, 97, (t) => (t < span ? Math.sin((Math.PI * t) / span) ** 0.7 : 0));
  const out = resonate(
    rubber,
    [
      [620, 1.4, 0.5],
      [1350, 1.6, 0.35],
      [2500, 1.5, 0.12],
    ],
    0,
  );
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const running = t < span ? Math.sin((Math.PI * t) / span) ** 0.3 : 0;
    out[i] += 0.07 * running * (Math.sin(TAU * 94 * t) + 0.6 * Math.sin(TAU * 188 * t));
  }
  return pluck(out, span - 0.02, [
    [125, 0.016, 0.3],
    [310, 0.008, 0.12],
  ]);
}

const airBrake = () => filter(burst(0.8, 101, swell(0.012, 0.16)), 'band', 2600, 0.5);

function crumple(seconds, seed, count, partials, noiseLevel) {
  const next = noiseSource(seed);
  const out = silence(seconds);
  for (let k = 0; k < count; k++) {
    const at = ((k / count) ** 1.6 * seconds) / 2.6;
    const strength = (1 - (0.75 * k) / count) * (0.7 + 0.3 * next());
    click(
      out,
      at,
      partials.map(([tone, decay, gain]) => [tone * (1 + 0.16 * next()), decay, gain]),
      strength,
    );
  }
  return add(
    out,
    resonate(
      burst(seconds, seed + 1, swell(0.003, seconds / 9)),
      [
        [340, 0.8, 1],
        [1500, 0.8, 0.5],
      ],
      0.05,
    ),
    noiseLevel,
  );
}

function carImpact() {
  const out = crumple(
    1.1,
    103,
    11,
    [
      [185, 0.03, 0.35],
      [420, 0.025, 0.25],
      [890, 0.02, 0.16],
      [1720, 0.012, 0.1],
      [2700, 0.008, 0.05],
    ],
    1.3,
  );
  return pluck(out, 0, [
    [48, 0.12, 1.5, 0.5],
    [83, 0.07, 1],
  ]);
}

function metalImpact() {
  const out = crumple(
    1.2,
    107,
    3,
    [
      [240, 0.03, 0.3],
      [700, 0.02, 0.2],
    ],
    0.7,
  );
  pluck(out, 0, [
    [54, 0.09, 1.2, 0.4],
    [312, 0.16, 0.45],
    [792, 0.13, 0.35],
    [1487, 0.09, 0.22],
    [2391, 0.05, 0.12],
  ]);
  return out;
}

function wallImpact() {
  const next = noiseSource(113);
  const out = crumple(
    1.1,
    109,
    6,
    [
      [150, 0.03, 0.3],
      [330, 0.02, 0.2],
    ],
    1.6,
  );
  pluck(out, 0, [
    [42, 0.13, 1.6, 0.5],
    [71, 0.08, 1.1],
  ]);
  for (let k = 0; k < 24; k++)
    pluck(out, 0.12 + 0.3 * (1 + next()), [[900 + 700 * next(), 0.004, 0.07 * (1 + next())]]);
  return out;
}

function glassImpact() {
  const next = noiseSource(127);
  const out = filter(burst(1.2, 131, swell(0.001, 0.035)), 'high', 1800, 0.7);
  for (let k = 0; k < 70; k++) {
    const late = ((1 + next()) / 2) ** 2;
    const tone = 4700 + 2500 * next();
    pluck(out, 0.005 + 0.75 * late, [
      [tone, 0.02 + 0.012 * next(), 0.16 * (1 - 0.8 * late)],
      [tone * 1.63, 0.01, 0.06 * (1 - 0.8 * late)],
    ]);
  }
  return out;
}

const EFFECTS = {
  kerb: () =>
    thud(
      0.5,
      3,
      [
        [52, 0.07, 1, 0.35],
        [93, 0.045, 0.7],
        [218, 0.035, 0.4],
        [610, 0.01, 0.12],
      ],
      1.6,
      500,
    ),
  bump: () =>
    thud(
      0.6,
      5,
      [
        [44, 0.1, 1, 0.2],
        [79, 0.06, 0.5],
        [218, 0.03, 0.2],
      ],
      0.6,
      260,
    ),
  rail: () =>
    thud(
      0.35,
      7,
      [
        [88, 0.03, 0.8],
        [218, 0.028, 0.45],
        [640, 0.02, 0.2],
        [1170, 0.016, 0.14],
        [1930, 0.01, 0.07],
      ],
      0.8,
      900,
    ),
  joint: () =>
    thud(
      0.25,
      9,
      [
        [98, 0.024, 1],
        [218, 0.025, 0.55],
        [430, 0.01, 0.2],
      ],
      0.9,
      700,
    ),
  lever,
  grind,
  pull: () => handbrake(5, 0.05),
  release: () => handbrake(1, 0.06),
  tick: () => relay(1),
  tock: () => relay(0.78),
  stalk: () =>
    click(silence(0.1), 0, [
      [310, 0.01, 0.6],
      [1250, 0.004, 0.35],
      [2600, 0.002, 0.2],
    ]),
  door,
  starter,
  stall,
  wipe,
  air: airBrake,
  car: carImpact,
  metal: metalImpact,
  wall: wallImpact,
  glass: glassImpact,
};
export const EFFECT_NAMES = Object.keys(EFFECTS);

export function effect(name) {
  const out = EFFECTS[name]();
  const tail = Math.min(out.length, samplesFor(0.03));
  for (let i = 0; i < tail; i++) out[out.length - 1 - i] *= i / tail;
  return scaled(out, 0.9 / peakOf(out));
}
