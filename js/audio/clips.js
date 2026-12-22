const PACK_MAGIC = 0x49554c47;
const DRIVE_PACK = 'audio/drive.bin';
export const LOOP_PAD = 0.25;
export const LOOP_SECONDS = { road: 7, wet: 6, rain: 8, wind: 7, city: 12, bus: 4, tram: 5, horn: 0.7 };

export function decode(ctx, bytes) {
  return new Promise((resolve, reject) => {
    const pending = ctx.decodeAudioData(bytes, resolve, reject);
    if (pending && typeof pending.then === 'function') pending.then(resolve, reject);
  });
}

export function unpackAudio(raw) {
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

export function driveClips(ctx) {
  const clips = new Map();
  const load = async () => {
    const response = await fetch(DRIVE_PACK, { priority: 'low' });
    const packed = response.ok && unpackAudio(await response.arrayBuffer());
    for (const [name, bytes] of packed || []) {
      const buffer = await decode(ctx, bytes).catch(() => null);
      if (buffer) clips.set(name, buffer);
    }
  };
  load().catch(() => {});
  return clips;
}

export function loopClip(source, name, buffer) {
  source.buffer = buffer;
  source.loop = true;
  source.loopStart = LOOP_PAD;
  source.loopEnd = LOOP_PAD + LOOP_SECONDS[name];
}
