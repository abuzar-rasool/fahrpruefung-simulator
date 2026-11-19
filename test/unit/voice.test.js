import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { SIM } from '../../js/core/state.js';
import { speak, speakStop } from '../../js/audio/sound.js';
import { VOICE } from '../../js/data/voice.js';

const ROOT = path.join(import.meta.dirname, '..', '..');

test('every sentence the examiner can say has a recording in German and English, and the files exist', () => {
  const phrases = JSON.parse(
    execFileSync(process.execPath, [path.join(ROOT, 'tools', 'phrases.js')], { encoding: 'utf8' }),
  );
  const missing = phrases.filter(([de, en]) => !VOICE.de[de] || !VOICE.en[en]).map(([de]) => de);
  assert.deepEqual(missing, [], 'run tools/make_voices.py for the new sentences');
  for (const lang of ['de', 'en'])
    for (const file of Object.values(VOICE[lang]))
      assert.ok(fs.existsSync(path.join(ROOT, 'public', 'audio', file)), file);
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
