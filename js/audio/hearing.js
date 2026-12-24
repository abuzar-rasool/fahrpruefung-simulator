import { clamp } from '../core/util.js';

const SOUND_SPEED = 343;

export function stereoSide(x, z, listener) {
  const dx = x - listener.x;
  const dz = z - listener.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.5) return 0;
  const heading = listener.h - (listener.lookYaw || 0);
  return clamp((dz * Math.cos(heading) - dx * Math.sin(heading)) / d, -1, 1) * 0.85;
}

export function doppler(dx, dz, listenerX, listenerZ, sourceX, sourceZ) {
  const d = Math.hypot(dx, dz);
  if (d < 0.5) return 1;
  const listener = (listenerX * dx + listenerZ * dz) / d;
  const source = (sourceX * dx + sourceZ * dz) / d;
  return clamp((SOUND_SPEED + listener) / (SOUND_SPEED + source), 0.7, 1.4);
}

export function knob(ctx, param, smooth, step) {
  let last = param.value;
  return (value, time = smooth) => {
    if (value === last || (Math.abs(value - last) < step && value !== 0)) return;
    last = value;
    param.setTargetAtTime(value, ctx.currentTime, time);
  };
}

export function gainNode(ctx, out, level = 0) {
  const node = ctx.createGain();
  node.gain.value = level;
  node.connect(out);
  return node;
}

export function loopSource(ctx, buffer, out, rate = 1) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.playbackRate.value = rate;
  source.connect(out);
  return source;
}
