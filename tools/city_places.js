export function stationEntrances(elements, to, inside) {
  const stations = [];
  const entries = new Map();
  for (const { type, id, lat, lon, tags: t } of elements) {
    if (type !== 'node' || !t || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const p = to(lat, lon);
    if (['station', 'halt'].includes(t.railway) && t.name)
      stations.push({ ...p, id, name: t.name, subway: t.station === 'subway' || t.subway === 'yes' });
    if (t.railway === 'subway_entrance' && inside(p.x, p.z) && t.access !== 'private')
      entries.set(id, {
        ...p,
        id,
        name: t.name,
        rail: t.train === 'yes' || t.light_rail === 'yes',
        subway: t.subway === 'yes',
      });
  }
  return [...entries.values()]
    .sort((a, b) => a.id - b.id)
    .map((p) => {
      const distance = (s) => Math.hypot(s.x - p.x, s.z - p.z);
      const station = stations
        .filter((s) => distance(s) < 180)
        .sort((a, b) => distance(a) - distance(b) || a.id - b.id)[0];
      const symbol = p.rail ? 'S' : p.subway || station?.subway ? 'U' : '';
      return {
        id: p.id,
        x: Math.round(p.x * 10) / 10,
        z: Math.round(p.z * 10) / 10,
        name: p.name || station?.name || 'Station',
        kind: 'entrance',
        symbol,
      };
    });
}
