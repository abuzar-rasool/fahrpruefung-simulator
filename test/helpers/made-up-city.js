export function addMadeUpCity(centres = 3) {
  const { CITY_LIST, EXAM_AREAS, PLACES, PLACE_BY_ID, PLACE_CITY_BY_ID } = Object.assign(
    {},
    ...Object.values(globalThis.fahrsim),
  );
  const city = {
    ...CITY_LIST[0],
    id: 'muster',
    shortDe: 'Muster',
    shortEn: 'Muster',
    de: 'Musterstadt',
    en: 'Musterstadt',
  };
  const at = (i) => [50.105 - i * 0.012, 8.756 + i * 0.012];
  const place = (id, i, more) => ({ id, city: city.id, pack: 'offenbach', at: at(i), de: id, en: id, ...more });
  const tests = ['Nord', 'Mitte', 'Süd'].slice(0, centres).map((name, i) => ({
    ...place('muster-' + (i + 1), i, { testCentre: true, lineDe: 'Beispiel', lineEn: 'Example' }),
    de: 'TÜV ' + name,
    en: 'TÜV ' + name,
  }));
  const start = place('muster-start', 0.5, { testCentre: false, start: true });
  for (const one of [start, ...tests]) {
    PLACES.push(one);
    PLACE_BY_ID[one.id] = one;
  }
  for (const { id, at } of tests)
    EXAM_AREAS[id] = Array.from({ length: 12 }, (_, i) => {
      const turn = (i / 12) * Math.PI * 2;
      return [at[0] + Math.cos(turn) * 0.012, at[1] + Math.sin(turn) * 0.018];
    });
  PLACE_CITY_BY_ID[city.id] = city;
  CITY_LIST.push({ ...city, at: start.at });
}
