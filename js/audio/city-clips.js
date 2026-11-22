import { TAU, mulberry32 } from '../core/util.js';

const wave = (cycles) => Math.sin(TAU * cycles);
const envelope = (phase) => Math.sin(Math.PI * phase) ** 2;

function birds(t) {
  const chirp = Math.floor(t / 0.23);
  const age = t - chirp * 0.23;
  if (age >= 0.14 || chirp === 2) return 0;
  return 0.62 * envelope(age / 0.14) * wave((1850 + 190 * chirp) * age + 4700 * age * age);
}

const clips = {
  church: [
    1.98,
    (t) =>
      0.5 * Math.exp(-1.75 * t) * wave(311 * t) +
      0.27 * Math.exp(-2 * t) * wave(622 * t) +
      0.2 * Math.exp(-3.4 * t) * wave(747 * t),
  ],
  birds: [1.15, birds],
  bus: [1, (t, noise) => 0.45 * wave(43 * t) + 0.22 * wave(86 * t) + (0.08 + 0.07 * wave(22 * t)) * noise],
  tram: [
    1,
    (t, noise) =>
      0.22 * wave(233 * t + 0.22 * wave(4 * t)) +
      0.13 * wave(701 * t) +
      (0.11 + 0.18 * Math.abs(wave(3 * t)) ** 18) * noise,
  ],
};

export function cityClip(ctx, kind) {
  const [seconds, sample] = clips[kind];
  const rate = 16000;
  const buffer = ctx.createBuffer(1, Math.round(seconds * rate), rate);
  const data = buffer.getChannelData(0);
  const random = mulberry32(74);
  const loop = kind === 'bus' || kind === 'tram';
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    const fade = loop ? 1 : Math.min(1, t / 0.012, (seconds - t) / 0.06);
    data[i] = sample(t, 2 * random() - 1) * fade;
  }
  return buffer;
}
