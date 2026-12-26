export const SIGN_ATLAS_MAX = 8192;
const FACE = 256;

export function signAtlas(faces) {
  let width = 2048;
  const height = () => Math.ceil(faces.length / (width / FACE)) * FACE;
  while (height() > SIGN_ATLAS_MAX && width < SIGN_ATLAS_MAX) width *= 2;
  const across = width / FACE;
  const cells = new Map(
    faces.map((type, k) => [type, [(k % across) * FACE + 4, Math.floor(k / across) * FACE + 4, FACE - 8]]),
  );
  return { cells, width, height: Math.max(FACE, height()) };
}
