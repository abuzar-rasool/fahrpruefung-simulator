export const PASSAGE = 48;

const lineSide = (line, x, z) => {
  const [ax, az, bx, bz] = line;
  return (bx - ax) * (z - az) - (bz - az) * (x - ax);
};

export function sidesOf(strip) {
  const [ax, az, bx, bz, reach] = strip;
  const len = Math.hypot(bx - ax, bz - az) || 1;
  const [nx, nz] = [(-(bz - az) / len) * reach, ((bx - ax) / len) * reach];
  return [
    [ax + nx, az + nz, bx + nx, bz + nz],
    [bx - nx, bz - nz, ax - nx, az - nz],
  ];
}

export function clipRing(points, line) {
  const out = [];
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    const [sa, sb] = [a, b].map((p) => lineSide(line, p.x, p.z));
    if (sa >= 0) out.push({ p: a });
    if (sa >= 0 === sb >= 0) return;
    const t = sa / (sa - sb);
    const mix = (k) => a[k] + (b[k] - a[k]) * t;
    out.push({ p: { x: mix('x'), h: mix('h'), z: mix('z') }, leaves: sa >= 0, cut: true });
  });
  const seams = [];
  out.forEach((q, i) => {
    const next = out[(i + 1) % out.length];
    if (q.cut && q.leaves && next.cut) seams.push([q.p, next.p]);
  });
  return { ring: out.map(({ p }) => p), seams };
}

const turned = (line) => [...line.slice(2), ...line.slice(0, 2)];
const readRing = (flat) => {
  const out = [];
  for (let i = 0; i + 2 < flat.length; i += 3) out.push({ x: flat[i], h: flat[i + 1], z: flat[i + 2] });
  return out;
};
const writeRing = (ring) => ring.flatMap(({ x, h, z }) => [Math.round(x), Math.round(h), Math.round(z)]);

function clipHeight(ring, level, above) {
  const out = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const [ia, ib] = [a, b].map((p) => (above ? p.h >= level : p.h <= level));
    if (ia) out.push(a);
    if (ia === ib || a.h === level || b.h === level) return;
    const t = (level - a.h) / (b.h - a.h);
    out.push({ x: a.x + (b.x - a.x) * t, h: level, z: a.z + (b.z - a.z) * t });
  });
  return out;
}

export const isHigh = (roofs, walls = []) =>
  roofs.length > 0 &&
  roofs.every((ring) => ring.every((n, i) => i % 3 !== 1 || n > PASSAGE)) &&
  walls.some((ring) => ring.some((n, i) => i % 3 === 1 && n < PASSAGE));

export function cutPart([use, box, walls, roofs, ...code], strips) {
  const high = isHigh(roofs, walls);
  const faces = walls.map(readRing);
  const base = Math.min(...faces.flat().map(({ h }) => h), -3);
  const kept = high ? faces.map((ring) => clipHeight(ring, PASSAGE, true)) : [];
  let low = high ? faces.map((ring) => clipHeight(ring, PASSAGE, false)) : faces;
  let tops = roofs.map(readRing);
  const under = [];
  const local = (strip) => strip.map((v, i) => (v - (i < 4 ? box[i % 2] : 0)) * 10);
  for (const strip of strips) {
    const sides = sidesOf(local(strip));
    if (high)
      for (const top of tops) {
        const inner = sides.reduce((ring, line) => clipRing(ring, turned(line)).ring, top);
        under.push(inner.map((p) => ({ ...p, h: PASSAGE })).reverse());
      }
    const next = [];
    const seen = [];
    for (const line of sides) {
      for (const ring of low) next.push(clipRing(ring, line).ring);
      for (const top of tops) {
        const { ring, seams } = clipRing(top, line);
        seen.push(ring);
        for (const [p, q] of seams) {
          const roof = ({ h }) => (high ? PASSAGE : h);
          next.push([
            { ...q, h: base },
            { ...q, h: roof(q) },
            { ...p, h: roof(p) },
            { ...p, h: base },
          ]);
        }
      }
    }
    low = next.filter((ring) => ring.length > 2);
    tops = seen.filter((ring) => ring.length > 2);
  }
  const rings = (list) => list.filter((ring) => ring.length > 2).map(writeRing);
  const shape = [use, box, rings([...kept, ...low, ...under]), high ? roofs : rings(tops), ...code];
  return shape[3].length ? shape : null;
}
