import { clamp, hyp } from '../core/util.js';
import { SIM } from '../core/state.js';
import { TR, railClosed } from '../sim/traffic.js';
import { P } from '../sim/player.js';
import { VOICE } from '../data/voice.js';

export let audio = null;
export let voiceEl = null;

export function audioInit() {
  if (audio) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  const ctx = new AC();
  const master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  master.gain.value = SIM.opt.sound ? 1 : 0;
  master.connect(comp);
  comp.connect(ctx.destination);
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
  lp.frequency.value = 220;
  lp.Q.value = 1.2;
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
  const o = [osc('sawtooth', 0.5), osc('square', 0.32), osc('sawtooth', 0.2), osc('triangle', 0.45)];
  const hg = ctx.createGain();
  hg.gain.value = 0;
  hg.connect(master);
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
    o,
    lp,
    eg,
    hg,
    road: noise('bandpass', 480, 0.6),
    wind: noise('highpass', 1700, 0.5),
    pass: noise('bandpass', 800, 0.9),
    rumble: noise('lowpass', 110, 0.8),
    tickOn: false,
    bellT: 0,
  };
}
export function sfx(kind) {
  if (!audio) return;
  const c = audio.ctx;
  const t = c.currentTime;
  const blip = (freq, dur, vol, type, at) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type || 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t + (at || 0));
    g.gain.exponentialRampToValueAtTime(0.0001, t + (at || 0) + dur);
    o.connect(g);
    g.connect(audio.master);
    o.start(t + (at || 0));
    o.stop(t + (at || 0) + dur + 0.02);
  };
  if (kind === 'tick') {
    blip(2300, 0.012, 0.05, 'square');
    blip(900, 0.03, 0.04, 'triangle');
  } else if (kind === 'tock') {
    blip(1700, 0.012, 0.05, 'square');
    blip(700, 0.03, 0.04, 'triangle');
  } else if (kind === 'hand') for (let i = 0; i < 5; i++) blip(1200 - i * 60, 0.02, 0.05, 'square', i * 0.05);
  else if (kind === 'click') blip(1500, 0.02, 0.05, 'square');
  else if (kind === 'bell') {
    blip(1240, 0.28, 0.05, 'sine');
    blip(1870, 0.2, 0.025, 'sine');
  } else if (kind === 'crash') {
    blip(70, 0.5, 0.5, 'sawtooth');
    blip(45, 0.7, 0.5, 'square');
    blip(900, 0.08, 0.2, 'square');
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
  if (!audio) return;
  const a = audio;
  const t = a.ctx.currentTime;
  const run = SIM.state === 'drive';
  const set = (p, v, k) => p.setTargetAtTime(v, t, k || 0.06);
  const rpm = P.rpm || 850;
  const f = rpm / 30;
  const load = P.thrEff || 0;
  a.o[0].frequency.setTargetAtTime(f, t, 0.03);
  a.o[1].frequency.setTargetAtTime(f * 0.5, t, 0.03);
  a.o[2].frequency.setTargetAtTime(f * 2.01, t, 0.03);
  a.o[3].frequency.setTargetAtTime(f * 1.5, t, 0.03);
  set(a.lp.frequency, 150 + rpm * 0.085 + load * 650);
  set(a.eg.gain, run ? 0.03 + load * 0.075 + ((rpm - 850) / 6000) * 0.035 : 0);
  set(a.road.f.frequency, 320 + P.v * 14);
  set(a.road.g.gain, run ? Math.min(0.075, P.v * 0.0026) : 0);
  set(a.wind.g.gain, run ? Math.min(0.08, P.v * P.v * 0.00007) : 0);
  let pg = 0;
  let rg = SIM.offroad ? Math.min(1, P.v / 5) * 0.35 : 0;
  if (run) {
    const pvx = Math.cos(P.h) * P.v;
    const pvz = Math.sin(P.h) * P.v;
    const hear = (w) => {
      const d = hyp(w.x - P.x, w.z - P.z);
      if (d > 16) return;
      const rel = hyp(Math.cos(w.h) * w.v - pvx, Math.sin(w.h) * w.v - pvz);
      pg = Math.max(pg, clamp(rel / 32, 0, 1) * (1 - d / 16) * (w.type === 'truck' ? 1.6 : 1));
    };
    for (const w of TR.veh) hear(w);
    for (const w of TR.ab) hear(w);
    const T = TR.train;
    const dT = hyp(T.cx - P.x, T.z - P.z);
    if (T.on && dT < 220) rg = Math.max(rg, 0.5 * (1 - dT / 220));
    a.bellT -= dt;
    if (railClosed() >= 0 && dT < 130 && a.bellT <= 0) {
      a.bellT = 0.55;
      a.master.gain.value && sfx('bell');
    }
  }
  set(a.pass.g.gain, pg * 0.16, 0.08);
  set(a.rumble.g.gain, run ? rg : 0, 0.1);
  set(a.hg.gain, run && P.horn ? 0.05 : 0, 0.01);
  const on = run && P.ind !== 0 && (TR.time * 1.5) % 1 < 0.5;
  if (on !== a.tickOn) {
    a.tickOn = on;
    if (P.ind !== 0 && run) sfx(on ? 'tick' : 'tock');
  }
}
export function speak(de, en) {
  if (voiceEl) {
    voiceEl.pause();
    voiceEl = null;
  }
  if (window.speechSynthesis) speechSynthesis.cancel();
  if (!SIM.opt.voice) return;
  const eng = SIM.opt.lang === 'en';
  const txt = eng ? en : de;
  const fallback = () => {
    if (!window.speechSynthesis) return;
    try {
      const u = new SpeechSynthesisUtterance(txt);
      u.lang = eng ? 'en-GB' : 'de-DE';
      const rank = (x) =>
        /premium|enhanced|neural|natural|siri/i.test(x.name) ? 0 : /google/i.test(x.name) ? 1 : x.localService ? 2 : 3;
      const v = speechSynthesis
        .getVoices()
        .filter((x) => (eng ? /^en/i : /^de/i).test(x.lang))
        .sort((p, q) => rank(p) - rank(q))[0];
      if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch (e) {}
  };
  const file = VOICE[eng ? 'en' : 'de'][txt];
  if (!file) {
    fallback();
    return;
  }
  voiceEl = new Audio('audio/' + file);
  voiceEl.play().catch(fallback);
}
export function speakStop() {
  if (voiceEl) {
    voiceEl.pause();
    voiceEl = null;
  }
  if (window.speechSynthesis) speechSynthesis.cancel();
}
