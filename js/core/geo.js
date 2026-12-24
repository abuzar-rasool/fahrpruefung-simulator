const LAT = 110540;
const LON = 111320;

export function pointAt(geo, at) {
  const [lat0, lon0, x0, z0] = geo;
  const perDegree = Math.cos((lat0 * Math.PI) / 180) * LON;
  return { x: (at[1] - lon0) * perDegree + x0, z: -(at[0] - lat0) * LAT + z0 };
}

export function latLonAt(geo, { x, z }) {
  const [lat0, lon0, x0, z0] = geo;
  const perDegree = Math.cos((lat0 * Math.PI) / 180) * LON;
  return [lat0 - (z - z0) / LAT, lon0 + (x - x0) / perDegree];
}
