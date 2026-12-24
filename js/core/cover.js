const MAGIC = 0x31564347;
const HEAD = 32;

function varints() {
  const out = [];
  return {
    out,
    put(value) {
      let u = value;
      while (u >= 128) {
        out.push((u % 128) + 128);
        u = Math.floor(u / 128);
      }
      out.push(u);
    },
    signed(value) {
      this.put(value >= 0 ? value * 2 : -value * 2 - 1);
    },
  };
}

export function encodeCover({ cell, x0, z0, w, h, green, trees }) {
  const { out, put, signed } = varints();
  const stream = { out, put, signed };
  let run = 0;
  let value = 0;
  for (let i = 0; i < w * h; i++) {
    if (green[i] === value) run++;
    else {
      stream.put(run);
      value = green[i];
      run = 1;
    }
  }
  stream.put(run);
  const mask = out.length;
  let last = [0, 0];
  for (const [x, z, kind, height, crown] of trees) {
    stream.signed(x - last[0]);
    stream.signed(z - last[1]);
    stream.put(kind);
    stream.put(height);
    stream.put(crown);
    last = [x, z];
  }
  const bytes = new Uint8Array(HEAD + out.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setFloat32(4, cell, true);
  view.setInt32(8, x0, true);
  view.setInt32(12, z0, true);
  view.setUint32(16, w, true);
  view.setUint32(20, h, true);
  view.setUint32(24, mask, true);
  view.setUint32(28, trees.length, true);
  bytes.set(out, HEAD);
  return bytes;
}

function paint(bits, from, end) {
  let i = from;
  for (; i < end && i & 7; i++) bits[i >> 3] |= 1 << (i & 7);
  const whole = end >> 3;
  if (i < end && whole > i >> 3) {
    bits.fill(255, i >> 3, whole);
    i = whole * 8;
  }
  for (; i < end; i++) bits[i >> 3] |= 1 << (i & 7);
}

export function decodeCover(bytes) {
  const job = decodeCoverSteps(bytes);
  let part;
  do part = job.next();
  while (!part.done);
  return part.value;
}

export function* decodeCoverSteps(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < HEAD || view.getUint32(0, true) !== MAGIC) throw new Error('not a ground cover file');
  const [w, h, mask, count] = [16, 20, 24, 28].map((at) => view.getUint32(at, true));
  if (HEAD + mask > bytes.length) throw new Error('ground cover is incomplete');
  let at = HEAD;
  const get = () => {
    let value = 0;
    let scale = 1;
    for (;;) {
      if (at >= bytes.length) throw new Error('ground cover is incomplete');
      const b = bytes[at++];
      value += (b & 127) * scale;
      if (b < 128) return value;
      scale *= 128;
    }
  };
  const signed = () => {
    const u = get();
    return u % 2 ? -(u + 1) / 2 : u / 2;
  };
  const green = new Uint8Array(Math.ceil((w * h) / 8));
  let from = 0;
  let runs = 0;
  for (let on = false; at < HEAD + mask; on = !on) {
    const end = from + get();
    if (end > w * h) throw new Error('ground cover is incomplete');
    if (on) paint(green, from, end);
    from = end;
    if (++runs % 1024 === 0) yield;
  }
  if (from !== w * h) throw new Error('ground cover is incomplete');
  const trees = new Int32Array(count * 5);
  let x = 0;
  let z = 0;
  for (let i = 0; i < trees.length; i += 5) {
    x += signed();
    z += signed();
    trees.set([x, z, get(), get(), get()], i);
    if (i % 1280 === 1275) yield;
  }
  return {
    cell: view.getFloat32(4, true),
    x0: view.getInt32(8, true),
    z0: view.getInt32(12, true),
    w,
    h,
    green,
    trees,
  };
}

export function greenCell({ w, h, green }, i, j) {
  if (i < 0 || j < 0 || i >= w || j >= h) return 1;
  const at = j * w + i;
  return (green[at >> 3] >> (at & 7)) & 1;
}

export const treeKey = (x, z) => Math.round(x * 10) + ',' + Math.round(z * 10);

export function speciesTable(trees) {
  const table = {};
  for (let i = 0; i < trees.length; i += 5)
    table[trees[i] + ',' + trees[i + 1]] = [trees[i + 2], trees[i + 3], trees[i + 4]];
  return table;
}

export const FROM_PHOTO = 16;

const ROW_MODELS = [0, 1, 4, 5];

export function rowModel(street) {
  let h = 7;
  for (const letter of street || '') h = (h * 31 + letter.codePointAt(0)) % 65521;
  return ROW_MODELS[h % ROW_MODELS.length];
}

const BUILT = [
  [16.9, 13.6],
  [17.1, 13],
  [14.9, 7.8],
  [16.7, 8],
  [14.3, 16.1],
  [14.7, 15.1],
  [11.4, 6],
  [15.4, 7.7],
  [17.9, 7.8],
];

export function measuredTree(kind, height, crown, half) {
  const v = kind === 6 ? 6 : kind + (half ? 1 : 0);
  const k = Math.min(1.5, Math.max(0.35, height / 10 / BUILT[v][0]));
  return { v, k, width: Math.min(1.4, Math.max(0.55, crown / 10 / (BUILT[v][1] * k))) };
}
