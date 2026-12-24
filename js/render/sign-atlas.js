export const SIGN_ATLAS_MAX = 8192;
const FACE = 256;
const isPlate = (type) => /^(sn|hs):/.test(type);

export function signAtlas(names) {
  const packed = names.length > 128;
  const small = (type) => packed && isPlate(type);
  const cells = new Map();
  const faces = names.filter((type) => !small(type));
  const plates = names.filter(small);
  let width = 2048;
  const faceRows = () => Math.ceil(faces.length / (width / FACE));
  const needed = () => faceRows() * FACE + Math.ceil(plates.length / (width / 128)) * 64;
  while (packed && needed() > SIGN_ATLAS_MAX && width < SIGN_ATLAS_MAX) width *= 2;
  const across = width / FACE;
  const platesAcross = width / 128;
  const rows = Math.max(1, faceRows());
  const height = packed ? needed() : (rows <= 4 ? 4 : rows <= 8 ? 8 : 16) * FACE;
  const top = packed ? faceRows() * FACE : height;
  faces.forEach((type, k) =>
    cells.set(type, [(k % across) * FACE + 4, Math.floor(k / across) * FACE + 4, FACE - 8, FACE - 8]),
  );
  plates.forEach((type, k) =>
    cells.set(type, [(k % platesAcross) * 128 + 2, top + Math.floor(k / platesAcross) * 64 + 2, 124, 60]),
  );
  return { cells, small, packed, width, height, top, plates: plates.length };
}
