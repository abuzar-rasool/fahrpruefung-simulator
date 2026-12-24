import { CITY_TOWN, REAL_TOWNS, TOWN_STYLES } from '../core/map.js';
import { CITIES, CITY_BY_ID, WORLD_BY_ID } from '../data/cities.js';
import { PLACES, PLACE_CITY_BY_ID } from '../data/places.js';

export const CITY_PICK = CITY_TOWN + '-city';
export const cityPickOf = (key) => CITIES.find((c) => c.pick === key) || null;
export const isRealPlace = (key) => REAL_TOWNS.some((t) => t.id === key);

const cityOf = (key) => PLACE_CITY_BY_ID[cityPickOf(key)?.city] || null;

export const MORE_PLACES = ['dorf', 'alt', 'hanau', 'klein', 'vorstadt', 'offenbach', 'auto'];
export const MORE_LINES = {
  auto: ['Jede Fahrt ein neuer Ort', 'A new town every drive'],
  klein: ['Vorgärten, Läden an der Hauptstraße', 'Front gardens, shops on the main road'],
  alt: ['Fachwerk, enge Straßen, viele Parker', 'Half-timbered, narrow streets, parked cars'],
  dorf: ['Große Gärten, ruhige Straßen, wenig Verkehr', 'Big gardens, calm streets, light traffic'],
  vorstadt: ['Moderne Häuser, Tempo-30-Zonen und Hecken', 'Modern houses, 30 zones and hedges'],
  offenbach: ['Kleiner Ausschnitt, lädt schneller', 'Smaller area, loads faster'],
  hanau: ['Nachbau, Start am TÜV Service-Center', 'Recreation, start at TÜV Service-Center'],
};

export function placeName(key) {
  if (key === 'offenbach') return ['Offenbach – kompakt', 'Offenbach – compact'];
  const city = cityPickOf(key) || WORLD_BY_ID[key];
  if (city) return [city.de, city.en];
  const real = REAL_TOWNS.find((t) => t.id === key);
  if (real) return [real.de, real.en];
  if (TOWN_STYLES[key]) return [TOWN_STYLES[key].de, TOWN_STYLES[key].en];
  return ['Zufällige Stadt', 'Random town'];
}

export function placeShort(key) {
  const city = cityOf(key);
  if (city) return [city.shortDe, city.shortEn];
  const real = REAL_TOWNS.find((t) => t.id === key);
  return real ? [real.de, real.en] : placeName(key);
}

export function placeTitle(key) {
  const city = cityOf(key);
  return city ? [city.de, city.en] : placeShort(key);
}

export function worldPlace({ id, city, de, en }) {
  const known = PLACE_CITY_BY_ID[city];
  if (known) return [known.shortDe, known.shortEn];
  const world = WORLD_BY_ID[id] || { de, en };
  return [world.de, world.en];
}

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

export const packPlaces = (pack) => PLACES.filter((place) => place.pack === pack);
