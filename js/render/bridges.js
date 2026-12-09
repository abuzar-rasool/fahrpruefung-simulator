import { levelAt } from '../core/levels.js';
import { Poly } from '../core/util.js';

export function bridgeSections(edge, line, profile) {
  const width = edge.hw + (edge.sw || 0) + 0.32;
  const left = line.offset(-width).p;
  const right = line.offset(width).p;
  const sections = [];
  for (let k = 1; k < line.p.length; k++) {
    const s = (line.cum[k - 1] + line.cum[k]) / 2;
    const a = profile[k - 1];
    const b = profile[k];
    if (Math.max(Math.abs(a.y), Math.abs(b.y)) < 0.001) continue;
    const level = levelAt(edge, s);
    const point = (p, y) => [p.x, y, p.z];
    sections.push({
      s,
      level,
      junction: (edge.na.arms.length > 2 && s < edge.trimA) || (edge.nb.arms.length > 2 && s > edge.len - edge.trimB),
      portalA: level < 0 && levelAt(edge, line.cum[k - 1] - 0.01) >= 0,
      portalB: level < 0 && levelAt(edge, line.cum[k] + 0.01) >= 0,
      ring: [point(left[k - 1], a.y), point(left[k], b.y), point(right[k], b.y), point(right[k - 1], a.y)],
    });
  }
  return sections;
}

export function bridgeFaces(g, sections, inTile) {
  for (const { level, ring, junction, portalA, portalB } of sections) {
    const [a, b, c, d] = ring;
    if (!inTile((a[0] + b[0] + c[0] + d[0]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4)) continue;
    const tunnel = a[1] + b[1] < 0;
    const at = (p, y) => [p[0], y, p[2]];
    const bottom = (p) => at(p, level > 0 ? p[1] - 1 : tunnel ? -0.07 : -0.12);
    const rim = (p) => at(p, p[1] - 0.09);
    g.color(0xa9a59c);
    g.quad(rim(a), rim(d), rim(c), rim(b));
    if (!junction) {
      g.quad(rim(a), rim(b), bottom(b), bottom(a));
      g.quad(rim(c), rim(d), bottom(d), bottom(c));
    }
    if (level > 0) {
      g.quad(bottom(d), bottom(c), bottom(b), bottom(a));
    } else if (level < 0) {
      g.color(0x858580);
      g.quad(at(a, -0.45), at(b, -0.45), at(c, -0.45), at(d, -0.45));
      if (portalA) g.quad(at(a, -0.06), at(d, -0.06), at(d, -0.45), at(a, -0.45));
      if (portalB) g.quad(at(b, -0.06), at(c, -0.06), at(c, -0.45), at(b, -0.45));
    }
  }
}

export function bridgeInstances(roads, index, size) {
  const groups = new Map();
  function box(x, y, z, angle, length, height, width) {
    const key = Math.floor(x / (size * 4)) + ',' + Math.floor(z / (size * 4));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push([x, y, z, angle, length, height, width]);
  }
  const lines = new Map();
  function clear(road, q, pierWidth) {
    const nearby = index.get(Math.floor(q.x / size) + ',' + Math.floor(q.z / size));
    for (const i of nearby?.roads || []) {
      const other = roads[i];
      if (other === road) continue;
      if (!lines.has(i)) lines.set(i, new Poly(other.pts));
      const line = lines.get(i);
      const at = line.project(q.x, q.z);
      if (at.dist > other.hw + (other.sw || 0) + pierWidth / 2 + 0.5) continue;
      const k = line.seg(at.s);
      const t = (at.s - line.cum[k]) / (line.cum[k + 1] - line.cum[k]);
      const y = (other.pts[k].y || 0) * (1 - t) + (other.pts[k + 1].y || 0) * t;
      if (y > -1 && y < q.y - 1) return false;
    }
    return true;
  }
  for (const road of roads) {
    if (!road.spans?.some((span) => span[2] > 0)) continue;
    for (const { level, ring, s } of road.sections) {
      if (level <= 0 || s < road.trimA || s > road.len - road.trimB) continue;
      for (const [a, b] of [
        [ring[0], ring[1]],
        [ring[3], ring[2]],
      ]) {
        const dx = b[0] - a[0];
        const dz = b[2] - a[2];
        box(
          (a[0] + b[0]) / 2,
          (a[1] + b[1]) / 2 + 0.43,
          (a[2] + b[2]) / 2,
          -Math.atan2(dz, dx),
          Math.hypot(dx, dz) + 0.03,
          0.9,
          0.38,
        );
      }
    }
    const line = new Poly(road.pts);
    for (const [start, end, level] of road.spans) {
      if (level <= 0) continue;
      const bays = Math.max(1, Math.round((end - start) / 32));
      const width = Math.min(road.hw, 4);
      for (let k = 1; k < bays; k++) {
        const s = start + (k * (end - start)) / bays;
        for (const shift of [0, -4, 4, -8, 8]) {
          const q = line.at(s + shift);
          const y = road.pts[line.seg(s + shift)].y;
          if (!clear(road, { ...q, y }, width)) continue;
          box(q.x, (y - 1) / 2, q.z, -Math.atan2(q.dz, q.dx), 1.4, y - 1, width);
          break;
        }
      }
    }
  }
  return groups;
}
