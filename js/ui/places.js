import { CITY_TOWN, REAL_TOWNS, TOWN_STYLES } from '../core/map.js';
import { CITIES, CITY_BY_ID, CITY_GROUPS, CITY_GROUP_BY_ID } from '../data/cities.js';

export const CITY_PICK = CITY_TOWN + '-city';
export const cityPickOf = (key) => CITIES.find((c) => c.pick === key) || null;
export const isRealPlace = (key) => REAL_TOWNS.some((t) => t.id === key);

export function cityGroupForPick(key) {
  const city = cityPickOf(key);
  return city ? CITY_GROUP_BY_ID[city.city] || null : null;
}

const SHORT_NAMES = {
  [CITY_PICK]: ['Offenbach · TÜV Offenbach', 'Offenbach · TÜV Offenbach'],
  offenbach: ['Offenbach – kompakt', 'Offenbach – compact'],
  ...Object.fromEntries(CITIES.filter((c) => c.pick !== CITY_PICK).map((c) => [c.pick, [c.de, c.en]])),
};

export const PLACE_LINES = {
  auto: ['Jede Fahrt ein neuer Ort', 'A new town every drive'],
  klein: ['Vorgärten, Läden an der Hauptstraße', 'Front gardens, shops on the main road'],
  alt: ['Fachwerk, enge Straßen, viele Parker', 'Half-timbered, narrow streets, parked cars'],
  dorf: ['Große Gärten, ruhige Straßen, wenig Verkehr', 'Big gardens, calm streets, light traffic'],
  vorstadt: ['Moderne Häuser, Tempo-30-Zonen und Hecken', 'Modern houses, 30 zones and hedges'],
  offenbach: ['Kleiner Ausschnitt, lädt schneller', 'Smaller area, loads faster'],
  hanau: ['Nachbau, Start am TÜV Service-Center', 'Recreation, start at TÜV Service-Center'],
  ...Object.fromEntries(CITIES.map((c) => [c.pick, [c.lineDe, c.lineEn]])),
};

const EXTRA_CITY_CARDS = CITY_GROUPS.filter((g) => g.defaultPick !== CITY_PICK).map((g) => g.defaultPick);

export const RECOMMENDED_PLACES = [CITY_PICK, ...EXTRA_CITY_CARDS];
const MORE_PLACES = ['dorf', 'alt', 'hanau', 'klein', 'vorstadt', 'offenbach', 'auto'];

export const PLACE_GROUPS = [
  { id: 'recommended', title: ['Prüfungsorte', 'Test areas'], keys: RECOMMENDED_PLACES },
  { id: 'more', title: ['Weitere Orte', 'More places'], keys: MORE_PLACES },
];

export const ALL_PLACES = PLACE_GROUPS.flatMap((g) => g.keys);

export function placeName(key) {
  if (SHORT_NAMES[key]) return SHORT_NAMES[key];
  const city = cityPickOf(key);
  if (city) return [city.de, city.en];
  const real = REAL_TOWNS.find((t) => t.id === key);
  if (real) return [real.de, real.en];
  if (TOWN_STYLES[key]) return [TOWN_STYLES[key].de, TOWN_STYLES[key].en];
  return ['Zufällige Stadt', 'Random town'];
}

export function placeShort(key) {
  const group = cityGroupForPick(key);
  if (group) return [group.shortDe, group.shortEn];
  const real = REAL_TOWNS.find((t) => t.id === key);
  return real ? [real.de, real.en] : placeName(key);
}

export function placeTitle(key) {
  const group = cityGroupForPick(key);
  if (group) return [group.de, group.en];
  const real = REAL_TOWNS.find((t) => t.id === key);
  return real ? [real.de, real.en] : placeName(key);
}

const PLACE_IN = {
  auto: ['in einer zufälligen Stadt', 'in a random town'],
  klein: ['in der Kleinstadt', 'in the small town'],
  alt: ['in der Altstadt', 'in the old town'],
  dorf: ['im Dorf', 'in the village'],
  vorstadt: ['in der Vorstadt', 'in the suburb'],
};
export const placeIn = (key) => PLACE_IN[key] || placeShort(key).map((name) => 'in ' + name);

export function placePic(key) {
  const city = cityPickOf(key);
  const id = city ? city.id : key;
  return './brand/place-' + (!id || id === 'auto' ? 'klein' : id) + '.webp';
}

export function cityPickForTown(townId, isCity) {
  if (!isCity) return null;
  const city = CITY_BY_ID[townId];
  return city ? city.pick : null;
}
