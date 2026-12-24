const KINDS = [
  ['station', (t) => /^(station|halt)$/.test(t.railway || '')],
  [
    'harbour',
    (t) => [t.water, t.harbour, t.landuse, t.industrial].some((v, k) => v === ['harbour', 'yes', 'port', 'port'][k]),
  ],
  ['hospital', (t) => t.amenity === 'hospital'],
  ['museum', (t) => t.tourism === 'museum'],
  ['shopping', (t) => t.shop === 'mall'],
  ['stadium', (t) => t.leisure === 'stadium'],
  ['square', (t) => t.place === 'square'],
];
const CLOSED = /^(disused|abandoned|razed|demolished|construction|proposed):/;
const SAME_PLACE = 500;

export const LANDMARK_KINDS = KINDS.map(([kind]) => kind);

export const landmarkKind = (tags) => (tags.name && KINDS.find(([, is]) => is(tags))?.[0]) || null;

function centreOf({ lat, lon, geometry, members }, to) {
  if (lat != null) return to(lat, lon);
  const points = (geometry || (members || []).flatMap((m) => m.geometry || [])).map((p) => to(p.lat, p.lon));
  if (!points.length) return null;
  const box = points.reduce(
    (b, { x, z }) => [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], z), Math.max(b[3], z)],
    [Infinity, -Infinity, Infinity, -Infinity],
  );
  return { x: (box[0] + box[1]) / 2, z: (box[2] + box[3]) / 2 };
}

const isFamous = (t) => !!(t.wikipedia || t.wikidata);
const inUse = (t) => !Object.keys(t).some((key) => CLOSED.test(key)) && t.disused !== 'yes' && t.abandoned !== 'yes';

export function landmarksOf(elements, to, inside) {
  const found = [];
  for (const el of elements) {
    const kind = el.tags && landmarkKind(el.tags);
    if (!kind || !inUse(el.tags)) continue;
    const p = centreOf(el, to);
    if (p && inside(p.x, p.z))
      found.push({ ...p, id: el.id, kind, name: el.tags.name.trim(), famous: isFamous(el.tags) });
  }
  found.sort((a, b) => b.famous - a.famous || a.id - b.id);
  const kept = [];
  for (const p of found) {
    const twin = kept.some(
      (q) => q.kind === p.kind && q.name === p.name && Math.hypot(q.x - p.x, q.z - p.z) < SAME_PLACE,
    );
    if (!twin) kept.push(p);
  }
  return kept
    .sort((a, b) => a.name.localeCompare(b.name, 'de') || a.id - b.id)
    .map(({ name, kind, x, z, famous }) => [name, kind, Math.round(x), Math.round(z), famous ? 1 : 0]);
}

export function withSuburbs(areas, elements, to, inHome) {
  const known = new Set(areas.map(([name]) => name));
  const missing = elements
    .filter(({ type, tags }) => type === 'node' && tags?.place === 'suburb' && tags.name && !known.has(tags.name))
    .map(({ tags, lat, lon }) => ({ name: tags.name, ...to(lat, lon) }))
    .filter(({ x, z }) => inHome(x, z))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return [...areas, ...missing.map(({ name, x, z }) => [name, Math.round(x), Math.round(z)])];
}
