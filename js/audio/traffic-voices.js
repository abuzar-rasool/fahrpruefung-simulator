import { clamp } from '../core/util.js';
import { enginePlayer } from './engine-player.js';
import { doppler, gainNode, knob, loopSource, stereoSide } from './hearing.js';

const LEVEL = 0.42;
const NEAR = 3;
const FAINTEST = 0.012;
const LOYALTY = 1.35;
const CHOOSE_EVERY = 0.1;
const TURNS = 2;
const FADE = 0.09;
const TAKEOVER = 0.35;
const TYRE_SPEED = 50 / 3.6;
const WARNING_TOP = 32;

const CAR_GEARS = [8, 14, 21, 29, 38, 46];
const HEAVY_GEARS = [6, 10, 16, 25, 38, 55, 72];
export const KINDS = {
  petrol: {
    engine: 0.75,
    tyre: 0.62,
    idle: 800,
    gears: CAR_GEARS,
    up: 1900,
    down: 1150,
    rev: 1700,
    pull: 2.2,
    range: 80,
  },
  diesel: {
    engine: 0.95,
    tyre: 0.62,
    idle: 800,
    gears: CAR_GEARS,
    up: 1650,
    down: 1050,
    rev: 1000,
    pull: 2.2,
    range: 85,
  },
  electric: { engine: 0.6, tyre: 0.62, idle: 800, pull: 2.6, range: 80, warns: true },
  van: { engine: 1, tyre: 0.7, idle: 780, gears: CAR_GEARS, up: 1700, down: 1050, rev: 1000, pull: 1.9, range: 95 },
  truck: {
    engine: 1.35,
    tyre: 1.4,
    idle: 560,
    gears: HEAVY_GEARS,
    up: 1150,
    down: 850,
    rev: 450,
    pull: 1,
    range: 150,
    air: true,
  },
  bus: {
    engine: 1.1,
    tyre: 1.1,
    idle: 600,
    gears: [11, 18, 28, 42, 60],
    up: 1250,
    down: 850,
    rev: 500,
    pull: 1.1,
    range: 130,
    air: true,
  },
  motorcycle: {
    engine: 0.85,
    tyre: 0.25,
    idle: 1300,
    gears: [8, 12, 16, 20, 25],
    up: 3300,
    down: 2100,
    rev: 2400,
    pull: 3.5,
    range: 120,
  },
};
const VANS = ['van', 'vanp', 'dvan', 'rtw'];

export function vehicleSeed(id) {
  let h = Math.imul((id || 0) + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export function kindOf(v) {
  if (KINDS[v.type]) return v.type;
  if (v.type !== 'car') return null;
  if (v.van || (v.siren && !v.police) || VANS.includes(v._k)) return 'van';
  const share = vehicleSeed(v.id);
  return share < 0.55 ? 'petrol' : share < 0.85 ? 'diesel' : 'electric';
}

export const loadFrom = (kind, speed, acc) =>
  acc < -0.4 ? 0 : clamp((acc + 0.12 + 0.0006 * speed * speed) / KINDS[kind].pull, 0, 1);

export function gearFor(kind, gear, speed, load) {
  const { gears, up, down, rev } = KINDS[kind];
  const at = (g) => (speed * 3600) / gears[g];
  while (gear < gears.length - 1 && at(gear) > up + rev * load) gear++;
  while (gear > 0 && at(gear) < down + 0.4 * rev * load) gear--;
  return gear;
}

export function engineSpeed(kind, gear, speed, load) {
  const { gears, idle, rev, warns } = KINDS[kind];
  if (warns) return 800 + 36 * speed;
  return Math.max(idle + 0.7 * rev * load, (speed * 3600) / gears[gear]);
}

const engineLoudness = (kind, speed, load) =>
  KINDS[kind].warns
    ? KINDS[kind].engine * clamp(speed / 1.2, 0, 1) * clamp((WARNING_TOP - speed * 3.6) / 12, 0, 1)
    : KINDS[kind].engine * (0.18 + 0.82 * load);
const tyreLoudness = (kind, speed, wet) => KINDS[kind].tyre * (wet ? 1.7 : 1) * (speed / TYRE_SPEED) ** 1.6;

const SPOT = { x: 0, z: 0, d: 0 };
export function nearestSpot(v, listener) {
  const c = Math.cos(v.h);
  const s = Math.sin(v.h);
  const half = (v.len || 4) / 2 - 1;
  const along = clamp((listener.x - v.x) * c + (listener.z - v.z) * s, -half, half);
  SPOT.x = v.x + c * along;
  SPOT.z = v.z + s * along;
  SPOT.d = Math.hypot(SPOT.x - listener.x, SPOT.z - listener.z);
  return SPOT;
}

export const distanceLevel = (kind, d) => {
  const fade = 1 - d / KINDS[kind].range;
  return fade > 0 ? (NEAR / Math.max(d, NEAR)) * Math.min(1, fade * 1.6) : 0;
};

export function vehicleLoudness(kind, v, listener, wet) {
  const speed = v.v || 0;
  const near = distanceLevel(kind, nearestSpot(v, listener).d);
  if (!near) return 0;
  return near * (engineLoudness(kind, speed, loadFrom(kind, speed, v.acc || 0)) + tyreLoudness(kind, speed, wet));
}

export function voicesFor(cores) {
  return cores && cores <= 4 ? 3 : 6;
}

export function trafficVoices(ctx, out, sounds, shot, count) {
  const voices = Array.from({ length: count }, (_, k) => makeVoice(k));
  const chosen = new Array(count).fill(null);
  const chosenLevel = new Float32Array(count);
  let sinceChoice = Infinity;
  let turn = 0;

  function makeVoice(k) {
    const pan = ctx.createStereoPanner();
    pan.connect(out);
    const level = gainNode(ctx, pan);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1500;
    tone.Q.value = 0.5;
    tone.connect(level);
    const engineGain = gainNode(ctx, tone);
    const tyreGain = gainNode(ctx, tone);
    return {
      car: null,
      kind: null,
      freeAt: 0,
      gear: 0,
      speed: 0,
      load: 0,
      size: 1,
      moved: false,
      dt: 0,
      k,
      tyre: null,
      tyreGain,
      engine: enginePlayer(ctx, engineGain),
      setLevel: knob(ctx, level.gain, FADE, 0.004),
      setPan: knob(ctx, pan.pan, 0.05, 0.015),
      setTone: knob(ctx, tone.frequency, 0.08, 25),
      setEngine: knob(ctx, engineGain.gain, 0.08, 0.01),
      setTyre: knob(ctx, tyreGain.gain, 0.08, 0.01),
      setTyreRate: null,
    };
  }

  function release(voice) {
    if (!voice.car) return;
    voice.car = null;
    voice.freeAt = ctx.currentTime + TAKEOVER;
    voice.setLevel(0);
  }

  function take(voice, car, kind) {
    const bank = sounds.bank(kind);
    const rolling = sounds.texture('passing');
    if (!bank || !rolling) return;
    if (!voice.tyre) {
      voice.tyre = loopSource(ctx, rolling, voice.tyreGain);
      voice.setTyreRate = knob(ctx, voice.tyre.playbackRate, 0.05, 0.004);
      voice.tyre.start(0, voice.k * 0.47);
    }
    voice.engine.load(bank);
    const speed = car.v || 0;
    Object.assign(voice, { car, kind, speed, moved: speed > 2, dt: 0, load: loadFrom(kind, speed, car.acc || 0) });
    voice.gear = KINDS[kind].gears ? gearFor(kind, 2, speed, voice.load) : 0;
    voice.size = 0.93 + 0.16 * vehicleSeed((car.id || 0) + 77);
  }

  function consider(car, P, wet) {
    if (!car || car.dead) return;
    const kind = kindOf(car);
    if (!kind) return;
    let loud = vehicleLoudness(kind, car, P, wet);
    if (loud < FAINTEST) return;
    for (let i = 0; i < count; i++) if (voices[i].car === car) loud *= LOYALTY;
    for (let i = 0; i < count; i++) {
      if (loud <= chosenLevel[i]) continue;
      for (let j = count - 1; j > i; j--) {
        chosen[j] = chosen[j - 1];
        chosenLevel[j] = chosenLevel[j - 1];
      }
      chosen[i] = car;
      chosenLevel[i] = loud;
      return;
    }
  }

  function choose(P, traffic, wet) {
    chosen.fill(null);
    chosenLevel.fill(0);
    for (const car of traffic.veh) consider(car, P, wet);
    for (const car of traffic.ab) consider(car, P, wet);
    if (traffic.bus?.st !== 'away') consider(traffic.bus, P, wet);
    for (const voice of voices) if (voice.car && !chosen.includes(voice.car)) release(voice);
    for (const car of chosen) {
      if (!car) return;
      let free = null;
      let held = false;
      for (const voice of voices) {
        if (voice.car === car) held = true;
        else if (!voice.car && !free && ctx.currentTime >= voice.freeAt) free = voice;
      }
      if (!held && free) take(free, car, kindOf(car));
    }
  }

  function follow(voice, P, wet) {
    const { car, kind, dt } = voice;
    const speed = car.v || 0;
    const model = KINDS[kind];
    const acc = clamp((speed - voice.speed) / Math.max(dt, 0.005), -8, 5);
    voice.speed = speed;
    voice.load += (loadFrom(kind, speed, acc) - voice.load) * Math.min(1, dt / 0.25);
    voice.dt = 0;
    if (model.gears) voice.gear = gearFor(kind, voice.gear, speed, voice.load);
    const spot = nearestSpot(car, P);
    const shift = doppler(
      spot.x - P.x,
      spot.z - P.z,
      Math.cos(P.h) * (P.sv || 0),
      Math.sin(P.h) * (P.sv || 0),
      Math.cos(car.h) * speed,
      Math.sin(car.h) * speed,
    );
    const near = distanceLevel(kind, spot.d);
    const side = stereoSide(spot.x, spot.z, P);
    voice.engine.set(engineSpeed(kind, voice.gear, speed, voice.load) * shift * voice.size, voice.load);
    voice.setTyreRate(shift * (0.75 + 0.25 * Math.min(2, speed / TYRE_SPEED)) * (wet ? 1.25 : 1));
    voice.setEngine(engineLoudness(kind, speed, voice.load));
    voice.setTyre(tyreLoudness(kind, speed, wet));
    voice.setTone(700 + 1900 * Math.sqrt(near));
    voice.setPan(side);
    voice.setLevel(LEVEL * near);
    if (speed > 2) voice.moved = true;
    else if (speed < 0.2 && voice.moved) {
      voice.moved = false;
      if (model.air) shot('air', 0.16 * near, side);
    }
  }

  return {
    voices,
    update(P, traffic, run, wet, dt) {
      if (!run) {
        for (const voice of voices) release(voice);
        sinceChoice = Infinity;
        return;
      }
      sinceChoice += dt;
      if (sinceChoice >= CHOOSE_EVERY) {
        sinceChoice = 0;
        choose(P, traffic, wet);
      }
      turn = (turn + 1) % TURNS;
      for (const voice of voices) {
        voice.dt += dt;
        if (voice.car && voice.k % TURNS === turn) follow(voice, P, wet);
      }
    },
  };
}
