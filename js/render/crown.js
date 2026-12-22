const FOOT = 0.32;

export function eggShare(height) {
  const h = Math.min(1, Math.max(0, height));
  const column = 0.55 + 0.45 * Math.sin(Math.PI * h);
  const egg = 0.3 + 0.95 * Math.sin(Math.PI * h ** 0.68) ** 0.8;
  return egg / column;
}

export function eggCrown(positions, top) {
  const foot = top * FOOT;
  for (let i = 0; i < positions.length; i += 3) {
    const h = (positions[i + 1] - foot) / (top - foot);
    if (h <= 0) continue;
    const x = positions[i];
    const z = positions[i + 2];
    const turn = Math.atan2(z, x);
    const uneven = 1 + 0.11 * Math.sin(turn * 2 + h * 5) + 0.07 * Math.sin(turn * 3 - h * 9);
    const near = Math.min(1, h / 0.12);
    const share = 1 + (eggShare(h) * uneven - 1) * near;
    positions[i] = x * share;
    positions[i + 2] = z * share;
  }
  return positions;
}
