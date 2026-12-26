import fs from 'node:fs';
import path from 'node:path';
import { VOICE } from '../../js/data/voice.js';

const AUDIO = path.join(import.meta.dirname, '..', '..', 'public', 'audio');
const known = new Map();

function clipSeconds(file) {
  if (!known.has(file)) {
    const bytes = fs.readFileSync(path.join(AUDIO, file));
    const header = bytes.indexOf('mvhd');
    known.set(file, bytes.readUInt32BE(header + 20) / bytes.readUInt32BE(header + 16));
  }
  return known.get(file);
}

const total = (clips, sentences) => sentences.reduce((sum, sentence) => sum + clipSeconds(clips[sentence]), 0);

export const sentencesOf = ([de, en]) => {
  const [firstDe, thenDe] = de.split(/ (?=Danach )/);
  const [firstEn, thenEn] = en.split(/ (?=Then )/);
  return thenDe
    ? [
        [firstDe, firstEn],
        [thenDe, thenEn],
      ]
    : [[firstDe, firstEn]];
};

export function recordedSeconds(words) {
  const sentences = sentencesOf(words);
  return Math.max(
    total(
      VOICE.de,
      sentences.map(([de]) => de),
    ),
    total(
      VOICE.en,
      sentences.map(([, en]) => en),
    ),
  );
}
