import { clamp, hyp } from '../core/util.js';
import { MAP } from '../core/map.js';
import { cityAmbience, townSoundSites } from './city.js';
import { sirenAudible, sirenHorn, sirenLevel } from './siren.js';
import { SIM } from '../core/state.js';
import { TR, railClosed } from '../sim/traffic.js';
import { P } from '../sim/player.js';
import { VOICE } from '../data/voice.js';
import { MUTED, uiAudioContext } from './uisfx.js';
import { driveClips, loopClip } from './clips.js';

const SPEECH_DUCK = 0.5;
const HORN_LEVEL = 0.9;

export let audio = null;
let voiceEl = null;
let voiceRoute = null;
let spoken = null;
let voiceSeq = 0;
const voiceCache = {};

export function stereoSide(x, z, player = P) {
  const dx = x - player.x;
  const dz = z - player.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.5) return 0;
  const heading = player.h - (player.lookYaw || 0);
  return clamp((dz * Math.cos(heading) - dx * Math.sin(heading)) / d, -1, 1) * 0.85;
}

export function sirenMix(on, traffic, player = P) {
  const S = traffic.siren;
  if (!on || !sirenAudible(S, traffic)) return [0, 0];
  return [sirenLevel(hyp(S.x - player.x, S.z - player.z)), stereoSide(S.x, S.z, player)];
}

export function bedLevels(speed, { drive, wet, rain, day }) {
  if (!drive) return { road: 0, wet: 0, rain: 0, wind: 0, city: 0 };
  return {
    road: Math.min(0.1, speed * 0.0034),
    wet: wet ? Math.min(0.25, speed * 0.0078) : 0,
    rain: rain ? 0.2 : 0,
    wind: Math.min(0.35, speed * speed * 0.0003),
    city: (day ? 0.09 : 0.035) * clamp(1 - (speed - 8) / 14, 0, 1),
  };
}

function recordedBeds(ctx, out, clips) {
  const beds = new Map();
  return {
    has: (name) => clips.has(name),
    set(name, level, rate = 1) {
      let bed = beds.get(name);
      if (!bed) {
        if (!level || !clips.has(name)) return;
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        loopClip(source, name, clips.get(name));
        gain.gain.value = 0;
        source.connect(gain);
        gain.connect(out);
        source.start(0, source.loopStart);
        bed = { source, gain };
        beds.set(name, bed);
      }
      const fade = name === 'horn' ? 0.012 : 0.12;
      bed.gain.gain.setTargetAtTime(level, ctx.currentTime, fade);
      bed.source.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.12);
    },
  };
}

export function audioInit() {
  if (audio) {
    audio.city.setSites(townSoundSites(MAP));
    return;
  }
  const ctx = uiAudioContext();
  if (!ctx) return;
  const master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  master.gain.value = SIM.opt.sound ? 1 : 0;
  master.connect(comp);
  comp.connect(ctx.destination);
  const quiet = ctx.createGain();
  quiet.connect(master);
  const clips = driveClips(ctx);
  const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const ch = nb.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  const noise = (type, freq, q) => {
    const src = ctx.createBufferSource();
    src.buffer = nb;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q || 0.7;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start();
    return { f, g };
  };
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 650;
  lp.Q.value = 0.7;
  const eg = ctx.createGain();
  eg.gain.value = 0;
  lp.connect(eg);
  eg.connect(master);
  const osc = (type, vol) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    g.gain.value = vol;
    o.connect(g);
    g.connect(lp);
    o.start();
    return o;
  };
  const firing = osc('sine', 0.85);
  const harmonics = Float32Array.of(0, 0.55, 0.9, 0.66, 0.48, 0.34, 0.24, 0.17, 0.12, 0.08, 0.05);
  firing.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(harmonics.length), harmonics));
  const crank = osc('triangle', 0.1);
  const hg = ctx.createGain();
  hg.gain.value = 0;
  hg.connect(master);
  const pass = noise('bandpass', 800, 0.9);
  if (ctx.createStereoPanner) {
    pass.pan = ctx.createStereoPanner();
    pass.g.disconnect();
    pass.g.connect(pass.pan);
    pass.pan.connect(master);
  }
  for (const f of [415, 520]) {
    const h = ctx.createOscillator();
    h.type = 'square';
    h.frequency.value = f;
    h.connect(hg);
    h.start();
  }
  audio = {
    ctx,
    master,
    quiet,
    beds: recordedBeds(ctx, quiet, clips),
    signals: recordedBeds(ctx, master, clips),
    city: cityAmbience(ctx, quiet, townSoundSites(MAP), clips),
    siren: sirenHorn(ctx, master),
    firing,
    crank,
    lp,
    eg,
    hg,
    road: noise('bandpass', 480, 0.6),
    wind: noise('highpass', 1700, 0.5),
    tires: noise('bandpass', 1450, 0.8),
    pass,
    rumble: noise('lowpass', 110, 0.8),
    tickOn: false,
    bellT: 0,
  };
}
export function impact(strength, material, from = null) {
  if (material !== 'glass') sfx('crash', from);
}

export function sfx(kind, from) {
  if (!audio) return;
  const c = audio.ctx;
  const t = c.currentTime;
  let out = audio.master;
  if (from && c.createStereoPanner) {
    out = c.createStereoPanner();
    out.pan.value = stereoSide(from.x, from.z);
    out.connect(audio.master);
    setTimeout(() => out.disconnect(), 1000);
  }
  const blip = (freq, dur, vol, type, at) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type || 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t + (at || 0));
    g.gain.exponentialRampToValueAtTime(0.0001, t + (at || 0) + dur);
    o.connect(g);
    g.connect(out);
    o.start(t + (at || 0));
    o.stop(t + (at || 0) + dur + 0.02);
  };
  if (kind === 'tick') {
    blip(1620, 0.007, 0.047, 'triangle');
    blip(510, 0.023, 0.052, 'sine', 0.003);
  } else if (kind === 'tock') {
    blip(1240, 0.008, 0.04, 'triangle');
    blip(380, 0.026, 0.045, 'sine', 0.003);
  } else if (kind === 'hand') for (let i = 0; i < 5; i++) blip(1200 - i * 60, 0.02, 0.05, 'square', i * 0.05);
  else if (kind === 'click') blip(1500, 0.02, 0.05, 'square');
  else if (kind === 'bell') {
    blip(1240, 0.28, 0.05, 'sine');
    blip(1870, 0.2, 0.025, 'sine');
  } else if (kind === 'crash') {
    const force = from?.speed == null ? 1 : clamp(from.speed / 12, 0.12, 1);
    const hard = clamp((force - 0.3) / 0.7, 0, 1);
    blip(from?.what === 'barrier' ? 210 : 70, 0.14 + 0.36 * force, 0.5 * force, 'sawtooth');
    blip(45, 0.18 + 0.52 * force, 0.5 * force, 'square');
    blip(900, 0.08, 0.2 * force, 'square');
    if (hard && from)
      for (let i = 0; i < 7; i++) blip(2300 + ((i * 977) % 2600), 0.09, 0.035 * hard, 'triangle', 0.05 + i * 0.045);
  } else if (kind === 'note') blip(440, 0.1, 0.03, 'sine');
  else if (kind === 'good') {
    blip(660, 0.12, 0.045, 'sine');
    blip(880, 0.2, 0.045, 'sine', 0.1);
  } else if (kind === 'fault') {
    blip(520, 0.12, 0.05, 'sine');
    blip(390, 0.18, 0.05, 'sine', 0.12);
  }
}
export function audioUpdate(dt) {
  if (voiceRoute) voiceRoute.update();
  if (!audio) return;
  const a = audio;
  const t = a.ctx.currentTime;
  const run = SIM.state === 'drive';
  a.city(run && SIM.opt.sound, P, TR, SIM.cond.time !== 'nacht');
  a.siren(...sirenMix(run && SIM.opt.sound, TR, P));
  const set = (p, v, k) => p.setTargetAtTime(v, t, k || 0.06);
  const rpm = P.rpm ?? 850;
  const speed = P.v || 0;
  const load = P.thrEff || 0;
  const firingHz = Math.max(1, rpm / 30);
  set(a.firing.frequency, firingHz, 0.035);
  set(a.crank.frequency, firingHz / 2, 0.035);
  set(a.lp.frequency, 480 + rpm * 0.2 + load * 650);
  set(a.eg.gain, run && !(P.manual && P.stalled) ? 0.042 + load * 0.082 + rpm * 0.000003 : 0);
  set(a.road.f.frequency, 200 + Math.min(speed, 45) * 10);
  const wet = SIM.env?.wet;
  const levels = bedLevels(speed, { drive: run, wet, rain: SIM.env?.rain, day: SIM.cond.time !== 'nacht' });
  a.beds.set('road', levels.road, 0.8 + Math.min(speed, 45) * 0.012);
  a.beds.set('wet', levels.wet, 0.85 + Math.min(speed, 45) * 0.008);
  a.beds.set('wind', levels.wind);
  a.beds.set('rain', levels.rain);
  a.beds.set('city', levels.city);
  set(a.quiet.gain, voiceEl || spoken ? SPEECH_DUCK : 1, 0.15);
  set(a.road.g.gain, run && !a.beds.has('road') ? Math.min(0.045, speed * 0.0016) : 0);
  const scrub = clamp(((P.tireLoad || 0) - 0.58) / 0.44, 0, 1);
  const spray = wet && !a.beds.has('wet') ? Math.min(0.08, speed * 0.0025) : 0;
  set(a.tires.f.frequency, spray ? 2300 : 1080 + 420 * scrub);
  set(a.tires.g.gain, run ? (spray + scrub * 0.085) * Math.min(1, speed / 4) : 0);
  set(a.wind.g.gain, run && !a.beds.has('wind') ? Math.min(0.035, speed * speed * 0.00003) : 0);
  let pg = 0;
  let loudest = null;
  const rg = SIM.offroad ? Math.min(1, P.v / 5) * 0.35 : 0;
  if (run) {
    const pvx = Math.cos(P.h) * P.v;
    const pvz = Math.sin(P.h) * P.v;
    const hear = (w) => {
      const d = hyp(w.x - P.x, w.z - P.z);
      if (d > 16) return;
      const rel = hyp(Math.cos(w.h) * w.v - pvx, Math.sin(w.h) * w.v - pvz);
      const level = clamp(rel / 32, 0, 1) * (1 - d / 16) * (w.type === 'truck' ? 1.6 : 1);
      if (level > pg) {
        pg = level;
        loudest = w;
      }
    };
    for (const w of TR.veh) hear(w);
    for (const w of TR.ab) hear(w);
    const T = TR.train;
    const dT = hyp(T.cx - P.x, T.z - P.z);
    a.bellT -= dt;
    if (railClosed() >= 0 && dT < 130 && a.bellT <= 0) {
      a.bellT = 0.55;
      a.master.gain.value && sfx('bell', { x: T.cx, z: T.z });
    }
  }
  set(a.pass.g.gain, pg * 0.16, 0.08);
  if (a.pass.pan && loudest) set(a.pass.pan.pan, stereoSide(loudest.x, loudest.z), 0.05);
  const absRattle = P.abs ? 0.065 * (1 + Math.sin(TR.time * 75)) : 0;
  const kerbRumble = P.kerbLoad > 0 ? Math.min(0.22, P.kerbLoad * 0.08) * Math.min(1, speed / 3) : 0;
  set(a.rumble.g.gain, run ? Math.max(rg, absRattle, kerbRumble) : 0, P.abs ? 0.012 : 0.08);
  const honk = run && P.horn;
  a.signals.set('horn', honk ? HORN_LEVEL : 0);
  set(a.hg.gain, honk && !a.signals.has('horn') ? 0.05 : 0, 0.01);
  const on = run && P.ind !== 0 && (TR.time * 1.5) % 1 < 0.5;
  if (on !== a.tickOn) {
    a.tickOn = on;
    if (P.ind !== 0 && run) sfx(on ? 'tick' : 'tock');
  }
}
function passengerVoice(clip) {
  if (MUTED || SIM.opt.spatialVoice === false) return null;
  try {
    const ctx = audio?.ctx ?? uiAudioContext();
    if (ctx?.state !== 'running' || !ctx.createMediaElementSource || !ctx.createStereoPanner) return null;
    const pan = ctx.createStereoPanner();
    const tone = ctx.createBiquadFilter();
    tone.type = 'highshelf';
    tone.frequency.value = 3400;
    let last = null;
    const update = () => {
      const yaw = SIM.opt.spatialVoice === false ? null : P.lookYaw || 0;
      if (yaw === last || (last != null && yaw != null && Math.abs(yaw - last) < 0.005)) return;
      last = yaw;
      pan.pan.setTargetAtTime(yaw === null ? 0 : 0.26 * Math.cos(yaw), ctx.currentTime, 0.035);
      tone.gain.setTargetAtTime(yaw === null ? 0 : -1.8 * Math.max(0, Math.sin(yaw)), ctx.currentTime, 0.05);
    };
    update();
    const source = ctx.createMediaElementSource(clip);
    source.connect(tone);
    tone.connect(pan);
    pan.connect(ctx.destination);
    return {
      update,
      disconnect() {
        source.disconnect();
        tone.disconnect();
        pan.disconnect();
      },
    };
  } catch {
    return null;
  }
}
function releaseVoice() {
  voiceEl.onended = voiceEl.onerror = null;
  voiceRoute?.disconnect();
  voiceRoute = voiceEl = null;
}
function voiceFiles(de, en) {
  const eng = SIM.opt.lang === 'en';
  const recordings = VOICE[eng ? 'en' : 'de'];
  const text = eng ? en : de;
  const files = recordings[text]
    ? [recordings[text]]
    : text.split(eng ? / (?=Then )/ : / (?=Danach )/).map((sentence) => recordings[sentence]);
  return files.some((file) => !file) ? null : files;
}
export function speak(de, en) {
  speakStop();
  if (!SIM.opt.sound || !SIM.opt.voice) return;
  const files = voiceFiles(de, en);
  if (!files) {
    const synth = globalThis.speechSynthesis;
    if (MUTED || !synth || !globalThis.SpeechSynthesisUtterance) return;
    const english = SIM.opt.lang === 'en';
    const line = english ? en : de;
    const lang = english ? 'en-GB' : 'de-DE';
    const voices = synth.getVoices().filter((v) => v.localService && v.lang.split('-')[0] === lang.slice(0, 2));
    const voice = voices.find((v) => v.lang === lang) ?? voices[0];
    if (!voice || !line) return;
    const utterance = new SpeechSynthesisUtterance(line);
    utterance.lang = voice.lang;
    utterance.voice = voice;
    utterance.onend = utterance.onerror = () => {
      if (spoken === utterance) spoken = null;
    };
    spoken = utterance;
    synth.speak(utterance);
    return;
  }
  const seq = ++voiceSeq;
  const play = (index) => {
    if (seq !== voiceSeq || !SIM.opt.sound || !SIM.opt.voice) return;
    const clip = (voiceEl = new Audio(voiceCache[files[index]] || 'audio/' + files[index]));
    clip.muted = MUTED;
    voiceRoute = passengerVoice(clip);
    clip.onended = () => {
      if (seq !== voiceSeq || voiceEl !== clip) return;
      releaseVoice();
      if (index + 1 < files.length) play(index + 1);
    };
    const failed = () => {
      if (voiceEl === clip) releaseVoice();
    };
    clip.onerror = failed;
    clip.play().catch(failed);
  };
  play(0);
}
export function voicePrefetch(lines, onFile) {
  if (!SIM.opt.sound || !SIM.opt.voice) return Promise.resolve();
  const files = [...new Set(lines.flatMap(([de, en]) => voiceFiles(de, en) || []))].filter((f) => !voiceCache[f]);
  let fetched = 0;
  onFile(0, files.length);
  const one = (file) =>
    fetch('audio/' + file)
      .then((response) => (response.ok ? response.arrayBuffer() : null))
      .then((bytes) => {
        if (bytes) voiceCache[file] = URL.createObjectURL(new Blob([bytes], { type: 'audio/mp4' }));
      })
      .catch(() => {})
      .finally(() => onFile(++fetched, files.length));
  return Promise.all(files.map(one));
}
export function speakStop() {
  voiceSeq += 1;
  if (spoken) {
    spoken = null;
    globalThis.speechSynthesis?.cancel();
  }
  if (voiceEl) {
    voiceEl.pause();
    releaseVoice();
  }
}
