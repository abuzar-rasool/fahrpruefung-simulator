import { shopModel, shopPortal } from './shop-model.js';
export function surveyFront(G, view, profile, foot, n, height) {
  if (
    !profile ||
    foot.length !== 2 ||
    !Number.isFinite(height) ||
    height < 4.5 ||
    profile.normal[0] * n.x + profile.normal[1] * n.z < 0.98
  )
    return false;
  const [a, b] = foot;
  const width = Math.hypot(a[0] - b[0], a[2] - b[2]);
  if (width < 1.6) return false;
  if (!view.detail) return true;
  const cx = (a[0] + b[0]) / 2;
  const cz = (a[2] + b[2]) / 2;
  const h = Math.hypot(n.x, n.z);
  const x = n.x / h;
  const z = n.z / h;
  const p = (u, y, d) => [cx + z * (u - width / 2) + x * d, y, cz - x * (u - width / 2) + z * d];
  const quad = (l, r, low, high, d) => [p(l, low, d), p(r, low, d), p(r, high, d), p(l, high, d)];
  const panel = (l, r, low, high, d, tint) => G.plain.color(tint).quad(...quad(l, r, low, high, d));
  const rows = profile.rows;
  const rise = (height - 4) / rows;
  const cols = Math.max(1, Math.round(width / (profile.ribbon ? 1.52 : 2.9)));
  const step = width / cols;
  const inset = profile.ribbon ? 0.035 : step * 0.17;
  for (let j = 0; j < rows; j++) {
    const y = 4 + rise * (j + 0.2);
    const top = y + rise * 0.56;
    if (profile.ribbon) panel(0, width, y - 0.09, top + 0.09, 0.04, 0x353c40);
    for (let i = 0; i < cols; i++) {
      const l = i * step + inset;
      const r = (i + 1) * step - inset;
      const glass = [0x51616a, 0x697985, 0x45535e, 0x849198][(i * 7 + j * 3 + i * j) % 4];
      if (!profile.ribbon) panel(l - 0.07, r + 0.07, y - 0.09, top + 0.09, 0.04, 0x474849);
      panel(l, r, y, top, 0.06, glass);
      for (let k = G.plain.col.length - 6; k < G.plain.col.length; k++) G.plain.col[k] *= 1.65;
      panel(l, r, top - 0.15, top, 0.07, 0x434a4f);
      if (!profile.ribbon) panel((l + r) / 2 - 0.035, (l + r) / 2 + 0.035, y, top, 0.075, 0xb0aaa2);
    }
  }
  panel(0, width, 0.12, 4, 0.06, 0x343b3c);
  const shops = profile.shops
    .map(([px, pz, name]) => ({ name, offset: (px - cx) * z - (pz - cz) * x, depth: (px - cx) * x + (pz - cz) * z }))
    .filter(({ offset, depth }) => Math.abs(depth) < 1 && offset >= -width / 2 && offset < width / 2);
  const strip = shops.some(({ name }) => name === 'REWE') ? 4 : 0;
  G.shop.seed = Math.abs(cx * 0.41 + cz * 0.37) % 1;
  G.shop
    .color(0xe4e9e9)
    .quadUV(
      ...quad(0.08, width - 0.08, 0.28, 3.01, 0.085),
      0,
      strip / 5 + 0.001,
      Math.max(1, Math.round(width / 3)),
      strip / 5 + 0.199,
    );
  for (let u = 0.12; u < width; u += 1.48) panel(u - 0.045, u + 0.045, 0.23, 3.04, 0.105, 0x282e30);
  for (const { offset, name } of shops) {
    const size = Math.min(width / shops.length - 0.2, name.length > 14 ? 13 : 7.8);
    const mid = Math.max(size / 2 + 0.1, Math.min(width - size / 2 - 0.1, width / 2 + offset));
    const row = view.labels.push([name, -1]) - 1;
    view.sign
      .color(0xffffff)
      .quadUV(...quad(mid - size / 2, mid + size / 2, 3.06, 3.96, 0.15), 0.02, row + 0.95, 0.98, row + 0.05);
    const point = (u, d, y) => p(u, y, d);
    G.plain.color(0x373c40).box(point, mid - size / 2 - 0.04, mid + size / 2 + 0.04, 0.06, 0.14, 3.03, 4);
    shopPortal(G.plain, point, shopModel(name, -1), mid, size, 3.04, 1.2);
  }
  return true;
}
