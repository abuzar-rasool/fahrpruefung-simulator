import { TAU } from '../core/util.js';
import { RATE, add, filter, levelled, noise, noiseSource, resonate } from './waves.js';

export const LOOP_LEVEL = 0.1;

const CABIN = [
  [62, 1.5, 0.35],
  [105, 2, 0.75],
  [160, 2.5, 1],
  [235, 2.5, 1.15],
  [340, 2.5, 1.1],
  [500, 2.5, 0.85],
  [800, 2, 0.5],
  [1350, 1.6, 0.26],
];
const EXHAUST = [
  [74, 2, 1],
  [128, 2.5, 1],
  [215, 3, 0.9],
  [390, 3, 0.7],
  [640, 2.5, 0.5],
  [1100, 2, 0.35],
  [2100, 1.6, 0.2],
];
const LARGE = [
  [48, 2, 1],
  [83, 2.5, 1.1],
  [150, 3, 1],
  [260, 3, 0.9],
  [480, 2.5, 0.8],
  [900, 2, 0.6],
  [1700, 1.6, 0.35],
];

export const ENGINES = {
  own: {
    speeds: [620, 850, 1180, 1650, 2300, 3200, 4500, 6200],
    fires: [0, 0.25, 0.5, 0.75],
    uneven: [1, 0.78, 1.14, 0.88],
    pulse: 34,
    knock: 0.02,
    valves: 0.03,
    breath: 0.9,
    shake: 0.06,
    modes: CABIN,
    top: 1500,
  },
  petrol: {
    speeds: [800, 1500, 2700],
    fires: [0, 0.25, 0.5, 0.75],
    uneven: [1, 0.76, 1.15, 0.87],
    pulse: 30,
    knock: 0.03,
    valves: 0.07,
    breath: 0.7,
    shake: 0.1,
    modes: EXHAUST,
    top: 4200,
  },
  diesel: {
    speeds: [800, 1400, 2400],
    fires: [0, 0.25, 0.5, 0.75],
    uneven: [1, 0.7, 1.2, 0.84],
    pulse: 24,
    knock: 1.1,
    valves: 0.1,
    breath: 0.6,
    shake: 0.1,
    modes: EXHAUST,
    top: 4600,
  },
  truck: {
    speeds: [560, 950, 1550],
    fires: [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6],
    uneven: [1, 0.8, 1.14, 0.88, 1.1, 0.76],
    pulse: 26,
    knock: 0.95,
    valves: 0.08,
    breath: 1,
    shake: 0,
    modes: LARGE,
    top: 3800,
  },
  van: {
    speeds: [780, 1350, 2300],
    fires: [0, 0.25, 0.5, 0.75],
    uneven: [1, 0.72, 1.22, 0.86],
    pulse: 28,
    knock: 1,
    valves: 0.08,
    breath: 0.9,
    shake: 0.1,
    modes: LARGE,
    top: 4000,
  },
  bus: {
    speeds: [600, 1050, 1750],
    fires: [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6],
    uneven: [1, 0.86, 1.1, 0.9, 1.06, 0.84],
    pulse: 34,
    knock: 0.45,
    valves: 0.05,
    breath: 1.5,
    shake: 0,
    modes: LARGE,
    top: 2600,
  },
  motorcycle: {
    speeds: [1300, 2600, 4800],
    fires: [0, 0.375],
    uneven: [1, 0.9],
    pulse: 20,
    knock: 0.05,
    valves: 0.12,
    breath: 0.8,
    shake: 0,
    modes: EXHAUST,
    top: 5200,
  },
};

const SECONDS = 1.6;
const KNOCK_TONES = [1150, 1900, 2850];
const LOAD = { sharp: 0.9, wander: 0.09, breath: 1, late: 0.004, open: 1 };
const ROLL = { sharp: 0.4, wander: 0.16, breath: 0.3, knock: 0.3, late: 0.012, open: 0.55 };

export function loopShape(speed) {
  const cycle = Math.round((120 * RATE) / speed);
  const cycles = Math.max(12, Math.round((SECONDS * speed) / 120));
  return { cycle, cycles, speed: (120 * RATE) / cycle };
}

function firePulses(engine, manner, { cycle, cycles }, next) {
  const length = cycle * cycles;
  const pressure = new Float32Array(length);
  const breath = new Float32Array(length);
  const knock = new Float32Array(length);
  const broad = (engine.pulse / 720) * cycle;
  const sharp = broad * 0.22;
  const ringing = RATE * 0.0022;
  for (let c = 0; c < cycles; c++)
    engine.fires.forEach((fire, k) => {
      const strength = engine.uneven[k] * (1 + manner.wander * next());
      const start = Math.round((c + fire + manner.late * next()) * cycle) + length;
      const bang = strength * (1 + 0.5 * next());
      const width = broad * (1.5 - 0.5 * engine.uneven[k]);
      const span = Math.ceil(broad * 9);
      for (let i = 0; i < span; i++) {
        const at = (start + i) % length;
        const slow = i / width;
        const fast = i / sharp;
        const push = 0.45 * slow * Math.exp(1 - slow) * (1 - 0.5 * slow) + manner.sharp * fast * Math.exp(1 - fast);
        pressure[at] += strength * push;
        breath[at] += strength * slow * Math.exp(1 - slow);
      }
      for (let i = 0; i < ringing * 7; i++) knock[(start + i) % length] += bang * Math.exp(-i / ringing) * next();
    });
  return { pressure, breath, knock };
}

function valveTicks(engine, { cycle, cycles }, next) {
  const ticks = new Float32Array(cycle * cycles);
  const each = engine.fires.length * 2;
  const decay = RATE * 0.0007;
  for (let k = 0; k < cycles * each; k++) {
    const start = Math.round((k / each + 0.004 * next()) * cycle) + ticks.length;
    const strength = 0.6 + 0.4 * next();
    for (let i = 0; i < decay * 7; i++) ticks[(start + i) % ticks.length] += strength * next() * Math.exp(-i / decay);
  }
  return ticks;
}

function crankShake({ cycle, cycles }, speed) {
  const weight = Math.min(1.6, (speed / 3000) ** 2);
  const out = new Float32Array(cycle * cycles);
  for (let i = 0; i < out.length; i++) out[i] = weight * Math.sin((TAU * 4 * i) / cycle);
  return out;
}

export function engineLoop(kind, wanted, pulling) {
  const engine = ENGINES[kind];
  const shape = loopShape(wanted);
  const seed = Math.round(wanted) * 2 + (pulling ? 1 : 0);
  const next = noiseSource(seed);
  const manner = pulling ? LOAD : ROLL;
  const idling = Math.min(1, engine.speeds[0] / shape.speed) ** 2;
  const rattle = engine.knock * (pulling ? 1 : ROLL.knock + (1 - ROLL.knock) * idling);
  const { pressure, breath, knock } = firePulses(engine, manner, shape, next);
  const hiss = filter(noise(pressure.length, seed + 7), 'band', 900, 0.6, true);
  for (let i = 0; i < hiss.length; i++) hiss[i] *= breath[i] + 0.25;
  const source = add(pressure, hiss, engine.breath * manner.breath);
  add(source, crankShake(shape, shape.speed), engine.shake);
  const body = resonate(source, engine.modes, 0.06, true);
  for (const tone of KNOCK_TONES) add(body, filter(knock, 'band', tone, 2.5, true), (rattle * 1150) / tone);
  add(body, filter(valveTicks(engine, shape, next), 'band', 3200, 1.2, true), engine.valves);
  const top = engine.top * (manner.open + 0.45 * Math.min(1, shape.speed / engine.speeds.at(-1)));
  const soft = filter(filter(body, 'low', top, 0.6, true), 'high', 48, 0.7, true);
  return { speed: shape.speed, samples: levelled(soft, LOOP_LEVEL, true) };
}

const WARNING_TONES = [
  [6, 1],
  [9, 0.55],
  [12.5, 0.4],
  [18, 0.22],
];
export function warningTone() {
  const cycle = Math.round(RATE * 0.02);
  const cycles = 80;
  const length = cycle * cycles;
  const samples = new Float32Array(length);
  for (const [tone, gain] of WARNING_TONES)
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const sway = 1 + 0.25 * Math.sin(TAU * (4 * t + tone * 0.13));
      samples[i] += gain * sway * Math.sin((TAU * tone * i) / cycle + 0.5 * Math.sin(TAU * 3 * t + tone));
    }
  add(samples, filter(noise(length, 31), 'band', 700, 1.2, true), 0.5);
  return { speed: 1000, samples: levelled(samples, LOOP_LEVEL, true) };
}

export function engineBank(kind) {
  if (kind === 'electric') {
    const { speed, samples } = warningTone();
    return [{ speed, channels: [samples, samples.slice()] }];
  }
  return ENGINES[kind].speeds.map((wanted) => {
    const pulling = engineLoop(kind, wanted, true);
    return { speed: pulling.speed, channels: [pulling.samples, engineLoop(kind, wanted, false).samples] };
  });
}
