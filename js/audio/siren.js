import { clamp } from '../core/util.js';

export const SIREN = { low: 440, high: 587, tone: 0.65, near: 15, range: 400, volume: 0.11 };

export function sirenLevel(distance) {
  if (!(distance < SIREN.range)) return 0;
  const fade = 1 - distance / SIREN.range;
  return clamp((SIREN.near / Math.max(distance, SIREN.near)) ** 0.6 * fade, 0, 1);
}

export function sirenAudible(vehicle, traffic) {
  return !!vehicle && vehicle.siren && !vehicle.dead && traffic.veh.includes(vehicle);
}

export function sirenHorn(ctx, master) {
  let horn = null;

  function build() {
    const t = ctx.currentTime;
    const tone = ctx.createOscillator();
    tone.type = 'sawtooth';
    tone.frequency.value = (SIREN.low + SIREN.high) / 2;
    const swing = ctx.createOscillator();
    swing.type = 'square';
    swing.frequency.value = 1 / (2 * SIREN.tone);
    const depth = ctx.createGain();
    depth.gain.value = (SIREN.high - SIREN.low) / 2;
    swing.connect(depth);
    depth.connect(tone.frequency);
    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 2200;
    body.Q.value = 0.8;
    const level = ctx.createGain();
    level.gain.value = 0;
    tone.connect(body);
    body.connect(level);
    let out = level;
    let pan = null;
    if (ctx.createStereoPanner) {
      pan = ctx.createStereoPanner();
      level.connect(pan);
      out = pan;
    }
    out.connect(master);
    tone.start(t);
    swing.start(t);
    return { tone, swing, level, pan, nodes: [tone, swing, depth, body, level, pan].filter(Boolean) };
  }

  function stop() {
    if (!horn) return;
    const gone = horn;
    horn = null;
    const t = ctx.currentTime;
    gone.level.gain.setTargetAtTime(0, t, 0.04);
    gone.tone.stop(t + 0.25);
    gone.swing.stop(t + 0.25);
    gone.tone.onended = () => {
      for (const node of gone.nodes) node.disconnect();
    };
  }

  function update(level, side) {
    if (!(level > 0)) {
      stop();
      return;
    }
    if (!horn) horn = build();
    const t = ctx.currentTime;
    horn.level.gain.setTargetAtTime(level * SIREN.volume, t, 0.08);
    if (horn.pan) horn.pan.pan.setTargetAtTime(side, t, 0.05);
  }
  update.playing = () => !!horn;
  return update;
}
