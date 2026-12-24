import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SIM } from '../../js/core/state.js';
import { UI_SFX_KINDS, bindUiSounds, uiAudioUnlock, uiMusic, uiSfx } from '../../js/audio/uisfx.js';
import { packUiAudio } from '../../tools/pack_ui_audio.js';

const ROOT = path.join(import.meta.dirname, '..', '..');
const BED = 'menu-bed';
async function bedPlaying(audio) {
  for (let i = 0; i < 200 && audio.log.played.at(-1) !== BED; i++) await new Promise((ok) => setImmediate(ok));
}
const param = (value = 0) => ({
  value,
  setValueAtTime() {},
  linearRampToValueAtTime() {},
  exponentialRampToValueAtTime() {},
  setTargetAtTime() {},
  cancelScheduledValues() {},
});

function fakeAudio() {
  const log = { started: 0, stopped: 0, contexts: 0, played: [], sources: [] };
  const node = (extra = {}) => ({ connect() {}, disconnect() {}, ...extra });
  const source = (extra) => {
    const src = node({
      start() {
        log.started++;
        if (this.buffer?.name) log.played.push(this.buffer.name);
      },
      stop: () => log.stopped++,
      ...extra,
    });
    log.sources.push(src);
    return src;
  };
  class FakeContext {
    constructor() {
      log.contexts++;
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 8000;
      this.destination = node();
    }
    resume() {
      return Promise.resolve();
    }
    createGain() {
      return node({ gain: param(1) });
    }
    createStereoPanner() {
      return node({ pan: param() });
    }
    createBiquadFilter() {
      return node({ frequency: param(), Q: param() });
    }
    createDynamicsCompressor() {
      return node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
    }
    createOscillator() {
      return source({ type: 'sine', frequency: param(), detune: param() });
    }
    createBufferSource() {
      return source({ buffer: null, loop: false, playbackRate: param(1) });
    }
    createBuffer(channels, length) {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }
  }
  return { log, AudioContext: FakeContext };
}

let shared = null;
function browserAudio() {
  shared ||= fakeAudio();
  globalThis.window = { AudioContext: shared.AudioContext };
  return shared;
}

function fakeRoot() {
  const listeners = {};
  return {
    listeners,
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    fire(type, event) {
      for (const fn of listeners[type] || []) fn(event);
    },
  };
}

function fakeControl({ tag = 'BUTTON', type = '', attrs = {}, disabled = false, focusVisible = true } = {}) {
  const el = {
    tagName: tag,
    type,
    disabled,
    getAttribute: (name) => attrs[name] ?? null,
    closest: (selector) => (selector.includes('data-nosfx') ? ('data-nosfx' in attrs ? el : null) : el),
    matches: () => focusVisible,
  };
  return el;
}

test('every sound that a button or a page asks for exists, and no sound is left unused', () => {
  const sources = ['js/app', 'js/ui', '.'].flatMap((folder) =>
    fs
      .readdirSync(path.join(ROOT, folder))
      .filter((name) => /\.(js|html)$/.test(name))
      .map((name) => fs.readFileSync(path.join(ROOT, folder, name), 'utf8')),
  );
  const asked = new Set(sources.flatMap((text) => [...text.matchAll(/data-sfx="([a-z]+)"/g)].map((m) => m[1])));
  for (const text of sources)
    for (const [, kinds] of text.matchAll(/uiSfx\((.*)\)/g))
      for (const [, , kind] of kinds.matchAll(/(^|[?:] )'([a-z]+)'/g)) asked.add(kind);
  assert.deepEqual([...asked].sort(), [...UI_SFX_KINDS].sort());
});

test('menu sounds stay silent and never throw when there is no browser audio', () => {
  assert.equal(typeof globalThis.window, 'undefined');
  assert.equal(uiAudioUnlock(), null);
  for (const kind of [...UI_SFX_KINDS, 'unknown']) assert.doesNotThrow(() => uiSfx(kind));
  assert.doesNotThrow(() => uiMusic(true));
  assert.doesNotThrow(() => uiMusic(false));
  assert.doesNotThrow(() => bindUiSounds());
});

test('each menu sound plays through the shared context, and none play with sound switched off', () => {
  const audio = browserAudio();
  try {
    assert.ok(uiAudioUnlock());
    assert.ok(uiAudioUnlock());
    assert.equal(audio.log.contexts, 1);
    for (const kind of UI_SFX_KINDS) {
      const before = audio.log.started;
      uiSfx(kind);
      assert.ok(audio.log.started > before, kind + ' starts a sound');
    }
    SIM.opt.sound = false;
    const before = audio.log.started;
    for (const kind of UI_SFX_KINDS) uiSfx(kind);
    assert.equal(audio.log.started, before);
  } finally {
    SIM.opt.sound = true;
  }
});

test('the menu music starts once, and turning it off stops every voice', () => {
  const audio = browserAudio();
  uiMusic(false);
  const startedBefore = audio.log.started;
  uiMusic(true);
  uiMusic(true);
  const voices = audio.log.started - startedBefore;
  assert.ok(voices > 0);
  const stoppedBefore = audio.log.stopped;
  uiMusic(false);
  assert.equal(audio.log.stopped - stoppedBefore, voices);
  assert.doesNotThrow(() => uiMusic(false));
});

test('mouse hover is silent, keyboard focus ticks, and clicks play the sound named in data-sfx', () => {
  const audio = browserAudio();
  const root = fakeRoot();
  bindUiSounds(root);
  bindUiSounds(root);
  assert.equal(root.listeners.click.length, 1);
  root.fire('pointerdown', {});
  const played = (type, event) => {
    const before = audio.log.started;
    root.fire(type, event);
    return audio.log.started > before;
  };
  const button = fakeControl();
  assert.equal(played('pointerover', { target: button, pointerType: 'mouse' }), false);
  assert.equal(played('pointerenter', { target: button, pointerType: 'mouse' }), false);
  assert.equal(played('focusin', { target: fakeControl({ focusVisible: false }) }), false);
  assert.ok(played('focusin', { target: button }));
  assert.ok(played('click', { target: button }));
  assert.ok(played('click', { target: fakeControl({ attrs: { 'data-sfx': 'back' } }) }));
  assert.equal(played('click', { target: fakeControl({ attrs: { 'data-sfx': 'none' } }) }), false);
  assert.equal(played('click', { target: fakeControl({ disabled: true }) }), false);
  assert.equal(played('click', { target: fakeControl({ attrs: { 'data-nosfx': '' } }) }), false);
  const checkbox = fakeControl({ tag: 'INPUT', type: 'checkbox' });
  assert.equal(played('click', { target: checkbox }), false);
  assert.ok(played('change', { target: checkbox }));
});

test('recorded sounds play once decoded, a sound that fails to load stays procedural, and the bed takes over the music', async () => {
  const audio = browserAudio();
  const requested = [];
  const entries = [...UI_SFX_KINDS.filter((k) => k !== 'error'), BED].map((name) => [name, Buffer.from(name, 'utf8')]);
  const packed = packUiAudio(entries);
  const packAb = packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength);
  globalThis.window.fetch = async (url) => {
    requested.push(url);
    return url === 'audio/ui.bin' ? { ok: true, arrayBuffer: async () => packAb.slice(0) } : { ok: false };
  };
  audio.AudioContext.prototype.decodeAudioData = function (bytes, done) {
    const name = new TextDecoder().decode(new Uint8Array(bytes));
    const buffer = { name };
    done(buffer);
    return Promise.resolve(buffer);
  };
  try {
    uiMusic(true);
    const synthStopped = audio.log.stopped;
    uiAudioUnlock();
    await bedPlaying(audio);
    assert.deepEqual(requested, ['audio/ui.bin']);
    assert.equal(audio.log.played.at(-1), BED);
    assert.ok(audio.log.stopped > synthStopped, 'the synth music fades out');
    const bed = audio.log.sources.findLast((src) => src.buffer?.name === BED);
    assert.equal(bed.loop, true);
    assert.ok(bed.loopEnd > bed.loopStart);
    for (const kind of UI_SFX_KINDS.filter((k) => k !== 'error')) {
      uiSfx(kind);
      assert.equal(audio.log.played.at(-1), kind, kind + ' plays its recording');
    }
    const started = audio.log.started;
    const played = audio.log.played.length;
    uiSfx('error');
    assert.ok(audio.log.started > started);
    assert.equal(audio.log.played.length, played);
    SIM.opt.sound = false;
    const silent = audio.log.started;
    for (const kind of UI_SFX_KINDS) uiSfx(kind);
    assert.equal(audio.log.started, silent);
    SIM.opt.sound = true;
    const bedStopped = audio.log.stopped;
    uiMusic(false);
    assert.equal(audio.log.stopped - bedStopped, 1);
    uiMusic(true);
    assert.equal(audio.log.played.at(-1), BED);
  } finally {
    SIM.opt.sound = true;
    uiMusic(false);
    delete globalThis.window.fetch;
  }
});
