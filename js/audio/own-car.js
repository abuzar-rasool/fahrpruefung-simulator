import { clamp } from '../core/util.js';
import { enginePlayer } from './engine-player.js';
import { REFERENCE_SPEED, STARTER_SECONDS } from './effect-synth.js';
import { gainNode, knob, loopSource } from './hearing.js';

const ENGINE_LEVEL = 0.19;
const SURFACE_LEVEL = {
  smooth: { asphalt: 0.75 },
  asphalt: { asphalt: 1 },
  poor: { asphalt: 0.8, poor: 1.1 },
  paving: { asphalt: 0.35, paving: 1.2 },
  cobbles: { cobbles: 1.3 },
  pavement: { asphalt: 0.5, paving: 0.6 },
  grass: { grass: 1.4 },
};
const GROUNDS = ['asphalt', 'poor', 'paving', 'cobbles', 'grass'];
const WHEELS = [
  [0.45, 1],
  [-0.45, 1],
  [0.5, 0.75],
  [-0.5, 0.75],
];
const STRIKE = { kerb: 0.8, bump: 0.5, rail: 0.4, joint: 0.35 };
const STRIKE_PAUSE = 0.05;
const WIPE_SECONDS = 0.65;
const FLARE = { speed: 620, decay: 0.32 };
const HALF_SHIFT = 0.25;

export function engineLoad(P) {
  const between = P.shiftT > 0 && P.shiftDuration ? HALF_SHIFT : 1;
  return clamp((P.thrEff || 0) * 1.5, 0, 1) * between;
}

export const engineLevel = (rpm, load) =>
  ENGINE_LEVEL * clamp(rpm / 500, 0, 1) * (0.42 + 0.7 * load) * (0.75 + 0.45 * Math.min(1.4, rpm / 3000));

export function groundLevel(surfaces, ground, speed) {
  let share = 0;
  for (let i = 0; i < 4; i++) share += (SURFACE_LEVEL[surfaces[i]] ?? SURFACE_LEVEL.asphalt)[ground] || 0;
  return (share / 4) * 0.13 * clamp(speed / 14, 0, 2.2) ** 1.3 * clamp(speed / 1.5, 0, 1);
}

export function ownCar(ctx, out, sounds, shot) {
  const cabin = ctx.createBiquadFilter();
  cabin.type = 'lowpass';
  cabin.frequency.value = 900;
  cabin.Q.value = 0.5;
  const loud = gainNode(ctx, out);
  cabin.connect(loud);
  const engine = enginePlayer(ctx, cabin);
  engine.load(sounds.bank('own'));
  const setLoud = knob(ctx, loud.gain, 0.05, 0.003);
  const setCabin = knob(ctx, cabin.frequency, 0.08, 15);
  const surfaces = ['asphalt', 'asphalt', 'asphalt', 'asphalt'];
  const heardAt = [-1, -1, -1, -1];
  const struckAt = [-1, -1, -1, -1];
  const grounds = new Map();
  let ignition = Infinity;
  let was = null;
  let wipeT = -1;
  let wipes = 0;

  function ground(name) {
    let g = grounds.get(name);
    if (!g && sounds.texture(name)) {
      const gain = gainNode(ctx, out);
      const source = loopSource(ctx, sounds.texture(name), gain);
      source.start();
      g = { level: knob(ctx, gain.gain, 0.05, 0.002), rate: knob(ctx, source.playbackRate, 0.05, 0.01), quiet: true };
      grounds.set(name, g);
    }
    return g;
  }

  function roll(name, level, rate) {
    if (!level && !grounds.has(name)) return;
    const g = ground(name);
    if (!g) return;
    g.level(level);
    if (level) g.rate(rate);
  }

  function engineSound(P, run) {
    const t = ctx.currentTime;
    const load = engineLoad(P);
    if (ignition < Infinity && (P.v > 0.3 || P.throttle > 0.05)) ignition = Math.min(ignition, t - STARTER_SECONDS);
    const running = t - ignition - STARTER_SECONDS;
    const flare = running > 0 && running < 2 ? FLARE.speed * Math.exp(-running / FLARE.decay) : 0;
    const starting = running < 0 && ignition < Infinity;
    const sway = P.rpm > 600 && P.rpm < 1000 ? 9 * Math.sin(t * 1.3) + 6 * Math.sin(t * 3.1) : 0;
    const rpm = (P.rpm || 0) + flare + sway;
    engine.set(rpm, load);
    setCabin(620 + load * 900 + rpm * 0.12);
    setLoud(run && !starting ? engineLevel(rpm, load) : 0);
  }

  function strike(P, i, kind, hit) {
    const t = ctx.currentTime;
    if (t - struckAt[i] < STRIKE_PAUSE) return;
    struckAt[i] = t;
    const name = STRIKE[kind] ? kind : 'kerb';
    const [side, share] = WHEELS[i];
    shot(name, STRIKE[name] * share * (0.12 + 0.88 * hit), side, 1.06 - 0.12 * hit + 0.02 * i);
  }

  function tyres(P, run, offroad) {
    for (let i = 0; i < 4; i++) {
      const tyre = P.tyres?.[i];
      surfaces[i] = tyre ? tyre.surface : offroad ? 'grass' : P.kerbLoad > 0 ? 'pavement' : 'asphalt';
      if (!tyre) continue;
      if (run && tyre.time >= 0 && tyre.time > heardAt[i] && tyre.hit > 0.02) strike(P, i, tyre.on, tyre.hit);
      heardAt[i] = tyre.time;
    }
    const pace = clamp(P.v / REFERENCE_SPEED, 0.12, 2.6);
    for (const name of GROUNDS) {
      const level = run ? groundLevel(surfaces, name, P.v) : 0;
      roll(name, level, name === 'asphalt' ? 0.8 + 0.12 * pace : name === 'grass' ? 0.6 + 0.4 * pace : pace);
    }
  }

  function brakes(P, run) {
    const rub = run ? clamp(P.brakeDec / 8, 0, 1) * clamp(P.v / 1.5, 0, 1) * clamp(1.25 - P.v / 14, 0, 1) : 0;
    roll('brake', 0.09 * rub, clamp(P.v / REFERENCE_SPEED, 0.35, 1.6));
    const slip = run && P.v > 2 ? clamp(((P.tireLoad || 0) - 0.9) / 0.35, 0, 1) : 0;
    roll('skid', 0.16 * slip, 0.9 + 0.15 * slip);
  }

  function controls(P, dt) {
    if (P.hand !== was.hand) shot(P.hand ? 'pull' : 'release', 0.16);
    if (P.manual ? P.mg !== was.mg : P.gear !== was.gear) shot('lever', 0.13, -0.05, 0.96 + 0.08 * ((P.mg || 0) & 1));
    if (P.grind > 0 && !(was.grind > 0)) shot('grind', 0.14);
    if (!P.tyres && P.kerbLoad > 0 && !(was.kerbLoad > 0)) strike(P, 0, 'kerb', 0.5);
    if (P.stalled && !was.stalled) shot('stall', 0.55);
    if (P.restartT > 0 && !(was.restartT > 0)) shot('starter', 0.14);
    if (!P.stalled && was.stalled) ignition = ctx.currentTime - STARTER_SECONDS;
    if (!P.wiper && wipes % 2 === 0) wipeT = -1;
    else {
      const next = wipeT < 0 ? 0 : wipeT + dt;
      if (wipeT < 0 || next >= WIPE_SECONDS) {
        shot('wipe', 0.055, 0, wipes % 2 ? 0.93 : 1);
        wipes++;
      }
      wipeT = next % WIPE_SECONDS;
    }
  }

  const note = (P) => {
    was ??= {};
    was.hand = P.hand;
    was.gear = P.gear;
    was.mg = P.mg;
    was.grind = P.grind;
    was.kerbLoad = P.kerbLoad;
    was.stalled = P.stalled;
    was.restartT = P.restartT;
  };

  return {
    begin(P, firstTime) {
      was = null;
      wipeT = -1;
      wipes = 0;
      heardAt.fill(Infinity);
      ignition = Infinity;
      if (!P.hand || P.v > 0.3 || P.stalled) return;
      if (firstTime) shot('door', 0.4, -0.25);
      ignition = ctx.currentTime + (firstTime ? 0.45 : 0.05);
      shot('starter', 0.14, 0, 1, ignition);
    },
    update(P, run, offroad, dt) {
      if (run && was) controls(P, dt);
      if (run) note(P);
      engineSound(P, run);
      tyres(P, run, offroad);
      brakes(P, run);
    },
  };
}
