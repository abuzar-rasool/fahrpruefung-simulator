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
