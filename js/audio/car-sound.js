import { RATE } from './waves.js';
import { gainNode } from './hearing.js';
import { ownCar } from './own-car.js';
import { trafficVoices, voicesFor } from './traffic-voices.js';

const IMPACTS = ['car', 'metal', 'wall', 'glass'];
const IMPACT_LEVEL = 0.95;

function soundStore(ctx) {
  const worker = new Worker(new URL('./sound-worker.js', import.meta.url), { type: 'module' });
  const banks = new Map();
  const clips = new Map();
  const waiting = new Map();

  function buffer(channels) {
    const made = ctx.createBuffer(channels.length, channels[0].length, RATE);
    channels.forEach((samples, k) => made.copyToChannel(samples, k));
    return made;
  }

  worker.onmessage = ({ data: { part, clips: made } }) => {
    if (part === 'effects' || part === 'textures')
      for (const { name, channels } of made) clips.set(name, buffer(channels));
    else {
      banks.set(part, { loops: made.map(({ speed, channels }) => ({ speed, buffer: buffer(channels) })) });
    }
    waiting.get(part)?.resolve();
  };
  worker.onerror = (event) => {
    event.preventDefault?.();
    worker.terminate();
    for (const { reject } of waiting.values()) reject(new Error('sound worker failed'));
  };

  function ask(part) {
    if (waiting.has(part)) return waiting.get(part).promise;
    const wait = {};
    wait.promise = new Promise((resolve, reject) => Object.assign(wait, { resolve, reject }));
    wait.promise.catch(() => {});
    waiting.set(part, wait);
    worker.postMessage(part);
    return wait.promise;
  }

  return {
    ask,
    texture: (name) => clips.get(name),
    bank(kind) {
      const bank = banks.get(kind);
      if (!bank) ask(kind);
      return bank;
    },
  };
}

export function shooter(ctx, out, sounds) {
  return (name, level, side = 0, rate = 1, when = 0) => {
    const clip = sounds.texture(name);
    if (!clip || !(level > 0)) return;
    const pan = ctx.createStereoPanner();
    pan.pan.value = side;
    pan.connect(out);
    const gain = gainNode(ctx, pan, level);
    const source = ctx.createBufferSource();
    source.buffer = clip;
    source.playbackRate.value = rate;
    source.connect(gain);
    source.onended = () => pan.disconnect();
    source.start(when);
  };
}

export async function carSound(ctx, out, cores = navigator.hardwareConcurrency) {
  const sounds = soundStore(ctx);
  await Promise.all([sounds.ask('own'), sounds.ask('effects')]);
  sounds.ask('textures');
  const shot = shooter(ctx, out, sounds);
  const own = ownCar(ctx, out, sounds, shot);
  const others = trafficVoices(ctx, out, sounds, shot, voicesFor(cores));
  let drives = 0;
  return {
    others,
    ready: (...parts) => Promise.all(parts.map(sounds.ask)),
    begin: (P) => own.begin(P, !drives++),
    own: own.update,
    play: shot,
    impact(strength, material, side = 0) {
      const hit = Math.min(1, Math.max(0, strength));
      const name = IMPACTS.includes(material) ? material : 'car';
      shot(name, IMPACT_LEVEL * hit ** 0.7, side, 1.12 - 0.2 * hit);
      if (name === 'glass') shot('metal', 0.3 * hit, side, 1.1);
    },
  };
}
