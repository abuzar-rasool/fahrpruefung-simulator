export function tunnelCuts(roads) {
  const cuts = [];
  for (const road of roads)
    for (const { ring, level } of road.sections || []) {
      if (level || ring[0][1] + ring[1][1] >= 0) continue;
      const p = ring.map(([x, , z]) => [x, z]);
      cuts.push({ p, bounds: bounds(p) });
    }
  return cuts;
}

function bounds(p) {
  const xs = p.map((q) => q[0]);
  const zs = p.map((q) => q[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

function overlaps(a, b) {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}

function subtract(poly, cut) {
  const outside = [];
  let inside = poly;
  for (let k = 0; k < cut.length; k++) {
    const [x, z] = cut[k];
    const [bx, bz] = cut[(k + 1) % cut.length];
    const side = inside.map((q) => (bx - x) * (q[1] - z) - (bz - z) * (q[0] - x));
    if (side.every((v) => v <= 1e-8)) return [poly];
    if (side.every((v) => v >= 0)) continue;
    const keep = [];
    const rest = [];
    inside.forEach((a, i) => {
      const j = (i + 1) % inside.length;
      const insideA = side[i] >= 0;
      const insideB = side[j] >= 0;
      (insideA ? keep : rest).push(a);
      if (insideA === insideB) return;
      const t = side[i] / (side[i] - side[j]);
      const b = inside[j];
      const hit = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      keep.push(hit);
      rest.push(hit);
    });
    if (rest.length >= 3) outside.push(rest);
    inside = keep;
  }
  return outside;
}

export function cutGround(polygon, cuts) {
  let parts = [polygon];
  const box = bounds(polygon);
  for (const cut of cuts)
    if (overlaps(box, cut.bounds))
      parts = parts.flatMap((p) => (overlaps(bounds(p), cut.bounds) ? subtract(p, cut.p) : [p]));
  return parts;
}

export function cutGroundAreas(g, start, cuts) {
  if (!cuts.length) return;
  const indices = g.idx.splice(start);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3);
    const y = g.pos[3 * a + 1];
    if (y >= 0 || y !== g.pos[3 * b + 1] || y !== g.pos[3 * c + 1]) {
      g.idx.push(a, b, c);
      continue;
    }
    const p = [a, b, c].map((v) => [g.pos[3 * v], g.pos[3 * v + 2]]);
    const parts = cutGround(p, cuts);
    if (parts[0] === p) {
      g.idx.push(a, b, c);
      continue;
    }
    g.c.fromArray(g.col, a * 3);
    for (const ring of parts) {
      const start = g.n;
      for (const [x, z] of ring) g.v([x, y, z], 0, 0);
      for (let k = 2; k < ring.length; k++) g.idx.push(start, start + k - 1, start + k);
    }
  }
}

export function cityGround(roads, cuts) {
  const xs = roads.map((r) => r.pts[0].x);
  const zs = roads.map((r) => r.pts[0].z);
  const x0 = Math.min(...xs) - 3600;
  const z0 = Math.min(...zs) - 3600;
  const size = Math.max(Math.max(...xs) - x0, Math.max(...zs) - z0) + 3600;
  const pos = [];
  const uv = [];
  const idx = [];
  function cell(x, z, width, nearby) {
    const hits = nearby.filter((cut) => overlaps([x, z, x + width, z + width], cut.bounds));
    if (width > 256 || (hits.length && width > 64)) {
      const half = width / 2;
      for (const dx of [0, half]) for (const dz of [0, half]) cell(x + dx, z + dz, half, hits);
      return;
    }
    for (const ring of cutGround(
      [
        [x, z],
        [x, z + width],
        [x + width, z + width],
        [x + width, z],
      ],
      hits,
    )) {
      const start = pos.length / 3;
      for (const [px, pz] of ring) {
        pos.push(px, -0.06, pz);
        uv.push(px / 6.43, -pz / 6.43);
      }
      for (let k = 2; k < ring.length; k++) idx.push(start, start + k - 1, start + k);
    }
  }
  cell(x0, z0, size, cuts);
  return { pos, uv, idx };
}
