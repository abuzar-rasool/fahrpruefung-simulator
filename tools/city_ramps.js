const MOUTH = { link: 16, look: 25, arms: 4 };

const lenOf = (pts) => pts.slice(1).reduce((sum, p, k) => sum + Math.hypot(p.x - pts[k].x, p.z - pts[k].z), 0);

function towards(e, id) {
  const pts = e.a === id ? e.pts : e.pts.toReversed();
  let left = MOUTH.look;
  for (let k = 1; k < pts.length; k++) {
    const [a, b] = [pts[k - 1], pts[k]];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len >= left) return { x: a.x + ((b.x - a.x) * left) / len, z: a.z + ((b.z - a.z) * left) / len };
    left -= len;
  }
  return pts.at(-1);
}

export function joinRampMouths(net) {
  const arms = net.incidence();
  const leaves = (e, id) => (e.a === id) === e.ow > 0;
  const pairs = [];
  const used = new Set();
  const links = net.edges
    .filter((e) => e.kind !== 'ramp' && e.kind !== 'motorway' && !e.ow && e.a !== e.b && lenOf(e.pts) < MOUTH.link)
    .sort((a, b) => lenOf(a.pts) - lenOf(b.pts));
  for (const link of links) {
    const ends = [link.a, link.b];
    if (ends.some((id) => used.has(id) || arms.get(id).length > MOUTH.arms)) continue;
    const [p, q] = ends.map((id) => arms.get(id).filter((e) => e.kind === 'ramp' && e.ow));
    if (p.length !== 1 || q.length !== 1 || p[0] === q[0]) continue;
    if (leaves(p[0], link.a) === leaves(q[0], link.b)) continue;
    const [A, B] = ends.map((id) => net.nodes.get(id));
    const side = (point) => (B.x - A.x) * (point.z - A.z) - (B.z - A.z) * (point.x - A.x);
    if (side(towards(p[0], link.a)) * side(towards(q[0], link.b)) <= 0) continue;
    for (const id of ends) used.add(id);
    pairs.push(ends);
  }
  if (pairs.length) net.merge(pairs);
  return pairs.length;
}
