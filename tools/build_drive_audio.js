import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOOP_PAD, LOOP_SECONDS } from '../js/audio/clips.js';
import { packUiAudio } from './pack_ui_audio.js';

const RATE = 44100;
const PEAK = 0.84;
const LOOP_RMS = 0.1;

const CLIPS = {
  road: { take: 'b', from: 0.8 },
  wet: { take: 'a', from: 1 },
  rain: { take: 'b', from: 1 },
  wind: { take: 'b', from: 0.5 },
  city: { take: 'a', from: 1 },
  bus: { take: 'a', from: 0.5 },
  tram: { take: 'b', from: 1 },
  horn: { take: 'a', from: 0.3, blend: 0.15 },
  birds: { take: 'b', from: 0.4, once: 5.2, fade: 0.4 },
  church: { take: 'b', from: 0, once: 4.6, fade: 1.2 },
};

export function readWav(bytes) {
  let at = 12;
  while (bytes.toString('ascii', at, at + 4) !== 'data') at += 8 + bytes.readUInt32LE(at + 4);
  const samples = new Float32Array(bytes.readUInt32LE(at + 4) / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(at + 8 + i * 2) / 32768;
  return samples;
}

export function writeWav(samples) {
  const bytes = Buffer.alloc(44 + samples.length * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(36 + samples.length * 2, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(RATE, 24);
  bytes.writeUInt32LE(RATE * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => bytes.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return bytes;
}

export function seamless(samples, start, length, blend) {
  const loop = samples.slice(start, start + length);
  for (let i = 0; i < blend; i++) {
    const t = ((i + 0.5) / blend) * (Math.PI / 2);
    loop[i] = samples[start + i] * Math.sin(t) + samples[start + length + i] * Math.cos(t);
  }
  return loop;
}

export function wrapPadded(loop, pad) {
  const out = new Float32Array(loop.length + 2 * pad);
  for (let i = 0; i < out.length; i++) out[i] = loop[(((i - pad) % loop.length) + loop.length) % loop.length];
  return out;
}

export function levelled(samples, rms = 0) {
  let peak = 0;
  let sum = 0;
  for (const v of samples) {
    peak = Math.max(peak, Math.abs(v));
    sum += v * v;
  }
  const gain = rms ? Math.min(rms / Math.sqrt(sum / samples.length), PEAK / peak) : PEAK / peak;
  return samples.map((v) => v * gain);
}

function cut(samples, loop, { from, once, fade, blend = 0.8 }) {
  const start = Math.round(from * RATE);
  if (loop) {
    const seam = seamless(samples, start, Math.round(loop * RATE), Math.round(blend * RATE));
    return wrapPadded(levelled(seam, LOOP_RMS), Math.round(LOOP_PAD * RATE));
  }
  const clip = levelled(samples.slice(start, start + Math.round(once * RATE)));
  const tail = fade * RATE;
  const head = 0.01 * RATE;
  return clip.map((v, i) => v * Math.min(1, i / head, (clip.length - i) / tail));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [dir, out = 'public/audio/drive.bin'] = process.argv.slice(2);
  if (!dir) throw new Error('Usage: node tools/build_drive_audio.js <folder with <name>-<take>.mp3> [out]');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'drive-audio-'));
  const entries = Object.entries(CLIPS).map(([name, clip]) => {
    const wav = path.join(work, name + '.wav');
    const m4a = path.join(work, name + '.m4a');
    execFileSync('afconvert', ['-f', 'WAVE', '-d', `LEI16@${RATE}`, '-c', '1', `${dir}/${name}-${clip.take}.mp3`, wav]);
    fs.writeFileSync(wav, writeWav(cut(readWav(fs.readFileSync(wav)), LOOP_SECONDS[name], clip)));
    execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '56000', wav, m4a]);
    return [name, fs.readFileSync(m4a)];
  });
  fs.rmSync(work, { recursive: true });
  const packed = packUiAudio(entries);
  fs.writeFileSync(out, packed);
  console.log(`${entries.length} clips -> ${out} (${(packed.length / 1024).toFixed(1)} KB)`);
}
