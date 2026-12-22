function crossing(edge, forward, reach) {
  let node = forward ? edge.nb : edge.na;
  let from = edge;
  let way = 0;
  for (let step = 0; step < 12 && way <= reach && node?.arms; step++) {
    const side = node.arms.find((arm) => arm.e.street && arm.e.street !== edge.street);
    if (side) return { name: side.e.street, way };
    const next = node.arms.find((arm) => arm.e !== from && arm.e.street === edge.street);
    if (!next) return null;
    from = next.e;
    way += from.len;
    node = from.na === node ? from.nb : from.na;
  }
  return null;
}

export function whereabouts(edge, s = 0, reach = 250) {
  if (!edge?.street) return null;
  const end = (forward, rest) => {
    const found = crossing(edge, forward, reach - rest);
    return found && { name: found.name, way: found.way + rest };
  };
  const ends = [end(false, s), end(true, edge.len - s)]
    .filter((found) => found && found.way <= reach)
    .sort((a, b) => a.way - b.way);
  return { street: edge.street, cross: ends[0]?.name || '' };
}

export function crossAhead(edge, dir, s, reach = 800) {
  const rest = dir === 0 ? edge.len - s : s;
  return crossing(edge, dir === 0, reach - rest)?.name || '';
}

export function placeText(place) {
  if (!place) return ['', ''];
  if (!place.cross) return [place.street, place.street];
  return [place.street + ', nahe ' + place.cross, place.street + ', near ' + place.cross];
}

const AREA = { reach: 700, clearly: 100 };
export function partOfTown(areas, x, z) {
  const near = areas.map(([name, ax, az]) => ({ name, way: Math.hypot(ax - x, az - z) })).sort((a, b) => a.way - b.way);
  if (!near.length || near[0].way > AREA.reach) return '';
  return near[1] && near[1].way - near[0].way < AREA.clearly ? null : near[0].name;
}

const SETTLE_S = 1.5;
export const streetLabel = () => ({ street: '', area: '', next: '', since: 0 });
export function streetLabelStep(label, street, area, t) {
  if (t < label.since) Object.assign(label, streetLabel());
  if (street !== label.next) Object.assign(label, { next: street, since: t });
  if (label.next !== label.street && (!label.street || t - label.since >= SETTLE_S))
    Object.assign(label, { street: label.next, area: '' });
  if (street && street === label.street && area != null) label.area = area;
  return label;
}
