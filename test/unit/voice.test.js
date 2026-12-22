import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { SIM } from '../../js/core/state.js';
import { audioUpdate, speak, speakStop } from '../../js/audio/sound.js';
import { P } from '../../js/sim/player.js';
import { VOICE } from '../../js/data/voice.js';
import { MODES } from '../../js/ui/modes.js';
import { followingDirection, keepSide, nextPossibleTurn } from '../../js/sim/examiner.js';

const ROOT = path.join(import.meta.dirname, '..', '..');

test('every sentence the examiner can say has a recording in German and English, and the files exist', () => {
  const phrases = JSON.parse(
    execFileSync(process.execPath, [path.join(ROOT, 'tools', 'phrases.js')], { encoding: 'utf8' }),
  );
  const spoken = new Set(phrases.map(([de]) => de));
  for (const { first } of Object.values(MODES)) assert.ok(spoken.has(first[0]), first[0]);
  const missing = phrases.filter(([de, en]) => !VOICE.de[de] || !VOICE.en[en]).map(([de]) => de);
  assert.deepEqual(missing, [], 'run tools/make_voices.py for the new sentences');
  for (const lang of ['de', 'en'])
    for (const file of Object.values(VOICE[lang]))
      assert.ok(fs.existsSync(path.join(ROOT, 'public', 'audio', file)), file);
});

test('a second direction and a fork are recorded, not only the first direction', () => {
  for (const first of [nextPossibleTurn('left'), nextPossibleTurn('right'), keepSide(-1), keepSide(1)])
    for (const [de, en] of [first, followingDirection(first)]) assert.ok(VOICE.de[de] && VOICE.en[en], de);
});

test('paired turns play both recordings in order and a new instruction cancels the queued turn', (t) => {
  const clips = [];
  const previousLang = SIM.opt.lang;
  t.after(() => {
    delete globalThis.Audio;
    SIM.opt.lang = previousLang;
    speakStop();
  });
  globalThis.Audio = class {
    constructor(url) {
      this.url = url;
      clips.push(this);
    }
    async play() {}
    pause() {}
  };
  const de = 'Bitte biegen Sie an der Ampel nach links ab.';
  const en = 'At the traffic lights, turn left.';
  const thenDe = 'Danach biegen Sie am Ende der Straße nach rechts ab.';
  const thenEn = 'Then at the end of the road, turn right.';
  for (const lang of ['de', 'en']) {
    SIM.opt.lang = lang;
    speak(de + ' ' + thenDe, en + ' ' + thenEn);
    assert.equal(clips.at(-1).url, 'audio/' + VOICE[lang][lang === 'de' ? de : en]);
    clips.at(-1).onended();
    assert.equal(clips.at(-1).url, 'audio/' + VOICE[lang][lang === 'de' ? thenDe : thenEn]);
    speak(de + ' ' + thenDe, en + ' ' + thenEn);
    const interrupted = clips.at(-1);
    speak(de, en);
    assert.equal(interrupted.onended, null);
  }
});

test('unrecorded directions use only a local voice in the requested language and respect stop', (t) => {
  const saved = { ...SIM.opt };
  const calls = [];
  t.after(() => {
    speakStop();
    delete globalThis.speechSynthesis;
    delete globalThis.SpeechSynthesisUtterance;
    Object.assign(SIM.opt, saved);
  });
  const voices = [
    { lang: 'de-DE', localService: false },
    { lang: 'en-US', localService: true },
  ];
  globalThis.speechSynthesis = {
    getVoices: () => voices,
    speak: (u) => calls.push(u),
    cancel: () => calls.push('stop'),
  };
  globalThis.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  Object.assign(SIM.opt, { sound: true, voice: true, lang: 'de' });
  speak('Offenbach', 'Offenbach');
  assert.equal(calls.length, 0);
  voices.push({ lang: 'de-DE', localService: true });
  speak('Guten Abend, Offenbach.', 'Good evening, Offenbach.');
  assert.equal(calls[0].text, 'Guten Abend, Offenbach.');
  assert.equal(calls[0].voice, voices[2]);
  SIM.opt.lang = 'en';
  speak('Guten Abend, Offenbach.', 'Good evening, Offenbach.');
  assert.equal(calls[1], 'stop');
  assert.equal(calls[2].lang, 'en-US');
  calls[2].onend();
  SIM.opt.voice = false;
  speak('Offenbach', 'Offenbach');
  assert.equal(calls.length, 3);
});

test('recorded directions follow the passenger seat, release all nodes and retain direct audio fallback', (t) => {
  const saved = { ...SIM.opt };
  const yaw = P.lookYaw;
  const routes = [];
  const clips = [];
  const param = () => ({
    value: 0,
    setTargetAtTime(value, t, duration) {
      assert.ok(duration > 0);
      this.value = value;
    },
  });
  const node = (extra = {}) => ({
    ...extra,
    connect(next) {
      this.next = next;
    },
    disconnect() {
      this.next = null;
    },
  });
  const ctx = {
    state: 'running',
    currentTime: 0,
    destination: node(),
    createStereoPanner: () => node({ pan: param() }),
    createBiquadFilter: () => node({ gain: param(), frequency: param() }),
    createMediaElementSource(clip) {
      const source = node({ clip });
      routes.push(source);
      return source;
    },
  };
  globalThis.window = {
    AudioContext: class {
      constructor() {
        return ctx;
      }
    },
  };
  globalThis.Audio = class {
    constructor(url) {
      this.url = url;
      clips.push(this);
    }
    async play() {
      this.playing = true;
    }
    pause() {
      this.playing = false;
    }
  };
  t.after(() => {
    speakStop();
    ctx.state = 'closed';
    delete globalThis.window;
    delete globalThis.Audio;
    delete SIM.opt.spatialVoice;
    Object.assign(SIM.opt, saved);
    P.lookYaw = yaw;
  });
  Object.assign(SIM.opt, { lang: 'en', sound: true, voice: true, spatialVoice: true });
  const turn = 'At the traffic lights, turn left.';
  P.lookYaw = 0;
  speak('', turn + ' Then at the end of the road, turn right.');
  const source = routes[0];
  const tone = source.next;
  const pan = tone.next;
  assert.equal(pan.next, ctx.destination);
  assert.equal(source.clip, clips[0]);
  assert.ok(pan.pan.value > 0.1 && pan.pan.value < 0.35);
  P.lookYaw = -Math.PI / 2;
  audioUpdate(1 / 60);
  assert.ok(Math.abs(pan.pan.value) < 0.001);
  P.lookYaw = -1.9;
  audioUpdate(1 / 60);
  assert.ok(pan.pan.value < 0);
  P.lookYaw = 1.45;
  audioUpdate(1 / 60);
  assert.ok(tone.gain.value < 0 && tone.gain.value > -2);
  SIM.opt.spatialVoice = false;
  audioUpdate(1 / 60);
  assert.equal(pan.pan.value, 0);
  assert.equal(tone.gain.value, 0);
  SIM.opt.spatialVoice = true;
  const ended = clips[0].onended;
  ended();
  assert.deepEqual([source.next, tone.next, pan.next], [null, null, null]);
  assert.equal(routes.length, 2);
  ended();
  assert.equal(routes.length, 2);
  speakStop();
  assert.equal(routes[1].next, null);
  assert.equal(clips[1].playing, false);
  ctx.state = 'suspended';
  speak('', turn);
  assert.equal(routes.length, 2);
  assert.equal(clips[2].playing, true);
});
