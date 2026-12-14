function preferRecord(a, b) {
  const version = (a.version || 0) - (b.version || 0);
  if (version) return version > 0;
  const completeness = (o) => Object.keys(o.tags || {}).length + (o.geometry?.length || 0);
  const richer = completeness(a) - completeness(b);
  return richer ? richer > 0 : JSON.stringify(a) < JSON.stringify(b);
}
function byId(a, b) {
  return a.type === b.type ? a.id - b.id : a.type < b.type ? -1 : 1;
}

export function mergeData(pages) {
  const records = new Map();
  for (const page of pages) {
    if (page.remark || !Array.isArray(page.elements)) throw new Error(page.remark || 'Expected Overpass JSON');
    for (const el of page.elements) {
      const key = el.type + el.id;
      const prev = records.get(key);
      if (!prev || preferRecord(el, prev)) records.set(key, { ...el });
    }
  }
  for (const w of [...records.values()].sort(byId)) {
    if (w.type !== 'way') continue;
    if (!Array.isArray(w.nodes)) throw new Error('Missing OSM way nodes');
    const geometry = w.nodes.map((id, i) => {
      const key = 'node' + id;
      const p = records.get(key) || w.geometry?.[i];
      if (!Number.isFinite(p?.lat) || !Number.isFinite(p?.lon))
        throw new Error('Incomplete geometry for OSM way ' + w.id);
      if (!records.has(key)) records.set(key, { type: 'node', id, lat: p.lat, lon: p.lon });
      return p;
    });
    w.geometry = geometry;
  }
  return { elements: [...records.values()].sort(byId) };
}
