import { SIM } from '../core/state.js';

export const UI_SFX_KINDS = [
  'hover',
  'select',
  'back',
  'toggle',
  'whoosh',
  'confirm',
  'error',
  'reveal',
  'pass',
  'fail',
];

const SELECTOR = 'button, .btn, [role=button], select, input[type=checkbox], input[type=range], summary, a.btn';
const CLICK_KINDS = ['back', 'confirm', 'toggle', 'select'];
const HOVER_GAP_MS = 40;
const FLOOR = 0.0001;
const MUSIC_LEVEL = 0.0065;
const UI_VOLUME = 0.8;
const MUSIC_FADE_IN = 2;
const MUSIC_FADE_OUT = 0.25;
const CHORD_SECONDS = 12;
const LEVEL_POLL_MS = 400;
const CHORDS = [
  [146.83, 220.0, 329.63],
  [130.81, 196.0, 293.66],
  [110.0, 164.81, 246.94],
  [98.0, 146.83, 220.0],
];
const SAMPLE_PACK = 'audio/ui.bin';
const PACK_MAGIC = 0x49554c47;
const SAMPLE_GAIN = {
  hover: 0.0175,
  toggle: 0.0375,
  select: 0.378,
  back: 0.138,
  error: 0.084,
  whoosh: 0.064,
  confirm: 0.369,
  reveal: 0.0557,
  pass: 0.137,
  fail: 0.0536,
};
const SAMPLE_PITCH_JITTER = { hover: 0.03, select: 0.015, toggle: 0.015, back: 0.015 };
const BED = { file: 'menu-bed', level: 0.0114, loopStart: 0.5, loopEnd: 45.5 };
const BED_SWAP_FADE = 2.5;

let context = null;
const samples = new Map();
let loading = null;
let unlocked = false;
let bus = null;
let noiseBuffer = null;
let music = null;
let musicWanted = false;
let lastHoverAt = -1e9;
const boundRoots = new WeakSet();

const soundOn = () => !!SIM.opt.sound;
const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());
const jitter = (amount) => 1 + (Math.random() * 2 - 1) * amount;

export const MUTED = typeof location !== 'undefined' && /[?&]mute\b/.test(location.search);

export function uiAudioContext() {
  if (context && context.state !== 'closed') return context;
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  context = new AC();
  if (MUTED && context.setSinkId) context.setSinkId({ type: 'none' }).catch(() => {});
  bus = null;
  noiseBuffer = null;
  return context;
}

function uiBus() {
  if (bus && bus.ctx === context) return bus;
  const ctx = context;
  const gain = ctx.createGain();
  gain.gain.value = UI_VOLUME;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -16;
  limiter.knee.value = 10;
  limiter.ratio.value = 4;
  limiter.attack.value = 0.004;
  limiter.release.value = 0.2;
  gain.connect(limiter);
  limiter.connect(ctx.destination);
  bus = { ctx, gain, limiter };
  return bus;
}

function noise() {
  if (noiseBuffer) return noiseBuffer;
  const ctx = context;
  const length = Math.floor(ctx.sampleRate * 1.5);
  noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  let pink = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    pink = pink * 0.86 + white * 0.14;
    data[i] = white * 0.55 + pink * 1.6;
  }
  return noiseBuffer;
}

function decode(ctx, bytes) {
  return new Promise((resolve, reject) => {
    const pending = ctx.decodeAudioData(bytes, resolve, reject);
    if (pending && typeof pending.then === 'function') pending.then(resolve, reject);
  });
}

function unpackAudio(raw) {
  if (!(raw instanceof ArrayBuffer) || raw.byteLength < 8) return null;
  const view = new DataView(raw);
  if (view.getUint32(0, true) !== PACK_MAGIC) return null;
  const headLen = view.getUint32(4, true);
  if (8 + headLen > raw.byteLength) return null;
  const text = new TextDecoder().decode(new Uint8Array(raw, 8, headLen));
  const entries = JSON.parse(text);
  const base = 8 + headLen;
  return entries.map(([name, off, len]) => [name, raw.slice(base + off, base + off + len)]);
}

async function decodeClip(ctx, name, bytes) {
  try {
    const buffer = await decode(ctx, bytes);
    if (buffer) samples.set(name, buffer);
  } catch (err) {}
}

function loadSamples(ctx) {
  if (loading) return;
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  if (typeof ctx.decodeAudioData !== 'function') return;
  loading = window
    .fetch(SAMPLE_PACK)
    .then((response) => (response.ok ? response.arrayBuffer() : null))
    .then((raw) => {
      const clips = unpackAudio(raw);
      if (!clips) return;
      const sfx = clips.filter(([name]) => name in SAMPLE_GAIN);
      const bed = clips.find(([name]) => name === BED.file);
      return Promise.all(sfx.map(([name, bytes]) => decodeClip(ctx, name, bytes)))
        .then(() => (bed ? decodeClip(ctx, bed[0], bed[1]) : null))
        .then(bedLoaded);
    })
    .catch(() => {});
}

export function uiAudioUnlock() {
  try {
    const ctx = uiAudioContext();
    if (!ctx) return null;
    unlocked = true;
    uiBus();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (musicWanted && !music) startMusic();
    loadSamples(ctx);
    return ctx;
  } catch (err) {
    return null;
  }
}

function ready() {
  return unlocked && context && context.state !== 'closed' && soundOn();
}

function output(pan, at, moving = false) {
  const ctx = context;
  const target = uiBus().gain;
  if ((!pan && !moving) || !ctx.createStereoPanner) return { node: target, release: () => {} };
  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(pan, at);
  panner.connect(target);
  return { node: panner, panner, release: () => panner.disconnect() };
}

function shape(param, at, attack, peak, decay) {
  param.setValueAtTime(FLOOR, at);
  param.linearRampToValueAtTime(peak, at + attack);
  param.exponentialRampToValueAtTime(FLOOR, at + attack + decay);
}

function tone({ type = 'sine', freq, to = 0, at = 0, attack = 0.003, peak, decay, pan = 0, glide = 0 }) {
  const ctx = context;
  const start = ctx.currentTime + at;
  const end = start + attack + decay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const out = output(pan, start);
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + (glide || attack + decay));
  shape(gain.gain, start, attack, peak, decay);
  osc.connect(gain);
  gain.connect(out.node);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
    out.release();
  };
  osc.start(start);
  osc.stop(end + 0.03);
}

function hiss({
  type = 'bandpass',
  freq,
  to = 0,
  q = 0.8,
  at = 0,
  attack = 0.002,
  peak,
  decay,
  pan = 0,
  panTo = null,
  sweep = 0,
}) {
  const ctx = context;
  const start = ctx.currentTime + at;
  const end = start + attack + decay;
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  const out = output(pan, start, panTo !== null);
  src.buffer = noise();
  src.loop = true;
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(freq, start);
  if (to) filter.frequency.exponentialRampToValueAtTime(to, start + (sweep || attack + decay));
  if (out.panner && panTo !== null) out.panner.pan.linearRampToValueAtTime(panTo, end);
  shape(gain.gain, start, attack, peak, decay);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(out.node);
  src.onended = () => {
    src.disconnect();
    filter.disconnect();
    gain.disconnect();
    out.release();
  };
  src.start(start, Math.random() * 0.5);
  src.stop(end + 0.03);
}

function hover() {
  const j = jitter(0.04);
  const pan = (Math.random() * 2 - 1) * 0.12;
  hiss({ type: 'bandpass', freq: 3400 * j, q: 1.4, attack: 0.001, peak: 0.03, decay: 0.026, pan });
  tone({ type: 'sine', freq: 1760 * j, to: 1580 * j, attack: 0.002, peak: 0.008, decay: 0.034, pan });
}

function select() {
  hiss({ type: 'bandpass', freq: 2600, q: 1.1, attack: 0.001, peak: 0.05, decay: 0.018 });
  tone({ type: 'sine', freq: 150, to: 62, attack: 0.004, peak: 0.12, decay: 0.11 });
  tone({ type: 'triangle', freq: 660 * jitter(0.01), to: 640, attack: 0.002, peak: 0.022, decay: 0.08 });
  hiss({ type: 'highpass', freq: 6200, q: 0.5, at: 0.004, attack: 0.006, peak: 0.008, decay: 0.11 });
}

function back() {
  hiss({ type: 'bandpass', freq: 1900, q: 1.2, attack: 0.001, peak: 0.04, decay: 0.016 });
  tone({ type: 'sine', freq: 560, to: 330, attack: 0.003, peak: 0.04, decay: 0.09 });
  tone({ type: 'triangle', freq: 260, to: 170, attack: 0.004, peak: 0.03, decay: 0.08 });
}

function toggle() {
  hiss({ type: 'bandpass', freq: 3000, q: 1.3, attack: 0.001, peak: 0.022, decay: 0.012 });
  tone({ type: 'sine', freq: 880, attack: 0.002, peak: 0.026, decay: 0.032, pan: -0.08 });
  tone({ type: 'sine', freq: 1318.5, at: 0.026, attack: 0.002, peak: 0.022, decay: 0.032, pan: 0.08 });
}

function whoosh() {
  const side = Math.random() < 0.5 ? -1 : 1;
  hiss({
    type: 'bandpass',
    freq: 260,
    to: 3200,
    q: 1.6,
    attack: 0.22,
    peak: 0.06,
    decay: 0.23,
    pan: -0.45 * side,
    panTo: 0.45 * side,
    sweep: 0.42,
  });
  hiss({ type: 'highpass', freq: 3800, to: 7600, q: 0.4, at: 0.12, attack: 0.16, peak: 0.01, decay: 0.17 });
  tone({ type: 'sine', freq: 92, to: 58, attack: 0.12, peak: 0.025, decay: 0.3 });
}

function confirm() {
  tone({ type: 'sine', freq: 116, to: 52, attack: 0.005, peak: 0.16, decay: 0.55, glide: 0.4 });
  tone({ type: 'triangle', freq: 232, to: 220, attack: 0.006, peak: 0.035, decay: 0.38 });
  hiss({ type: 'lowpass', freq: 520, q: 0.7, attack: 0.002, peak: 0.07, decay: 0.12 });
  hiss({ type: 'bandpass', freq: 2400, q: 1, attack: 0.001, peak: 0.03, decay: 0.02 });
  shimmer();
}

function shimmer() {
  [880, 1108.73, 1318.51, 1760].forEach((freq, i) => {
    const pan = (i % 2 ? 1 : -1) * (0.15 + i * 0.08);
    const at = 0.07 + i * 0.065;
    tone({ type: 'sine', freq, at, attack: 0.025, peak: 0.016, decay: 0.55 - i * 0.05, pan });
    tone({ type: 'sine', freq: freq * 1.004, at, attack: 0.03, peak: 0.008, decay: 0.5 - i * 0.05, pan: -pan });
  });
  hiss({ type: 'highpass', freq: 2200, to: 8800, q: 0.5, at: 0.05, attack: 0.45, peak: 0.014, decay: 0.38 });
}

function error() {
  for (const at of [0, 0.1]) {
    tone({ type: 'sine', freq: 196, to: 180, at, attack: 0.004, peak: 0.065, decay: 0.08 });
    tone({ type: 'triangle', freq: 98, at, attack: 0.004, peak: 0.04, decay: 0.09 });
    hiss({ type: 'lowpass', freq: 700, q: 0.7, at, attack: 0.001, peak: 0.03, decay: 0.03 });
  }
}

function reveal() {
  const ctx = context;
  const start = ctx.currentTime;
  const end = start + 1.25;
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  const out = output(0, start);
  filter.type = 'lowpass';
  filter.Q.value = 0.9;
  filter.frequency.setValueAtTime(380, start);
  filter.frequency.exponentialRampToValueAtTime(3400, start + 0.9);
  gain.gain.setValueAtTime(FLOOR, start);
  gain.gain.linearRampToValueAtTime(1, start + 0.5);
  gain.gain.exponentialRampToValueAtTime(FLOOR, end);
  filter.connect(gain);
  gain.connect(out.node);
  const voices = [293.66, 369.99, 440, 659.25];
  const oscillators = [];
  voices.forEach((freq, i) => {
    for (const cents of [-7, 7]) {
      const osc = ctx.createOscillator();
      const level = ctx.createGain();
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      osc.type = i % 2 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq * 0.995, start);
      osc.frequency.linearRampToValueAtTime(freq, start + 0.6);
      osc.detune.value = cents;
      level.gain.value = 0.011;
      osc.connect(level);
      if (pan) {
        pan.pan.value = (cents > 0 ? 1 : -1) * (0.2 + i * 0.08);
        level.connect(pan);
        pan.connect(filter);
      } else level.connect(filter);
      oscillators.push({ osc, level, pan });
    }
  });
  const last = oscillators[oscillators.length - 1].osc;
  last.onended = () => {
    for (const v of oscillators) {
      v.osc.disconnect();
      v.level.disconnect();
      if (v.pan) v.pan.disconnect();
    }
    filter.disconnect();
    gain.disconnect();
    out.release();
  };
  for (const v of oscillators) {
    v.osc.start(start);
    v.osc.stop(end + 0.05);
  }
  hiss({ type: 'highpass', freq: 1800, to: 7200, q: 0.5, attack: 0.6, peak: 0.012, decay: 0.6, sweep: 1.1 });
  tone({ type: 'sine', freq: 146.83, attack: 0.3, peak: 0.03, decay: 0.85 });
}

function pass() {
  tone({ type: 'sine', freq: 130.81, to: 65.4, attack: 0.006, peak: 0.08, decay: 0.6, glide: 0.45 });
  hiss({ type: 'lowpass', freq: 600, q: 0.7, attack: 0.002, peak: 0.04, decay: 0.1 });
  [261.63, 329.63, 392.0, 523.25].forEach((freq, i) => {
    const at = 0.05 + i * 0.07;
    const pan = (i % 2 ? 1 : -1) * (0.12 + i * 0.06);
    tone({ type: 'sine', freq, at, attack: 0.03, peak: 0.02, decay: 1.05 - i * 0.08, pan });
    tone({ type: 'triangle', freq: freq * 1.003, at, attack: 0.04, peak: 0.007, decay: 0.9 - i * 0.08, pan: -pan });
  });
  hiss({ type: 'highpass', freq: 3000, to: 8000, q: 0.5, at: 0.2, attack: 0.4, peak: 0.008, decay: 0.7, sweep: 1 });
}

function fail() {
  tone({ type: 'sine', freq: 110, attack: 0.12, peak: 0.03, decay: 1.15 });
  [329.63, 261.63, 220.0].forEach((freq, i) => {
    const at = i * 0.16;
    const pan = [-0.15, 0.15, 0][i];
    tone({ type: 'triangle', freq, to: freq * 0.994, at, attack: 0.025, peak: 0.022, decay: 0.95 - i * 0.1, pan });
    tone({ type: 'sine', freq: freq / 2, at, attack: 0.04, peak: 0.01, decay: 0.8 - i * 0.1 });
  });
  hiss({ type: 'lowpass', freq: 900, q: 0.6, attack: 0.08, peak: 0.006, decay: 0.6 });
}

const PLAYERS = { hover, select, back, toggle, whoosh, confirm, error, reveal, pass, fail };
const LAYERS = { confirm: shimmer };

function playSample(kind) {
  const buffer = samples.get(kind);
  if (!buffer) return false;
  const ctx = context;
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  src.buffer = buffer;
  if (SAMPLE_PITCH_JITTER[kind]) src.playbackRate.value = jitter(SAMPLE_PITCH_JITTER[kind]);
  gain.gain.value = SAMPLE_GAIN[kind];
  src.connect(gain);
  gain.connect(uiBus().gain);
  src.onended = () => {
    src.disconnect();
    gain.disconnect();
  };
  src.start(ctx.currentTime);
  return true;
}

export function uiSfx(kind) {
  try {
    const play = PLAYERS[kind];
    if (!play || !ready()) return;
    let sampled = false;
    try {
      sampled = playSample(kind);
    } catch (err) {}
    if (!sampled) return play();
    if (LAYERS[kind]) LAYERS[kind]();
  } catch (err) {}
}

const musicLevel = () => (soundOn() ? 1 : 0);

function musicVoice(ctx, freq, index, into) {
  const pair = [
    ['sine', -4],
    ['triangle', 4],
  ].map(([type, cents]) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = cents;
    return osc;
  });
  const level = ctx.createGain();
  level.gain.value = index ? 0.2 : 0.28;
  const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  for (const osc of pair) osc.connect(level);
  if (pan) {
    pan.pan.value = [-0.25, 0.3, -0.05][index];
    level.connect(pan);
    pan.connect(into);
  } else level.connect(into);
  return { pair, level, pan };
}

function nextChord(state) {
  const at = state.ctx.currentTime;
  state.chordIndex = (state.chordIndex + 1) % CHORDS.length;
  const chord = CHORDS[state.chordIndex];
  state.voices.forEach((voice, i) => {
    for (const osc of voice.pair) osc.frequency.setTargetAtTime(chord[i], at, 1.6);
    voice.level.gain.setTargetAtTime((i ? 0.2 : 0.28) * (0.7 + Math.random() * 0.3), at, 2.5);
  });
  state.sub.frequency.setTargetAtTime(chord[0] / 2, at, 1.6);
}

function watch(state, tick) {
  state.timer = setInterval(() => {
    try {
      state.level.gain.setTargetAtTime(musicLevel(), state.ctx.currentTime, 0.2);
      if (tick) tick();
    } catch (err) {}
  }, LEVEL_POLL_MS);
  return state;
}

function startBed(buffer) {
  const ctx = context;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  const fade = ctx.createGain();
  const level = ctx.createGain();
  src.buffer = buffer;
  src.loop = true;
  src.loopStart = BED.loopStart;
  src.loopEnd = BED.loopEnd;
  fade.gain.setValueAtTime(FLOOR, t);
  fade.gain.exponentialRampToValueAtTime(BED.level, t + MUSIC_FADE_IN);
  level.gain.value = musicLevel();
  src.connect(fade);
  fade.connect(level);
  level.connect(uiBus().gain);
  src.start(t, BED.loopStart);
  return watch({ ctx, fade, level, sources: [src], nodes: [fade, level], bed: true, timer: null });
}

function bedLoaded() {
  try {
    const buffer = samples.get(BED.file);
    if (!buffer || !music || music.bed || !musicWanted) return;
    const synth = music;
    music = startBed(buffer);
    stopMusic(synth, BED_SWAP_FADE);
  } catch (err) {}
}

function startMusic() {
  const buffer = samples.get(BED.file);
  music = buffer ? startBed(buffer) : startSynth();
}

function startSynth() {
  const ctx = context;
  const t = ctx.currentTime;
  const fade = ctx.createGain();
  const level = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  const lfo = ctx.createOscillator();
  const lfoDepth = ctx.createGain();
  fade.gain.setValueAtTime(FLOOR, t);
  fade.gain.exponentialRampToValueAtTime(MUSIC_LEVEL, t + MUSIC_FADE_IN);
  level.gain.value = musicLevel();
  filter.type = 'lowpass';
  filter.frequency.value = 640;
  filter.Q.value = 0.5;
  lfo.frequency.value = 0.035;
  lfoDepth.gain.value = 180;
  lfo.connect(lfoDepth);
  lfoDepth.connect(filter.frequency);
  filter.connect(fade);
  fade.connect(level);
  level.connect(uiBus().gain);
  const voices = CHORDS[0].map((freq, i) => musicVoice(ctx, freq, i, filter));
  const sub = ctx.createOscillator();
  const subLevel = ctx.createGain();
  sub.type = 'sine';
  sub.frequency.value = CHORDS[0][0] / 2;
  subLevel.gain.value = 0.25;
  sub.connect(subLevel);
  subLevel.connect(fade);
  const sources = [lfo, sub, ...voices.flatMap((v) => v.pair)];
  for (const src of sources) src.start(t);
  const nodes = [fade, level, filter, lfoDepth, subLevel, ...voices.flatMap((v) => [v.level, v.pan].filter(Boolean))];
  const state = { ctx, fade, level, voices, sub, sources, nodes, bed: false, chordIndex: 0, ticks: 0, timer: null };
  const ticksPerChord = Math.round((CHORD_SECONDS * 1000) / LEVEL_POLL_MS);
  return watch(state, () => {
    state.ticks++;
    if (state.ticks % ticksPerChord === 0) nextChord(state);
  });
}

function stopMusic(state, seconds = MUSIC_FADE_OUT) {
  clearInterval(state.timer);
  const ctx = state.ctx;
  const t = ctx.currentTime;
  const current = Math.max(FLOOR, state.fade.gain.value);
  state.fade.gain.cancelScheduledValues(t);
  state.fade.gain.setValueAtTime(current, t);
  state.fade.gain.exponentialRampToValueAtTime(FLOOR, t + seconds);
  for (const src of state.sources) src.stop(t + seconds + 0.05);
  setTimeout(
    () => {
      try {
        for (const src of state.sources) src.disconnect();
        for (const node of state.nodes) node.disconnect();
      } catch (err) {}
    },
    (seconds + 0.2) * 1000,
  );
}

export function uiMusic(on) {
  musicWanted = !!on;
  try {
    if (!on) {
      if (!music) return;
      const state = music;
      music = null;
      stopMusic(state);
      return;
    }
    if (music || !unlocked || !context || context.state === 'closed') return;
    startMusic();
  } catch (err) {
    music = null;
  }
}

const isDisabled = (el) =>
  !!el.disabled || el.getAttribute?.('aria-disabled') === 'true' || !!el.closest?.('[data-nosfx], fieldset:disabled');

const isCheckbox = (el) => el.tagName === 'INPUT' && el.type === 'checkbox';
const isRange = (el) => el.tagName === 'INPUT' && el.type === 'range';
const isFocusVisible = (el) => {
  try {
    return el.matches(':focus-visible');
  } catch (err) {
    return false;
  }
};

function control(target) {
  const el = target?.closest?.(SELECTOR);
  return el && !isDisabled(el) ? el : null;
}

function focusTick() {
  const t = now();
  if (t - lastHoverAt < HOVER_GAP_MS) return;
  lastHoverAt = t;
  uiSfx('hover');
}

function clickKind(el) {
  const wanted = el.getAttribute?.('data-sfx');
  if (wanted === 'none') return null;
  return CLICK_KINDS.includes(wanted) ? wanted : 'select';
}

function toggled(el) {
  try {
    if (!el || !isCheckbox(el) || isDisabled(el) || el.getAttribute?.('data-sfx') === 'none') return;
    uiSfx('toggle');
  } catch (err) {}
}

export function bindUiSounds(root = typeof document === 'undefined' ? null : document) {
  if (!root?.addEventListener || boundRoots.has(root)) return;
  boundRoots.add(root);
  const unlock = () => uiAudioUnlock();
  root.addEventListener('pointerdown', unlock, true);
  root.addEventListener('keydown', unlock, true);
  root.addEventListener(
    'focusin',
    (e) => {
      try {
        const el = control(e.target);
        if (el && el === e.target && isFocusVisible(el)) focusTick();
      } catch (err) {}
    },
    true,
  );
  root.addEventListener('click', (e) => {
    try {
      const el = control(e.target);
      if (!el || isCheckbox(el) || isRange(el)) return;
      const kind = clickKind(el);
      if (kind) uiSfx(kind);
    } catch (err) {}
  });
  root.addEventListener('change', (e) => toggled(e.target));
}
