import { EFFECT_NAMES, TEXTURES, effect } from './effect-synth.js';
import { engineBank } from './engine-synth.js';

function made(part) {
  if (part === 'effects') return EFFECT_NAMES.map((name) => ({ name, channels: [effect(name)] }));
  if (part === 'textures') return Object.keys(TEXTURES).map((name) => ({ name, channels: TEXTURES[name]() }));
  return engineBank(part);
}

self.onmessage = ({ data: part }) => {
  const clips = made(part);
  self.postMessage(
    { part, clips },
    { transfer: clips.flatMap(({ channels }) => channels.map((samples) => samples.buffer)) },
  );
};
