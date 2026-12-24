import { TAU, mulberry32 } from '../core/util.js';

export const RATE = 32000;
const LEAD_IN = RATE / 4;

export const noiseSource = (seed) => {
  const random = mulberry32(seed);
  return () => 2 * random() - 1;
};

function coefficients(kind, frequency, q) {
  const w = (TAU * Math.min(frequency, RATE * 0.45)) / RATE;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const b =
    kind === 'low'
      ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
      : kind === 'high'
        ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
        : [alpha, 0, -alpha];
  return [b[0] / a0, b[1] / a0, b[2] / a0, (-2 * cos) / a0, (1 - alpha) / a0];
}

export function filter(input, kind, frequency, q = 0.707, round = false) {
  const [b0, b1, b2, a1, a2] = coefficients(kind, frequency, q);
  const out = new Float32Array(input.length);
  let s1 = 0;
  let s2 = 0;
  const run = (from) => {
    for (let i = from; i < input.length; i++) {
      const x = input[i];
      const y = b0 * x + s1;
      s1 = b1 * x - a1 * y + s2;
      s2 = b2 * x - a2 * y;
      out[i] = y;
    }
  };
  if (round) run(Math.max(0, input.length - LEAD_IN));
  run(0);
  return out;
}

export function add(out, input, gain) {
  for (let i = 0; i < out.length; i++) out[i] += input[i] * gain;
  return out;
}

export function resonate(input, modes, dry, round = false) {
  const out = new Float32Array(input.length);
  add(out, input, dry);
  for (const [frequency, q, gain] of modes) add(out, filter(input, 'band', frequency, q, round), gain);
  return out;
}

export function loudness(samples, round = false) {
  const heard = filter(filter(samples, 'high', 110, 0.6, round), 'high', 110, 0.6, round);
  let sum = 0;
  for (const v of heard) sum += v * v;
  return Math.sqrt(sum / samples.length);
}

export function peakOf(samples) {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  return peak;
}

export function scaled(samples, gain) {
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return samples;
}

export const levelled = (samples, level, round = false) => scaled(samples, level / (loudness(samples, round) || 1));

export function noise(length, seed) {
  const next = noiseSource(seed);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = next();
  return out;
}

export function pluck(out, at, partials) {
  const from = Math.round(at * RATE);
  for (const [frequency, decay, gain, glide = 0] of partials) {
    const end = Math.min(out.length, from + Math.round(decay * 7 * RATE));
    let phase = 0;
    for (let i = from; i < end; i++) {
      const t = (i - from) / RATE;
      phase += (TAU * frequency * (1 + glide * Math.exp(-t / (decay * 0.5)))) / RATE;
      out[i] += gain * Math.sin(phase) * Math.exp(-t / decay) * Math.min(1, t * 4000);
    }
  }
  return out;
}
